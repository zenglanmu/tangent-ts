// `TCH_STEP`: stepped outline with per-edge stepped flags.
//
// Version 1 layout after the shared base header:
//   class version (byte) → flags (long) → elevation (double) → outline
//   (`ReadPoly2D`) → step count (short) → step width (double) → step
//   height (double).
//
// The outline vertex "bulge" value is the signed arc sweep in radians. A bit
// set in `flags` marks an edge that stays fixed; clear bits mark stepped
// edges. Each stepped edge is offset by the step width for the next riser.
// Plan geometry draws only the stepped edges at z=0; the 3D wireframe stacks
// the offset outlines downward by the step height and adds side faces.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D, Poly2DVertex } from '../../core/poly2d.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface StepData {
  version: number;
  type: number;
  elevation: number;
  boundary: Poly2D;
  /** [step width, step height] */
  parameters: [number, number];
  scale: number;
  /** Number of stacked riser levels. */
  stepCount?: number;
  /** Per-edge stepped flag bits. */
  flags?: number;
  /** Horizontal offset applied to stepped edges. */
  offset?: number;
  /** Vertical drop between riser levels. */
  height?: number;
}

export interface StepViewGeometry {
  segments: Array<[Point3, Point3]>;
  pending: string[];
}

const ARC_EPS = 1e-6;
const TWO_PI = Math.PI * 2;

export function parseStep(record: VendorRecord, reasons: Map<string, number>): StepData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.step_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.step_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.step_unsupported_version');
    return null;
  }
  const type = main.readBitLong();
  const elevation = main.readBitDouble();
  if (!Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.step_geometry_invalid');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.step');
  if (!boundary) return null;
  const stepCount = main.readBitShort();
  const offset = main.readBitDouble();
  const height = main.readBitDouble();
  if (!Number.isFinite(stepCount) || !Number.isFinite(offset) || !Number.isFinite(height)) {
    bump(reasons, 'vendor.tch.step_geometry_invalid');
    return null;
  }
  return {
    version, type, elevation, boundary, parameters: [offset, height], scale,
    stepCount, flags: type, offset, height,
  };
}

function hasStepAt(flags: number, index: number): boolean {
  return ((flags >>> (index & 31)) & 1) === 0;
}

interface StepArc {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  sweep: number;
}

/** Arc from `from` to `to`; `sweep` is the signed central angle in radians. */
function stepArc(from: Poly2DVertex, to: Poly2DVertex, sweep: number): StepArc | null {
  if (!Number.isFinite(sweep) || Math.abs(sweep) < 1e-12) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-12) return null;
  const sinHalf = Math.sin(sweep / 2);
  if (Math.abs(sinHalf) < 1e-12) return null;
  const radius = Math.abs(length / (2 * sinHalf));
  const tanHalf = Math.tan(sweep / 2);
  const tangent = Math.abs(tanHalf) < 1e-12 ? 0 : length / (2 * tanHalf);
  const nx = -dy / length;
  const ny = dx / length;
  const cx = (from.x + to.x) / 2 + nx * tangent;
  const cy = (from.y + to.y) / 2 + ny * tangent;
  const startAngle = Math.atan2(from.y - cy, from.x - cx);
  if (![cx, cy, radius, startAngle].every(Number.isFinite)) return null;
  return { cx, cy, radius, startAngle, sweep };
}

interface OffsetEdge {
  kind: 'line' | 'arc';
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  endAngle: number;
  sign: number;
}

function unitNormal(fromX: number, fromY: number, toX: number, toY: number): { x: number; y: number } | null {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const length = Math.hypot(dx, dy);
  if (length < 1e-12) return null;
  return { x: dy / length, y: -dx / length };
}

function buildOffsetEdges(
  boundary: Poly2D,
  flags: number,
  offset: number,
): OffsetEdge[] | null {
  const vertices = boundary.vertices;
  const count = vertices.length;
  if (count < 3) return null;
  const edges: OffsetEdge[] = [];
  for (let index = 0; index < count; index += 1) {
    const from = vertices[index];
    const to = vertices[(index + 1) % count];
    const distance = hasStepAt(flags, index) ? offset : 0;
    if (Math.abs(from.bulge) >= ARC_EPS) {
      const arc = stepArc(from, to, from.bulge);
      if (!arc) return null;
      const sign = Math.sign(from.bulge);
      const radius = arc.radius + sign * distance;
      if (!(radius > 1e-9)) return null;
      const endAngle = arc.startAngle + arc.sweep;
      edges.push({
        kind: 'arc', sx: 0, sy: 0, ex: 0, ey: 0,
        cx: arc.cx, cy: arc.cy, radius,
        startAngle: arc.startAngle, endAngle, sign,
      });
    } else {
      const normal = unitNormal(from.x, from.y, to.x, to.y);
      if (!normal) return null;
      edges.push({
        kind: 'line',
        sx: from.x + normal.x * distance,
        sy: from.y + normal.y * distance,
        ex: to.x + normal.x * distance,
        ey: to.y + normal.y * distance,
        cx: 0, cy: 0, radius: 0, startAngle: 0, endAngle: 0, sign: 0,
      });
    }
  }
  return edges;
}

