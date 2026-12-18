// `TCH_REIN_INDEX_DIM`: TDbReinIndexDim on TDbStruEntityBase.
// The version-2 branch stores point3d, two handle slots, four doubles, two
// strings and two trailing bytes. Draw a bounded cross at the point.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface ReinIndexDimData { point: Point3; angle: number; label: string; scale: number }

export function parseReinIndexDim(record: VendorRecord, reasons: Map<string, number>): ReinIndexDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.reindim_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    const angle = main.readBitDouble();
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    const label = streams.text.next();
    streams.text.next();
    main.readByte(); main.readByte();
    if (![point.x, point.y, point.z].every(Number.isFinite) || !Number.isFinite(angle)) {
      bump(reasons, 'vendor.tch.reindim_geometry_invalid');
      return null;
    }
    return { point, angle, label, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.reindim_layout');
    return null;
  }
}

export function reinIndexDimPrimitives(data: ReinIndexDimData, reasons: Map<string, number>): Primitive[] {
  const p = data.point; const s = 50;
  return [
    { kind: 0, points: [{ x: p.x - s, y: p.y, z: p.z }, { x: p.x + s, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - s, z: p.z }, { x: p.x, y: p.y + s, z: p.z }] },
  ];
}