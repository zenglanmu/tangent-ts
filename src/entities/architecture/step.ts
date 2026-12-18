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

// ---------------------------------------------------------------------------
// Cap triangulation
// ---------------------------------------------------------------------------

const CAP_TOL = 1e-4;

function capDistance(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function capCross(a: Point3, b: Point3, c: Point3): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function capSame(a: Point3, b: Point3): boolean {
  return Math.abs(a.x - b.x) < CAP_TOL &&
    Math.abs(a.y - b.y) < CAP_TOL &&
    Math.abs(a.z - b.z) < CAP_TOL;
}

function capDiffers(a: Point3, b: Point3): boolean {
  return !capSame(a, b);
}

function capPointLineDistance(p: Point3, a: Point3, b: Point3): number {
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance < 1e-12) return capDistance(p, a);
  return Math.abs(capCross(a, b, p)) / distance;
}

/** 0 = degenerate/collinear, 1 = left turn (cross > 0), 2 = right turn. */
function capSide(a: Point3, b: Point3, c: Point3): number {
  const dab = capDistance(a, b);
  const dac = capDistance(a, c);
  const dbc = capDistance(b, c);
  if (dab <= CAP_TOL || dac <= CAP_TOL || dbc < CAP_TOL) return 0;
  const cross = capCross(a, b, c);
  const longest = Math.max(dab, dac, dbc);
  if (Math.abs(cross) <= CAP_TOL * longest) return 0;
  return cross > 0 ? 1 : 2;
}

function capSegmentIntersection(a: Point3, b: Point3, c: Point3, d: Point3): Point3 | null {
  const d1 = capCross(a, b, c);
  const d2 = capCross(a, b, d);
  const d3 = capCross(c, d, a);
  const d4 = capCross(c, d, b);
  const eps = 1e-9;
  const straddles = (x: number, y: number): boolean =>
    (x > eps && y < -eps) || (x < -eps && y > eps);
  if (!straddles(d1, d2) || !straddles(d3, d4)) return null;
  const t = d1 / (d1 - d2);
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function capCleanCycle(items: Point3[]): Point3[] {
  let out: Point3[] = [];
  for (const point of items) {
    if (out.length === 0 || !capSame(out[out.length - 1], point)) out.push(point);
  }
  if (out.length > 1 && capSame(out[0], out[out.length - 1])) out.pop();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    const res: Point3[] = [];
    const count = out.length;
    for (let index = 0; index < count; index += 1) {
      const previous = out[(index - 1 + count) % count];
      const current = out[index];
      const next = out[(index + 1) % count];
      if (capPointLineDistance(current, previous, next) <= CAP_TOL) {
        changed = true;
        continue;
      }
      res.push(current);
    }
    if (res.length >= 3) out = res;
    else changed = false;
  }
  return out;
}

