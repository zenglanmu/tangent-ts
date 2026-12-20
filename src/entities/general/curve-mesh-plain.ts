// `TCH_CURVEMESH`: plain curve-mesh entity.
//
// Plain version 1 after the shared base and the poly-path handle:
//   flags(byte) → normal(3×BD) → closed(byte) → count(BS)
//   → count × (3×BD point, BD sweep angle) → shape base point2d
//   → `ReadPoly2D` shape outline.
//
// The base path is flattened and offset by the shape outline to form the
// swept mesh; the stored arc values are sweep angles in radians.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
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

export interface SweepShapeVertex {
  x: number;
  y: number;
  /** Arc sweep angle in radians (0 = straight segment). */
  sweepAngle: number;
}

export interface SweepShape {
  closed: boolean;
  vertices: SweepShapeVertex[];
}

interface Point2 { x: number; y: number }
interface ArcGeometry {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  sweep: number;
}

const CIRCLE_DIVISIONS = 30;
const TWO_PI_EPS = Math.PI * 2 - 1e-6;
const ARC_EPS = 1e-6;

/** Native circle subdivision count for one arc sweep (default 30 divisions). */
export function sweepArcSampleCount(angle: number): number {
  const magnitude = Math.abs(angle);
  if (!(magnitude >= ARC_EPS) || magnitude >= TWO_PI_EPS) return 1;
  const raw = (magnitude / Math.PI) * 0.5 * CIRCLE_DIVISIONS;
  return Math.max(1, Math.trunc(raw + 0.5));
}

function isSweepArc(angle: number): boolean {
  const magnitude = Math.abs(angle);
  return Number.isFinite(angle) && magnitude >= ARC_EPS && magnitude < TWO_PI_EPS;
}

function sweepArcGeometry(from: Point2, to: Point2, angle: number): ArcGeometry | null {
  if (!isSweepArc(angle)) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const chord = Math.hypot(dx, dy);
  if (!(chord > 1e-12)) return null;
  const signedRadius = chord / 2 / Math.sin(angle / 2);
  const height = signedRadius * Math.cos(angle / 2);
  const cx = (from.x + to.x) / 2 - (dy / chord) * height;
  const cy = (from.y + to.y) / 2 + (dx / chord) * height;
  const radius = Math.abs(signedRadius);
  const startAngle = Math.atan2(from.y - cy, from.x - cx);
  if (![cx, cy, radius, startAngle, angle].every(Number.isFinite) || !(radius > 1e-12)) return null;
  return { cx, cy, radius, startAngle, sweep: angle };
}

/** Sample a base polyline with stored sweep-angle arcs; keeps one point per arc sample. */
export function sampleSweepPolyline(
  vertices: ReadonlyArray<Point3 & { sweepAngle: number }>,
  closed: boolean,
): Point3[] {
  if (vertices.length === 0) return [];
  if (vertices.length === 1) return [{ x: vertices[0].x, y: vertices[0].y, z: vertices[0].z }];
  const out: Point3[] = [{ x: vertices[0].x, y: vertices[0].y, z: vertices[0].z }];
  const segments = closed ? vertices.length : vertices.length - 1;
  for (let index = 0; index < segments; index += 1) {
    const from = vertices[index];
    const to = vertices[(index + 1) % vertices.length];
    const angle = from.sweepAngle;
    if (isSweepArc(angle)) {
      const arc = sweepArcGeometry(from, to, angle);
      if (arc !== null) {
        const count = sweepArcSampleCount(angle);
        for (let step = 1; step <= count; step += 1) {
          const ratio = step / count;
          const theta = arc.startAngle + arc.sweep * ratio;
          out.push({
            x: arc.cx + Math.cos(theta) * arc.radius,
            y: arc.cy + Math.sin(theta) * arc.radius,
            z: from.z + (to.z - from.z) * ratio,
          });
        }
        continue;
      }
    }
    out.push({ x: to.x, y: to.y, z: to.z });
  }
  if (closed && out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z) < 1e-6) out.pop();
  }
  return out;
}

function rightNormal(a: Point2, b: Point2): Point2 | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-12)) return null;
  return { x: dy / length, y: -dx / length };
}

function intersectLines(
  a0: Point2, a1: Point2, b0: Point2, b1: Point2,
): Point2 | null {
  const adx = a1.x - a0.x;
  const ady = a1.y - a0.y;
  const bdx = b1.x - b0.x;
  const bdy = b1.y - b0.y;
  const det = adx * bdy - ady * bdx;
  if (Math.abs(det) <= 1e-12) return null;
  const t = ((b0.x - a0.x) * bdy - (b0.y - a0.y) * bdx) / det;
  return { x: a0.x + adx * t, y: a0.y + ady * t };
}

