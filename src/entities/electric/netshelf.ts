// `TCH_NETSHELF`: cable tray/ladder path.
//
// Plain version 1 after the shared base:
//   style handle → width(BD) → height(BD) → boolean(1 bit)
//   → count(BS) → count × 3×BD points (the tray path).
//
// The path is the visible plan geometry; width/height/flags persist.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface NetShelfData {
  version: number;
  width: number;
  height: number;
  flag: boolean;
  points: Point3[];
  scale: number;
}

export function parseNetShelf(
  record: VendorRecord,
  reasons: Map<string, number>,
): NetShelfData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.netshelf_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.netshelf_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.netshelf_unsupported_version');
    return null;
  }
  const width = main.readBitDouble();
  const height = main.readBitDouble();
  const flag = main.readBit() !== 0;
  const count = main.readBitShort();
  if (count < 2 || count > 8192 || !Number.isFinite(width) || !Number.isFinite(height)) {
    bump(reasons, 'vendor.tch.netshelf_point_count');
    return null;
  }
  const points: Point3[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    if (![point.x, point.y, point.z].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    )) {
      bump(reasons, 'vendor.tch.netshelf_geometry_invalid');
      return null;
    }
    points.push(point);
  }
  return { version, width, height, flag, points, scale };
}

export function netShelfPrimitives(data: NetShelfData, reasons: Map<string, number>): Primitive[] {
  if (data.points.length < 2) {
    bump(reasons, 'vendor.tch.netshelf_geometry_invalid');
    return [];
  }
  return [{ kind: 0, points: data.points.map(point => ({ ...point })) }];
}
