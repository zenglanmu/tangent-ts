// `TCH_VENTPIPE`: vent run on the TCH pipe prototype/duct layout.
//
// The plain base-4…8 records carry a versioned prototype (start, end, bulge,
// kind and handle slots) followed by the duct version and its width, height,
// bend weight, vertical orientation, section type and flange fields. T30
// protected bodies and base-14 bodies are refused with explicit diagnostics.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export {
  ventPipeCenterCurve,
  ventPipeFaces,
  ventPipeWireSegments,
} from './duct-geometry.ts';

export interface VentPipeData {
  start: Point3;
  end: Point3;
  width: number;
  height: number;
  /** 0 = rectangular, 1 = circular. */
  sectionType: number;
  /** 1 = straight run, 2 = arc run (derived from bulge). */
  ductType: number;
  bulge: number;
  /** Prototype kind: 1/2 draw only the centre curve in 3D. */
  kind: number;
  /** Vertical-run cross-section rotation (radians about world Z). */
  verticalAngle: number;
  flangeThickness: number;
  flangeHead: number;
  ductWeight: number;
  mode: number;
  version: number;
  scale: number;
  base?: number;
  prototypeVersion?: number;
  calWeight?: number;
  calFlag?: number;
  calExtra?: number;
  calLabel?: string;
}

const EPS = 1e-9;

