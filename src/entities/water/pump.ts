// `TCH_PUMP`: pump.
//
// The equipment header carries the two symbol-block handles; the pump tail is
// a version byte followed by four strings and six doubles.  Plan and spatial
// output are block references: the 2D block uses the insert point and the
// stored X/Y scales, while the 3D block uses the location point, the stored
// direction as its rotation, and its Z scale follows X.

import { bump } from '../../core/diagnostics.ts';
import { reader } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface PumpData {
  /** Equipment location point. */
  start: Point3;
  /** Equipment insert point (the 2D block origin). */
  end: Point3;
  /** Retained legacy size fallback; block references use the scale fields. */
  width: number;
  version: number;
  scale: number;
  equipmentVersion?: number;
  location?: Point3;
  insert?: Point3;
  direction?: Point3;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  block2d?: bigint;
  block3d?: bigint;
  rotation?: number;
}

export interface PumpBlockResult {
  primitive: Primitive | null;
  /** Pending branch code without the `vendor.tch.` prefix. */
  pending: string | null;
}

const EPSILON = 1e-9;
const TWO_PI = Math.PI * 2;

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(value => Number.isFinite(value));
}

/** The two equipment hard-pointer slots end the pump handle stream. */
function readPumpBlockHandles(record: VendorRecord): { block2d: bigint; block3d: bigint } {
  const handles: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8) {
      const before = stream.position;
      try {
        handles.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    return { block2d: 0n, block3d: 0n };
  }
  if (handles.length < 2) return { block2d: 0n, block3d: 0n };
  return {
    block2d: handles[handles.length - 2] ?? 0n,
    block3d: handles[handles.length - 1] ?? 0n,
  };
}

function directionAngle(direction: Point3): number {
  if (Math.abs(direction.x) < EPSILON && Math.abs(direction.y) < EPSILON) return 0;
  const angle = Math.atan2(direction.y, direction.x);
  return angle < 0 ? angle + TWO_PI : angle;
}

function cross(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(vector: Point3): Point3 | null {
  const length = Math.hypot(vector.x, vector.y, vector.z);
  if (!(length > EPSILON) || !Number.isFinite(length)) return null;
  return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
}

/**
 * 3D block origin: the location point is lifted onto the plane whose normal is
 * derived from the direction; a horizontal direction uses the +Z normal.
 */
function spatialOrigin(location: Point3, direction: Point3): Point3 {
  if (!(Math.abs(direction.z) > EPSILON)) return { ...location };
  const normal = normalize({ x: 0, y: -direction.z, z: direction.y });
  if (!normal) return { ...location };
  const helper = Math.abs(normal.x) < 1 / 64 && Math.abs(normal.y) < 1 / 64
    ? { x: 0, y: 1, z: 0 }
    : { x: 0, y: 0, z: 1 };
  const xAxis = normalize(cross(helper, normal));
  if (!xAxis) return { ...location };
  const yAxis = cross(normal, xAxis);
  return {
    x: location.x * xAxis.x + location.y * yAxis.x + location.z * normal.x,
    y: location.x * xAxis.y + location.y * yAxis.y + location.z * normal.y,
    z: location.x * xAxis.z + location.y * yAxis.z + location.z * normal.z,
  };
}

export function parsePump(record: VendorRecord, reasons: Map<string, number>): PumpData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const equipmentVersion = main.readByte();
    if (equipmentVersion < 1 || equipmentVersion > 5) {
      bump(reasons, 'vendor.tch.pump_unsupported_version');
      return null;
    }
    if (equipmentVersion >= 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pump_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pump_unsupported_version');
      return null;
    }
    const handles = readPumpBlockHandles(record);
    streams.text.next(); // equipment symbol name slot
    const location = main.read3BitDouble();
    const insert = main.read3BitDouble();
    const direction = main.read3BitDouble();
    const equipmentScale = main.readBitDouble();
    main.readBit(); // boolean flag
    main.readByte(); // mirror byte
    main.readBitDouble();
    main.readBitDouble();
    if (equipmentVersion >= 2) {
      for (let index = 0; index < 4; index += 1) main.readBitDouble();
      if (equipmentVersion > 2) main.readBit();
    }
    const version = main.readByte();
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pump_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pump_unsupported_version');
      return null;
    }
    for (let index = 0; index < 4; index += 1) streams.text.next();
    const doubles: number[] = [];
    for (let index = 0; index < 6; index += 1) doubles.push(main.readBitDouble());
    const scaleX = doubles[3] ?? 1;
    const scaleY = doubles[4] ?? 1;
    const scaleZ = 1;
    if (
      !finitePoint(location) || !finitePoint(insert) || !finitePoint(direction) ||
      ![scaleX, scaleY, scaleZ].every(Number.isFinite)
    ) {
      bump(reasons, 'vendor.tch.pump_geometry_invalid');
      return null;
    }
    const width = Number.isFinite(equipmentScale) && equipmentScale > 0 ? equipmentScale : 300;
    return {
      start: location,
      end: insert,
      width,
      version,
      scale: base.scale,
      equipmentVersion,
      location,
      insert,
      direction,
      scaleX,
      scaleY,
      scaleZ,
      block2d: handles.block2d,
      block3d: handles.block3d,
      rotation: directionAngle(direction),
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pump_layout');
    return null;
  }
}

