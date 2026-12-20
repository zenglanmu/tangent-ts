// `TCH_STRU_FLOORSLAB`: TDbStruFloorSlab on TDbStruEntityBase.
// The version-2 branch starts with a byte point count, point3d vertices and
// their bulge list. Draw the closed floor-slab boundary.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruFloorSlabData { points: Point3[]; bulges: number[]; scale: number }

export function parseStruFloorSlab(record: VendorRecord, reasons: Map<string, number>): StruFloorSlabData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.strusfloorslab_unsupported_version');
      return null;
    }
    const count = main.readByte();
    if (count < 3 || count > 256) {
      bump(reasons, 'vendor.tch.strusfloorslab_layout');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < count; index += 1) points.push(main.read3BitDouble());
    const bulges: number[] = [];
    for (let index = 0; index < count; index += 1) bulges.push(main.readBitDouble());
    if (points.some(p => ![p.x, p.y, p.z].every(Number.isFinite)) || !bulges.every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.strusfloorslab_geometry_invalid');
      return null;
    }
    return { points, bulges, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strusfloorslab_layout');
    return null;
  }
}

export function struFloorSlabPrimitives(data: StruFloorSlabData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [...data.points, data.points[0]] }];
}
