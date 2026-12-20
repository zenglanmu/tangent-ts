// `TCH_SLAB`: floor slab outline, holes, elevation, thickness and material.
//
// Plain versions 1…2 follow the official field order after the shared base:
//
//   version(byte) → thickness(BD) → visibility mask(BL) → elevation(BD)
//   → boundary(`ReadPoly2D`) → hole count(BS) → holes(`ReadPoly2D`…)
//   → normal(3×BD)
//
// Version 3+ stores the same fields through the T30 protected reader and is
// refused by name until that path is ported. The 2D drawing shows the boundary
// at elevation zero, skips edges whose visibility bit is set, and keeps holes
// at the stored elevation. The 3D drawing keeps the stored elevation, extrudes
// along the slab normal, and treats a zero thickness as a flat outline with
// the capped outline triangulation edges.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { ArcPrimitive, Primitive, VendorRecord } from '../../abi/types.ts';
import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import { clipSegmentsByTraces } from './stair.ts';
import type { HandrailTraceQuad } from './stair.ts';

export interface SlabData {
  version: number;
  thickness: number;
  material: number;
  elevation: number;
  boundary: Poly2D;
  holes: Poly2D[];
  normal: Point3;
  scale: number;
}

export interface SlabOcsBasis {
  xAxis: Point3;
  yAxis: Point3;
  zAxis: Point3;
}

/** Maximum chord sagitta for curved outlines on a tilted slab, in drawing units. */
const DISPERSE_TOLERANCE = 4.0;
/** Absolute thickness below which the slab draws as a flat shell. */
const THICKNESS_EPSILON = 0.001;
/** Vector comparison tolerance for the default +Z normal. */
const NORMAL_TOLERANCE = 1e-10;
const ZERO_NORMAL_EPSILON = 1e-9;
const ARC_EPSILON = 1e-6;
const TWO_PI = Math.PI * 2;

export interface SlabWireResult {
  primitives: Primitive[];
  /** Stable pending codes for unresolved branches or data. */
  pending: string[];
}

function normalizeVector(vector: Point3): Point3 | null {
  const magnitude = Math.hypot(vector.x, vector.y, vector.z);
  if (!(magnitude > ZERO_NORMAL_EPSILON) || !Number.isFinite(magnitude)) return null;
  return { x: vector.x / magnitude, y: vector.y / magnitude, z: vector.z / magnitude };
}

