// `TCH_STRUBARBASE`: TDbStruBarBase on TDbBaseWall.
import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { parseBaseWall } from '../../core/basewall.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruBarData { start: Point3; end: Point3; value: number; label: string; scale: number }

export function parseStruBarBase(record: VendorRecord, reasons: Map<string, number>): StruBarData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const wall = parseBaseWall(streams, reasons);
    if (!wall) return null;
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.strubar_unsupported_version');
      return null;
    }
    const value = main.readBitDouble();
    const label = streams.text.next();
    return { start: wall.start, end: wall.end, value, label, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strubar_layout');
    return null;
  }
}

export function struBarPrimitives(data: StruBarData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
