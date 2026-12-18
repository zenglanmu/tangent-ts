// `TCH_FIRE_EXTINGUISHER` (TDbFireExtinguisher, T30 ).
//
// TDbEntity base, then two plain strings, a direct `readPoint3d`, and the
// TDbFireExtinguisher scalar block: readBool, readDouble, readInt32,
// readDouble, readInt32, readBool, readInt32, readDouble, readInt16
// (BitShort), readPoint3d, readDouble, handles, readVector3d and readUInt8.
// The native 2D draw places the repeated extinguisher symbol along a wall;
// this decoder exposes the fields and emits one approximate symbol circle at
// the stored point (`fire_extinguisher_approx`).

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface FireExtinguisherData {
  string1: string;
  string2: string;
  point1: Point3;
  bool1: boolean;
  double1: number;
  int1: number;
  double2: number;
  int2: number;
  bool2: boolean;
  int3: number;
  double3: number;
  short1: number;
  point2: Point3;
  double4: number;
  vector: Point3;
  byte1: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseFireExtinguisher(
  record: VendorRecord,
  reasons: Map<string, number>,
): FireExtinguisherData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.fire_extinguisher_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const string1 = stream.nextPlain();
    const string2 = stream.nextPlain();
    const point1 = main.read3BitDouble();
    const bool1 = main.readBit() !== 0;
    const double1 = main.readBitDouble();
    const int1 = main.readBitLong();
    const double2 = main.readBitDouble();
    const int2 = main.readBitLong();
    const bool2 = main.readBit() !== 0;
    const int3 = main.readBitLong();
    const double3 = main.readBitDouble();
    const short1 = main.readBitShort();
    const point2 = main.read3BitDouble();
    const double4 = main.readBitDouble();
    const vector = main.read3BitDouble();
    const byte1 = main.readByte();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.fire_extinguisher_layout');
      return null;
    }
    if (![double1, double2, double3, double4].every(Number.isFinite) ||
        ![point1, point2, vector].every(item =>
          [item.x, item.y, item.z].every(value =>
            Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        ![int1, int2, int3, short1, byte1].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.fire_extinguisher_geometry_invalid');
      return null;
    }
    return {
      string1, string2, point1, bool1, double1, int1, double2, int2,
      bool2, int3, double3, short1, point2, double4, vector, byte1,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.fire_extinguisher_layout');
    return null;
  }
}

export function fireExtinguisherPrimitives(
  data: FireExtinguisherData,
  reasons: Map<string, number>,
): Primitive[] {
  const radius = Number.isFinite(data.double4) && Math.abs(data.double4) > 1e-9
    ? Math.abs(data.double4) : 1;
  bump(reasons, 'vendor.tch.fire_extinguisher_approx');
  return [{
    kind: 3,
    cx: data.point2.x, cy: data.point2.y, cz: data.point2.z, radius,
  }];
}