function crossVector(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function slabOcsBasis(normal: Point3): SlabOcsBasis | null {
  const zAxis = normalizeVector(normal);
  if (!zAxis) return null;
  const reference = Math.abs(zAxis.x) < 1 / 64 && Math.abs(zAxis.y) < 1 / 64
    ? { x: 0, y: 1, z: 0 }
    : { x: 0, y: 0, z: 1 };
  const xAxis = normalizeVector(crossVector(reference, zAxis));
  if (!xAxis) return null;
  const yAxis = normalizeVector(crossVector(zAxis, xAxis));
  if (!yAxis) return null;
  return { xAxis, yAxis, zAxis };
}

export function slabOcsPoint(point: Point3, basis: SlabOcsBasis): Point3 {
  return {
    x: point.x * basis.xAxis.x + point.y * basis.yAxis.x + point.z * basis.zAxis.x,
    y: point.x * basis.xAxis.y + point.y * basis.yAxis.y + point.z * basis.zAxis.y,
    z: point.x * basis.xAxis.z + point.y * basis.yAxis.z + point.z * basis.zAxis.z,
  };
}

/** True when the stored normal is the default +Z direction. */
export function slabHasDefaultNormal(normal: Point3): boolean {
  if (![normal.x, normal.y, normal.z].every(Number.isFinite)) return false;
  const dx = normal.x;
  const dy = normal.y;
  const dz = normal.z - 1;
  return Math.hypot(dx, dy, dz) <= NORMAL_TOLERANCE;
}

/** True when the slab has no measurable extrusion thickness. */
export function slabIsShellOnly(thickness: number): boolean {
  return !Number.isFinite(thickness) || Math.abs(thickness) <= THICKNESS_EPSILON;
}

/** Signed circular arc for a stored sweep angle (radians, CCW positive). */
export function sweepAngleArc(from: Point3, to: Point3, sweep: number): ArcPrimitive | null {
  if (!Number.isFinite(sweep) || Math.abs(sweep) < ARC_EPSILON) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const chord = Math.hypot(dx, dy);
  if (!(chord > 1e-12) || !Number.isFinite(chord)) return null;
  const half = sweep / 2;
  const sine = Math.sin(half);
  if (Math.abs(sine) < 1e-12) return null;
  const signedRadius = chord / (2 * sine);
  const height = signedRadius * Math.cos(half);
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  const cx = midX - (dy / chord) * height;
  const cy = midY + (dx / chord) * height;
  const radius = Math.abs(signedRadius);
  const startAngle = Math.atan2(from.y - cy, from.x - cx);
  if (![cx, cy, radius, startAngle].every(Number.isFinite)) return null;
  return { kind: 2, cx, cy, cz: from.z, radius, startAngle, sweep };
}

/** Circle tessellation count for a chord sagitta tolerance. */
export function circleDivisions(radius: number, tolerance: number): number {
  if (!(radius > 0) || !(tolerance >= 0) || !Number.isFinite(radius)) return 1;
  const cosine = 1 - tolerance / radius;
  if (cosine < 1e-6) return 1;
  const half = Math.acos(Math.min(1, cosine));
  if (!(half > 0)) return 1;
  const divisions = Math.round(Math.PI / half);
  return Math.min(1024, Math.max(1, divisions));
}

function hasBulge(poly: Poly2D): boolean {
  return poly.vertices.some(vertex => vertex.bulge !== 0);
}

function samePoint(a: Point3, b: Point3): boolean {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9;
}

/** Remove consecutive duplicate points from a polyline. */
export function compactConsecutive(points: readonly Point3[]): Point3[] {
  const out: Point3[] = [];
  for (const point of points) {
    if (out.length === 0 || !samePoint(out[out.length - 1], point)) out.push(point);
  }
  return out;
}

/**
 * Flatten one outline into an open point chain at `elevation`.
 *
 * Arc vertices carry signed sweep angles; each arc is subdivided by the
 * chord-tolerance circle division count and left open at its end so the next
 * vertex supplies the chord endpoint (a closing arc supplies its own endpoint).
 */
export function tessellateOutlineOpen(
  poly: Poly2D,
  elevation: number,
  tolerance = DISPERSE_TOLERANCE,
): Point3[] {
  const vertices = poly.vertices;
  const out: Point3[] = [];
  if (vertices.length === 0) return out;
  for (let index = 0; index < vertices.length; index += 1) {
    const vertex = vertices[index];
    const point = { x: vertex.x, y: vertex.y, z: elevation };
    const isLast = index === vertices.length - 1;
    if (Math.abs(vertex.bulge) < ARC_EPSILON) {
      out.push(point);
      if (isLast && poly.closed) out.push({ x: vertices[0].x, y: vertices[0].y, z: elevation });
      continue;
    }
    if (!poly.closed && isLast) {
      out.push(point);
      break;
    }
    const next = vertices[(index + 1) % vertices.length];
    const end = { x: next.x, y: next.y, z: elevation };
    const arc = sweepAngleArc(point, end, vertex.bulge);
    if (!arc) {
      out.push(point);
      if (isLast && poly.closed) out.push({ x: vertices[0].x, y: vertices[0].y, z: elevation });
      continue;
    }
    const divisions = circleDivisions(arc.radius, tolerance);
    const count = Math.max(1, Math.trunc((Math.abs(vertex.bulge) / TWO_PI) * divisions));
    const total = isLast && poly.closed ? count + 1 : count;
    const step = vertex.bulge / count;
    for (let stepIndex = 0; stepIndex < total; stepIndex += 1) {
      const angle = arc.startAngle + step * stepIndex;
      out.push({
        x: arc.cx + Math.cos(angle) * arc.radius,
        y: arc.cy + Math.sin(angle) * arc.radius,
        z: elevation,
      });
    }
  }
  return out;
}

interface Point2 { x: number; y: number }

function polygonArea(points: readonly Point2[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function cross2(a: Point2, b: Point2, c: Point2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentIntersectsProper(
  a: Point2, b: Point2, c: Point2, d: Point2,
): boolean {
  const d1 = cross2(a, b, c);
  const d2 = cross2(a, b, d);
  const d3 = cross2(c, d, a);
  const d4 = cross2(c, d, b);
  return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) &&
    ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12));
}

function pointInsidePolygon(points: readonly Point2[], point: Point2): boolean {
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const a = points[index];
    const b = points[previous];
    if (((a.y > point.y) !== (b.y > point.y)) &&
        (point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x)) {
      inside = !inside;
    }
  }
  return inside;
}