function edgeStart(edge: OffsetEdge): { x: number; y: number } {
  if (edge.kind === 'line') return { x: edge.sx, y: edge.sy };
  return {
    x: edge.cx + edge.radius * Math.cos(edge.startAngle),
    y: edge.cy + edge.radius * Math.sin(edge.startAngle),
  };
}

function edgeEnd(edge: OffsetEdge): { x: number; y: number } {
  if (edge.kind === 'line') return { x: edge.ex, y: edge.ey };
  return {
    x: edge.cx + edge.radius * Math.cos(edge.endAngle),
    y: edge.cy + edge.radius * Math.sin(edge.endAngle),
  };
}

function lineLineIntersection(a: OffsetEdge, b: OffsetEdge): Array<{ x: number; y: number }> {
  const ax = a.ex - a.sx;
  const ay = a.ey - a.sy;
  const bx = b.ex - b.sx;
  const by = b.ey - b.sy;
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 1e-12) return [];
  const dx = b.sx - a.sx;
  const dy = b.sy - a.sy;
  const t = (dx * by - dy * bx) / det;
  const x = a.sx + ax * t;
  const y = a.sy + ay * t;
  return Number.isFinite(x) && Number.isFinite(y) ? [{ x, y }] : [];
}

function lineArcIntersection(line: OffsetEdge, arc: OffsetEdge): Array<{ x: number; y: number }> {
  const dx = line.ex - line.sx;
  const dy = line.ey - line.sy;
  const fx = line.sx - arc.cx;
  const fy = line.sy - arc.cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-18) return [];
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - arc.radius * arc.radius;
  const disc = b * b - 4 * a * c;
  if (disc < -1e-9) return [];
  const root = Math.sqrt(Math.max(0, disc));
  const points: Array<{ x: number; y: number }> = [];
  for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
    const x = line.sx + dx * t;
    const y = line.sy + dy * t;
    if (Number.isFinite(x) && Number.isFinite(y)) points.push({ x, y });
  }
  return points;
}

function arcArcIntersection(a: OffsetEdge, b: OffsetEdge): Array<{ x: number; y: number }> {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-12 || distance > a.radius + b.radius + 1e-9 ||
      distance < Math.abs(a.radius - b.radius) - 1e-9) return [];
  const along = (a.radius * a.radius - b.radius * b.radius + distance * distance) / (2 * distance);
  const heightSq = a.radius * a.radius - along * along;
  if (heightSq < -1e-9) return [];
  const height = Math.sqrt(Math.max(0, heightSq));
  const mx = a.cx + (dx * along) / distance;
  const my = a.cy + (dy * along) / distance;
  const ox = (-dy * height) / distance;
  const oy = (dx * height) / distance;
  return [
    { x: mx + ox, y: my + oy },
    { x: mx - ox, y: my - oy },
  ];
}

function intersections(a: OffsetEdge, b: OffsetEdge): Array<{ x: number; y: number }> {
  if (a.kind === 'line' && b.kind === 'line') return lineLineIntersection(a, b);
  if (a.kind === 'line' && b.kind === 'arc') return lineArcIntersection(a, b);
  if (a.kind === 'arc' && b.kind === 'line') return lineArcIntersection(b, a);
  return arcArcIntersection(a, b);
}

function alignedAngle(raw: number, reference: number): number {
  let value = raw;
  while (value - reference > Math.PI) value -= TWO_PI;
  while (reference - value > Math.PI) value += TWO_PI;
  return value;
}

function setEdgeStart(edge: OffsetEdge, point: { x: number; y: number }): void {
  if (edge.kind === 'line') {
    edge.sx = point.x;
    edge.sy = point.y;
    return;
  }
  edge.startAngle = alignedAngle(Math.atan2(point.y - edge.cy, point.x - edge.cx), edge.startAngle);
}

function setEdgeEnd(edge: OffsetEdge, point: { x: number; y: number }): void {
  if (edge.kind === 'line') {
    edge.ex = point.x;
    edge.ey = point.y;
    return;
  }
  edge.endAngle = alignedAngle(Math.atan2(point.y - edge.cy, point.x - edge.cx), edge.endAngle);
}

