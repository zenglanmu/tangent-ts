// `TCH_DOUBLEMULSTAIR` decoder and plan/spatial geometry.
//
// The base-14 record carries the poly-path header, the stair base point and
// the double-multi-stair parameters. Plan display draws the three slab
// rectangles, two handrail outlines and the short stair flight sides; the
// spatial view replaces plan geometry with the extruded slabs and sloped
// handrail tubes.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface DoubleMulStairData {
  polyVersion: number;
  polyDataVersion: number;
  version: number;
  dataVersion: number;
  point: Point3;
  doubles1: number[];
  bytes1: number[];
  doubles2: number[];
  bytes2: number[];
  doubles3: number[];
  int16: number;
  doubles4: number[];
  uint32: number;
  doubles5: number[];
  trailingByte: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;
const HALF_PI = Math.PI / 2;

function finite(value: number): boolean {
  return Number.isFinite(value);
}

export function parseDoubleMulStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): DoubleMulStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.doublemulstair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.doublemulstair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.doublemulstair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.doublemulstair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.doublemulstair_unsupported_version');
      return null;
    }
    const basePoint = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 8; index += 1) doubles1.push(stream.nextDouble());
    const bytes1 = [stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const doubles2 = [stream.nextDouble(), stream.nextDouble()];
    const bytes2 = [stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const doubles3: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles3.push(stream.nextDouble());
    const int16 = stream.nextInt();
    const doubles4: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles4.push(stream.nextDouble());
    const uint32 = stream.nextInt();
    const doubles5: number[] = [];
    for (let index = 0; index < 3; index += 1) doubles5.push(stream.nextDouble());
    const trailingByte = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.doublemulstair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, ...doubles3, ...doubles4, ...doubles5]
      .every(finite) ||
        ![basePoint.x, basePoint.y, basePoint.z].every(value =>
          finite(value) && Math.abs(value) <= MAX_POINT) ||
        ![...bytes1, ...bytes2, int16, uint32, trailingByte].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.doublemulstair_geometry_invalid');
      return null;
    }
    return {
      polyVersion, polyDataVersion, version, dataVersion, point: basePoint,
      doubles1, bytes1, doubles2, bytes2, doubles3, int16, doubles4,
      uint32, doubles5, trailingByte,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.doublemulstair_layout');
    return null;
  }
}

type Seg = [Point3, Point3];
interface Pt2 { x: number; y: number; }
function pt2(x: number, y: number): Pt2 { return { x, y }; }
function point(x: number, y: number, z = 0): Point3 { return { x, y, z }; }

interface DoubleMulLayout {
  rotation: number;
  stepHeight: number;
  stepWidth: number;
  stairWidth: number;
  slabSize: number;
  slabWidthM: number;
  railHeight: number;
  railWidth: number;
  railDistSide: number;
  slabThick: number;
  leftSlab: { x0: number; x1: number };
  middleSlab: { x0: number; x1: number };
  rightSlab: { x0: number; x1: number };
  totalWidth: number;
  child2Left: number;
  child2Right: number;
}

function layoutOf(data: DoubleMulStairData): DoubleMulLayout {
  const d1 = data.doubles1;
  const stepWidth = d1[2];
  const stairWidth = d1[3];
  const slabSize = d1[6];
  const slabWidthM = data.doubles4[2];
  const middleX0 = stairWidth - stepWidth;
  const middleX1 = middleX0 + slabWidthM;
  const rightX0 = middleX1 - stepWidth;
  const totalWidth = rightX0 + stairWidth;
  const child2Left = (totalWidth - stairWidth) / 2;
  return {
    rotation: d1[0], stepHeight: d1[1], stepWidth, stairWidth, slabSize, slabWidthM,
    railHeight: data.doubles2[1], railWidth: data.doubles3[0],
    railDistSide: data.doubles3[3], slabThick: data.doubles5[2],
    leftSlab: { x0: 0, x1: stairWidth },
    middleSlab: { x0: middleX0, x1: middleX1 },
    rightSlab: { x0: rightX0, x1: rightX0 + stairWidth },
    totalWidth, child2Left, child2Right: child2Left + stairWidth,
  };
}