function visibleChord(points: readonly Point2[], polygon: readonly number[], from: number, to: number): boolean {
  const a = points[polygon[from]];
  const b = points[polygon[to]];
  const count = polygon.length;
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count;
    if (index === from || next === from || index === to || next === to) continue;
    const c = points[polygon[index]];
    const d = points[polygon[next]];
    if (segmentIntersectsProper(a, b, c, d)) return false;
  }
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const ring = polygon.map(index => points[index]);
  return pointInsidePolygon(ring, mid);
}

function leftmostIndex(polygon: readonly number[], points: readonly Point2[]): number {
  let best = 0;
  for (let index = 1; index < polygon.length; index += 1) {
    const point = points[polygon[index]];
    const current = points[polygon[best]];
    if (point.x < current.x - 1e-9 ||
        (Math.abs(point.x - current.x) <= 1e-9 && point.y > current.y + 1e-9)) {
      best = index;
    }
  }
  return best;
}

function triangulateIndices(
  polygon: number[],
  points: readonly Point2[],
  triangles: number[][],
): void {
  if (polygon.length < 3) return;
  if (polygon.length === 3) {
    triangles.push([...polygon]);
    return;
  }
  let reflex = -1;
  for (let index = 0; index < polygon.length; index += 1) {
    const previous = points[polygon[(index + polygon.length - 1) % polygon.length]];
    const current = points[polygon[index]];
    const next = points[polygon[(index + 1) % polygon.length]];
    if (cross2(previous, current, next) < -1e-9) {
      reflex = index;
      break;
    }
  }
  if (reflex < 0) {
    const start = leftmostIndex(polygon, points);
    for (let step = 1; step < polygon.length - 1; step += 1) {
      triangles.push([
        polygon[start],
        polygon[(start + step) % polygon.length],
        polygon[(start + step + 1) % polygon.length],
      ]);
    }
    return;
  }
  let chosen = -1;
  for (let step = 2; step <= polygon.length - 2; step += 1) {
    const candidate = (reflex + step) % polygon.length;
    if (visibleChord(points, polygon, reflex, candidate)) {
      chosen = candidate;
      break;
    }
  }
  if (chosen < 0) {
    for (let step = 2; step <= polygon.length - 2; step += 1) {
      const candidate = (reflex + step) % polygon.length;
      if (cross2(
        points[polygon[reflex]],
        points[polygon[(reflex + 1) % polygon.length]],
        points[polygon[candidate]],
      ) > 1e-9) {
        chosen = candidate;
        break;
      }
    }
  }
  if (chosen < 0) {
    chosen = (reflex + 2) % polygon.length;
  }
  const first: number[] = [];
  for (let index = reflex; ; index = (index + 1) % polygon.length) {
    first.push(polygon[index]);
    if (index === chosen) break;
  }
  const second: number[] = [];
  for (let index = chosen; ; index = (index + 1) % polygon.length) {
    second.push(polygon[index]);
    if (index === reflex) break;
  }
  triangulateIndices(first, points, triangles);
  triangulateIndices(second, points, triangles);
}