function signedSweep(edge: OffsetEdge): number {
  let sweep = edge.endAngle - edge.startAngle;
  if (edge.sign > 0) {
    while (sweep <= 0) sweep += TWO_PI;
    while (sweep > TWO_PI) sweep -= TWO_PI;
  } else {
    while (sweep >= 0) sweep -= TWO_PI;
    while (sweep < -TWO_PI) sweep += TWO_PI;
  }
  return sweep;
}

function offsetPolygon(
  boundary: Poly2D,
  flags: number,
  offset: number,
  elevation: number,
): Poly2D | null {
  const edges = buildOffsetEdges(boundary, flags, offset);
  if (!edges || edges.length < 3) return null;
  const originals = boundary.vertices;
  for (let index = 0; index < edges.length; index += 1) {
    const previous = edges[(index + edges.length - 1) % edges.length];
    const current = edges[index];
    const start = edgeStart(current);
    const end = edgeEnd(previous);
    if (Math.hypot(start.x - end.x, start.y - end.y) <= 1e-5) continue;
    const original = originals[index];
    const points = intersections(previous, current);
    if (points.length === 0) return null;
    let best = points[0];
    let bestDistance = Math.hypot(best.x - original.x, best.y - original.y);
    for (let candidate = 1; candidate < points.length; candidate += 1) {
      const distance = Math.hypot(points[candidate].x - original.x, points[candidate].y - original.y);
      if (distance < bestDistance) {
        best = points[candidate];
        bestDistance = distance;
      }
    }
    setEdgeEnd(previous, best);
    setEdgeStart(current, best);
  }
  const vertices: Poly2DVertex[] = [];
  for (const edge of edges) {
    const start = edgeStart(edge);
    if (!Number.isFinite(start.x) || !Number.isFinite(start.y)) return null;
    vertices.push({
      x: start.x,
      y: start.y,
      bulge: edge.kind === 'line' ? 0 : signedSweep(edge),
    });
  }
  void elevation;
  return { closed: boundary.closed, vertices };
}

function circleDivisions(radius: number, tolerance = 4): number {
  if (!(radius > 0) || !(tolerance > 0)) return 1;
  const dot = 1 - tolerance / radius;
  if (dot < 1e-6) return 1;
  if (dot >= 1) return 1;
  const angle = Math.acos(dot);
  if (!(angle > 0)) return 1;
  const estimate = Math.PI / angle;
  const rounded = estimate >= 0 ? estimate + 0.5 : estimate - 0.5;
  const count = Math.trunc(rounded);
  return count > 0 ? Math.min(count, 4096) : 1;
}

/** Flatten an outline into an open polyline at elevation `z`. */
function tessellateOutline(boundary: Poly2D, z: number): Point3[] {
  const vertices = boundary.vertices;
  const count = vertices.length;
  const closed = boundary.closed;
  const points: Point3[] = [];
  for (let index = 0; index < count; index += 1) {
    const from = vertices[index];
    const to = vertices[(index + 1) % count];
    const angle = from.bulge;
    if (Math.abs(angle) >= ARC_EPS) {
      if (!closed && index === count - 1) {
        points.push({ x: from.x, y: from.y, z });
        break;
      }
      const arc = stepArc(from, to, angle);
      if (!arc) {
        points.push({ x: from.x, y: from.y, z });
        if (index === count - 1 && closed) points.push({ x: vertices[0].x, y: vertices[0].y, z });
        continue;
      }
      const divisions = circleDivisions(arc.radius);
      const baseSegments = Math.max(1, Math.trunc((Math.abs(angle) / TWO_PI) * divisions));
      const total = baseSegments + (index === count - 1 && closed ? 1 : 0);
      const step = Math.abs(angle) / baseSegments;
      const direction = angle >= 0 ? 1 : -1;
      for (let part = 0; part < total; part += 1) {
        const theta = arc.startAngle + direction * part * step;
        points.push({
          x: arc.cx + arc.radius * Math.cos(theta),
          y: arc.cy + arc.radius * Math.sin(theta),
          z,
        });
      }
    } else {
      points.push({ x: from.x, y: from.y, z });
      if (index === count - 1 && closed) {
        points.push({ x: vertices[0].x, y: vertices[0].y, z });
      }
    }
  }
  return points;
}

function uniquePoints(points: Point3[]): Point3[] {
  if (points.length < 2) return points.slice();
  const first = points[0];
  const last = points[points.length - 1];
  if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-6 &&
      Math.abs(first.z - last.z) <= 1e-6) {
    return points.slice(0, -1);
  }
  return points.slice();
}

