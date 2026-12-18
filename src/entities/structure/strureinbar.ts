// `TCH_STRUREINBAR`: TDbStruReinBar on TDbStruEntityBase.
// The version-2 branch stores key byte, five doubles, ushort, kind bytes and a
// ReadPoly2D boundary; draw the closed bar polyline.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruReinBarData { points: Point3[]; closed: boolean; scale: number }

export function parseStruReinBar(record: VendorRecord, reasons: Map<string, number>): StruReinBarData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.strureinbar_unsupported_version');
      return null;
    }
    main.readByte();
    for (let index = 0; index < 5; index += 1) main.readBitDouble();
    main.readBitShort();
    main.readByte(); main.readByte();
    const closed = main.readByte() !== 0;
    const count = main.readBitShort();
    if (count < 2 || count > 4096) {
      bump(reasons, 'vendor.tch.strureinbar_layout');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < count; index += 1) {
      const x = main.readRawDouble(); const y = main.readRawDouble(); const bulge = main.readBitDouble();
      if (![x, y, bulge].every(Number.isFinite)) {
        bump(reasons, 'vendor.tch.strureinbar_geometry_invalid');
        return null;
      }
      points.push({ x, y, z: 0 });
    }
    return { points, closed, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strureinbar_layout');
    return null;
  }
}

export function struReinBarPrimitives(data: StruReinBarData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: data.closed ? [...data.points, data.points[0]] : data.points }];
}
