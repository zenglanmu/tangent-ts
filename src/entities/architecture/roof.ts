// `TCH_SLOPEROOF` / `TCH_DUALROOF`: roof edge network.
//
// After the `TDbPolyPathEnt` handle: version(byte, <3) → slope(BD)
// → edge count(BS) → count × (3×BD point, BD slope) → roof-base fields.
// The edge network is drawn as connected lines at the stored point elevation;
// the roof-base block is not a display outline and stays a parameter walk.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { readRoofBase } from './roofbase.ts';
import type { RoofBaseData } from './roofbase.ts';
import { poly2dPrimitives } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface RoofEdge {
  point: Point3;
  slope: number;
}

export interface RoofData {
  version: number;
  slope: number;
  edges: RoofEdge[];
  roofBase: RoofBaseData | null;
  scale: number;
}

export function parseRoof(record: VendorRecord, reasons: Map<string, number>): RoofData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.roof_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.roof_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.roof_unsupported_version');
    return null;
  }
  const slope = main.readBitDouble();
  const count = main.readBitShort();
  if (count < 0 || count > 4096 || !Number.isFinite(slope)) {
    bump(reasons, 'vendor.tch.roof_edge_count');
    return null;
  }
  const edges: RoofEdge[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    const edgeSlope = main.readBitDouble();
    if (![point.x, point.y, point.z, edgeSlope].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    )) {
      bump(reasons, 'vendor.tch.roof_geometry_invalid');
      return null;
    }
    edges.push({ point, slope: edgeSlope });
  }
  let roofBase: RoofBaseData | null = null;
  if (version > 1) {
    roofBase = readRoofBase(main, reasons, 'vendor.tch.roof');
    if (!roofBase) return null;
    main.readBitDouble();
  }
  return { version, slope, edges, roofBase, scale };
}

export function roofPrimitives(data: RoofData, reasons: Map<string, number>): Primitive[] {
  const primitives: Primitive[] = [];
  if (data.roofBase) {
    for (const polygon of data.roofBase.polygons) {
      primitives.push(...poly2dPrimitives(polygon, 0, reasons, 'vendor.tch.roofbase'));
    }
  }
  if (data.edges.length >= 2) {
    const points = data.edges.map(edge => edge.point);
    const outline = [...points, { ...points[0] }];
    if (outline.length >= 3) primitives.push({ kind: 0, points: outline });
  }
  if (primitives.length === 0) {
    bump(reasons, 'vendor.tch.roof_geometry_invalid');
  }
  return primitives;
}