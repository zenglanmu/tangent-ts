// `TCH_KATANA`: GlwKatana curve symbol.
// TDbCurveEntity base, three point3d, two handle slots and one double.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface KatanaData { start: Point3; end: Point3; third: Point3; length: number; scale: number }

export function parseKatana(record: VendorRecord, reasons: Map<string, number>): KatanaData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const third = main.read3BitDouble();
    const length = main.readBitDouble();
    if (![start, end, third].every(p => [p.x, p.y, p.z].every(Number.isFinite)) ||
        !Number.isFinite(length)) {
      bump(reasons, 'vendor.tch.katana_geometry_invalid');
      return null;
    }
    return { start, end, third, length, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.katana_layout');
    return null;
  }
}

export function katanaPrimitives(data: KatanaData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
