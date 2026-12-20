// `TCH_STRU_HOLE`: TDbStruHole on TDbStruEntityBase.
// The version-2 branch stores a key byte, a point/bulge boundary list, a ushort
// and additional attribute fields. Draw the boundary polyline.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruHoleData { points: Point3[]; bulges: number[]; scale: number }

export function parseStruHole(record: VendorRecord, reasons: Map<string, number>): StruHoleData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.struhole_unsupported_version');
      return null;
    }
    main.readByte();
    const count = main.readByte();
    if (count < 1 || count > 256) {
      bump(reasons, 'vendor.tch.struhole_layout');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < count; index += 1) points.push(main.read3BitDouble());
    const bulges: number[] = [];
    for (let index = 0; index < count; index += 1) bulges.push(main.readBitDouble());
    main.readBitShort();
    if (points.some(p => ![p.x, p.y, p.z].every(Number.isFinite)) || !bulges.every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.struhole_geometry_invalid');
      return null;
    }
    return { points, bulges, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.struhole_layout');
    return null;
  }
}

export function struHolePrimitives(data: StruHoleData, reasons: Map<string, number>): Primitive[] {
  const points = data.points.length >= 3 ? [...data.points, data.points[0]] : data.points;
  return [{ kind: 0, points }];
}
