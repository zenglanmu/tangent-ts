// `TCH_AXIS`: axis label set (TDbAxisLabelSet).
// TDbCurveEntity base, class version and (for version <3) a byte mode, then
// two point3d endpoints and a bulge. The label-list tail is not needed for
// the plan axis line.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface AxisData { start: Point3; end: Point3; bulge: number; scale: number }

export function parseAxis(record: VendorRecord, reasons: Map<string, number>): AxisData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version < 0 || version > 7) {
      bump(reasons, 'vendor.tch.axis_unsupported_version');
      return null;
    }
    if (version < 3) main.readByte();
    else main.readBitShort();
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const bulge = main.readBitDouble();
    if (![start, end].every(p => [p.x, p.y, p.z].every(Number.isFinite)) || !Number.isFinite(bulge)) {
      bump(reasons, 'vendor.tch.axis_geometry_invalid');
      return null;
    }
    return { start, end, bulge, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.axis_layout');
    return null;
  }
}

export function axisPrimitives(data: AxisData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