/** Internal triangulation edges of a simple straight-sided outline. */
export function polygonCapDiagonals(points: readonly Point2[]): Array<[Point2, Point2]> {
  const clean: Point2[] = [];
  for (const point of points) {
    const last = clean[clean.length - 1];
    if (!last || Math.abs(last.x - point.x) > 1e-9 || Math.abs(last.y - point.y) > 1e-9) {
      clean.push({ x: point.x, y: point.y });
    }
  }
  if (clean.length > 1) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.abs(first.x - last.x) <= 1e-9 && Math.abs(first.y - last.y) <= 1e-9) clean.pop();
  }
  if (clean.length < 4) return [];
  let polygon = clean.map((_, index) => index);
  if (polygonArea(clean) < 0) polygon = [...polygon].reverse();
  const triangles: number[][] = [];
  triangulateIndices(polygon, clean, triangles);
  const boundary = new Set<string>();
  const pointKey = (point: Point2): string => `${Math.round(point.x * 1000)},${Math.round(point.y * 1000)}`;
  const edgeKey = (a: Point2, b: Point2): string => {
    const ka = pointKey(a);
    const kb = pointKey(b);
    return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  for (let index = 0; index < clean.length; index += 1) {
    boundary.add(edgeKey(clean[index], clean[(index + 1) % clean.length]));
  }
  const diagonals = new Map<string, [Point2, Point2]>();
  for (const triangle of triangles) {
    for (let index = 0; index < 3; index += 1) {
      const a = clean[triangle[index]];
      const b = clean[triangle[(index + 1) % 3]];
      const key = edgeKey(a, b);
      if (!boundary.has(key) && !diagonals.has(key)) diagonals.set(key, [a, b]);
    }
  }
  return [...diagonals.values()];
}

export function parseSlab(record: VendorRecord, reasons: Map<string, number>): SlabData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.slab_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.slab_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.slab_unsupported_version');
    return null;
  }
  const thickness = main.readBitDouble();
  const material = main.readBitLong();
  const elevation = main.readBitDouble();
  if (!Number.isFinite(thickness) || !Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.slab_geometry_invalid');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.slab');
  if (!boundary) return null;
  const holeCount = main.readBitShort();
  if (holeCount < 0 || holeCount > 1024) {
    bump(reasons, 'vendor.tch.slab_hole_count');
    return null;
  }
  const holes: Poly2D[] = [];
  for (let index = 0; index < holeCount; index += 1) {
    const hole = readPoly2D(main, reasons, 'vendor.tch.slab_hole');
    if (!hole) return null;
    holes.push(hole);
  }
  const normal = main.read3BitDouble();
  if (!finitePoint(normal)) {
    bump(reasons, 'vendor.tch.slab_geometry_invalid');
    return null;
  }
  return { version, thickness, material, elevation, boundary, holes, normal, scale };
}

/** 2D drawing: boundary segments at zero elevation filtered by the visibility mask, holes at storage elevation. */
export function slabPrimitives(
  data: SlabData,
  reasons: Map<string, number>,
  handrailTraces: readonly HandrailTraceQuad[] = [],
): Primitive[] {
  if (slabHasDefaultNormal(data.normal)) return slabPlanOutlines(data, reasons, handrailTraces);
  if (!finiteNonZeroNormal(data.normal)) return slabFlatOutlines(data, reasons, handrailTraces);
  return slabWireframe(data, reasons).primitives;
}

function appendSegment(
  primitives: Primitive[],
  lineSegments: Array<[Point3, Point3]>,
  poly: Poly2D,
  index: number,
  z: number,
  reasons: Map<string, number>,
  prefix: string,
): void {
  const from = poly.vertices[index];
  const nextIndex = (index + 1) % poly.vertices.length;
  const to = poly.vertices[nextIndex];
  const start = { x: from.x, y: from.y, z };
  const end = { x: to.x, y: to.y, z };
  if (from.bulge !== 0) {
    const arc = sweepAngleArc(start, end, from.bulge);
    if (arc) {
      primitives.push(arc);
      return;
    }
    bump(reasons, `${prefix}_arc_invalid`);
  }
  if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-12) return;
  lineSegments.push([start, end]);
}

