// `TCH_CURVESTAIR`: curved stair flight (TDbStair base + two bulged curves).
//
// `TDbStair` base (shared with `TCH_ARCSTAIR`), then:
//   version(byte, <2) → width(BD)
//   → start/end(2×BD) + bulge(BD)
//   → start/end(2×BD) + bulge(BD).
//
// The two start/end+bulge pairs are the inner and outer flight edges.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { readStairBase } from './arcstair.ts';
import type { StairBase } from './arcstair.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CurveStairData {
  stair: StairBase;
  version: number;
  width: number;
  edges: Array<{ start: Point3; end: Point3; bulge: number }>;
  scale: number;
}

export function parseCurveStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): CurveStairData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.curvestair_header_mismatch');
    return null;
  }
  const stair = readStairBase(main, reasons);
  if (!stair) return null;
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.curvestair_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.curvestair_unsupported_version');
    return null;
  }
  const width = main.readBitDouble();
  const edges: CurveStairData['edges'] = [];
  for (let index = 0; index < 2; index += 1) {
    const start = { x: main.readBitDouble(), y: main.readBitDouble(), z: 0 };
    const end = { x: main.readBitDouble(), y: main.readBitDouble(), z: 0 };
    const bulge = main.readBitDouble();
    if (![start.x, start.y, end.x, end.y, bulge].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    ) || Math.abs(bulge) > MAX_BULGE) {
      bump(reasons, 'vendor.tch.curvestair_geometry_invalid');
      return null;
    }
    edges.push({ start, end, bulge });
  }
  if (!Number.isFinite(width)) {
    bump(reasons, 'vendor.tch.curvestair_geometry_invalid');
    return null;
  }
  return { stair, version, width, edges, scale };
}

export function curveStairPrimitives(
  data: CurveStairData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  for (const edge of data.edges) {
    if (edge.bulge === 0) {
      primitives.push({ kind: 1, points: [edge.start, edge.end] });
      continue;
    }
    const arc = bulgeArc(edge.start, edge.end, edge.bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.curvestair_arc_invalid');
      continue;
    }
    primitives.push(arc);
  }
  return primitives;
}
