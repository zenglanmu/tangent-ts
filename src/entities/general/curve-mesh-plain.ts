// `TCH_CURVEMESH`: plain curve-mesh entity (TDbCurveMesh).
//
// Plain version 1 after the shared base and the `TDbPolyPathEnt` handle:
//   flags(byte) → normal(3×BD) → closed(byte) → count(BS)
//   → count × (3×BD point, BD bulge) → point2d → `ReadPoly2D` outline.
//
// The point path and the outline are drawn; flags/normal persist.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CurveMeshPlainData {
  version: number;
  flags: number;
  normal: Point3;
  closed: boolean;
  vertices: Array<Point3 & { bulge: number }>;
  point: { x: number; y: number };
  outline: ReturnType<typeof readPoly2D>;
  scale: number;
}

export function parseCurveMeshPlain(
  record: VendorRecord,
  reasons: Map<string, number>,
): CurveMeshPlainData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.curvemesh_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version > 2) {
    bump(reasons, 'vendor.tch.curvemesh_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.curvemesh_unsupported_version');
    return null;
  }
  let lowKey = false;
  if (version === 2) {
    // The version-2 key is a small integer for the plain TDReadItem path.
    const key = main.readByte();
    if (key >= 16) {
      bump(reasons, 'vendor.tch.curvemesh_cipher_unsupported');
      return null;
    }
    lowKey = true;
  }
  const flags = main.readByte();
  const normal = main.read3BitDouble();
  const closedByte = main.readByte();
  if (closedByte !== 0 && closedByte !== 1) {
    bump(reasons, 'vendor.tch.curvemesh_layout');
    return null;
  }
  const count = main.readBitShort();
  if (count < 2 || count > 8192) {
    bump(reasons, 'vendor.tch.curvemesh_vertex_count');
    return null;
  }
  const vertices: CurveMeshPlainData['vertices'] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    const bulge = main.readBitDouble();
    if (![point.x, point.y, point.z, bulge].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    ) || Math.abs(bulge) > MAX_BULGE) {
      bump(reasons, 'vendor.tch.curvemesh_geometry_invalid');
      return null;
    }
    vertices.push({ ...point, bulge });
  }
  const point = lowKey
    ? { x: main.readRawDouble(), y: main.readRawDouble() }
    : { x: main.readBitDouble(), y: main.readBitDouble() };
  const outline = readPoly2D(main, reasons, 'vendor.tch.curvemesh');
  if (!outline) return null;
  return {
    version, flags, normal, closed: closedByte === 1, vertices, point, outline, scale,
  };
}

export function curveMeshPlainPrimitives(
  data: CurveMeshPlainData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  const points: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
  const segments = data.vertices.length - (data.closed ? 0 : 1);
  for (let index = 0; index < segments; index += 1) {
    const from = data.vertices[index];
    const to = data.vertices[(index + 1) % data.vertices.length];
    if (from.bulge === 0) {
      primitives.push({ kind: 1, points: [points[index], points[(index + 1) % points.length]] });
      continue;
    }
    const arc = bulgeArc(points[index], points[(index + 1) % points.length], from.bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.curvemesh_arc_invalid');
      continue;
    }
    primitives.push({ ...arc, cz: points[index].z });
    void to;
  }
  if (data.outline) {
    primitives.push(...poly2dPrimitives(data.outline, 0, reasons, 'vendor.tch.curvemesh'));
  }
  return primitives;
}