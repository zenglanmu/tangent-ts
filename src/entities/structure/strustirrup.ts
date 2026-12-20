// `TCH_STRUSTIRRUP`: TDbStruStirrup on TDbStruEntityBase.
// The version-2 branch starts with point3d, double, handle, two vector3d,
// label, and three doubles; draw a segment from the point along the first
// vector scaled by the width value.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruStirrupData { point: Point3; direction: Point3; width: number; label: string; scale: number }

export function parseStruStirrup(record: VendorRecord, reasons: Map<string, number>): StruStirrupData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.strustirrup_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    main.readBitDouble();
    const direction = main.read3BitDouble();
    main.read3BitDouble();
    const label = streams.text.next();
    const width = main.readBitDouble();
    main.readBitDouble();
    main.readBitDouble();
    if (![point, direction].every(p => [p.x, p.y, p.z].every(Number.isFinite)) || !Number.isFinite(width)) {
      bump(reasons, 'vendor.tch.strustirrup_geometry_invalid');
      return null;
    }
    return { point, direction, width, label, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strustirrup_layout');
    return null;
  }
}

export function struStirrupPrimitives(data: StruStirrupData, reasons: Map<string, number>): Primitive[] {
  const p = data.point; const d = data.direction; const len = Math.hypot(d.x, d.y, d.z);
  if (len > 1e-9) {
    return [{ kind: 0, points: [p, { x: p.x + d.x / len * data.width, y: p.y + d.y / len * data.width, z: p.z + d.z / len * data.width }] }];
  }
  const s = 50;
  return [{ kind: 0, points: [{ x: p.x - s, y: p.y, z: p.z }, { x: p.x + s, y: p.y, z: p.z }] }];
}
