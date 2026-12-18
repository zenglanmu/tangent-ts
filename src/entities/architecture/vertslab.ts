// `TCH_VERTSLAB`: vertical slab / wall panel between two points.
//
// Plain version 1: base point(3×BD) → centre point(3×BD)
// → width(BD) → height(BD) → floor height(BD) → flags(byte).
//
// The official accessors confirm the layout: \`GetBase\` reads 0x150,
// \`GetCenter\` reads 0x168, \`GetHeightS\` reads 0x188 and
// \`GetFloorHeight\` reads 0x190. The plan representation is the panel
// footprint around the base→centre segment (width = 0x180); the heights are
// parameters used by view passes.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface VertSlabData {
  version: number;
  base: Point3;
  center: Point3;
  width: number;
  height: number;
  floorHeight: number;
  flags: number;
  scale: number;
}

export function parseVertSlab(
  record: VendorRecord,
  reasons: Map<string, number>,
): VertSlabData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.vertslab_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.vertslab_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.vertslab_unsupported_version');
    return null;
  }
  const base = main.read3BitDouble();
  const center = main.read3BitDouble();
  const width = main.readBitDouble();
  const height = main.readBitDouble();
  const floorHeight = main.readBitDouble();
  const flags = main.readByte();
  if (![width, height, floorHeight, base.x, base.y, center.x, center.y].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(width > 0) || !(height > 0)) {
    bump(reasons, 'vendor.tch.vertslab_geometry_invalid');
    return null;
  }
  return { version, base, center, width, height, floorHeight, flags, scale };
}

export function vertSlabPrimitives(
  data: VertSlabData,
  reasons: Map<string, number>,
): Primitive[] {
  const dx = data.center.x - data.base.x;
  const dy = data.center.y - data.base.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) {
    bump(reasons, 'vendor.tch.vertslab_geometry_invalid');
    return [];
  }
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const half = data.width / 2;
  const z = data.base.z;
  const corners: Point3[] = [
    { x: data.base.x + nx * half, y: data.base.y + ny * half, z },
    { x: data.center.x + nx * half, y: data.center.y + ny * half, z },
    { x: data.center.x - nx * half, y: data.center.y - ny * half, z },
    { x: data.base.x - nx * half, y: data.base.y - ny * half, z },
    { x: data.base.x + nx * half, y: data.base.y + ny * half, z },
  ];
  return [{ kind: 0, points: corners }];
}
