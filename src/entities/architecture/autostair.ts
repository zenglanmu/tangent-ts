// `TCH_AUTOSTAIR` decoder and plan/spatial geometry.
//
// The base-14 record carries the poly-path header, the stair base point and
// the stair parameters. Plan display builds the two flight stair lines, the
// slab outlines, the side rail runs and the section break symbol; the spatial
// view of the default record is empty.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface AutoStairData {
  polyVersion: number;
  polyDataVersion: number;
  version: number;
  dataVersion: number;
  point: Point3;
  doubles1: number[];
  byte1: number;
  doubles2: number[];
  tailByte: number;
  tailLong: number;
  tailDouble: number;
  tailByte2: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;
const HALF_PI = Math.PI / 2;
const DEG = Math.PI / 180;

function point(x: number, y: number, z = 0): Point3 {
  return { x, y, z };
}

function polar(p: Point3, angle: number, distance: number): Point3 {
  return point(p.x + Math.cos(angle) * distance, p.y + Math.sin(angle) * distance, p.z);
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

export function parseAutoStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): AutoStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.autostair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const basePoint = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 7; index += 1) doubles1.push(stream.nextDouble());
    const byte1 = stream.nextInt();
    const doubles2: number[] = [];
    for (let index = 0; index < 9; index += 1) doubles2.push(stream.nextDouble());
    const tailByte = stream.nextInt();
    const tailLong = stream.nextInt();
    const tailDouble = stream.nextDouble();
    const tailByte2 = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.autostair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, tailDouble].every(finite) ||
        ![basePoint.x, basePoint.y, basePoint.z].every(value =>
          finite(value) && Math.abs(value) <= MAX_POINT) ||
        ![byte1, tailByte, tailLong, tailByte2].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.autostair_geometry_invalid');
      return null;
    }
    return {
      polyVersion, polyDataVersion, version, dataVersion, point: basePoint,
      doubles1, byte1, doubles2, tailByte, tailLong, tailDouble, tailByte2,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.autostair_layout');
    return null;
  }
}

type Seg = [Point3, Point3];

interface StairParams {
  rotation: number;
  stepHeight: number;
  stepWidth: number;
  stairWidth: number;
  slabSize: number;
  spaceWidth: number;
  railHeight: number;
  railWidth: number;
  lSect: number;
  rSect: number;
  stepDist: number;
  floorHeight: number;
  slopeAngle: number;
  slopeLength: number;
  stairFlag: number;
  startSide: number;
  flags: number;
}

function stairParams(data: AutoStairData): StairParams {
  const d1 = data.doubles1;
  const d2 = data.doubles2;
  return {
    rotation: d1[0], stepHeight: d1[1], stepWidth: d1[2], stairWidth: d1[3],
    slabSize: d1[4], spaceWidth: d1[5], railHeight: d1[6],
    railWidth: d2[0], lSect: d2[1], rSect: d2[2], stepDist: d2[3],
    floorHeight: d2[5], slopeAngle: d2[6], slopeLength: d2[7],
    stairFlag: data.byte1, startSide: data.tailByte, flags: data.tailLong,
  };
}

function stairLength(params: StairParams): number {
  const ascent = (params.flags & 2) !== 0;
  if (ascent) return params.slopeLength;
  const ratio = Math.tan(params.slopeAngle * DEG);
  if (ratio > 1e-9) {
    return Math.floor((params.floorHeight / ratio) / params.stepWidth) * params.stepWidth;
  }
  return params.slopeLength;
}

interface Pt2 { x: number; y: number; }

function pt2(x: number, y: number): Pt2 { return { x, y }; }

function lineIntersect(a: Pt2, b: Pt2, c: Pt2, d: Pt2): Pt2 {
  const ax = b.x - a.x; const ay = b.y - a.y;
  const cx = d.x - c.x; const cy = d.y - c.y;
  const det = ax * cy - ay * cx;
  if (Math.abs(det) < 1e-12) return pt2(a.x, a.y);
  const ox = c.x - a.x; const oy = c.y - a.y;
  const t = (ox * cy - oy * cx) / det;
  return pt2(a.x + ax * t, a.y + ay * t);
}

function offsetLine(a: Pt2, b: Pt2, nx: number, ny: number, distance: number): [Pt2, Pt2] {
  return [pt2(a.x + nx * distance, a.y + ny * distance), pt2(b.x + nx * distance, b.y + ny * distance)];
}

