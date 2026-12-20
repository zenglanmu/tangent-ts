// `TCH_FIRE`: fire extinguisher symbol (TDbFireExtinguisher).
// TDbEntity base then two strings, point3d, bool/double/int pairs, handle slots,
// a second point3d, vector3d and a trailing byte.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface FireData {
  name1: string; name2: string; point: Point3; point2: Point3; direction: Point3;
  flag1: boolean; flag2: boolean; value1: number; value2: number; value3: number; value4: number;
  kind: number; trailing: number; scale: number;
}

export function parseFire(record: VendorRecord, reasons: Map<string, number>): FireData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const name1 = streams.text.next();
    const name2 = streams.text.next();
    const point = main.read3BitDouble();
    const flag1 = main.readBit() !== 0;
    const value1 = main.readBitDouble();
    main.readBitLong();
    const value2 = main.readBitDouble();
    main.readBitLong();
    const flag2 = main.readBit() !== 0;
    main.readBitLong();
    const value3 = main.readBitDouble();
    const kind = main.readBitShort();
    const point2 = main.read3BitDouble();
    const value4 = main.readBitDouble();
    const direction = main.read3BitDouble();
    const trailing = main.readByte();
    if (![point, point2, direction].every(p => [p.x, p.y, p.z].every(Number.isFinite)) ||
        ![value1, value2, value3, value4].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.fire_geometry_invalid');
      return null;
    }
    return { name1, name2, point, point2, direction, flag1, flag2, value1, value2, value3, value4, kind, trailing, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.fire_layout');
    return null;
  }
}

export function firePrimitives(data: FireData, reasons: Map<string, number>): Primitive[] {
  const p = data.point;
  const size = 100;
  return [
    { kind: 0, points: [{ x: p.x - size, y: p.y - size, z: p.z }, { x: p.x + size, y: p.y - size, z: p.z }, { x: p.x + size, y: p.y + size, z: p.z }, { x: p.x - size, y: p.y + size, z: p.z }, { x: p.x - size, y: p.y - size, z: p.z }] },
    { kind: 0, points: [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }] },
  ];
}
