// `TCH_EQUIPDIM`: equipment dimension (TDbEquipDimNew).
// TDbSymbWithText base, class version 1, then two points, a flag, two
// ushorts and three labels. The plain line is drawn between the two points.

import { bump } from '../../core/diagnostics.ts';
import { openRecord, readSymbolBase6 } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface EquipDimData {
  start: Point3; end: Point3; labels: string[]; flag: boolean;
  value1: number; value2: number; scale: number; textHeight: number;
}

export function parseEquipDim(record: VendorRecord, reasons: Map<string, number>): EquipDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readSymbolBase6(streams);
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.equipdim_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const flag = main.readBit() !== 0;
    const value1 = main.readBitShort();
    const value2 = main.readBitShort();
    const labels = [streams.text.next(), streams.text.next(), streams.text.next()];
    if (![start, end].every(p => [p.x, p.y, p.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.equipdim_geometry_invalid');
      return null;
    }
    return { start, end, labels, flag, value1, value2, scale: base.scale, textHeight: base.textHeight };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equipdim_layout');
    return null;
  }
}

export function equipDimPrimitives(data: EquipDimData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