function rotatePoint(layout: DoubleMulLayout, data: DoubleMulStairData, q: Pt2, z: number): Point3 {
  const c = Math.cos(layout.rotation); const s = Math.sin(layout.rotation);
  return point(data.point.x + q.x * c - q.y * s, data.point.y + q.x * s + q.y * c, data.point.z + z);
}

function toWorldSegs(layout: DoubleMulLayout, data: DoubleMulStairData, local: Array<[Pt2, Pt2]>): Seg[] {
  return local.map(([a, b]) => [rotatePoint(layout, data, a, 0), rotatePoint(layout, data, b, 0)]);
}

function dirPoint(angle: number, distance: number): Pt2 {
  return pt2(Math.cos(angle) * distance, Math.sin(angle) * distance);
}

function addPt(p: Pt2, q: Pt2): Pt2 { return pt2(p.x + q.x, p.y + q.y); }

function strokeOpen(path: readonly Pt2[], half: number): Array<[Pt2, Pt2]> {
  // Returns the two offset chains and caps as segments.
  const n = path.length;
  const normals: Pt2[] = [];
  for (let index = 0; index + 1 < n; index += 1) {
    const dx = path[index + 1].x - path[index].x;
    const dy = path[index + 1].y - path[index].y;
    const length = Math.hypot(dx, dy) || 1;
    normals.push(pt2(-dy / length, dx / length));
  }
  const chain = (sign: number): Pt2[] => {
    const out: Pt2[] = [];
    for (let index = 0; index < n; index += 1) {
      if (index === 0) {
        const normal = normals[0];
        out.push(pt2(path[0].x + normal.x * half * sign, path[0].y + normal.y * half * sign));
      } else if (index === n - 1) {
        const normal = normals[n - 2];
        out.push(pt2(path[n - 1].x + normal.x * half * sign, path[n - 1].y + normal.y * half * sign));
      } else {
        const n0 = normals[index - 1]; const n1 = normals[index];
        const a = pt2(path[index].x + n0.x * half * sign, path[index].y + n0.y * half * sign);
        const b = pt2(path[index].x + n1.x * half * sign, path[index].y + n1.y * half * sign);
        // Intersect the two offset lines through a and b.
        const da = pt2(path[index + 1].x - path[index - 1].x, path[index + 1].y - path[index - 1].y);
        void da;
        // The offset lines are parallel to the adjacent path segments.
        const p0 = path[index - 1]; const p1 = path[index]; const p2 = path[index + 1];
        const d0 = pt2(p1.x - p0.x, p1.y - p0.y);
        const d1 = pt2(p2.x - p1.x, p2.y - p1.y);
        const det = d0.x * d1.y - d0.y * d1.x;
        if (Math.abs(det) < 1e-12) {
          out.push(a);
        } else {
          const t = ((b.x - a.x) * d1.y - (b.y - a.y) * d1.x) / det;
          out.push(pt2(a.x + d0.x * t, a.y + d0.y * t));
        }
      }
    }
    return out;
  };
  const left = chain(1);
  const right = chain(-1);
  const segs: Array<[Pt2, Pt2]> = [];
  for (let index = 0; index + 1 < left.length; index += 1) segs.push([left[index], left[index + 1]]);
  for (let index = 0; index + 1 < right.length; index += 1) segs.push([right[index], right[index + 1]]);
  segs.push([left[0], right[0]], [left[left.length - 1], right[right.length - 1]]);
  return segs;
}

interface DoubleMulPaths {
  rail1: Pt2[];
  rail2: Pt2[];
}

function railPaths(layout: DoubleMulLayout): DoubleMulPaths {
  const half = layout.railWidth / 2;
  const yTop = layout.railDistSide;
  const yBottom = -layout.slabSize + half;
  const yEnd = -layout.slabSize + layout.railDistSide;
  const x1 = layout.child2Left + half;
  const x2 = layout.child2Right - half;
  const rail1: Pt2[] = [
    pt2(x1, yTop), pt2(x1, yBottom),
    pt2(layout.leftSlab.x1 - half, yBottom), pt2(layout.leftSlab.x1 - half, yEnd),
  ];
  const rail2: Pt2[] = [
    pt2(x2, yTop), pt2(x2, yBottom),
    pt2(layout.rightSlab.x0 + half, yBottom), pt2(layout.rightSlab.x0 + half, yEnd),
  ];
  return { rail1, rail2 };
}

