// `TCH_STRUPLAINNUMBER`: structure plain number (TDbStruPlainNumber).
// TDbStruEntityBase base, class version 2 plain fields: Start/End point3d,
// handle slot, two doubles, a label string and two trailing bytes.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruPlainNumberData {
  start: Point3; end: Point3; value: number; angle: number; label: string;
  flag: boolean; color: number; scale: number;
}

export function parseStruPlainNumber(record: VendorRecord, reasons: Map<string, number>): StruPlainNumberData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.struplainnumber_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const value = main.readBitDouble();
    const angle = main.readBitDouble();
    const label = streams.text.next();
    const flag = main.readBit() !== 0;
    const color = main.readByte();
    if (![start, end].every(p => [p.x, p.y, p.z].every(Number.isFinite)) ||
        !Number.isFinite(value) || !Number.isFinite(angle)) {
      bump(reasons, 'vendor.tch.struplainnumber_geometry_invalid');
      return null;
    }
    return { start, end, value, angle, label, flag, color, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.struplainnumber_layout');
    return null;
  }
}

export function struPlainNumberPrimitives(data: StruPlainNumberData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