interface HalfSection {
  A: Pt2[];
  B: Pt2[];
  polygon: Pt2[];
}

function buildHalfSection(u0: number, u1: number, p2: number, p3: number, length: number): HalfSection {
  const pa = pt2(u0, p2 * length);
  const pb = pt2(u1, p3 * length);
  const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
  const nx = -Math.sin(angle); const ny = Math.cos(angle);
  const mid = pt2((pa.x + pb.x) / 2, (pa.y + pb.y) / 2);
  const qb = pt2(
    mid.x + 135 * Math.cos(angle + 115 * DEG),
    mid.y + 135 * Math.sin(angle + 115 * DEG),
  );
  const qc = pt2(
    mid.x + 135 * Math.cos(angle - 75 * DEG),
    mid.y + 135 * Math.sin(angle - 75 * DEG),
  );
  const [lpA, lpB] = offsetLine(pa, pb, nx, ny, 50);
  const [lmA, lmB] = offsetLine(pa, pb, nx, ny, -50);
  const cutAngle = angle + 75 * DEG;
  const ddx = Math.cos(cutAngle); const ddy = Math.sin(cutAngle);
  const qbLine: [Pt2, Pt2] = [qb, pt2(qb.x + ddx, qb.y + ddy)];
  const qcLine: [Pt2, Pt2] = [qc, pt2(qc.x + ddx, qc.y + ddy)];
  const side0: [Pt2, Pt2] = [pt2(u0, 0), pt2(u0, length)];
  const side1: [Pt2, Pt2] = [pt2(u1, 0), pt2(u1, length)];
  const s0Lp = lineIntersect(side0[0], side0[1], lpA, lpB);
  const s1Lp = lineIntersect(side1[0], side1[1], lpA, lpB);
  const s0Lm = lineIntersect(side0[0], side0[1], lmA, lmB);
  const s1Lm = lineIntersect(side1[0], side1[1], lmA, lmB);
  const lpQb = lineIntersect(lpA, lpB, qbLine[0], qbLine[1]);
  const lpQc = lineIntersect(lpA, lpB, qcLine[0], qcLine[1]);
  const lmQb = lineIntersect(lmA, lmB, qbLine[0], qbLine[1]);
  const lmQc = lineIntersect(lmA, lmB, qcLine[0], qcLine[1]);
  const A = [s1Lp, lpQc, qc, lpQb, s0Lp];
  const B = [s0Lm, lmQb, qb, lmQc, s1Lm];
  return { A, B, polygon: [...A, ...B] };
}

function pointInPolygon(p: Pt2, polygon: readonly Pt2[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const a = polygon[index]; const b = polygon[previous];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) < 1e-7 &&
        p.x >= Math.min(a.x, b.x) - 1e-7 && p.x <= Math.max(a.x, b.x) + 1e-7 &&
        p.y >= Math.min(a.y, b.y) - 1e-7 && p.y <= Math.max(a.y, b.y) + 1e-7) return true;
    if ((a.y > p.y) !== (b.y > p.y)) {
      const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

function clipSegmentOutside(a: Pt2, b: Pt2, polygon: readonly Pt2[]): Array<[Pt2, Pt2]> {
  const params = [0, 1];
  const dx = b.x - a.x; const dy = b.y - a.y;
  for (let index = 0; index < polygon.length; index += 1) {
    const p = polygon[index]; const q = polygon[(index + 1) % polygon.length];
    const ex = q.x - p.x; const ey = q.y - p.y;
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-12) continue;
    const ox = p.x - a.x; const oy = p.y - a.y;
    const t = (ox * ey - oy * ex) / det;
    const u = (ox * dy - oy * dx) / det;
    if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) params.push(t);
  }
  params.sort((left, right) => left - right);
  const out: Array<[Pt2, Pt2]> = [];
  for (let index = 0; index + 1 < params.length; index += 1) {
    const t0 = params[index]; const t1 = params[index + 1];
    if (t1 - t0 <= 1e-9) continue;
    const tm = (t0 + t1) / 2;
    const mid = pt2(a.x + dx * tm, a.y + dy * tm);
    if (pointInPolygon(mid, polygon)) continue;
    out.push([pt2(a.x + dx * t0, a.y + dy * t0), pt2(a.x + dx * t1, a.y + dy * t1)]);
  }
  return out;
}

