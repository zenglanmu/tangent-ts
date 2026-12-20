// `TCH_POLYMESH2`: curve-mesh base plus polygon lists (TDbPolyMesh2).
//
// Official field order:
//   \`TDbPolyCurveEnt\` base (inline polyline)
//   → \`TDbCurveMesh2\`: version(byte, <2) → byte → point2d → \`ReadPoly2D\`
//   → \`TDbPolyMesh2\`: version(byte, <2)
//     → polygon count(BS) × (point count(BS) × (3×BD + bulge))
//     → double count(BS) + doubles → point count(BS) + 3D points.
//
// The base polyline and every polygon are drawn; all lists persist.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import { polyCurvePrimitives, readPolyCurveBase } from './polycurve.ts';
import type { PolyCurveData } from './polycurve.ts';
import type { MeshVertex } from './polymesh.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface PolyMesh2Data {
  base: PolyCurveData;
  version: number;
  helpers: { byteA: number; point: { x: number; y: number }; outline: Poly2D };
  polygons: MeshVertex[][];
  doubles: number[];
  points: Point3[];
  scale: number;
}

export function parsePolyMesh2(
  record: VendorRecord,
  reasons: Map<string, number>,
): PolyMesh2Data | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.polymesh2_header_mismatch');
    return null;
  }
  const base = readPolyCurveBase(main, reasons, 'vendor.tch.polymesh2');
  if (!base) return null;
  const curveVersion = main.readByte();
  if (curveVersion >= 2) {
    bump(reasons, 'vendor.tch.polymesh2_cipher_unsupported');
    return null;
  }
  const byteA = main.readByte();
  const helperPoint = { x: main.readBitDouble(), y: main.readBitDouble() };
  const outline = readPoly2D(main, reasons, 'vendor.tch.polymesh2_helper');
  if (!outline) return null;

  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.polymesh2_cipher_unsupported');
    return null;
  }
  const polygonCount = main.readBitShort();
  if (polygonCount < 0 || polygonCount > 4096) {
    bump(reasons, 'vendor.tch.polymesh2_polygon_count');
    return null;
  }
  const polygons: MeshVertex[][] = [];
  for (let index = 0; index < polygonCount; index += 1) {
    const count = main.readBitShort();
    if (count < 0 || count > 8192) {
      bump(reasons, 'vendor.tch.polymesh2_vertex_count');
      return null;
    }
    const polygon: MeshVertex[] = [];
    for (let vertex = 0; vertex < count; vertex += 1) {
      const point = main.read3BitDouble();
      const bulge = main.readBitDouble();
      if (![point.x, point.y, point.z, bulge].every(
        value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
      ) || Math.abs(bulge) > MAX_BULGE) {
        bump(reasons, 'vendor.tch.polymesh2_geometry_invalid');
        return null;
      }
      polygon.push({ ...point, bulge });
    }
    polygons.push(polygon);
  }
  const doubleCount = main.readBitShort();
  if (doubleCount < 0 || doubleCount > 8192) {
    bump(reasons, 'vendor.tch.polymesh2_double_count');
    return null;
  }
  const doubles: number[] = [];
  for (let index = 0; index < doubleCount; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value)) {
      bump(reasons, 'vendor.tch.polymesh2_geometry_invalid');
      return null;
    }
    doubles.push(value);
  }
  const pointCount = main.readBitShort();
  if (pointCount < 0 || pointCount > 8192) {
    bump(reasons, 'vendor.tch.polymesh2_point_count');
    return null;
  }
  const points: Point3[] = [];
  for (let index = 0; index < pointCount; index += 1) {
    const point = main.read3BitDouble();
    if (![point.x, point.y, point.z].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    )) {
      bump(reasons, 'vendor.tch.polymesh2_geometry_invalid');
      return null;
    }
    points.push(point);
  }
  return {
    base: { ...base, scale }, version,
    helpers: { byteA, point: helperPoint, outline },
    polygons, doubles, points, scale,
  };
}

export function polyMesh2Primitives(
  data: PolyMesh2Data,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives = polyCurvePrimitives(data.base, reasons);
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
        bump(reasons, 'vendor.tch.polymesh2_arc_invalid');
        continue;
      }
      primitives.push({ ...arc, cz: points[index].z });
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
  }
  return primitives;
}