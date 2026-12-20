// `TCH_POLYMESH`: polygon mesh wireframe (TDbPolyMesh).
//
// Plain version 1: polygon count(BS) → per polygon:
//   point count(BS) → per point (3×BD + bulge BD)
// → double count(BS) + doubles → point count(BS) + 3D points.
//
// Every polygon is drawn as a 3D outline (bulged segments become arcs); the
// extra doubles/points stay parameters.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface MeshVertex extends Point3 {
  bulge: number;
}

export interface PolyMeshData {
  version: number;
  polygons: MeshVertex[][];
  doubles: number[];
  points: Point3[];
  scale: number;
}

export function parsePolyMesh(
  record: VendorRecord,
  reasons: Map<string, number>,
): PolyMeshData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.polymesh_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.polymesh_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.polymesh_unsupported_version');
    return null;
  }
  const polygonCount = main.readBitShort();
  if (polygonCount < 0 || polygonCount > 4096) {
    bump(reasons, 'vendor.tch.polymesh_polygon_count');
    return null;
  }
  const polygons: MeshVertex[][] = [];
  for (let index = 0; index < polygonCount; index += 1) {
    const count = main.readBitShort();
    if (count < 0 || count > 8192) {
      bump(reasons, 'vendor.tch.polymesh_vertex_count');
      return null;
    }
    const polygon: MeshVertex[] = [];
    for (let vertex = 0; vertex < count; vertex += 1) {
      const point = main.read3BitDouble();
      const bulge = main.readBitDouble();
      if (![point.x, point.y, point.z, bulge].every(
        value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
      ) || Math.abs(bulge) > MAX_BULGE) {
        bump(reasons, 'vendor.tch.polymesh_geometry_invalid');
        return null;
      }
      polygon.push({ ...point, bulge });
    }
    polygons.push(polygon);
  }
  const doubleCount = main.readBitShort();
  if (doubleCount < 0 || doubleCount > 8192) {
    bump(reasons, 'vendor.tch.polymesh_double_count');
    return null;
  }
  const doubles: number[] = [];
  for (let index = 0; index < doubleCount; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value)) {
      bump(reasons, 'vendor.tch.polymesh_geometry_invalid');
      return null;
    }
    doubles.push(value);
  }
  const pointCount = main.readBitShort();
  if (pointCount < 0 || pointCount > 8192) {
    bump(reasons, 'vendor.tch.polymesh_point_count');
    return null;
  }
  const points: Point3[] = [];
  for (let index = 0; index < pointCount; index += 1) {
    const point = main.read3BitDouble();
    if (![point.x, point.y, point.z].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    )) {
      bump(reasons, 'vendor.tch.polymesh_geometry_invalid');
      return null;
    }
    points.push(point);
  }
  return { version, polygons, doubles, points, scale };
}

export function polyMeshPrimitives(
  data: PolyMeshData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  for (const polygon of data.polygons) {
    if (polygon.length < 2) continue;
    const points: Point3[] = polygon.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
    const segments = polygon.length - 1;
    const hasArc = polygon.some(vertex => vertex.bulge !== 0);
    if (!hasArc) {
      primitives.push({ kind: 0, points });
      continue;
    }
    let run: Point3[] = [];
    for (let index = 0; index < segments; index += 1) {
      if (polygon[index].bulge === 0) {
        if (run.length === 0) run.push(points[index]);
        run.push(points[index + 1]);
        continue;
      }
      if (run.length >= 2) primitives.push({ kind: 0, points: run });
      run = [];
      const arc = bulgeArc(points[index], points[index + 1], polygon[index].bulge);
      if (arc === null) {
        bump(reasons, 'vendor.tch.polymesh_arc_invalid');
        continue;
      }
      primitives.push({ ...arc, cz: points[index].z });
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
  }
  return primitives;
}
