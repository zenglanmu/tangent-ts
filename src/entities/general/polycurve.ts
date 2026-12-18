// `TCH_POLY_CURVE` / `TCH_PATH_ARRAY`: 3D polyline with bulges.
//
// `TDbPolyCurveEnt` (version 0) reads one soft-pointer handle, then
//   count(BS) → count × (3×BD point, BD bulge) → closed(bool) → vector3d.
// `TCH_PATH_ARRAY` adds a class version and pattern fields after that base;
// the displayed path is the base polyline in both cases.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface PolyCurveData {
  version: number;
  closed: boolean;
  vertices: Array<Point3 & { bulge: number }>;
  normal: Point3;
  scale: number;
}

export interface PolyCurveBase {
  version: number;
  closed: boolean;
  vertices: Array<Point3 & { bulge: number }>;
  normal: Point3;
}

/** Read the `TDbPolyCurveEnt` base (version 0 inline polyline). */
export function readPolyCurveBase(
  main: import('../../core/bit-reader.ts').BitReader,
  reasons: Map<string, number>,
  prefix: string,
): PolyCurveBase | null {
  const version = main.readByte();
  if (version >= 1) {
    bump(reasons, `${prefix}_cipher_unsupported`);
    return null;
  }
  const count = main.readBitShort();
  if (count < 2 || count > 8192) {
    bump(reasons, `${prefix}_vertex_count`);
    return null;
  }
  const vertices: PolyCurveBase['vertices'] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    const bulge = main.readBitDouble();
    if (![point.x, point.y, point.z, bulge].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    ) || Math.abs(bulge) > MAX_BULGE) {
      bump(reasons, `${prefix}_geometry_invalid`);
      return null;
    }
    vertices.push({ ...point, bulge });
  }
  const closedByte = main.readByte();
  if (closedByte !== 0 && closedByte !== 1) {
    bump(reasons, `${prefix}_layout`);
    return null;
  }
  const normal = main.read3BitDouble();
  if (![normal.x, normal.y, normal.z].every(Number.isFinite)) {
    bump(reasons, `${prefix}_geometry_invalid`);
    return null;
  }
  return { version, closed: closedByte === 1, vertices, normal };
}

export function parsePolyCurve(
  record: VendorRecord,
  reasons: Map<string, number>,
): PolyCurveData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.polycurve_header_mismatch');
    return null;
  }
  const base = readPolyCurveBase(main, reasons, 'vendor.tch.polycurve');
  if (!base) return null;
  return { ...base, scale };
}

export function polyCurvePrimitives(
  data: PolyCurveData,
  reasons: Map<string, number>,
): Primitive[] {
  const points: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
  const segments = data.vertices.length - (data.closed ? 0 : 1);
  const hasArc = data.vertices.some(vertex => vertex.bulge !== 0);
  if (!hasArc) {
    const outline = data.closed ? [...points, { ...points[0] }] : points;
    return outline.length >= 2 ? [{ kind: 0, points: outline }] : [];
  }
  const primitives: Primitive[] = [];
  const firstArc = data.vertices.findIndex(vertex => vertex.bulge !== 0);
  const start = data.closed ? firstArc : -1;
  let run: Point3[] = [];
  for (let step = 0; step < segments; step += 1) {
    const index = data.closed
      ? (start + 1 + step) % data.vertices.length
      : step;
    const next = data.closed ? (index + 1) % data.vertices.length : index + 1;
    if (data.vertices[index].bulge === 0) {
      if (run.length === 0) run.push(points[index]);
      run.push(points[next]);
      continue;
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
    const arc = bulgeArc(points[index], points[next], data.vertices[index].bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.polycurve_arc_invalid');
      return primitives;
    }
    primitives.push({ ...arc, cz: points[index].z });
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives;
}