function slabPlanOutlines(
  data: SlabData,
  reasons: Map<string, number>,
  handrailTraces: readonly HandrailTraceQuad[] = [],
): Primitive[] {
  const primitives: Primitive[] = [];
  const lineSegments: Array<[Point3, Point3]> = [];
  const segments = data.boundary.closed
    ? data.boundary.vertices.length
    : data.boundary.vertices.length - 1;
  const mask = Math.trunc(data.material) >>> 0;
  for (let index = 0; index < segments; index += 1) {
    if (((mask >>> (index & 31)) & 1) !== 0) continue;
    appendSegment(primitives, lineSegments, data.boundary, index, 0, reasons, 'vendor.tch.slab');
  }
  for (const hole of data.holes) {
    const holeSegments = hole.closed ? hole.vertices.length : hole.vertices.length - 1;
    for (let index = 0; index < holeSegments; index += 1) {
      appendSegment(primitives, lineSegments, hole, index, data.elevation, reasons, 'vendor.tch.slab_hole');
    }
  }
  for (const [from, to] of clipSegmentsByTraces(lineSegments, handrailTraces, { dropBoundary: true })) {
    primitives.push({ kind: 0, points: [from, to] });
  }
  return primitives;
}

function slabFlatOutlines(
  data: SlabData,
  reasons: Map<string, number>,
  handrailTraces: readonly HandrailTraceQuad[] = [],
): Primitive[] {
  const primitives = slabPlanOutlines(data, reasons, handrailTraces);
  return primitives;
}

function finiteNonZeroNormal(normal: Point3): boolean {
  return [normal.x, normal.y, normal.z].every(Number.isFinite) &&
    Math.hypot(normal.x, normal.y, normal.z) > ZERO_NORMAL_EPSILON;
}

/** Extract the slab's 3D edge drawing in world coordinates. */
export function slabWireframe(data: SlabData, reasons?: Map<string, number>): SlabWireResult {
  const pending: string[] = [];
  const record = reasons ?? new Map<string, number>();
  const normalMagnitude = Math.hypot(data.normal.x, data.normal.y, data.normal.z);
  const zeroNormal = !Number.isFinite(normalMagnitude) || normalMagnitude <= ZERO_NORMAL_EPSILON;
  if (slabHasDefaultNormal(data.normal) || zeroNormal) {
    if (zeroNormal) pending.push('normal_zero_pending');
    return slabRawWireframe(data, record, pending);
  }
  const basis = slabOcsBasis(data.normal);
  if (!basis) {
    pending.push('normal_zero_pending');
    return slabRawWireframe(data, record, pending);
  }
  const polygons = [data.boundary, ...data.holes];
  if (polygons.some(poly => poly.vertices.some(vertex => vertex.bulge !== 0))) {
    pending.push('dispersion_unit_pending');
  }
  const outlines = polygons.map(poly => dispersingPoints(poly, data.elevation, basis));
  const primitives: Primitive[] = [];
  const shellOnly = slabIsShellOnly(data.thickness);
  const thicknessVector = {
    x: basis.zAxis.x * data.thickness,
    y: basis.zAxis.y * data.thickness,
    z: basis.zAxis.z * data.thickness,
  };
  const connectors: Point3[] = [];
  for (const points of outlines) {
    primitives.push(...outlineSegments(points, true));
    if (shellOnly) continue;
    const top = points.map(point => ({
      x: point.x + thicknessVector.x,
      y: point.y + thicknessVector.y,
      z: point.z + thicknessVector.z,
    }));
    primitives.push(...outlineSegments(top, true));
    for (let index = 0; index < points.length; index += 1) {
      connectors.push(points[index], top[index]);
    }
  }
  if (connectors.length > 0) primitives.push({ kind: 1, points: connectors });
  return { primitives, pending };
}

