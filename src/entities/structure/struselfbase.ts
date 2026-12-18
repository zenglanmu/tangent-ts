// `TCH_STRUSELFBASE`: TDbStruSelfBase on TDbStruEntityBase.
// The version-2 branch stores a point3d, a byte, six doubles, a label and a
// handle-list count; draw a bounded cross at the insertion point.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruSelfBaseData { point: Point3; label: string; count: number; scale: number }

export function parseStruSelfBase(record: VendorRecord, reasons: Map<string, number>): StruSelfBaseData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.struselfbase_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    main.readByte();
    for (let index = 0; index < 6; index += 1) main.readBitDouble();
    const label = streams.text.next();
    const count = main.readBitShort();
    if (![point.x, point.y, point.z].every(Number.isFinite) || count < 0 || count > 256) {
      bump(reasons, 'vendor.tch.struselfbase_geometry_invalid');
      return null;
    }
    return { point, label, count, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.struselfbase_layout');
    return null;
  }
}

export function struSelfBasePrimitives(data: StruSelfBaseData, reasons: Map<string, number>): Primitive[] {
  const p = data.point; const s = 50;
  return [
    { kind: 0, points: [{ x: p.x - s, y: p.y, z: p.z }, { x: p.x + s, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - s, z: p.z }, { x: p.x, y: p.y + s, z: p.z }] },
  ];
}