function childSideSegments(layout: DoubleMulLayout): Array<[Pt2, Pt2]> {
  const w = layout.stairWidth;
  const len = layout.stepWidth;
  const flights: Array<{ loc: Pt2; rot: number }> = [
    { loc: pt2(layout.leftSlab.x1, -(layout.slabSize - layout.stepWidth)), rot: layout.rotation + Math.PI },
    { loc: pt2(layout.child2Left, 0), rot: layout.rotation },
    { loc: pt2(layout.rightSlab.x1, -(layout.slabSize - layout.stepWidth)), rot: layout.rotation + Math.PI },
    { loc: pt2(layout.leftSlab.x1, -layout.slabSize), rot: layout.rotation + HALF_PI },
    { loc: pt2(layout.rightSlab.x0, 0), rot: layout.rotation - HALF_PI },
  ];
  const segs: Array<[Pt2, Pt2]> = [];
  for (const flight of flights) {
    const dir = dirPoint(flight.rot + HALF_PI, len);
    const widthDir = dirPoint(flight.rot, w);
    const a0 = flight.loc;
    const a1 = addPt(flight.loc, dir);
    const b0 = addPt(flight.loc, widthDir);
    const b1 = addPt(b0, dir);
    segs.push([a0, a1], [b0, b1]);
  }
  return segs;
}

function rectSegments(x0: number, x1: number, y0: number, y1: number): Array<[Pt2, Pt2]> {
  return [
    [pt2(x0, y0), pt2(x1, y0)],
    [pt2(x1, y0), pt2(x1, y1)],
    [pt2(x1, y1), pt2(x0, y1)],
    [pt2(x0, y1), pt2(x0, y0)],
  ];
}

function slabRects(layout: DoubleMulLayout): Array<{ x0: number; x1: number }> {
  return [layout.leftSlab, layout.middleSlab, layout.rightSlab];
}

function buildDoubleMulPlan(data: DoubleMulStairData, supported: { ok: boolean }): Seg[] {
  const layout = layoutOf(data);
  const local: Array<[Pt2, Pt2]> = [];
  local.push(...childSideSegments(layout));
  for (const rect of slabRects(layout)) {
    local.push(...rectSegments(rect.x0, rect.x1, -layout.slabSize, 0));
  }
  const paths = railPaths(layout);
  local.push(...strokeOpen(paths.rail1, layout.railWidth / 2));
  local.push(...strokeOpen(paths.rail2, layout.railWidth / 2));
  if (data.bytes2[1] !== 0 || data.bytes2[0] !== 1 || data.uint32 !== 512) supported.ok = false;
  return toWorldSegs(layout, data, local);
}

