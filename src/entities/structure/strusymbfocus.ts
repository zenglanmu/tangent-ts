// `TCH_STRUSYMBFOCUS`: TDbStruSymbFocus on TDbStruEntityBase.
// The version-3 plain branch stores a key/handle/ushort, nine text strings and
// three point3d; the first two points form the drawn focus segment.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruSymbFocusData { start: Point3; end: Point3; front: Point3; labels: string[]; scale: number }

export function parseStruSymbFocus(record: VendorRecord, reasons: Map<string, number>): StruSymbFocusData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 3) {
      bump(reasons, 'vendor.tch.strusymbfocus_unsupported_version');
      return null;
    }
    main.readByte();
    main.readBitShort();
    const labels: string[] = [];
    for (let index = 0; index < 9; index += 1) labels.push(streams.text.next());
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const front = main.read3BitDouble();
    if (![start, end, front].every(p => [p.x, p.y, p.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.strusymbfocus_geometry_invalid');
      return null;
    }
    return { start, end, front, labels, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strusymbfocus_layout');
    return null;
  }
}

export function struSymbFocusPrimitives(data: StruSymbFocusData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
