// `TCH_RADIATOR`: radiator (TDbRadiator).
//
// TDbRadiator = TDbPipeNode + TLabelStyle + a versioned radiator body.
// This port covers the plain base-5 branch (versions <3). The two stored
// points form the run; the first double is used as the plan width (fallback
// 100 user units) to draw the radiator body.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface RadiatorData {
  start: Point3;
  end: Point3;
  width: number;
  /** Native rectangle centre (the serialized primary point). */
  center?: Point3;
  /** Native long-axis rotation in radians (stored where the old reader took width). */
  rotation?: number;
  /** Native long-axis length and extrusion height. */
  length?: number;
  height?: number;
  version: number;
  scale: number;
}

export function parseRadiator(record: VendorRecord, reasons: Map<string, number>): RadiatorData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const nodeVersion = main.readByte();
    if (nodeVersion > 1) {
      bump(reasons, 'vendor.tch.radiator_unsupported_version');
      return null;
    }
    main.readByte(); // node type
    const interfaceCount = main.readByte();
    if (interfaceCount > 64) {
      bump(reasons, 'vendor.tch.radiator_layout');
      return null;
    }
    for (let index = 0; index < interfaceCount; index += 1) {
      const version = main.readByte();
      if (version > 4) {
        bump(reasons, 'vendor.tch.radiator_unsupported_version');
        return null;
      }
      if (version >= 3) {
        const key = main.readByte();
        if (key >= 16) {
          bump(reasons, 'vendor.tch.radiator_cipher_unsupported');
          return null;
        }
        // Low-key version 3 still stores raw-style fields; unsupported here.
        bump(reasons, 'vendor.tch.radiator_unsupported_version');
        return null;
      }
      for (let byte = 0; byte < 4; byte += 1) main.readByte();
      streams.text.next(); // interface label
      // handle value lives in the handle stream
      main.read3BitDouble();
      main.read3BitDouble();
      if (version > 1) streams.text.next();
    }
    streams.text.next(); // node name
    const labelVersion = main.readByte();
    if (labelVersion > 3) {
      bump(reasons, 'vendor.tch.radiator_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.radiator_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.radiator_unsupported_version');
      return null;
    }
    // label style: handle (handle stream) + two doubles
    main.readBitDouble(); main.readBitDouble();
    const version = main.readByte();
    if (version < 1 || version > 4) {
      bump(reasons, 'vendor.tch.radiator_unsupported_version');
      return null;
    }
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.radiator_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.radiator_unsupported_version');
      return null;
    }
    const center = main.read3BitDouble();
    main.read3BitDouble(); // secondary point (unused by the native rectangle)
    const rotation = main.readBitDouble();
    const length = main.readBitDouble();
    const widthCandidate = main.readBitDouble();
    const height = main.readBitDouble();
    main.readBitDouble(); // reserved double
    main.readBit(); main.readBit(); // two booleans
    main.readByte();
    main.readBitDouble();
    main.readByte(); main.readByte();
    // hard-pointer handle in the handle stream
    main.readBitDouble();
    if (![center.x, center.y, center.z, rotation, length, widthCandidate, height].every(Number.isFinite) ||
        !(length > 0) || !(widthCandidate > 0) || !(height >= 0)) {
      bump(reasons, 'vendor.tch.radiator_geometry_invalid');
      return null;
    }
    const width = widthCandidate;
    if (version > 1) {
      main.readBitDouble();
      streams.text.next(); streams.text.next();
      main.readByte();
      for (let index = 0; index < 4; index += 1) main.readBitDouble();
    }
    if (version > 3) {
      main.readBitShort(); main.readBitShort();
      streams.text.next(); streams.text.next();
    }
    const cosine = Math.cos(rotation);
    const sine = Math.sin(rotation);
    const halfLength = length * 0.5;
    const start = {
      x: center.x - cosine * halfLength,
      y: center.y - sine * halfLength,
      z: center.z,
    };
    const end = {
      x: center.x + cosine * halfLength,
      y: center.y + sine * halfLength,
      z: center.z,
    };
    return { start, end, width, center, rotation, length, height, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.radiator_layout');
    return null;
  }
}

export function radiatorPrimitives(data: RadiatorData, reasons: Map<string, number>): Primitive[] {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) {
    bump(reasons, 'vendor.tch.radiator_geometry_invalid');
    return [];
  }
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * data.width / 2;
  const ny = ux * data.width / 2;
  const points: Point3[] = [
    { x: data.start.x + nx, y: data.start.y + ny, z: 0 },
    { x: data.end.x + nx, y: data.end.y + ny, z: 0 },
    { x: data.end.x - nx, y: data.end.y - ny, z: 0 },
    { x: data.start.x - nx, y: data.start.y - ny, z: 0 },
    { x: data.start.x + nx, y: data.start.y + ny, z: 0 },
  ];
  return [{ kind: 0, points }];
}