/** Offset a 2D polyline with miter joins (right-hand positive offset). */
export function offsetPolyline2d(
  points: ReadonlyArray<Point2>,
  closed: boolean,
  offset: number,
): Point2[] {
  const count = points.length;
  if (count < 2 || offset === 0) return points.map(point => ({ x: point.x, y: point.y }));
  const segments = closed ? count : count - 1;
  const lines: Array<{ a: Point2; b: Point2 } | null> = [];
  for (let index = 0; index < segments; index += 1) {
    const from = points[index];
    const to = points[(index + 1) % count];
    const normal = rightNormal(from, to);
    if (normal === null) {
      lines.push(null);
      continue;
    }
    lines.push({
      a: { x: from.x + normal.x * offset, y: from.y + normal.y * offset },
      b: { x: to.x + normal.x * offset, y: to.y + normal.y * offset },
    });
  }
  if (!closed) {
    const result: Point2[] = [];
    for (let index = 0; index < count; index += 1) {
      if (index === 0) {
        const line = lines[0];
        result.push(line ? { ...line.a } : { ...points[0] });
      } else if (index === count - 1) {
        const line = lines[segments - 1];
        result.push(line ? { ...line.b } : { ...points[count - 1] });
      } else {
        const previous = lines[index - 1];
        const current = lines[index];
        if (previous === null || current === null) {
          result.push({ ...points[index] });
          continue;
        }
        result.push(intersectLines(previous.a, previous.b, current.a, current.b)
          ?? { ...current.a });
      }
    }
    return result;
  }
  const result: Point2[] = [];
  for (let index = 0; index < count; index += 1) {
    const previous = lines[(index - 1 + segments) % segments];
    const current = lines[index];
    if (previous === null || current === null) {
      result.push({ ...points[index] });
      continue;
    }
    result.push(intersectLines(previous.a, previous.b, current.a, current.b)
      ?? { ...current.a });
  }
  return result;
}

function shapeSlices(shape: SweepShape, shapeBase: Point2): Point2[] {
  const vertices = shape.vertices;
  if (vertices.length === 0) return [];
  const relative = (point: Point2): Point2 => ({ x: point.x - shapeBase.x, y: point.y - shapeBase.y });
  const slices: Point2[] = [relative(vertices[0])];
  const segments = shape.closed ? vertices.length : vertices.length - 1;
  for (let index = 0; index < segments; index += 1) {
    const from = vertices[index];
    const to = vertices[(index + 1) % vertices.length];
    const angle = from.sweepAngle;
    const arc = sweepArcGeometry(from, to, angle);
    if (arc !== null) {
      const count = sweepArcSampleCount(angle);
      for (let step = 1; step <= count; step += 1) {
        const ratio = step / count;
        const theta = arc.startAngle + arc.sweep * ratio;
        slices.push(relative({
          x: arc.cx + Math.cos(theta) * arc.radius,
          y: arc.cy + Math.sin(theta) * arc.radius,
        }));
      }
      continue;
    }
    slices.push(relative({ x: to.x, y: to.y }));
  }
  return slices;
}

function facePrimitive(vertices: readonly Point3[]): Primitive {
  const points: Point3[] = [];
  for (let index = 0; index < vertices.length; index += 1) {
    const a = vertices[index];
    const b = vertices[(index + 1) % vertices.length];
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-12) continue;
    points.push({ x: a.x, y: a.y, z: a.z }, { x: b.x, y: b.y, z: b.z });
  }
  return { kind: 1, points };
}

function polygonIsConvex(points: readonly Point3[]): boolean {
  if (points.length < 4) return true;
  let sign = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const c = points[(index + 2) % points.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) continue;
    const current = cross > 0 ? 1 : -1;
    if (sign === 0) sign = current;
    else if (sign !== current) return false;
  }
  return true;
}

/**
 * Build the swept mesh faces shared by curve-mesh and handrail 3D geometry.
 *
 * The base path is flattened in XY, offset by each shape slice x offset, and
 * raised by the slice y offset; open base paths get triangulated end caps.
 */
