// `TCH_STRUSYMBINSITU`: TDbStruSymbInsitu on TDbStruEntityBase.
// The version-2 plain branch starts with point3d, double, handle, double,
// vector3d and a second point3d; the latter two form the drawn segment.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruSymbInsituData { start: Point3; end: Point3; scale: number }

export function parseStruSymbInsitu(record: VendorRecord, reasons: Map<string, number>): StruSymbInsituData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.strusymbinsitu_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    main.readBitDouble();
    main.readBitDouble();
    main.read3BitDouble();
    const end = main.read3BitDouble();
    if (![start, end].every(p => [p.x, p.y, p.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.strusymbinsitu_geometry_invalid');
      return null;
    }
    return { start, end, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strusymbinsitu_layout');
    return null;
  }
}

export function struSymbInsituPrimitives(data: StruSymbInsituData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