export function parseVentPipe(record: VendorRecord, reasons: Map<string, number>): VentPipeData | null {
  try {
    const first = reader(record.main, record.mainBits, record.mainSkipBits).readByte();
    if (first === 14) {
      bump(reasons, 'vendor.tch.ventpipe_base14_unsupported');
      return null;
    }
    if (first >= 9 && first <= 13) {
      bump(reasons, 'vendor.tch.ventpipe_cipher_unsupported');
      return null;
    }
  } catch {
    bump(reasons, 'vendor.tch.ventpipe_layout');
    return null;
  }
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const prototypeVersion = main.readByte();
    if (prototypeVersion < 1 || prototypeVersion > 3) {
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    if (prototypeVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.ventpipe_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    main.readByte(); // prototype field 1
    const kind = main.readByte(); // prototype draw kind
    main.readByte(); // prototype field 3
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const bulge = main.readBitDouble();
    streams.text.next(); // prototype name
    main.readByte(); main.readByte(); // prototype flag bytes
    const list1 = main.readByte();
    if (list1 > 128) {
      bump(reasons, 'vendor.tch.ventpipe_layout');
      return null;
    }
    main.readByte(); // prototype byte field
    const list2 = main.readByte();
    if (list2 > 128) {
      bump(reasons, 'vendor.tch.ventpipe_layout');
      return null;
    }
    main.readBitDouble(); // prototype weight
    main.read3BitDouble(); // prototype helper point
    main.readBit(); // prototype flag
    const ductVersion = main.readByte();
    if (ductVersion < 1 || ductVersion > 3) {
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    if (ductVersion === 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.ventpipe_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    const mode = main.readByte();
    const widthCandidate = main.readBitDouble();
    const heightCandidate = main.readBitDouble();
    const ductWeight = main.readBitDouble();
    const verticalAngle = main.readBitDouble();
    main.readBitShort(); // duct short field
    streams.text.next(); // duct label
    main.readBitDouble(); main.readBitDouble(); // weight fields
    const list3 = main.readByte();
    if (list3 > 128) {
      bump(reasons, 'vendor.tch.ventpipe_layout');
      return null;
    }
    let sectionType: number;
    let flangeHead = 100;
    let flangeThickness = 50;
    let calWeight = 0;
    let calFlag = 0;
    let calExtra = 0;
    let calLabel = '';
    if (ductVersion >= 2) {
      sectionType = main.readByte();
      flangeHead = main.readBitDouble();
      flangeThickness = main.readBitDouble();
      main.readByte(); main.readByte(); // flange flag bytes
      calWeight = main.readBitDouble();
      calFlag = main.readByte();
      calExtra = main.readBitDouble();
      calLabel = streams.text.next();
    } else {
      sectionType = Math.abs(heightCandidate) < 1e-6 ? 1 : 0;
    }
    if (![start.x, start.y, start.z, end.x, end.y, end.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.ventpipe_geometry_invalid');
      return null;
    }
    if (![widthCandidate, heightCandidate, ductWeight, verticalAngle,
      flangeHead, flangeThickness, calWeight, calExtra].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.ventpipe_geometry_invalid');
      return null;
    }
    const width = widthCandidate > 0 ? widthCandidate : 100;
    const isArc = Math.abs(bulge) > 1e-6;
    return {
      start,
      end,
      width,
      height: heightCandidate,
      sectionType,
      ductType: isArc ? 2 : 1,
      bulge,
      kind,
      verticalAngle,
      flangeThickness,
      flangeHead,
      ductWeight,
      mode,
      version: ductVersion,
      scale: base.scale,
      base: base.version,
      prototypeVersion,
      calWeight,
      calFlag,
      calExtra,
      calLabel,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.ventpipe_layout');
    return null;
  }
}

interface PlanArc {
  centerX: number;
  centerY: number;
  radius: number;
  angle: number;
  startX: number;
  startY: number;
  z: number;
}

function planArc(data: VentPipeData): PlanArc | null {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > EPS) || Math.abs(data.bulge) <= 1e-6) return null;
  const angle = 4 * Math.atan(data.bulge);
  const sinHalf = Math.sin(angle / 2);
  if (Math.abs(sinHalf) < 1e-12) return null;
  const signedRadius = length / (2 * sinHalf);
  const height = signedRadius * Math.cos(angle / 2);
  const leftX = -dy / length;
  const leftY = dx / length;
  const centerX = (data.start.x + data.end.x) / 2 + leftX * height;
  const centerY = (data.start.y + data.end.y) / 2 + leftY * height;
  const startX = (data.start.x - centerX) / Math.abs(signedRadius);
  const startY = (data.start.y - centerY) / Math.abs(signedRadius);
  return {
    centerX, centerY, radius: Math.abs(signedRadius), angle,
    startX, startY, z: data.start.z,
  };
}

function samplePlanArc(arc: PlanArc, ratio: number): { x: number; y: number; rx: number; ry: number } {
  const phi = arc.angle * ratio;
  const cosine = Math.cos(phi);
  const sine = Math.sin(phi);
  const rx = arc.startX * cosine - arc.startY * sine;
  const ry = arc.startX * sine + arc.startY * cosine;
  return {
    x: arc.centerX + rx * arc.radius,
    y: arc.centerY + ry * arc.radius,
    rx, ry,
  };
}

export function ventPipePrimitives(data: VentPipeData, reasons: Map<string, number>): Primitive[] {
  const kind = data.kind ?? 0;
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const dz = data.end.z - data.start.z;
  const planar = Math.hypot(dx, dy);
  const isArc = Math.abs(data.bulge) > 1e-6 && planar > EPS;
  if (kind === 1 || kind === 2) {
    if (planar < EPS && Math.abs(dz) < EPS) return [];
    if (isArc) {
      const arc = planArc(data);
      if (!arc) return [];
      const points: Point3[] = [];
      for (let index = 0; index <= 41; index += 1) {
        const sample = samplePlanArc(arc, index / 41);
        const ratio = index / 41;
        points.push({
          x: sample.x,
          y: sample.y,
          z: data.start.z + dz * ratio,
        });
      }
      return [{ kind: 0, points }];
    }
    return [{ kind: 0, points: [{ ...data.start }, { ...data.end }] }];
  }
  if (planar < EPS) {
    if (Math.abs(dz) < EPS) return [];
    const height = data.height > 0 ? data.height : data.width;
    if ((data.sectionType ?? 0) === 1) {
      return [{
        kind: 3,
        cx: data.start.x, cy: data.start.y, cz: data.start.z,
        radius: data.width / 2,
      }];
    }
    const angle = Number.isFinite(data.verticalAngle) ? data.verticalAngle : 0;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const vx = -uy;
    const vy = ux;
    const halfWidth = data.width / 2;
    const halfHeight = height / 2;
    const corner = (sx: number, sy: number): Point3 => ({
      x: data.start.x + ux * halfWidth * sx + vx * halfHeight * sy,
      y: data.start.y + uy * halfWidth * sx + vy * halfHeight * sy,
      z: data.start.z,
    });
    return [{
      kind: 0,
      points: [corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1), corner(1, 1)],
    }];
  }
  if (isArc) {
    const arc = planArc(data);
    if (!arc) return [];
    const outer: Point3[] = [];
    const inner: Point3[] = [];
    for (let index = 0; index <= 41; index += 1) {
      const sample = samplePlanArc(arc, index / 41);
      const half = data.width / 2;
      outer.push({
        x: sample.x + sample.rx * half,
        y: sample.y + sample.ry * half,
        z: arc.z,
      });
      inner.push({
        x: sample.x - sample.rx * half,
        y: sample.y - sample.ry * half,
        z: arc.z,
      });
    }
    const points: Point3[] = [...outer, ...inner.reverse(), outer[0]];
    return [{ kind: 0, points }];
  }
  const length = planar;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * data.width / 2;
  const ny = ux * data.width / 2;
  // Native plan draws the run at z=0: centre line plus both side edges.
  const center = (): Point3[] => [
    { x: data.start.x, y: data.start.y, z: 0 },
    { x: data.end.x, y: data.end.y, z: 0 },
  ];
  const side = (sign: number): Point3[] => [
    { x: data.start.x + nx * sign, y: data.start.y + ny * sign, z: 0 },
    { x: data.end.x + nx * sign, y: data.end.y + ny * sign, z: 0 },
  ];
  return [
    { kind: 0, points: center() },
    { kind: 0, points: side(-1) },
    { kind: 0, points: side(1) },
  ];
}
