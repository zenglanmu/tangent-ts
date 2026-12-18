// `TCH_SLAB`: floor slab outline, holes, elevation, thickness and material.
//
// Plain versions 1…2 follow the official field order after the shared base:
//
//   version(byte) → thickness(BD) → material(BL) → elevation(BD)
//   → boundary(`ReadPoly2D`) → hole count(BS) → holes(`ReadPoly2D`…)
//   → normal(3×BD)
//
// Version 3+ stores the same fields through the T30 protected reader and is
// refused by name until that path is ported. The 2D drawing shows the boundary
// at elevation zero and its holes at the stored elevation. The 3D drawing keeps
// the stored elevation, extrudes along the slab normal, and treats a zero
// thickness as a flat outline.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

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

/** 2D drawing: +Z outlines at zero elevation, holes at the stored elevation. */
export function slabPrimitives(data: SlabData, reasons: Map<string, number>): Primitive[] {
  if (slabHasDefaultNormal(data.normal) || !finiteNonZeroNormal(data.normal)) {
    return slabFlatOutlines(data, reasons);
  }
  return slabWireframe(data, reasons).primitives;
}

function slabFlatOutlines(data: SlabData, reasons: Map<string, number>): Primitive[] {
  const primitives = poly2dPrimitives(data.boundary, 0, reasons, 'vendor.tch.slab');
  for (const hole of data.holes) {
    primitives.push(...poly2dPrimitives(hole, data.elevation, reasons, 'vendor.tch.slab_hole'));
  }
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
  const primitives = poly2dPrimitives(data.boundary, data.elevation, reasons, 'vendor.tch.slab');
  for (const hole of data.holes) {
    primitives.push(...poly2dPrimitives(hole, data.elevation, reasons, 'vendor.tch.slab_hole'));
  }
  if (slabIsShellOnly(data.thickness)) return { primitives, pending };
  const topElevation = data.elevation + data.thickness;
  primitives.push(...poly2dPrimitives(data.boundary, topElevation, reasons, 'vendor.tch.slab'));
  for (const hole of data.holes) {
    primitives.push(...poly2dPrimitives(hole, topElevation, reasons, 'vendor.tch.slab_hole'));
  }
  const connectors: Point3[] = [];
  for (const poly of [data.boundary, ...data.holes]) {
    for (const vertex of poly.vertices) {
      connectors.push(
        { x: vertex.x, y: vertex.y, z: data.elevation },
        { x: vertex.x, y: vertex.y, z: topElevation },
      );
    }
  }
  if (connectors.length > 0) primitives.push({ kind: 1, points: connectors });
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
      const arc = bulgeArc(fromPoint, toPoint, from.bulge);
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