/** Plan (2D) block reference for one pump. */
export function pumpPlanPrimitive(data: PumpData): PumpBlockResult {
  const block = data.block2d ?? 0n;
  if (block === 0n) return { primitive: null, pending: 'pump_block2d_pending' };
  const origin = data.insert ?? data.end ?? data.start;
  const scaleX = data.scaleX ?? 1;
  const scaleY = data.scaleY ?? 1;
  if (
    !finitePoint(origin) ||
    ![scaleX, scaleY].every(Number.isFinite)
  ) {
    return { primitive: null, pending: 'pump_geometry_invalid' };
  }
  const direction = data.direction;
  if (direction && Math.abs(direction.x) < EPSILON && Math.abs(direction.y) < EPSILON) {
    return { primitive: null, pending: 'pump_2d_direction_pending' };
  }
  const rotation = data.rotation ?? (direction ? directionAngle(direction) : 0);
  return {
    primitive: {
      kind: 5,
      block,
      origin: { x: origin.x, y: origin.y, z: origin.z },
      scale: { x: scaleX, y: scaleY, z: 1 },
      rotation,
    },
    pending: null,
  };
}

/** World-space (3D) block reference for one pump. */
export function pumpSpatialPrimitive(data: PumpData): PumpBlockResult {
  const block = data.block3d ?? 0n;
  if (block === 0n) return { primitive: null, pending: 'pump_block3d_pending' };
  const location = data.location ?? data.start;
  const direction = data.direction ?? { x: 1, y: 0, z: 0 };
  const scaleX = data.scaleX ?? 1;
  const scaleY = data.scaleY ?? 1;
  if (
    !finitePoint(location) || !finitePoint(direction) ||
    ![scaleX, scaleY].every(Number.isFinite)
  ) {
    return { primitive: null, pending: 'pump_geometry_invalid' };
  }
  const origin = spatialOrigin(location, direction);
  const rotation = data.rotation ?? directionAngle(direction);
  const pending = Math.abs(direction.z) > EPSILON ? 'pump_3d_tilt_pending' : null;
  return {
    primitive: {
      kind: 5,
      block,
      origin,
      scale: { x: scaleX, y: scaleY, z: scaleX },
      rotation,
    },
    pending,
  };
}

export function pumpPrimitives(data: PumpData, reasons: Map<string, number>): Primitive[] {
  const result = pumpPlanPrimitive(data);
  if (result.primitive) return [result.primitive];
  if (result.pending) bump(reasons, `vendor.tch.${result.pending}`);
  return [];
}

export function pumpSpatialPrimitives(data: PumpData, reasons: Map<string, number>): Primitive[] {
  const result = pumpSpatialPrimitive(data);
  if (result.pending) bump(reasons, `vendor.tch.${result.pending}`);
  return result.primitive ? [result.primitive] : [];
}