function capArea(points: Point3[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area;
}

function capMostLeft(points: Point3[]): Point3[] {
  if (points.length === 0) return points.slice();
  let index = 0;
  for (let candidate = 1; candidate < points.length; candidate += 1) {
    if (points[candidate].x < points[index].x) index = candidate;
  }
  return [...points.slice(index), ...points.slice(0, index)];
}

function capReverseKeepHead(points: Point3[]): Point3[] {
  if (points.length <= 2) return points.slice();
  return [points[0], ...points.slice(1).reverse()];
}

function capInsideWedge(nodes: Point3[], index: number, target: Point3): boolean {
  const count = nodes.length;
  const current = nodes[index];
  const previous = nodes[(index - 1 + count) % count];
  const next = nodes[(index + 1) % count];
  const turn = capSide(previous, current, next);
  const first = capSide(previous, current, target);
  const second = capSide(current, next, target);
  if (turn === 1) {
    if (first !== 1) return false;
  } else if (first === 1) {
    return true;
  }
  return second === 1;
}

function capCrossOtherEdges(nodes: Point3[], first: number, second: number): boolean {
  const a = nodes[first];
  const b = nodes[second];
  for (let index = 0; index + 1 < nodes.length; index += 1) {
    const hit = capSegmentIntersection(a, b, nodes[index], nodes[index + 1]);
    if (hit && capDiffers(a, hit) && capDiffers(b, hit)) return true;
  }
  return false;
}

function capSuitableDivLine(nodes: Point3[], first: number, second: number): boolean {
  if (!capInsideWedge(nodes, first, nodes[second])) return false;
  if (!capInsideWedge(nodes, second, nodes[first])) return false;
  return !capCrossOtherEdges(nodes, first, second);
}

function capSegmentCrossesBoundary(main: Point3[], from: Point3, to: Point3): boolean {
  const count = main.length;
  for (let index = 0; index < count; index += 1) {
    const c = main[index];
    const d = main[(index + 1) % count];
    if (!capDiffers(c, from) || !capDiffers(c, to) ||
        !capDiffers(d, from) || !capDiffers(d, to)) continue;
    if (capSegmentIntersection(from, to, c, d)) return true;
  }
  return false;
}

function capFindDivideNode(main: Point3[], hole: Point3[]): number {
  const count = main.length;
  const holeHead = hole[0];
  for (let index = 0; index < count; index += 1) {
    const node = main[index];
    if (!(node.x < holeHead.x || Math.abs(node.x - holeHead.x) < 1e-8)) continue;
    const previous = main[(index - 1 + count) % count];
    const next = main[(index + 1) % count];
    const turn = capSide(previous, node, next);
    const holeSide = capSide(previous, node, holeHead);
    let mode: 'skip' | 'next' | 'check' = 'skip';
    if (turn === 2) {
      mode = holeSide === 2 ? 'next' : 'check';
    } else {
      mode = holeSide === 2 ? 'skip' : 'next';
    }
    if (mode === 'next') {
      const nextSide = capSide(node, next, holeHead);
      mode = nextSide === 2 ? 'skip' : 'check';
    }
    if (mode === 'check' && !capSegmentCrossesBoundary(main, node, holeHead)) return index;
  }
  return -1;
}

function capSpliceHole(main: Point3[], divideIndex: number, hole: Point3[]): Point3[] | null {
  const mainList = [...main, main[0]];
  const holeList = [...hole, hole[0]];
  const dividePoint = main[divideIndex];
  const merged: Point3[] = [];
  let inserted = false;
  for (const point of mainList) {
    merged.push(point);
    if (!inserted && point === dividePoint) {
      for (const holePoint of holeList) merged.push(holePoint);
      merged.push(point);
      inserted = true;
    }
  }
  if (!inserted) return null;
  const cleaned = capCleanCycle(merged);
  if (cleaned.length < 3) return null;
  return capMostLeft(cleaned);
}

function capCutDown(polygon: Point3[]): { triangles: Array<[Point3, Point3, Point3]>; ok: boolean } {
  const triangles: Array<[Point3, Point3, Point3]> = [];
  let failed = false;
  const cut = (items: Point3[]): void => {
    const nodes = [...items, items[0]];
    const count = nodes.length;
    if (count < 4) return;
    if (count === 4) {
      triangles.push([nodes[0], nodes[1], nodes[2]]);
      return;
    }
    let chosen: [number, number] | null = null;
    for (let current = 0; current < count && chosen === null; current += 1) {
      let candidate = current + 2;
      if (candidate >= count) continue;
      while (true) {
        if (candidate === 0) break;
        const previous = (current - 1 + count) % count;
        if (candidate !== current && candidate !== previous &&
            capSuitableDivLine(nodes, current, candidate)) {
          chosen = [current, candidate];
          break;
        }
        candidate = (candidate + 1) % count;
      }
    }
    if (chosen === null) {
      failed = true;
      return;
    }
    const [from, to] = chosen;
    const arc = (start: number, end: number): Point3[] => {
      const out: Point3[] = [];
      let index = start;
      while (true) {
        out.push(nodes[index]);
        if (index === end) break;
        index = (index + 1) % count;
      }
      return out;
    };
    const first = capCleanCycle(arc(from, to));
    const second = capCleanCycle(arc(to, from));
    if (first.length >= 3) cut(first);
    if (second.length >= 3) cut(second);
  };
  cut(polygon);
  return { triangles, ok: !failed && triangles.length > 0 };
}

function capTriangulate(
  outer: Point3[],
  holes: Point3[][],
): { triangles: Array<[Point3, Point3, Point3]>; ok: boolean } {
  let main = capCleanCycle(outer);
  if (main.length < 3) return { triangles: [], ok: false };
  main = capMostLeft(main);
  if (capArea(main) < 0) main = capReverseKeepHead(main);
  const preparedHoles: Point3[][] = [];
  for (const rawHole of holes) {
    let hole = capCleanCycle(rawHole);
    if (hole.length < 3) return { triangles: [], ok: false };
    hole = capMostLeft(hole);
    if (capArea(hole) > 0) hole = capReverseKeepHead(hole);
    preparedHoles.push(hole);
  }
  preparedHoles.sort((a, b) => capMostLeft(a)[0].x - capMostLeft(b)[0].x);
  for (const hole of preparedHoles) {
    const divide = capFindDivideNode(main, hole);
    if (divide < 0) return { triangles: [], ok: false };
    const merged = capSpliceHole(main, divide, hole);
    if (!merged) return { triangles: [], ok: false };
    main = merged;
  }
  return capCutDown(main);
}

function emitCapWireframe(
  outer: Point3[],
  holes: Point3[][],
  segments: Array<[Point3, Point3]>,
  pending: string[],
): void {
  const result = capTriangulate(outer, holes);
  if (!result.ok) {
    pending.push('vendor.tch.step_cap_triangulation_pending');
    return;
  }
  for (const triangle of result.triangles) {
    pushSegment(segments, triangle[0], triangle[1]);
    pushSegment(segments, triangle[1], triangle[2]);
    pushSegment(segments, triangle[2], triangle[0]);
  }
}

interface CapDifferenceEdge {
  start: Point3;
  end: Point3;
  intervals: Array<[number, number]>;
}

function capSubtractInterval(
  intervals: Array<[number, number]>,
  low: number,
  high: number,
): Array<[number, number]> {
  if (high <= low) return intervals;
  const result: Array<[number, number]> = [];
  for (const [from, to] of intervals) {
    if (high <= from || low >= to) {
      result.push([from, to]);
      continue;
    }
    if (low - from > 1e-9) result.push([from, low]);
    if (to - high > 1e-9) result.push([high, to]);
  }
  return result;
}

/** Boundary loops of `outer` minus `inner` when the rings only touch/overlap. */
function capDifferenceLoops(outer: Point3[], inner: Point3[]): Point3[][] {
  const outerEdges: CapDifferenceEdge[] = [];
  const innerEdges: CapDifferenceEdge[] = [];
  const build = (points: Point3[], target: CapDifferenceEdge[]): void => {
    for (let index = 0; index < points.length; index += 1) {
      target.push({
        start: points[index],
        end: points[(index + 1) % points.length],
        intervals: [[0, 1]],
      });
    }
  };
  build(outer, outerEdges);
  build(inner, innerEdges);
  for (const first of outerEdges) {
    const dx = first.end.x - first.start.x;
    const dy = first.end.y - first.start.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-12) continue;
    const ux = dx / length;
    const uy = dy / length;
    for (const second of innerEdges) {
      const ex = second.end.x - second.start.x;
      const ey = second.end.y - second.start.y;
      const innerLength = Math.hypot(ex, ey);
      if (innerLength < 1e-12) continue;
      const vx = ex / innerLength;
      const vy = ey / innerLength;
      if (Math.abs(ux * vy - uy * vx) > 1e-6) continue;
      if (capPointLineDistance(second.start, first.start, first.end) > CAP_TOL ||
          capPointLineDistance(second.end, first.start, first.end) > CAP_TOL) continue;
      const s0 = (second.start.x - first.start.x) * ux + (second.start.y - first.start.y) * uy;
      const s1 = (second.end.x - first.start.x) * ux + (second.end.y - first.start.y) * uy;
      const low = Math.max(0, Math.min(s0, s1));
      const high = Math.min(length, Math.max(s0, s1));
      if (high - low <= CAP_TOL) continue;
      first.intervals = capSubtractInterval(first.intervals, low / length, high / length);
      const pLow = { x: first.start.x + ux * low, y: first.start.y + uy * low, z: first.start.z };
      const pHigh = { x: first.start.x + ux * high, y: first.start.y + uy * high, z: first.start.z };
      const t0 = ((pLow.x - second.start.x) * vx + (pLow.y - second.start.y) * vy) / innerLength;
      const t1 = ((pHigh.x - second.start.x) * vx + (pHigh.y - second.start.y) * vy) / innerLength;
      second.intervals = capSubtractInterval(
        second.intervals,
        Math.max(0, Math.min(t0, t1)),
        Math.min(1, Math.max(t0, t1)),
      );
    }
  }
  interface CapGraphVertex {
    point: Point3;
    edges: number[];
  }
  const vertices: CapGraphVertex[] = [];
  const findOrAdd = (point: Point3): number => {
    for (let index = 0; index < vertices.length; index += 1) {
      if (capSame(vertices[index].point, point)) return index;
    }
    vertices.push({ point: { ...point }, edges: [] });
    return vertices.length - 1;
  };
  const edges: Array<[number, number]> = [];
  const addEdge = (from: Point3, to: Point3): void => {
    if (capDistance(from, to) <= CAP_TOL) return;
    const start = findOrAdd(from);
    const end = findOrAdd(to);
    if (start === end) return;
    for (const existing of vertices[start].edges) {
      const [a, b] = edges[existing];
      if ((a === start && b === end) || (a === end && b === start)) return;
    }
    const index = edges.length;
    edges.push([start, end]);
    vertices[start].edges.push(index);
    vertices[end].edges.push(index);
  };
  for (const group of [outerEdges, innerEdges]) {
    for (const edge of group) {
      const dx = edge.end.x - edge.start.x;
      const dy = edge.end.y - edge.start.y;
      const dz = edge.end.z - edge.start.z;
      for (const [from, to] of edge.intervals) {
        if (to - from <= 1e-9) continue;
        addEdge(
          {
            x: edge.start.x + dx * from,
            y: edge.start.y + dy * from,
            z: edge.start.z + dz * from,
          },
          {
            x: edge.start.x + dx * to,
            y: edge.start.y + dy * to,
            z: edge.start.z + dz * to,
          },
        );
      }
    }
  }
  const used = new Array<boolean>(edges.length).fill(false);
  const loops: Point3[][] = [];
  for (let seed = 0; seed < edges.length; seed += 1) {
    if (used[seed]) continue;
    const [startVertex, secondVertex] = edges[seed];
    used[seed] = true;
    const loop: Point3[] = [{ ...vertices[startVertex].point }];
    let current = secondVertex;
    loop.push({ ...vertices[current].point });
    let closed = current === startVertex;
    for (let guard = 0; guard < edges.length + 2 && !closed; guard += 1) {
      let nextEdge = -1;
      for (const candidate of vertices[current].edges) {
        if (!used[candidate]) {
          nextEdge = candidate;
          break;
        }
      }
      if (nextEdge < 0) break;
      used[nextEdge] = true;
      const [a, b] = edges[nextEdge];
      current = a === current ? b : a;
      if (current === startVertex) {
        closed = true;
        break;
      }
      loop.push({ ...vertices[current].point });
    }
    if (closed && loop.length >= 3) loops.push(loop);
  }
  return loops;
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
    if (level === 0 && topCap) {
      emitCapWireframe(uniquePoints(open), [], segments, pending);
    }
    const nextElevation = elevation - height;
    if (level + 1 < stepCount) {
      const next = offsetPolygon(current, flags, offset, nextElevation);
      if (!next) {
        pending.push('vendor.tch.step_offset_failed');
        elevation = nextElevation;
        break;
      }
      const currentRing = uniquePoints(tessellateOutline(current, nextElevation));
      const nextRing = uniquePoints(tessellateOutline(next, nextElevation));
      if (flags === 0) {
        if (offset > 0) emitCapWireframe(nextRing, [currentRing], segments, pending);
        else emitCapWireframe(currentRing, [nextRing], segments, pending);
      } else {
        const outerRing = offset > 0 ? nextRing : currentRing;
        const innerRing = offset > 0 ? currentRing : nextRing;
        const loops = capDifferenceLoops(outerRing, innerRing);
        if (loops.length === 1) {
          emitCapWireframe(loops[0], [], segments, pending);
        } else {
          pending.push('vendor.tch.step_cap_triangulation_pending');
        }
      }
      current = next;
      elevation = nextElevation;
    } else {
      if (bottomCap) {
        const bottomOpen = tessellateOutline(current, nextElevation);
        emitCapWireframe(uniquePoints(bottomOpen), [], segments, pending);
      }
      elevation = nextElevation;
    }
  }
  return { segments, pending };
}

export function stepViewSegments(data: StepData): Array<[Point3, Point3]> {
  return stepViewGeometry(data).segments;
}