function slabRawWireframe(
  data: SlabData,
  reasons: Map<string, number>,
  pending: string[],
): SlabWireResult {
  const primitives: Primitive[] = [];
  const shellOnly = slabIsShellOnly(data.thickness);
  const z = data.elevation;
  const polygons = [data.boundary, ...data.holes];
  const curved = polygons.some(hasBulge);
  if (curved) pending.push('dispersion_unit_pending');
  const tessellated = polygons.map(poly =>
    compactConsecutive(tessellateOutlineOpen(poly, z, DISPERSE_TOLERANCE)));
  if (shellOnly) {
    const points = tessellated[0] ?? [];
    if (points.length >= 2) primitives.push({ kind: 0, points });
    if (data.holes.length === 0 && !curved) {
      const diagonals = polygonCapDiagonals(data.boundary.vertices);
      if (diagonals.length > 0) {
        const pairs: Point3[] = [];
        for (const [a, b] of diagonals) {
          pairs.push({ x: a.x, y: a.y, z }, { x: b.x, y: b.y, z });
        }
        primitives.push({ kind: 1, points: pairs });
      }
    } else {
      pending.push('cap_triangulation_pending');
    }
    return { primitives, pending };
  }
  const topZ = z + data.thickness;
  const connectorPoints: Point3[] = [];
  for (const points of tessellated) {
    if (points.length < 2) continue;
    primitives.push({ kind: 0, points });
    const top = points.map(point => ({ x: point.x, y: point.y, z: point.z + data.thickness }));
    primitives.push({ kind: 0, points: top });
    let uniqueCount = points.length;
    if (uniqueCount > 1 && samePoint(points[0], points[uniqueCount - 1])) uniqueCount -= 1;
    for (let index = 0; index < uniqueCount; index += 1) {
      connectorPoints.push(points[index], top[index]);
    }
  }
  if (data.holes.length === 0 && !curved) {
    const diagonals = polygonCapDiagonals(data.boundary.vertices);
    for (const [a, b] of diagonals) {
      connectorPoints.push({ x: a.x, y: a.y, z }, { x: b.x, y: b.y, z });
      connectorPoints.push({ x: a.x, y: a.y, z: topZ }, { x: b.x, y: b.y, z: topZ });
    }
  } else {
    pending.push('cap_triangulation_pending');
  }
  if (connectorPoints.length > 0) primitives.push({ kind: 1, points: connectorPoints });
  return { primitives, pending };
}

function dispersingPoints(poly: Poly2D, elevation: number, basis: SlabOcsBasis): Point3[] {
  const vertices = poly.vertices;
  if (vertices.length === 0) return [];
  const localPoints: Point3[] = [];
  const segmentCount = poly.closed ? vertices.length : vertices.length - 1;
  for (let index = 0; index < segmentCount; index += 1) {
    const from = vertices[index];
    const to = vertices[(index + 1) % vertices.length];
    const fromPoint = { x: from.x, y: from.y, z: elevation };
    const toPoint = { x: to.x, y: to.y, z: elevation };
    if (localPoints.length === 0) localPoints.push(fromPoint);
    if (from.bulge !== 0) {
      const arc = sweepAngleArc(fromPoint, toPoint, from.bulge);
      if (arc) {
        const count = arcSampleCount(arc.radius, arc.sweep);
        for (let step = 1; step <= count; step += 1) {
          const angle = arc.startAngle + arc.sweep * (step / count);
          localPoints.push({
            x: arc.cx + Math.cos(angle) * arc.radius,
            y: arc.cy + Math.sin(angle) * arc.radius,
            z: elevation,
          });
        }
        continue;
      }
    }
    localPoints.push(toPoint);
  }
  if (poly.closed && localPoints.length > 1) {
    const first = localPoints[0];
    const last = localPoints[localPoints.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z) < 1e-7) {
      localPoints.pop();
    }
  }
  return localPoints.map(point => slabOcsPoint(point, basis));
}

function arcSampleCount(radius: number, sweep: number): number {
  if (!(radius > 0) || !Number.isFinite(sweep) || Math.abs(sweep) < 1e-12) return 1;
  const ratio = DISPERSE_TOLERANCE / radius;
  let step = ratio >= 2 ? Math.PI / 2 : 2 * Math.acos(Math.max(-1, Math.min(1, 1 - ratio)));
  if (!(step > 1e-4)) step = 1e-4;
  const count = Math.ceil(Math.abs(sweep) / step);
  return Math.max(1, Math.min(512, count));
}

function outlineSegments(points: readonly Point3[], closed: boolean): Primitive[] {
  if (points.length < 2) return [];
  const segmentCount = closed && points.length >= 3 ? points.length : points.length - 1;
  const out: Point3[] = [];
  for (let index = 0; index < segmentCount; index += 1) {
    out.push(points[index], points[(index + 1) % points.length]);
  }
  return out.length > 0 ? [{ kind: 1, points: out }] : [];
}

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  );
}