function clipWithPolygons(segments: readonly [Pt2, Pt2][], polygons: readonly Pt2[][]): Array<[Pt2, Pt2]> {
  let current: Array<[Pt2, Pt2]> = segments.map(([a, b]) => [a, b]);
  for (const polygon of polygons) {
    const next: Array<[Pt2, Pt2]> = [];
    for (const [a, b] of current) next.push(...clipSegmentOutside(a, b, polygon));
    current = next;
  }
  return current;
}

function clipLine(a: Point3, b: Point3): [Point3, Point3] | null {
  return a.x === b.x && a.y === b.y && a.z === b.z ? null : [a, b];
}

function buildAutoStairPlan(data: AutoStairData, supported: { ok: boolean }): Array<[Point3, Point3]> {
  const p = stairParams(data);
  const length = stairLength(p);
  const ascent = (p.flags & 2) !== 0;
  const steps = Math.floor(length / p.stepWidth) + (ascent ? 0 : 1);
  const subdivisions = ascent ? steps : steps - 1;
  const margin = 205.5 * 4 / 3;
  const slabWidth = p.stairWidth + 2 * margin;
  const totalWidth = 2 * slabWidth + p.spaceWidth;
  const rotation = p.rotation;
  const base = polar(point(data.point.x, data.point.y, data.point.z), rotation - HALF_PI, length + p.slabSize);
  const widthDir = point(Math.cos(rotation), Math.sin(rotation), 0);
  const alongDir = point(Math.cos(rotation + HALF_PI), Math.sin(rotation + HALF_PI), 0);
  const toWorld = (q: Pt2): Point3 => point(
    base.x + widthDir.x * q.x + alongDir.x * q.y,
    base.y + widthDir.y * q.x + alongDir.y * q.y,
    data.point.z,
  );
  const flightU = [margin, margin + slabWidth + p.spaceWidth];
  const localSegs: Array<[Pt2, Pt2]> = [];
  const breakSegs: Array<[Pt2, Pt2]> = [];

  const p3Left = p.lSect + ((p.rSect - p.lSect) * slabWidth) / totalWidth;
  const p2Right = p.lSect + ((p.spaceWidth + slabWidth) * (p.rSect - p.lSect)) / totalWidth;
  const left = buildHalfSection(0, slabWidth, p.lSect, p3Left, length);
  const right = buildHalfSection(slabWidth + p.spaceWidth, slabWidth + p.spaceWidth + slabWidth, p2Right, p.rSect, length);
  const addBreak = (section: HalfSection): void => {
    const { A, B } = section;
    breakSegs.push(
      [A[4], A[3]], [B[1], B[0]], [B[4], B[3]], [A[2], A[1]],
      [A[1], A[0]], [B[2], A[2]], [B[1], B[2]],
    );
  };
  addBreak(left);
  addBreak(right);
  breakSegs.push([left.A[0], right.A[4]], [left.B[4], right.B[0]]);

  // Flights, slabs and rails are all clipped by the section polygon pair.
  for (const u0 of flightU) {
    const side0 = u0; const side1 = u0 + p.stairWidth;
    localSegs.push([pt2(side0, 0), pt2(side0, length)]);
    localSegs.push([pt2(side1, 0), pt2(side1, length)]);
    for (let index = 0; index <= subdivisions; index += 1) {
      const v = index * p.stepWidth;
      localSegs.push([pt2(side0, v), pt2(side1, v)]);
    }
    // Extended step-distance lines across the flight.
    localSegs.push([pt2(side0, -p.stepDist), pt2(side1, -p.stepDist)]);
    localSegs.push([pt2(side0, length + p.stepDist), pt2(side1, length + p.stepDist)]);

    const rw = p.railWidth;
    const ext = p.railHeight / 2 + p.stepDist + 205.5;
    const longExt = ext - p.railHeight / 2;
    const trimExt = ext - ((205.5 - rw + p.railHeight) / 2);
    const innerU = -99;
    const outerU = innerU - rw;
    const outU = outerU - 86;
    const buildSide = (mirror: boolean): void => {
      const u = (value: number): number => mirror ? p.stairWidth - value : value;
      const push = (a: Pt2, b: Pt2): void => { localSegs.push([a, b]); };
      // Rail line rectangle.
      push(pt2(u0 + u(innerU), -ext), pt2(u0 + u(innerU), length + ext));
      push(pt2(u0 + u(outerU), -ext), pt2(u0 + u(outerU), length + ext));
      push(pt2(u0 + u(outerU), -ext), pt2(u0 + u(innerU), -ext));
      push(pt2(u0 + u(outerU), length + ext), pt2(u0 + u(innerU), length + ext));
      // In-slab return.
      const c1 = pt2(u0 + u(0), -trimExt);
      const c2 = pt2(u0 + u(0), length + trimExt);
      const b1 = pt2(u0 + u(innerU), -longExt);
      const b2 = pt2(u0 + u(innerU), length + longExt);
      push(c2, b2); push(c1, c2); push(b1, c1);
      // Out-slab return.
      const topOuter = pt2(u0 + u(outerU), -longExt);
      const bottom = pt2(u0 + u(outU), -longExt + 86);
      const top = pt2(u0 + u(outU), length + longExt - 86);
      const topInner = pt2(u0 + u(outerU), length + longExt);
      push(topOuter, bottom); push(bottom, top); push(top, topInner);
    };
    buildSide(false);
    buildSide(true);
  }

  // Slab outlines. The inner slab edges stop at the rail connection lines.
  const slabU = [0, slabWidth + p.spaceWidth];
  const vMin = -p.slabSize;
  const vMax = length + p.slabSize;
  const rw = p.railWidth;
  const longExt = p.railHeight / 2 + p.stepDist + 205.5 - p.railHeight / 2;
  const connLow = -longExt + 86;
  const connHigh = length + longExt - 86;
  for (let halfIndex = 0; halfIndex < slabU.length; halfIndex += 1) {
    const u0 = slabU[halfIndex];
    const u1 = u0 + slabWidth;
    localSegs.push([pt2(u0, vMin), pt2(u1, vMin)]);
    localSegs.push([pt2(u1, vMax), pt2(u0, vMax)]);
    if (halfIndex === 0) {
      localSegs.push([pt2(u0, vMin), pt2(u0, vMax)]);
      localSegs.push([pt2(u1, vMin), pt2(u1, connLow)]);
      localSegs.push([pt2(u1, connHigh), pt2(u1, vMax)]);
    } else {
      localSegs.push([pt2(u1, vMin), pt2(u1, vMax)]);
      localSegs.push([pt2(u0, vMin), pt2(u0, connLow)]);
      localSegs.push([pt2(u0, connHigh), pt2(u0, vMax)]);
    }
  }
  const innerRailLeft = flightU[0] + p.stairWidth + (99 + rw + 86);
  const innerRailRight = flightU[1] - (99 + rw + 86);
  localSegs.push([pt2(innerRailLeft, connLow), pt2(innerRailRight, connLow)]);
  localSegs.push([pt2(innerRailLeft, connHigh), pt2(innerRailRight, connHigh)]);

  const clipped = clipWithPolygons(localSegs, [
    left.polygon, right.polygon,
    [left.A[1], left.A[2], left.B[1]],
    [right.A[1], right.A[2], right.B[1]],
  ]);
  const all = [...clipped, ...breakSegs];
  const plan: Array<[Point3, Point3]> = [];
  for (const [a, b] of all) {
    const seg = clipLine(toWorld(a), toWorld(b));
    if (seg) plan.push(seg);
  }
  if ((p.flags & ~0) !== 0 || p.stairFlag !== 1 || p.startSide !== 0) supported.ok = false;
  return plan;
}

export function autoStairPlanSegments(data: AutoStairData): Array<[Point3, Point3]> {
  const supported = { ok: true };
  return buildAutoStairPlan(data, supported);
}

export function autoStairSpatialSegments(_data: AutoStairData): Array<[Point3, Point3]> {
  return [];
}

export function autoStairPrimitives(
  data: AutoStairData,
  reasons: Map<string, number>,
): Primitive[] {
  const supported = { ok: true };
  const segments = buildAutoStairPlan(data, supported);
  if (!supported.ok) bump(reasons, 'vendor.tch.autostair_approx');
  return segments.length > 0 ? [{ kind: 1, points: segments.flat() }] : [];
}