export function stepPrimitives(data: StepData, reasons: Map<string, number>): Primitive[] {
  const flags = data.flags ?? data.type;
  const stepCount = data.stepCount ?? 1;
  const offset = data.offset ?? data.parameters[0];
  if (data.boundary.vertices.length < 3 || stepCount <= 0) return [];
  const primitives: Primitive[] = [];
  let current = data.boundary;
  for (let level = 0; level < stepCount; level += 1) {
    const vertices = current.vertices;
    const count = vertices.length;
    const segments = current.closed ? count : count - 1;
    for (let index = 0; index < segments; index += 1) {
      if (!hasStepAt(flags, index)) continue;
      const from = vertices[index];
      const to = vertices[(index + 1) % count];
      if (Math.abs(from.bulge) >= ARC_EPS) {
        const arc = stepArc(from, to, from.bulge);
        if (!arc) {
          bump(reasons, 'vendor.tch.step_arc_invalid');
          continue;
        }
        primitives.push({
          kind: 2,
          cx: arc.cx, cy: arc.cy, cz: 0,
          radius: arc.radius,
          startAngle: arc.startAngle,
          sweep: from.bulge,
        });
      } else {
        primitives.push({
          kind: 0,
          points: [
            { x: from.x, y: from.y, z: 0 },
            { x: to.x, y: to.y, z: 0 },
          ],
        });
      }
    }
    if (level + 1 < stepCount) {
      const next = offsetPolygon(current, flags, offset, 0);
      if (!next) {
        bump(reasons, 'vendor.tch.step_offset_failed');
        break;
      }
      current = next;
    }
  }
  return primitives;
}

function pushSegment(segments: Array<[Point3, Point3]>, from: Point3, to: Point3): void {
  if (Math.hypot(from.x - to.x, from.y - to.y) <= 1e-12 && Math.abs(from.z - to.z) <= 1e-12) return;
  segments.push([from, to]);
}

function addSimpleCapDiagonals(
  points: Point3[],
  segments: Array<[Point3, Point3]>,
  pending: string[],
): void {
  const unique = uniquePoints(points);
  if (unique.length === 4) {
    pushSegment(segments, unique[0], unique[2]);
  } else if (unique.length > 4) {
    pending.push('vendor.tch.step_cap_triangulation_pending');
  }
}

export function stepViewGeometry(data: StepData): StepViewGeometry {
  const flags = data.flags ?? data.type;
  const stepCount = data.stepCount ?? 1;
  const offset = data.offset ?? data.parameters[0];
  const height = data.height ?? data.parameters[1];
  const segments: Array<[Point3, Point3]> = [];
  const pending: string[] = [];
  if (data.boundary.vertices.length < 3 || stepCount <= 0 ||
      !Number.isFinite(offset) || !Number.isFinite(height) || height === 0) {
    return { segments, pending };
  }
  const topCap = (offset > 0 && height > 0) ||
    (offset < 0 && height < 0) ||
    (offset > 0 && height < 0);
  const bottomCap = (offset > 0 && height > 0) ||
    (offset < 0 && (height < 0 || height > 0));
  let current = data.boundary;
  let elevation = data.elevation;
  for (let level = 0; level < stepCount; level += 1) {
    const open = tessellateOutline(current, elevation);
    for (let index = 0; index + 1 < open.length; index += 1) {
      const from = open[index];
      const to = open[index + 1];
      const fromLow = { x: from.x, y: from.y, z: elevation - height };
      const toLow = { x: to.x, y: to.y, z: elevation - height };
      pushSegment(segments, from, to);
      pushSegment(segments, fromLow, toLow);
    }
    for (const point of open) {
      pushSegment(segments, point, { x: point.x, y: point.y, z: elevation - height });
    }
    if (level === 0 && topCap) addSimpleCapDiagonals(open, segments, pending);
    const nextElevation = elevation - height;
    if (level + 1 < stepCount) {
      const next = offsetPolygon(current, flags, offset, nextElevation);
      if (!next) {
        pending.push('vendor.tch.step_offset_failed');
        elevation = nextElevation;
        break;
      }
      pending.push('vendor.tch.step_cap_triangulation_pending');
      current = next;
      elevation = nextElevation;
    } else {
      if (bottomCap) {
        const bottomOpen = tessellateOutline(current, nextElevation);
        addSimpleCapDiagonals(bottomOpen, segments, pending);
      }
      elevation = nextElevation;
    }
  }
  return { segments, pending };
}

export function stepViewSegments(data: StepData): Array<[Point3, Point3]> {
  return stepViewGeometry(data).segments;
}