export function buildSweepMeshPrimitives(
  baseVertices: ReadonlyArray<Point3 & { sweepAngle: number }>,
  baseClosed: boolean,
  shape: SweepShape,
  shapeBase: Point2,
  reasons: Map<string, number>,
  prefix: string,
): Primitive[] {
  if (baseVertices.length < 2 || shape.vertices.length < 2) return [];
  const baseSamples = sampleSweepPolyline(baseVertices, baseClosed);
  if (baseSamples.length < 2) return [];
  let slices = shapeSlices(shape, shapeBase);
  if (slices.length < 2) return [];
  const base2d: Point2[] = baseSamples.map(point => ({ x: point.x, y: point.y }));
  const columns: Point3[][] = [];
  for (const slice of slices) {
    const offsetPoints = offsetPolyline2d(base2d, baseClosed, slice.x);
    const column: Point3[] = [];
    for (let row = 0; row < baseSamples.length; row += 1) {
      column.push({
        x: offsetPoints[row].x,
        y: offsetPoints[row].y,
        z: baseSamples[row].z + slice.y,
      });
    }
    columns.push(column);
  }
  const primitives: Primitive[] = [];
  const rows = baseSamples.length;
  const rowSegments = baseClosed ? rows : rows - 1;
  for (let row = 0; row < rowSegments; row += 1) {
    const nextRow = (row + 1) % rows;
    for (let column = 0; column + 1 < columns.length; column += 1) {
      primitives.push(facePrimitive([
        columns[column][row],
        columns[column + 1][row],
        columns[column + 1][nextRow],
        columns[column][nextRow],
      ]));
    }
  }
  if (!baseClosed && shape.closed) {
    const uniqueSlices = columns.length - 1;
    if (uniqueSlices >= 3) {
      const cap = (row: number): Primitive[] => {
        const polygon = columns.slice(0, uniqueSlices).map(column => column[row]);
        if (!polygonIsConvex(polygon)) bump(reasons, `${prefix}_cap_triangulation_pending`);
        const faces: Primitive[] = [];
        for (let index = 1; index + 1 < polygon.length; index += 1) {
          faces.push(facePrimitive([polygon[0], polygon[index], polygon[index + 1]]));
        }
        return faces;
      };
      primitives.push(...cap(0));
      primitives.push(...cap(rows - 1));
    }
  }
  return primitives;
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
    // Version 2 stores a small key byte before the plain body.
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

function shapeFromOutline(outline: Poly2D): SweepShape {
  return {
    closed: outline.closed,
    vertices: outline.vertices.map(vertex => ({
      x: vertex.x, y: vertex.y, sweepAngle: vertex.bulge,
    })),
  };
}

/** Plan geometry: two offset base polylines plus end caps or vertex dividers. */
function curveMeshPlainPlanPrimitives(
  data: CurveMeshPlainData,
  reasons: Map<string, number>,
): Primitive[] {
  const baseVertices = data.vertices.map(vertex => ({
    x: vertex.x, y: vertex.y, z: vertex.z, sweepAngle: vertex.bulge,
  }));
  let basePoints: Point2[];
  const hasArc = baseVertices.some(vertex => vertex.sweepAngle !== 0);
  if (hasArc) {
    bump(reasons, 'vendor.tch.curvemesh_arc_offset_pending');
    basePoints = sampleSweepPolyline(baseVertices, data.closed)
      .map(point => ({ x: point.x, y: point.y }));
  } else {
    basePoints = baseVertices.map(vertex => ({ x: vertex.x, y: vertex.y }));
  }
  if (basePoints.length < 2) return [];
  const outline = data.outline;
  if (!outline || outline.vertices.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (const vertex of outline.vertices) {
    minX = Math.min(minX, vertex.x);
    maxX = Math.max(maxX, vertex.x);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return [];
  const firstOffset = minX - data.point.x;
  const secondOffset = maxX - data.point.x;
  const first = offsetPolyline2d(basePoints, data.closed, firstOffset);
  const second = offsetPolyline2d(basePoints, data.closed, secondOffset);
  const toPolyline = (points: Point2[]): Primitive => {
    const out: Point3[] = points.map(point => ({ x: point.x, y: point.y, z: 0 }));
    if (data.closed && out.length > 0) out.push({ ...out[0] });
    return { kind: 0, points: out };
  };
  const primitives: Primitive[] = [toPolyline(first), toPolyline(second)];
  const divide = ((data.flags >> 3) & 1) !== 0;
  if (divide) {
    if (first.length === second.length) {
      for (let index = 0; index < first.length; index += 1) {
        primitives.push({
          kind: 1,
          points: [
            { x: first[index].x, y: first[index].y, z: 0 },
            { x: second[index].x, y: second[index].y, z: 0 },
          ],
        });
      }
    }
  } else if (!data.closed) {
    primitives.push({
      kind: 1,
      points: [
        { x: first[first.length - 1].x, y: first[first.length - 1].y, z: 0 },
        { x: second[second.length - 1].x, y: second[second.length - 1].y, z: 0 },
      ],
    });
    primitives.push({
      kind: 1,
      points: [
        { x: second[0].x, y: second[0].y, z: 0 },
        { x: first[0].x, y: first[0].y, z: 0 },
      ],
    });
  }
  return primitives;
}

/** 3D swept mesh faces (one edge-pair primitive per face). */
export function curveMeshPlain3dPrimitives(
  data: CurveMeshPlainData,
  reasons: Map<string, number>,
): Primitive[] {
  if (((data.flags >> 2) & 1) !== 0) return [];
  if (!data.outline) return [];
  const baseVertices = data.vertices.map(vertex => ({
    x: vertex.x, y: vertex.y, z: vertex.z, sweepAngle: vertex.bulge,
  }));
  return buildSweepMeshPrimitives(
    baseVertices,
    data.closed,
    shapeFromOutline(data.outline),
    data.point,
    reasons,
    'vendor.tch.curvemesh',
  );
}

export function curveMeshPlainPrimitives(
  data: CurveMeshPlainData,
  reasons: Map<string, number>,
): Primitive[] {
  // Bit 1 cleared selects the plan drawing; bit 2 cleared selects 3D.
  if (((data.flags >> 1) & 1) !== 0) return [];
  const hasNormalZ = data.normal.z > 0 &&
    Math.abs(data.normal.x) <= 1e-9 && Math.abs(data.normal.y) <= 1e-9;
  if (!hasNormalZ) return curveMeshPlain3dPrimitives(data, reasons);
  return curveMeshPlainPlanPrimitives(data, reasons);
}