function buildDoubleMulSpatial(data: DoubleMulStairData): Seg[] {
  const layout = layoutOf(data);
  const segs: Seg[] = [];
  const thick = layout.slabThick;
  // Slab prisms (rectangular outlines with one face diagonal).
  slabRects(layout).forEach((rect, index) => {
    const yTop = 0; const yBottom = -layout.slabSize;
    const corner = (x: number, y: number, z: number): Point3 => rotatePoint(layout, data, pt2(x, y), z);
    const top = [corner(rect.x0, yTop, 0), corner(rect.x1, yTop, 0), corner(rect.x1, yBottom, 0), corner(rect.x0, yBottom, 0)];
    const bottom = top.map(p => point(p.x, p.y, p.z - thick));
    for (let i = 0; i < 4; i += 1) {
      segs.push([top[i], top[(i + 1) % 4]], [bottom[i], bottom[(i + 1) % 4]]);
      segs.push([top[i], bottom[i]]);
    }
    if (index === 2) {
      segs.push([top[3], top[1]], [bottom[3], bottom[1]]);
    } else {
      segs.push([top[0], top[2]], [bottom[0], bottom[2]]);
    }
  });
  // Handrail tubes: mitered rectangular section swept along the rail path.
  const paths = railPaths(layout);
  const slope = layout.stepHeight / layout.stepWidth;
  const results: Array<[number, number, number, number]> = [];
  void results;
  for (const path of [paths.rail1, paths.rail2]) {
    const planLen0 = Math.hypot(path[1].x - path[0].x, path[1].y - path[0].y);
    const planLen2 = Math.hypot(path[3].x - path[2].x, path[3].y - path[2].y);
    const top0 = layout.railHeight;
    const top1 = top0 - slope * planLen0;
    const top2 = top1 + slope * layout.stairWidth;
    const top3 = top2 + slope * planLen2;
    const zTops = [top0, top1, top2, top3];
    const half = layout.railWidth / 2;
    const height = layout.railWidth * 2;
    const normals: Pt2[] = [];
    for (let index = 0; index + 1 < path.length; index += 1) {
      const dx = path[index + 1].x - path[index].x;
      const dy = path[index + 1].y - path[index].y;
      const len = Math.hypot(dx, dy) || 1;
      normals.push(pt2(-dy / len, dx / len));
    }
    const chain = (sign: number): Pt2[] => {
      const out: Pt2[] = [];
      for (let index = 0; index < path.length; index += 1) {
        if (index === 0) {
          const n = normals[0];
          out.push(pt2(path[0].x + n.x * half * sign, path[0].y + n.y * half * sign));
        } else if (index === path.length - 1) {
          const n = normals[normals.length - 1];
          out.push(pt2(path[index].x + n.x * half * sign, path[index].y + n.y * half * sign));
        } else {
          const n0 = normals[index - 1]; const n1 = normals[index];
          const a = pt2(path[index].x + n0.x * half * sign, path[index].y + n0.y * half * sign);
          const b = pt2(path[index].x + n1.x * half * sign, path[index].y + n1.y * half * sign);
          const p0 = path[index - 1]; const p1 = path[index]; const p2 = path[index + 1];
          const d0 = pt2(p1.x - p0.x, p1.y - p0.y);
          const d1 = pt2(p2.x - p1.x, p2.y - p1.y);
          const det = d0.x * d1.y - d0.y * d1.x;
          if (Math.abs(det) < 1e-12) out.push(a);
          else {
            const t = ((b.x - a.x) * d1.y - (b.y - a.y) * d1.x) / det;
            out.push(pt2(a.x + d0.x * t, a.y + d0.y * t));
          }
        }
      }
      return out;
    };
    const left = chain(1);
    const right = chain(-1);
    const world = (q: Pt2, z: number): Point3 => rotatePoint(layout, data, q, z);
    const topL = zTops.map((z, i) => world(left[i], z));
    const botL = zTops.map((z, i) => world(left[i], z - height));
    const topR = zTops.map((z, i) => world(right[i], z));
    const botR = zTops.map((z, i) => world(right[i], z - height));
    for (let i = 0; i < path.length; i += 1) {
      segs.push([topL[i], topR[i]], [botL[i], botR[i]], [topL[i], botL[i]], [topR[i], botR[i]]);
    }
    for (let i = 0; i + 1 < path.length; i += 1) {
      segs.push([topL[i], topL[i + 1]], [botL[i], botL[i + 1]]);
      segs.push([topR[i], topR[i + 1]], [botR[i], botR[i + 1]]);
    }
    // End cap diagonals (same orientation at both ends).
    segs.push([botR[0], topL[0]]);
    segs.push([botR[path.length - 1], topL[path.length - 1]]);
  }
  return segs;
}

export function doubleMulStairPlanSegments(data: DoubleMulStairData): Seg[] {
  const supported = { ok: true };
  return buildDoubleMulPlan(data, supported);
}

export function doubleMulStairSpatialSegments(data: DoubleMulStairData): Seg[] {
  return buildDoubleMulSpatial(data);
}

export function doubleMulStairPrimitives(
  data: DoubleMulStairData,
  reasons: Map<string, number>,
): Primitive[] {
  const supported = { ok: true };
  const segments = buildDoubleMulPlan(data, supported);
  if (!supported.ok) bump(reasons, 'vendor.tch.doublemulstair_approx');
  return segments.length > 0 ? [{ kind: 1, points: segments.flat() }] : [];
}
