// `TCH_LINESTAIR` / `TCH_RECTSTAIR` base-6 decoders and display builders.
//
// Plain (non-cipher) class bodies ported from MiniCAD `TchShape.h`
// (`DecodeLineStair` / `BuildLineStair` / `FlightBreak`) and `TchStair.h`
// (`DecodeRectStair` / `BuildRectStair`). Real records are base-6 / AC1027 and
// must consume the main stream exactly; every other class-body version or
// layout is an explicit unsupported layout, never a guessed success.
//
// Real `TCH_RECTSTAIR` records carry stair version 5, which differs from the
// MiniCAD version-4 layout by one trailing `BitShort` that `BuildRectStair`
// does not use. All 54 fixture records end at exactly that scalar, so it is
// consumed and ignored rather than rejecting otherwise displayable geometry.
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { add, bump } from '../../core/diagnostics.ts';
import { local, text } from '../../core/geometry.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { offsetPolyline2d } from '../general/curve-mesh-plain.ts';
import type { HandRailData } from './handrail.ts';

const DEG = Math.PI / 180;
const MAX_POINT_ABS = 1e12;

function isTruncated(error: unknown): boolean {
  return error instanceof Error && error.message === 'vendor.truncated';
}

function finite(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS;
}

function point(x: number, y: number): Point3 {
  return { x, y, z: 0 };
}

function validPoint(p: Point3): boolean {
  return finite(p.x) && finite(p.y) && finite(p.z);
}

/** `TchGraphics.Lines` as one kind-1 primitive of disjoint endpoint pairs. */
function linePairs(segments: readonly (readonly [Point3, Point3])[]): Primitive | null {
  const points: Point3[] = [];
  for (const [from, to] of segments) {
    if (!validPoint(from) || !validPoint(to)) continue;
    points.push(from, to);
  }
  return points.length >= 2 ? { kind: 1, points } : null;
}

/** MiniCAD `g.Arrows`: the ABI has no filled triangle, so a closed outline. */
function triangleOutline(a: Point3, b: Point3, tip: Point3, reasons: Map<string, number>): Primitive {
  add(reasons, 'vendor.tch.arrow_outline_only', 1);
  return { kind: 0, points: [a, b, tip, a] };
}

// ---------------------------------------------------------------------------
// TCH_LINESTAIR
// ---------------------------------------------------------------------------

export interface LineStairData {
  steps: number;
  breakMode: number;
  breakStart: number;
  breakEnd: number;
  tread: number;
  width: number;
  x: number;
  y: number;
  rotation: number;
  /** Stored elevation of the stair start point. */
  z?: number;
  /** Height of one riser. */
  stepHeight?: number;
  /** Stored slope length (class version 2+). */
  slopeLength?: number;
  /** Low bits: on-ground/ascent/slant flags. */
  groundFlags?: number;
  /** Handrail/stringer height. */
  beamHeight?: number;
  /** Width of a side beam used to inset the flight sides. */
  sideBeamWidth?: number;
  /** Thickness of the stair slab below the treads. */
  stairThickness?: number;
}

/** `Detail::BreakKind`: only the low nibble selects a break shape. */
function breakKind(mode: number): number {
  switch (mode & 15) {
    case 2: return 1;
    case 3: return 2;
    case 4: return 3;
    default: return 0;
  }
}

interface FlightBreak {
  kind: number;
  c: Point3;
  ux: number;
  uy: number;
  halfLength: number;
  from: number;
  to: number;
  lines: Point3[][];
  visible: Array<[Point3, Point3]>;
  uMin: number;
  uMax: number;
  inside: (p: Point3) => boolean;
  progress: (p: Point3) => number;
}

/** Port of MiniCAD `Detail::FlightBreak` (constructor + `Clip`). */
function createFlightBreak(
  kind: number,
  a: Point3,
  b: Point3,
  inside: (p: Point3) => boolean,
  progress: (p: Point3) => number,
  from: number,
  to: number,
): FlightBreak {
  const c = point((a.x + b.x) / 2, (a.y + b.y) / 2);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = length > 1e-9 ? (b.x - a.x) / length : 1;
  const uy = length > 1e-9 ? (b.y - a.y) / length : 0;
  const breakState: FlightBreak = {
    kind,
    c,
    ux,
    uy,
    halfLength: length / 2,
    from: Math.min(from, to),
    to: Math.max(from, to),
    lines: [],
    visible: [],
    uMin: 0,
    uMax: 0,
    inside,
    progress,
  };

  const w = (u: number, n: number): Point3 => point(
    c.x + u * ux - n * uy,
    c.y + u * uy + n * ux,
  );
  const pb = { x: 135 * Math.cos(115 * DEG), y: 135 * Math.sin(115 * DEG) };
  const pc = { x: 135 * Math.cos(-75 * DEG), y: 135 * Math.sin(-75 * DEG) };
  const along = (p: { x: number; y: number }, n: number): Point3 => {
    const t = (n - p.y) / Math.sin(75 * DEG);
    return point(p.x + t * Math.cos(75 * DEG), n);
  };
  const h = length / 2 + 300;

  if (kind === 2) {
    const pa = along(pb, -50);
    const x2l = along(pb, 50);
    const pd = along(pc, 50);
    const x2r = along(pc, -50);
    breakState.lines = [
      [w(-h, 50), point(x2l.x, x2l.y)],
      [w(-h, -50), point(pa.x, pa.y), point(pb.x, pb.y), point(pc.x, pc.y), point(pd.x, pd.y), w(h, 50)],
      [point(x2r.x, x2r.y), w(h, -50)],
    ];
  } else if (kind === 1 || kind === 3) {
    const a0 = along(pb, 0);
    const d0 = along(pc, 0);
    breakState.lines = [[
      w(-h, 0), point(a0.x, a0.y), point(pb.x, pb.y),
      point(pc.x, pc.y), point(d0.x, d0.y), w(h, 0),
    ]];
  }

  clipFlightBreak(breakState);
  return breakState;
}

/** `FlightBreak::Clip`: keep only the portions inside the flight band. */
function clipFlightBreak(state: FlightBreak): void {
  const { c, ux, uy, inside } = state;
  const u = (p: Point3): number => (p.x - c.x) * ux + (p.y - c.y) * uy;
  const clip = (inPt: Point3, outPt: Point3, probe: (p: Point3) => boolean): Point3 => {
    let insidePoint = inPt;
    let outsidePoint = outPt;
    for (let index = 0; index < 50; index += 1) {
      const middle = point((insidePoint.x + outsidePoint.x) / 2, (insidePoint.y + outsidePoint.y) / 2);
      if (probe(middle)) insidePoint = middle;
      else outsidePoint = middle;
    }
    return insidePoint;
  };
  const h = state.halfLength;
  let first = true;
  for (const line of state.lines) {
    for (let index = 0; index + 1 < line.length; index += 1) {
      let a = line[index];
      let b = line[index + 1];
      if (Math.abs(u(a)) > h + 600 && Math.abs(u(b)) > h + 600) continue;
      const insideA = inside(a);
      const insideB = inside(b);
      if (!insideA && !insideB) continue;
      if (!insideA) a = clip(b, a, inside);
      if (!insideB) b = clip(a, b, inside);
      state.visible.push([a, b]);
      for (const value of [u(a), u(b)]) {
        state.uMin = first ? value : Math.min(state.uMin, value);
        state.uMax = first ? value : Math.max(state.uMax, value);
        first = false;
      }
    }
  }
}

/** `FlightBreak::Normal`. */
function breakNormal(state: FlightBreak, p: Point3): number {
  return -(p.x - state.c.x) * state.uy + (p.y - state.c.y) * state.ux;
}

/** `FlightBreak::Removed`: whether a segment midpoint is cut away. */
function breakRemoved(state: FlightBreak, p: Point3): boolean {
  const n = breakNormal(state, p);
  if (state.kind === 1) return n > 0 && state.progress(p) >= state.from - 1e-9;
  if (state.kind === 3) return n < 0 && state.progress(p) <= state.to + 1e-9;
  const value = (p.x - state.c.x) * state.ux + (p.y - state.c.y) * state.uy;
  if (value < state.uMin - 1e-6 || value > state.uMax + 1e-6) return false;
  return state.kind === 2 && Math.abs(n) < 50;
}

/** `FlightBreak::AddLine`: split at the break symbol and drop removed parts. */
function addBreakLine(state: FlightBreak, out: Array<[Point3, Point3]>, a: Point3, b: Point3): void {
  if (state.kind === 0) {
    out.push([a, b]);
    return;
  }
  const params = [0, 1];
  for (const [p0, p1] of state.visible) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const ex = p1.x - p0.x;
    const ey = p1.y - p0.y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < 1e-12) continue;
    const ox = p0.x - a.x;
    const oy = p0.y - a.y;
    const t = (ox * ey - oy * ex) / denominator;
    const u = (ox * dy - oy * dx) / denominator;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) params.push(t);
  }
  params.sort((left, right) => left - right);
  const at = (t: number): Point3 => point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  for (let index = 0; index + 1 < params.length; index += 1) {
    if (params[index + 1] - params[index] <= 1e-9) continue;
    const middle = (params[index] + params[index + 1]) / 2;
    if (!breakRemoved(state, at(middle))) {
      out.push([at(params[index]), at(params[index + 1])]);
    }
  }
}

export function parseLineStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): LineStairData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let data: LineStairData | null = null;
  try {
    readBase6(streams); // base header (scale is not used by BuildLineStair)

    // Detail::ReadFlightBase
    const flightVersion = main.readByte();
    if (flightVersion < 1 || flightVersion > 3) {
      bump(reasons, 'vendor.tch.linestair_layout');
      return null;
    }
    const steps = main.readBitShort();
    const stepHeight = main.readBitDouble();
    const breakMode = main.readByte();
    let breakStart = 0.4;
    let breakEnd = 0.6;
    if (flightVersion > 1) {
      breakStart = main.readBitDouble();
      breakEnd = main.readBitDouble();
    }
    let groundFlags = 0;
    let beamHeight = 200;
    let sideBeamWidth = 120;
    let stairThickness = 120;
    if (flightVersion > 2) {
      groundFlags = main.readBitLong() >>> 0;
      beamHeight = main.readBitDouble();
      sideBeamWidth = main.readBitDouble();
      stairThickness = main.readBitDouble();
    }

    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.linestair_unsupported_version');
      return null;
    }
    const tread = main.readBitDouble();
    const width = main.readBitDouble();
    const x = main.readBitDouble();
    const y = main.readBitDouble();
    const z = main.readBitDouble();
    const rotation = main.readBitDouble();
    const slopeLength = version > 1 ? main.readBitDouble() : 0;
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.linestair_layout');
      return null;
    }

    // Detail::CheckLineStair
    if (![tread, width, x, y, z, rotation, breakStart, breakEnd, stepHeight,
      sideBeamWidth, stairThickness].every(finite)) {
      bump(reasons, 'vendor.tch.linestair_layout');
      return null;
    }
    if (steps < 2 || steps > 1000 || !(tread > 0) || !(width > 0)) {
      bump(reasons, 'vendor.tch.linestair_layout');
      return null;
    }
    data = {
      steps, breakMode, breakStart, breakEnd, tread, width, x, y, rotation,
      z, stepHeight, slopeLength, groundFlags, beamHeight, sideBeamWidth, stairThickness,
    };
  } catch (error) {
    if (isTruncated(error)) throw error;
    bump(reasons, 'vendor.tch.linestair_layout');
    return null;
  }
  return data;
}

export function decodeLineStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): Primitive[] | null {
  const data = parseLineStair(record, reasons);
  return data ? buildLineStair(data) : null;
}

/** Closed handrail trace ring for one base segment (rail width offset). */
export type HandrailTraceQuad = Point3[];

/** Build the handrail side-strip quads used to clip other plan curves. */
export function handrailTraceQuads(data: HandRailData): HandrailTraceQuad[] {
  if (!(data.width > 0) || data.vertices.length < 2) return [];
  if (data.vertices.some(vertex => vertex.sweepAngle !== 0)) return [];
  let baseline = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y }));
  if (baseline.length > 1) {
    const first = baseline[0];
    const last = baseline[baseline.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) baseline.pop();
  }
  if (baseline.length < 2) return [];
  const offsets: [number, number] = data.alignment === 1
    ? [0, data.width]
    : data.alignment === 2
      ? [-data.width, 0]
      : [-data.width / 2, data.width / 2];
  const sideA = offsetPolyline2d(baseline, data.closed, offsets[0]);
  const sideB = offsetPolyline2d(baseline, data.closed, offsets[1]);
  const count = Math.min(sideA.length, sideB.length);
  if (count < 2) return [];
  const quads: HandrailTraceQuad[] = [];
  const segments = data.closed ? count : count - 1;
  for (let index = 0; index < segments; index += 1) {
    const next = (index + 1) % count;
    quads.push([
      point(sideB[index].x, sideB[index].y),
      point(sideB[next].x, sideB[next].y),
      point(sideA[next].x, sideA[next].y),
      point(sideA[index].x, sideA[index].y),
    ]);
  }
  return quads;
}

const TRACE_BOUNDARY_TOLERANCE = 1e-11;
const TRACE_MIN_LENGTH = 1e-3;

function pointToSegmentDistance(point: Point3, a: Point3, b: Point3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (!(length2 > 0)) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

function segmentOnPolygonBoundary(a: Point3, b: Point3, polygon: readonly Point3[]): boolean {
  for (let index = 0; index < polygon.length; index += 1) {
    const c = polygon[index];
    const d = polygon[(index + 1) % polygon.length];
    const ex = d.x - c.x;
    const ey = d.y - c.y;
    const edgeLength = Math.hypot(ex, ey);
    if (!(edgeLength > 0)) continue;
    const distanceA = (a.x - c.x) * ey - (a.y - c.y) * ex;
    const distanceB = (b.x - c.x) * ey - (b.y - c.y) * ex;
    if (Math.abs(distanceA) / edgeLength > TRACE_BOUNDARY_TOLERANCE) continue;
    if (Math.abs(distanceB) / edgeLength > TRACE_BOUNDARY_TOLERANCE) continue;
    if (pointToSegmentDistance(a, c, d) > TRACE_BOUNDARY_TOLERANCE) continue;
    if (pointToSegmentDistance(b, c, d) > TRACE_BOUNDARY_TOLERANCE) continue;
    return true;
  }
  return false;
}

function splitSegmentByPolygon(a: Point3, b: Point3, polygon: readonly Point3[]): Array<[Point3, Point3]> {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (!(length2 > 0)) return [];
  const params = [0, 1];
  for (let index = 0; index < polygon.length; index += 1) {
    const c = polygon[index];
    const d = polygon[(index + 1) % polygon.length];
    const ex = d.x - c.x;
    const ey = d.y - c.y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) > 1e-14 * Math.hypot(dx, dy) * Math.hypot(ex, ey)) {
      const ox = c.x - a.x;
      const oy = c.y - a.y;
      const t = (ox * ey - oy * ex) / denominator;
      const u = (ox * dy - oy * dx) / denominator;
      if (t > 1e-12 && t < 1 - 1e-12 && u >= -1e-9 && u <= 1 + 1e-9) params.push(t);
    } else {
      const edgeLength = Math.hypot(ex, ey);
      if (!(edgeLength > 0)) continue;
      const offset = Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx) / Math.hypot(dx, dy);
      if (offset > 1e-9) continue;
      const tc = ((c.x - a.x) * dx + (c.y - a.y) * dy) / length2;
      const td = ((d.x - a.x) * dx + (d.y - a.y) * dy) / length2;
      const lo = Math.max(0, Math.min(tc, td));
      const hi = Math.min(1, Math.max(tc, td));
      if (hi > lo + 1e-12) {
        if (lo > 1e-12 && lo < 1 - 1e-12) params.push(lo);
        if (hi > 1e-12 && hi < 1 - 1e-12) params.push(hi);
      }
    }
  }
  params.sort((left, right) => left - right);
  const pieces: Array<[Point3, Point3]> = [];
  let previous = params[0];
  for (let index = 1; index < params.length; index += 1) {
    const next = params[index];
    if (next - previous <= 1e-12) continue;
    pieces.push([
      { x: a.x + dx * previous, y: a.y + dy * previous, z: a.z + (b.z - a.z) * previous },
      { x: a.x + dx * next, y: a.y + dy * next, z: a.z + (b.z - a.z) * next },
    ]);
    previous = next;
  }
  return pieces;
}

/** Clip plan segments by handrail trace strips: split at strip edges and drop coincident boundary pieces. */
export function clipSegmentsByTraces(
  segments: readonly [Point3, Point3][],
  quads: readonly HandrailTraceQuad[],
  options: { dropBoundary?: boolean } = {},
): Array<[Point3, Point3]> {
  if (quads.length === 0) return segments.map(segment => [segment[0], segment[1]]);
  let current: Array<[Point3, Point3]> = segments.map(segment => [segment[0], segment[1]]);
  for (const quad of quads) {
    const next: Array<[Point3, Point3]> = [];
    for (const [a, b] of current) {
      for (const [pieceA, pieceB] of splitSegmentByPolygon(a, b, quad)) {
        const length = Math.hypot(pieceB.x - pieceA.x, pieceB.y - pieceA.y);
        if (length < TRACE_MIN_LENGTH) continue;
        if (options.dropBoundary && segmentOnPolygonBoundary(pieceA, pieceB, quad)) continue;
        next.push([pieceA, pieceB]);
      }
    }
    current = next;
  }
  return current;
}

export function buildLineStair(
  data: LineStairData,
  handrailTraces: readonly HandrailTraceQuad[] = [],
): Primitive[] {
  const flags = data.breakMode;
  const mode2d = flags & 0xf;
  if (mode2d === 0) return [];
  const flags3d = flags >>> 4;
  const sideBeam0 = (flags3d & 2) !== 0;
  const sideBeam1 = (flags3d & 4) !== 0;
  const ascent = ((data.groundFlags ?? 0) & 2) !== 0;
  const { steps, tread, width, x, y, rotation } = data;
  const length = (ascent ? steps : steps - 1) * tread;
  const dir = rotation + Math.PI / 2;
  const along = (p: Point3, distance: number): Point3 => polar2(p, dir, distance);
  const widthVector = (distance: number): Point3 => polar2(point(x, y), rotation, distance);
  const s0 = point(x, y);
  const e0 = along(s0, length);
  const s1 = widthVector(width);
  const e1 = along(s1, length);
  const beamWidth = data.sideBeamWidth ?? 0;
  const s0e = sideBeam0 ? polar2(s0, rotation, beamWidth) : s0;
  const e0e = sideBeam0 ? polar2(e0, rotation, beamWidth) : e0;
  const s1e = sideBeam1 ? polar2(s1, rotation + Math.PI, beamWidth) : s1;
  const e1e = sideBeam1 ? polar2(e1, rotation + Math.PI, beamWidth) : e1;

  const preliminary: Array<[Point3, Point3]> = [];
  const hidden = data.groundFlags ?? 0;
  if ((hidden & 0x800) === 0) preliminary.push([s0, e0]);
  if ((hidden & 0x1000) === 0) preliminary.push([s1, e1]);
  if (sideBeam0) {
    preliminary.push([s0, s0e], [e0, e0e], [s0e, e0e]);
  }
  if (sideBeam1) {
    preliminary.push([s1, s1e], [e1, e1e], [s1e, e1e]);
  }
  const subdivisions = ascent ? steps : steps - 1;
  for (let index = 0; index <= subdivisions; index += 1) {
    const distance = index * tread;
    preliminary.push([along(s0e, distance), along(s1e, distance)]);
  }
  if (mode2d === 1) {
    const primitive = linePairs(clipSegmentsByTraces(preliminary, handrailTraces));
    return primitive ? [primitive] : [];
  }

  if (mode2d === 3) {
    // Intermediate-floor display: two break paths 100 apart, clipped by the
    // cutting chord between breakStart on side 0 and breakEnd on side 1.
    const wc = Math.cos(rotation); const ws = Math.sin(rotation);
    const dc = Math.cos(dir); const ds = Math.sin(dir);
    const localOf = (p: Point3): Point3 => point(
      (p.x - s0.x) * wc + (p.y - s0.y) * ws,
      (p.x - s0.x) * dc + (p.y - s0.y) * ds,
    );
    const worldOf = (u: number, v: number): Point3 => point(
      s0.x + u * wc + v * dc, s0.y + u * ws + v * ds,
    );
    const v0 = data.breakStart * length; const v1 = data.breakEnd * length;
    const vc = (v0 + v1) / 2;
    const angle = Math.atan2(v1 - v0, width);
    const ca = Math.cos(angle); const sa = Math.sin(angle);
    const cutLocal = (u: number, n: number): Point3 => point(
      width / 2 + u * ca - n * sa, vc + u * sa + n * ca,
    );
    const vline = (n: number, u: number): number => (
      vc + (u - width / 2) * Math.tan(angle) + n / ca
    );
    const pb = { x: 135 * Math.cos(115 * DEG), y: 135 * Math.sin(115 * DEG) };
    const pc = { x: 135 * Math.cos(-75 * DEG), y: 135 * Math.sin(-75 * DEG) };
    const alongCut = (p: { x: number; y: number }, n: number): Point3 => {
      const t = (n - p.y) / Math.sin(75 * DEG);
      return point(p.x + t * Math.cos(75 * DEG), n);
    };
    const pa = alongCut(pb, -50); const x2l = alongCut(pb, 50);
    const pd = alongCut(pc, 50); const x2r = alongCut(pc, -50);
    const crosses = [
      [point(-1, vline(50, -1)), cutLocal(x2l.x, x2l.y)],
      [
        point(-1, vline(-50, -1)), cutLocal(pa.x, pa.y), cutLocal(pb.x, pb.y),
        cutLocal(pc.x, pc.y), cutLocal(pd.x, pd.y), point(width + 1, vline(50, width + 1)),
      ],
      [cutLocal(x2r.x, x2r.y), point(width + 1, vline(-50, width + 1))],
    ];
    const inBand = (p: Point3): boolean => (
      Math.abs(-(p.x - width / 2) * sa + (p.y - vc) * ca) < 50
    );
    const out: Array<[Point3, Point3]> = [];
    for (const [a, b] of preliminary) {
      const la = localOf(a); const lb = localOf(b);
      const params: number[] = [];
      for (const polyline of crosses) crossParams([la, lb], polyline, params, false);
      if (inBand(la)) params.push(0);
      if (inBand(lb)) params.push(1);
      if (params.length === 0) {
        out.push([a, b]);
        continue;
      }
      const first = Math.min(...params); const last = Math.max(...params);
      if (first > 1e-9) {
        const q = lerp([la, lb], first); out.push([a, worldOf(q.x, q.y)]);
      }
      if (last < 1 - 1e-9) {
        const q = lerp([la, lb], last); out.push([worldOf(q.x, q.y), b]);
      }
    }
    const cutWorld = (q: Point3): Point3 => worldOf(q.x, q.y);
    const breakLines: Array<[Point3, Point3]> = [
      [cutWorld(point(0, vline(50, 0))), cutWorld(cutLocal(x2l.x, x2l.y))],
      [cutWorld(point(0, vline(-50, 0))), cutWorld(cutLocal(pa.x, pa.y))],
      [cutWorld(cutLocal(pa.x, pa.y)), cutWorld(cutLocal(pb.x, pb.y))],
      [cutWorld(cutLocal(pb.x, pb.y)), cutWorld(cutLocal(pc.x, pc.y))],
      [cutWorld(cutLocal(pc.x, pc.y)), cutWorld(cutLocal(pd.x, pd.y))],
      [cutWorld(cutLocal(pd.x, pd.y)), cutWorld(point(width, vline(50, width)))],
      [cutWorld(cutLocal(x2r.x, x2r.y)), cutWorld(point(width, vline(-50, width)))],
    ];
    for (const segment of breakLines) out.push(segment);
    const primitive = linePairs(out);
    return primitive ? [primitive] : [];
  }

  // Break section: endpoints sit on the original side curves at breakStart
  // and breakEnd, joined by the two-circle cutting symbol.
  const p0 = along(s0, data.breakStart * length);
  const p1 = along(s1, data.breakEnd * length);
  const section = lineStairBreakPath(p0, p1);
  const polygon = [...section, s0, s1];
  const segments: Array<[Point3, Point3]> = [];
  for (const [a, b] of preliminary) {
    segments.push(...clipSegmentToPolygon(a, b, polygon));
  }
  // The native section splitter also cuts outer side lines at the first tread
  // midpoint and trims the inner end of tread lines next to an open side.
  const split = tread / 2;
  const widthDir = rotation;
  const trimmed: Array<[Point3, Point3]> = [];
  for (const [a, b] of segments) {
    if ((sideBeam0 || sideBeam1) && length2d(a, b) > split) {
      if (same2d(a, s0) && collinearWithSide(a, b, dir)) {
        const mid = along(s0, split);
        trimmed.push([a, mid], [mid, b]);
        continue;
      }
      if (same2d(a, s1) && collinearWithSide(a, b, dir)) {
        const mid = along(s1, split);
        trimmed.push([a, mid], [mid, b]);
        continue;
      }
    }
    if (!sideBeam0 && length2d(a, b) > 1e-6 && collinearWithSide(s0, a, dir)) {
      const alongDir = (a.x - s0.x) * Math.cos(dir) + (a.y - s0.y) * Math.sin(dir);
      const alongX = (b.x - a.x) * Math.cos(widthDir) + (b.y - a.y) * Math.sin(widthDir);
      const acrossY = Math.abs((b.x - a.x) * Math.sin(widthDir) - (b.y - a.y) * Math.cos(widthDir));
      if (alongDir < -1e-6 || alongDir > 1e-6) {
        const trim = (data.sideBeamWidth ?? 0) / 2;
        if (trim > 0 && alongX > trim && acrossY < 1e-6) {
          trimmed.push([polar2(a, widthDir, trim), b]);
          continue;
        }
      }
    }
    trimmed.push([a, b]);
  }
  segments.length = 0;
  segments.push(...clipSegmentsByTraces(trimmed, handrailTraces));
  for (let index = 0; index + 1 < section.length; index += 1) {
    segments.push([section[index], section[index + 1]]);
  }
  const primitive = linePairs(segments);
  return primitive ? [primitive] : [];
}

function polar2(p: Point3, angle: number, distance: number): Point3 {
  return point(p.x + Math.cos(angle) * distance, p.y + Math.sin(angle) * distance);
}

function lineIntersect(a: Point3, da: number, b: Point3, db: number): Point3 {
  const ax = Math.cos(da); const ay = Math.sin(da);
  const bx = Math.cos(db); const by = Math.sin(db);
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 1e-12) return point(a.x, a.y);
  const dx = b.x - a.x; const dy = b.y - a.y;
  const t = (dx * by - dy * bx) / det;
  return point(a.x + ax * t, a.y + ay * t);
}

/** Six-point cutting polyline used by the native 2D section display. */
function lineStairBreakPath(p0: Point3, p1: Point3): Point3[] {
  const mx = (p0.x + p1.x) / 2; const my = (p0.y + p1.y) / 2;
  const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const center = point(mx, my);
  const radius = 135;
  const qc = polar2(center, angle - 75 * DEG, radius);
  const qd = polar2(center, angle + 115 * DEG, radius);
  const lineAngle = angle + 75 * DEG;
  const b = lineIntersect(qc, lineAngle, p0, angle);
  const e = lineIntersect(qd, lineAngle, p0, angle);
  return [p1, b, qc, qd, e, p0];
}

function same2d(a: Point3, b: Point3): boolean {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
}

function length2d(a: Point3, b: Point3): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function collinearWithSide(a: Point3, b: Point3, angle: number): boolean {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const cross = Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle));
  return cross < 1e-6 * Math.max(1, Math.hypot(dx, dy));
}

function pointOnSegment(p: Point3, a: Point3, b: Point3): boolean {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const cross = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx);
  if (cross > 1e-7 * Math.max(1, Math.abs(dx) + Math.abs(dy))) return false;
  const dot = (p.x - a.x) * dx + (p.y - a.y) * dy;
  return dot >= -1e-7 && dot <= dx * dx + dy * dy + 1e-7;
}

function pointInPolygon(p: Point3, polygon: readonly Point3[]): boolean {
  for (let index = 0; index < polygon.length; index += 1) {
    if (pointOnSegment(p, polygon[index], polygon[(index + 1) % polygon.length])) return true;
  }
  let inside = false;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index]; const b = polygon[(index + 1) % polygon.length];
    if ((a.y > p.y) !== (b.y > p.y) &&
      p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) {
      inside = !inside;
    }
  }
  return inside;
}

function clipSegmentToPolygon(a: Point3, b: Point3, polygon: readonly Point3[]): Array<[Point3, Point3]> {
  const params = [0, 1];
  const dx = b.x - a.x; const dy = b.y - a.y;
  for (let index = 0; index < polygon.length; index += 1) {
    const c = polygon[index]; const d = polygon[(index + 1) % polygon.length];
    const ex = d.x - c.x; const ey = d.y - c.y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < 1e-12) continue;
    const ox = c.x - a.x; const oy = c.y - a.y;
    const t = (ox * ey - oy * ex) / denominator;
    const u = (ox * dy - oy * dx) / denominator;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) params.push(t);
  }
  params.sort((left, right) => left - right);
  const at = (t: number): Point3 => point(a.x + dx * t, a.y + dy * t);
  const out: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < params.length; index += 1) {
    if (params[index + 1] - params[index] <= 1e-9) continue;
    if (pointInPolygon(at((params[index] + params[index + 1]) / 2), polygon)) {
      out.push([at(params[index]), at(params[index + 1])]);
    }
  }
  return out;
}

/** Native 3D stair faces (excluding the handrail children) as world edges. */
export function lineStairViewSegments(data: LineStairData): Array<[Point3, Point3]> {
  const flags = data.breakMode;
  const flags3d = flags >>> 4;
  const groundFlags = data.groundFlags ?? 0;
  if ((flags3d & 1) === 0) return [];
  const { steps, tread, width, x, y, rotation } = data;
  const z = data.z ?? 0;
  const stepHeight = data.stepHeight ?? 0;
  if (!(stepHeight > 0) || !(steps >= 2)) return [];
  const thickness = data.stairThickness ?? 0;
  if ((groundFlags & 2) !== 0) {
    // Ascent ramp: big side triangles, a sloped face per step, and 10-unit
    // riser markers between segments.
    const len = steps * tread;
    const zEnd = steps * stepHeight;
    const faces: Point3[][] = [];
    const P = (u: number, s: number, zz: number): Point3 => {
      const w = polar2(point(x, y), rotation, u);
      return { x: w.x + Math.cos(rotation + Math.PI / 2) * s,
        y: w.y + Math.sin(rotation + Math.PI / 2) * s, z: z + zz };
    };
    const marker = 10;
    faces.push(
      [P(0, 0, 0), P(0, len, zEnd), P(0, len, 0), P(0, 0, 0)],
      [P(width, 0, 0), P(width, len, 0), P(width, len, zEnd), P(width, 0, 0)],
    );
    for (let index = 0; index + 1 < steps; index += 1) {
      const s0 = index * tread; const s1 = (index + 1) * tread;
      const z0 = index * stepHeight; const z1 = (index + 1) * stepHeight;
      faces.push(
        [P(0, s0, z0), P(width, s0, z0), P(width, s1, z1 + marker), P(0, s1, z1 + marker)],
        [P(0, s0, z0), P(0, s1, z1), P(0, s1, z1 + marker), P(0, s0, z0)],
        [P(width, s0, z0), P(width, s1, z1), P(width, s1, z1 + marker), P(width, s0, z0)],
        [P(0, s1, z1), P(0, s1, z1 + marker), P(width, s1, z1 + marker), P(width, s1, z1)],
      );
    }
    const sLast = (steps - 1) * tread;
    const zLast = (steps - 1) * stepHeight;
    faces.push(
      [P(0, sLast, zLast), P(width, sLast, zLast), P(width, len, zEnd), P(0, len, zEnd)],
      [P(0, len, 0), P(0, len, zEnd), P(width, len, zEnd), P(width, len, 0)],
    );
    return faceEdges(faces);
  }
  const sideBeam0 = (flags3d & 2) !== 0;
  const sideBeam1 = (flags3d & 4) !== 0;
  const beamWidth = data.sideBeamWidth ?? 0;
  const length = (steps - 1) * tread;
  const dir = rotation + Math.PI / 2;
  const along = (p: Point3, distance: number): Point3 => polar2(p, dir, distance);
  const base0 = point(x, y);
  const base1 = polar2(base0, rotation, width);
  const end0 = along(base0, length);
  const end1 = along(base1, length);
  const ins0a = sideBeam0 ? polar2(base0, rotation, beamWidth) : base0;
  const ins0b = sideBeam0 ? polar2(end0, rotation, beamWidth) : end0;
  const ins1a = sideBeam1 ? polar2(base1, rotation + Math.PI, beamWidth) : base1;
  const ins1b = sideBeam1 ? polar2(end1, rotation + Math.PI, beamWidth) : end1;
  const faces: Point3[][] = [];
  const at = (p: Point3, level: number): Point3 => ({ x: p.x, y: p.y, z: level });
  for (let index = 0; index + 1 < steps; index += 1) {
    const frac0 = index / (steps - 1);
    const frac1 = (index + 1) / (steps - 1);
    const l0 = point(ins0a.x + (ins0b.x - ins0a.x) * frac0, ins0a.y + (ins0b.y - ins0a.y) * frac0);
    const l1 = point(ins0a.x + (ins0b.x - ins0a.x) * frac1, ins0a.y + (ins0b.y - ins0a.y) * frac1);
    const r0 = point(ins1a.x + (ins1b.x - ins1a.x) * frac0, ins1a.y + (ins1b.y - ins1a.y) * frac0);
    const r1 = point(ins1a.x + (ins1b.x - ins1a.x) * frac1, ins1a.y + (ins1b.y - ins1a.y) * frac1);
    const z0 = z + index * stepHeight;
    const z1 = z0 + stepHeight;
    const L0 = at(l0, z0); const L1 = at(l1, z1);
    const R0 = at(r0, z0); const R1 = at(r1, z1);
    faces.push(
      [L1, L0, at(l0, z1), L1],
      [L0, L1, at(l1, z1 - thickness), at(l0, z0 - thickness)],
      [R1, R0, at(r0, z1), R1],
      [R0, R1, at(r1, z1 - thickness), at(r0, z0 - thickness)],
      [at(r0, z0 - thickness), at(l0, z0 - thickness), at(l1, z1 - thickness), at(r1, z1 - thickness)],
      [L0, at(l0, z1), at(r0, z1), R0],
      [at(l0, z1), L1, R1, at(r0, z1)],
    );
    if (index === 0) {
      faces.push([at(l0, z0 - thickness), at(r0, z0 - thickness), R0, L0]);
    }
  }
  const zEnd = z + (steps - 1) * stepHeight;
  const zTop = zEnd + stepHeight;
  const E0 = at(end0, zEnd); const E1 = at(end1, zEnd);
  const T0 = at(end0, zTop); const T1 = at(end1, zTop);
  const extra0 = along(end0, tread); const extra1 = along(end1, tread);
  const Zt = zTop - thickness; const Zb = zEnd - thickness;
  faces.push(
    [E0, E1, T1, T0],
    [at(end0, Zt), at(extra0, Zt), at(end0, Zb), at(end0, Zt)],
    [at(end1, Zt), at(end1, Zb), at(extra1, Zt), at(end1, Zt)],
    [at(end0, Zt), at(end1, Zt), at(extra1, Zt), at(extra0, Zt)],
    [at(extra0, Zt), at(extra1, Zt), at(end1, Zb), at(end0, Zb)],
  );
  const segments = faceEdges(faces);
  if ((flags3d & 6) !== 0) {
    // Side-beam handrails: rectangular beams over the flight on each active side.
    const wdir = rotation;
    const ddir = rotation + Math.PI / 2;
    const at = (u: number, s: number, zz: number): Point3 => {
      const base = polar2(point(x, y), wdir, u);
      const p = polar2(base, ddir, s);
      return { x: p.x, y: p.y, z: zz };
    };
    const zTopStart = z + stepHeight;
    const zTopEnd = z + steps * stepHeight;
    const height = stepHeight + thickness;
    for (let side = 0; side < 2; side += 1) {
      if ((flags3d & (side === 0 ? 2 : 4)) === 0) continue;
      const u0 = side === 0 ? 0 : width - beamWidth;
      const u1 = side === 0 ? beamWidth : width;
      const a = at(u0, 0, zTopStart - height);
      const b = at(u0, 0, zTopStart);
      const c = at(u1, 0, zTopStart);
      const d = at(u1, 0, zTopStart - height);
      const e = at(u0, length, zTopEnd - height);
      const f = at(u0, length, zTopEnd);
      const g = at(u1, length, zTopEnd);
      const h = at(u1, length, zTopEnd - height);
      const beamFaces: Point3[][] = [
        [a, b, f, e], [b, c, g, f], [c, d, h, g], [d, a, e, h],
        [a, b, d], [b, c, d], // start cap split (diagonal b-d)
        [e, f, h], [f, g, h], // end cap split (diagonal f-h)
      ];
      segments.push(...faceEdges(beamFaces));
    }
  }
  return segments;
}

/** Unique face edges, skipping degenerate closing edges. */
function faceEdges(faces: readonly (readonly Point3[])[]): Array<[Point3, Point3]> {
  const segments: Array<[Point3, Point3]> = [];
  for (const face of faces) {
    for (let index = 0; index < face.length; index += 1) {
      const a = face[index]; const b = face[(index + 1) % face.length];
      if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9) continue;
      segments.push([a, b]);
    }
  }
  return segments;
}

// ---------------------------------------------------------------------------
// TCH_RECTSTAIR
// ---------------------------------------------------------------------------

export interface RectStairData {
  x: number;
  y: number;
  /** Stored elevation of the stair origin. */
  z?: number;
  rotation: number;
  scale: number;
  stepHeight: number;
  treadWidth: number;
  flightWidth: number;
  landingWidth: number;
  totalWidth: number;
  /** Height of the handrail above the stair. */
  railHeight?: number;
  steps1: number;
  steps2: number;
  floor: number;
  mirror: boolean;
  railWidth: number;
  railOffset: number;
  railExtTop: number;
  railExtBottom: number;
  cutHeight: number;
  cutAngle: number;
  textHeight: number;
  showArrows: boolean;
  linkedRails: boolean;
  showLanding: boolean;
  /** Top landing depths for the first and second flight (version 4+). */
  platform1?: number;
  platform2?: number;
  /** Low flag bit: flight counts the last tread as a full step. */
  ascent?: boolean;
  /** Stored option flags (used for the rail offset adjustment bit). */
  flags?: number;
}

/** Flags `FinishRectStair` refuses because the display would change. */
const UNSUPPORTED_RECT_FLAGS =
  (1 << 3) | (1 << 13) | (1 << 20) | (1 << 21) | 0xff000000;

/** Port of MiniCAD `Detail::FinishRectStair`; returns the stable failure name. */
function finishRectStair(
  data: RectStairData,
  flags: number,
  mirror: number,
): string | null {
  if ((flags & UNSUPPORTED_RECT_FLAGS) !== 0) return 'vendor.tch.rectstair_layout';
  if (data.floor < 0 || data.floor > 2) return 'vendor.tch.rectstair_layout';
  if (mirror !== 0 && mirror !== 1) return 'vendor.tch.rectstair_layout';
  data.mirror = mirror === 1;
  data.showArrows = ((flags >> 10) & 1) !== 0;
  data.linkedRails = ((flags >> 17) & 1) !== 0;
  data.showLanding = ((flags >> 18) & 1) !== 0;

  const values = [
    data.x, data.y, data.rotation, data.scale, data.stepHeight, data.treadWidth,
    data.flightWidth, data.landingWidth, data.totalWidth, data.railWidth, data.railOffset,
    data.railExtTop, data.railExtBottom, data.cutHeight, data.cutAngle, data.textHeight,
  ];
  if (!values.every(finite)) return 'vendor.tch.rectstair_layout';

  if (
    !(data.scale > 0) ||
    !(data.stepHeight > 0) ||
    !(data.treadWidth > 0) ||
    !(data.flightWidth > 0) ||
    data.landingWidth < 0 ||
    data.totalWidth < 2 * data.flightWidth - 1e-9 ||
    data.steps1 < 2 ||
    data.steps2 < 2 ||
    data.railWidth < 0 ||
    data.railOffset < 0 ||
    data.railWidth + data.railOffset > data.flightWidth ||
    !(data.textHeight > 0)
  ) {
    return 'vendor.tch.rectstair_layout';
  }

  if (data.floor !== 2) {
    // Real base-6 records may store the cut-line direction (for example
    // π + the acute slope) instead of the acute angle itself. Only
    // `tan(cutAngle)` drives the drawing, so validate its acute equivalent.
    const slope = Math.tan(data.cutAngle);
    const acute = Math.atan(slope);
    if (!Number.isFinite(slope) || !(acute > 0 && acute < Math.PI / 2)) {
      return 'vendor.tch.rectstair_layout';
    }
    const cut = (data.cutHeight / data.stepHeight) * data.treadWidth;
    if (cut < data.treadWidth / 2 - 1e-6 || cut > (data.steps1 - 1.5) * data.treadWidth + 1e-6) {
      return 'vendor.tch.rectstair_layout';
    }
  }
  return null;
}

export function parseRectStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): RectStairData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let data: RectStairData | null = null;
  try {
    const base = readBase6(streams);
    const stairBase = main.readByte();
    if (stairBase < 1 || stairBase > 2) {
      bump(reasons, 'vendor.tch.rectstair_layout');
      return null;
    }
    // Real base-6 records use stair version 5: the version-4 layout plus one
    // trailing `BitShort` that `BuildRectStair` does not consume.
    const version = main.readByte();
    if (version !== 3 && version !== 4 && version !== 5) {
      bump(reasons, 'vendor.tch.rectstair_unsupported_version');
      return null;
    }

    const x = main.readBitDouble();
    const y = main.readBitDouble();
    const z = main.readBitDouble();
    const rotation = main.readBitDouble();
    const stepHeight = main.readBitDouble();
    const treadWidth = main.readBitDouble();
    const flightWidth = main.readBitDouble();
    const landingWidth = main.readBitDouble();
    const steps1 = main.readByte();
    const steps2 = main.readByte();
    const totalWidth = main.readBitDouble();
    const railHeight = main.readBitDouble();
    const floor = main.readByte();
    const mirror = main.readByte();
    main.readByte(); // observed 2; not used by BuildRectStair
    const railWidth = main.readBitDouble();
    const railOffset = main.readBitDouble();
    const flags = main.readBitLong() >>> 0;
    let railExtTop: number;
    let railExtBottom: number;
    let cutHeight: number;
    let cutAngle: number;
    let textHeight: number;
    let platform1: number;
    let platform2: number;
    if (version === 3) {
      railExtTop = main.readBitDouble();
      railExtBottom = main.readBitDouble();
      main.readBitDouble(); // v3 cut scalar (derived below)
      main.readBitDouble();
      main.readBitDouble();
      main.readByte(); // v3 tail flag
      cutHeight = stepHeight * (steps1 / 2);
      // Version-3 records derive the break angle from the flight geometry.
      cutAngle = Math.atan(treadWidth / (flightWidth / 2));
      textHeight = 3.5;
      // Version-3 files carry no platform lengths: both equal the landing depth.
      platform1 = landingWidth;
      platform2 = landingWidth;
      railExtTop = 150;
    } else {
      main.readBitDouble();
      main.readBitDouble();
      main.readBitDouble();
      main.readBitDouble(); // version >= 3: does not affect the plan
      main.readBitDouble();
      main.readByte();
      railExtTop = main.readBitDouble();
      railExtBottom = main.readBitDouble();
      cutHeight = main.readBitDouble();
      cutAngle = main.readBitDouble();
      textHeight = main.readBitDouble();
      platform1 = main.readBitDouble();
      platform2 = main.readBitDouble();
      main.readBitDouble();
      main.readBitDouble();
      if (!(platform1 > 0)) platform1 = landingWidth;
      if (!(platform2 > 0)) platform2 = landingWidth;
      if (version >= 5) main.readBitShort(); // version-5 trailer (observed 9)
    }
    if (version !== 3 && main.remaining !== 0) {
      bump(reasons, 'vendor.tch.rectstair_layout');
      return null;
    }

    const parsed: RectStairData = {
      x, y, z, rotation, scale: base.scale, stepHeight, treadWidth, flightWidth, landingWidth,
      totalWidth, railHeight, steps1, steps2, floor, mirror: false, railWidth, railOffset,
      railExtTop, railExtBottom, cutHeight, cutAngle, textHeight,
      showArrows: false, linkedRails: false, showLanding: false,
      platform1, platform2, ascent: ((flags >> 1) & 1) !== 0, flags,
    };
    const failure = finishRectStair(parsed, flags, mirror);
    if (failure) {
      bump(reasons, failure);
      return null;
    }
    data = parsed;
  } catch (error) {
    if (isTruncated(error)) throw error;
    bump(reasons, 'vendor.tch.rectstair_layout');
    return null;
  }
  return data;
}

export function decodeRectStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): Primitive[] | null {
  const data = parseRectStair(record, reasons);
  return data ? buildRectStair(data, reasons) : null;
}

/** `Detail::CrossParams`: segment/polyline intersection parameters. */
function crossParams(
  segment: readonly [Point3, Point3],
  line: readonly Point3[],
  params: number[],
  open: boolean,
): void {
  const dx = segment[1].x - segment[0].x;
  const dy = segment[1].y - segment[0].y;
  for (let index = 0; index + 1 < line.length; index += 1) {
    const ex = line[index + 1].x - line[index].x;
    const ey = line[index + 1].y - line[index].y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < 1e-12) continue;
    const ox = line[index].x - segment[0].x;
    const oy = line[index].y - segment[0].y;
    const t = (ox * ey - oy * ex) / denominator;
    const u = (ox * dy - oy * dx) / denominator;
    const within = open ? (t > 0 && t < 1) : (t >= 0 && t <= 1);
    if (within && u >= 0 && u <= 1) params.push(t);
  }
}

function lerp(segment: readonly [Point3, Point3], t: number): Point3 {
  return point(
    segment[0].x + (segment[1].x - segment[0].x) * t,
    segment[0].y + (segment[1].y - segment[0].y) * t,
  );
}

interface RectFlight {
  xStart: number;
  inner: number;
  outer: number;
  y0: number;
  top: number;
  len: number;
  steps: number;
}

function rectFlightGeometry(data: RectStairData): { f1: RectFlight; f2: RectFlight; W: number; G: number } {
  const T = data.treadWidth;
  const W = data.flightWidth;
  const G = data.totalWidth;
  const len1 = (data.ascent ? data.steps1 : data.steps1 - 1) * T;
  const len2 = (data.ascent ? data.steps2 : data.steps2 - 1) * T;
  const xStart1 = data.mirror ? G - W : 0;
  const inner1 = data.mirror ? G - W : W;
  const outer1 = data.mirror ? G : 0;
  const xStart2 = data.mirror ? W : G;
  const inner2 = data.mirror ? W : G - W;
  const outer2 = data.mirror ? 0 : G;
  const p1 = data.platform1 ?? data.landingWidth;
  const p2 = data.platform2 ?? data.landingWidth;
  const f1: RectFlight = {
    xStart: xStart1, inner: inner1, outer: outer1, top: -p1,
    len: len1, y0: -p1 - len1, steps: data.steps1,
  };
  const f2: RectFlight = {
    xStart: xStart2, inner: inner2, outer: outer2, top: -p2,
    len: len2, y0: -p2 - len2, steps: data.steps2,
  };
  return { f1, f2, W, G };
}

function rectToWorld(data: RectStairData, q: Point3): Point3 {
  const cr = Math.cos(data.rotation);
  const sr = Math.sin(data.rotation);
  return {
    x: data.x + q.x * cr - q.y * sr,
    y: data.y + q.x * sr + q.y * cr,
    z: q.z,
  };
}

function segmentsOfPrimitives(primitives: readonly Primitive[]): Array<[Point3, Point3]> {
  const segments: Array<[Point3, Point3]> = [];
  for (const primitive of primitives) {
    if (primitive.kind === 0) {
      for (let index = 0; index + 1 < primitive.points.length; index += 1) {
        segments.push([primitive.points[index], primitive.points[index + 1]]);
      }
    } else if (primitive.kind === 1) {
      for (let index = 0; index + 1 < primitive.points.length; index += 2) {
        segments.push([primitive.points[index], primitive.points[index + 1]]);
      }
    }
  }
  return segments;
}

/** Offset an open or closed polyline by ±width/2 with miter joins. */
function strokePolyline(
  points: readonly Point3[],
  closed: boolean,
  width: number,
): Array<[Point3, Point3]> {
  if (points.length < 2) return [];
  const half = width / 2;
  const count = points.length;
  const segmentNormal = (a: Point3, b: Point3): { x: number; y: number } => {
    const dx = b.x - a.x; const dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: -dy / length, y: dx / length };
  };
  const offsetSide = (sign: number): Point3[] => {
    const out: Point3[] = [];
    for (let index = 0; index < count; index += 1) {
      const p = points[index];
      const hasPrev = closed || index > 0;
      const hasNext = closed || index + 1 < count;
      const prev = points[(index - 1 + count) % count];
      const next = points[(index + 1) % count];
      if (!hasPrev) {
        const n = segmentNormal(p, next);
        out.push(point(p.x + n.x * sign * half, p.y + n.y * sign * half));
        continue;
      }
      if (!hasNext) {
        const n = segmentNormal(prev, p);
        out.push(point(p.x + n.x * sign * half, p.y + n.y * sign * half));
        continue;
      }
      const n1 = segmentNormal(prev, p);
      const n2 = segmentNormal(p, next);
      const x1 = prev.x + n1.x * sign * half; const y1 = prev.y + n1.y * sign * half;
      const x2 = p.x + n2.x * sign * half; const y2 = p.y + n2.y * sign * half;
      const dx1 = p.x - prev.x; const dy1 = p.y - prev.y;
      const dx2 = next.x - p.x; const dy2 = next.y - p.y;
      const den = dx1 * dy2 - dy1 * dx2;
      if (Math.abs(den) < 1e-9) {
        out.push(point((x1 + x2) / 2, (y1 + y2) / 2));
      } else {
        const t = ((x2 - x1) * dy2 - (y2 - y1) * dx2) / den;
        out.push(point(x1 + dx1 * t, y1 + dy1 * t));
      }
    }
    return out;
  };
  const left = offsetSide(1);
  const right = offsetSide(-1);
  const segments: Array<[Point3, Point3]> = [];
  const pushRing = (ring: Point3[]): void => {
    for (let index = 0; index + 1 < ring.length; index += 1) {
      if (!same2d(ring[index], ring[index + 1])) segments.push([ring[index], ring[index + 1]]);
    }
    if (closed && ring.length > 2 && !same2d(ring[ring.length - 1], ring[0])) {
      segments.push([ring[ring.length - 1], ring[0]]);
    }
  };
  pushRing(left);
  pushRing(right);
  if (!closed) {
    segments.push([left[0], right[0]]);
    segments.push([left[left.length - 1], right[right.length - 1]]);
  }
  return segments;
}

function rectHandrail2DPath(data: RectStairData): { points: Point3[]; closed: boolean } {
  const { f1, f2, G } = rectFlightGeometry(data);
  const rw = data.railWidth;
  const extBot = data.railExtBottom;
  const x1 = f1.inner + (data.mirror ? rw / 2 : -rw / 2);
  const x2 = f2.inner + (data.mirror ? -rw / 2 : rw / 2);
  const yTop = -(data.platform2 ?? data.landingWidth) + data.railExtTop - rw / 2;
  if (data.floor === 0) {
    return {
      points: [
        point(x1, f1.y0 - extBot + rw / 2),
        point(x1, yTop),
        point(x2, yTop),
        point(x2, f2.y0 - extBot + rw / 2),
      ],
      closed: false,
    };
  }
  if (data.floor === 1) {
    const yBottom = Math.min(f1.y0, f2.y0) - extBot;
    return {
      points: [
        point(x1, yTop), point(x2, yTop), point(x2, yBottom), point(x1, yBottom),
      ],
      closed: true,
    };
  }
  const yBottom2 = f2.y0 - extBot;
  return {
    points: [
      point(x1, f1.y0),
      point(x1, yTop),
      point(x2, yTop),
      point(x2, yBottom2),
      point(f1.outer === G ? G : f1.outer, yBottom2),
    ],
    closed: false,
  };
}

export function buildRectStair(data: RectStairData, reasons: Map<string, number>): Primitive[] {
  const { f1, f2, W, G } = rectFlightGeometry(data);
  const T = data.treadWidth;
  const primitiveSegments: Array<[Point3, Point3]> = [];
  const local2d: Array<[Point3, Point3]> = [];

  const cutFrac = data.cutHeight / data.stepHeight;
  const yCutCenter = f1.y0 + cutFrac * T;
  const slope = Math.tan(data.cutAngle);
  const xc1 = f1.xStart + W / 2;
  const yAt = (x: number): number => yCutCenter + (x - xc1) * slope;
  const breakStart = (yAt(f1.xStart) - f1.y0) / f1.len;
  const breakEnd = (yAt(f1.xStart + W) - f1.y0) / f1.len;

  const child2d = (flight: RectFlight, which: 1 | 2, mode2d: number, bs: number, be: number): LineStairData => ({
    steps: flight.steps,
    breakMode: 0x10 | mode2d,
    breakStart: bs,
    breakEnd: be,
    tread: T,
    width: W,
    x: rectToWorld(data, point(flight.xStart, which === 1 ? flight.y0 : flight.top)).x,
    y: rectToWorld(data, point(flight.xStart, which === 1 ? flight.y0 : flight.top)).y,
    rotation: data.rotation + (which === 2 ? Math.PI : 0),
    z: data.z ?? 0,
    stepHeight: data.stepHeight,
    slopeLength: 0,
    groundFlags: data.ascent ? 2 : 0,
    beamHeight: 0,
    sideBeamWidth: 0,
    stairThickness: 120,
  });
  const addChild2d = (child: LineStairData): void => {
    primitiveSegments.push(...segmentsOfPrimitives(buildLineStair(child)));
  };
  if (data.floor === 0) {
    addChild2d(child2d(f1, 1, 2, breakStart, breakEnd));
  } else if (data.floor === 1) {
    addChild2d(child2d(f1, 1, 3, breakStart, breakEnd));
    addChild2d(child2d(f2, 2, 1, 0, 0));
  } else {
    addChild2d(child2d(f1, 1, 1, 0, 0));
    addChild2d(child2d(f2, 2, 1, 0, 0));
  }

  local2d.push(...strokePolyline(rectHandrail2DPath(data).points, rectHandrail2DPath(data).closed, data.railWidth));
  const plat2 = data.platform2 ?? data.landingWidth;
  if (data.floor !== 0) {
    local2d.push(
      [point(0, 0), point(G, 0)],
      [point(0, -plat2), point(G, -plat2)],
      [point(0, 0), point(0, -plat2)],
      [point(G, 0), point(G, -plat2)],
      [point(f1.inner, f1.y0), point(f2.inner, f1.y0)],
    );
  }
  for (const [a, b] of local2d) primitiveSegments.push([rectToWorld(data, a), rectToWorld(data, b)]);

  const primitives: Primitive[] = [];
  const lines = linePairs(primitiveSegments);
  if (lines) primitives.push(lines);

  if (data.showArrows) {
    const xcArrow = f1.xStart + W / 2;
    const xc2 = f2.xStart - W / 2;
    const head = 3 * data.scale;
    const nominal = data.textHeight * data.scale;
    const localArrows: Array<{ points: Point3[]; value: string }> = [];
    if (data.floor !== 2) {
      const tip = yCutCenter - T / 2;
      localArrows.push({
        points: [point(xcArrow, f1.y0 - T / 2), point(xcArrow, tip), point(xcArrow, tip - head)],
        value: '上',
      });
    }
    if (data.floor !== 0) {
      const tip = data.floor === 1 ? yCutCenter + T / 2 : f1.y0 + T / 2;
      localArrows.push({
        points: [
          point(xc2, f2.y0 - T / 2), point(xc2, -plat2 / 2), point(xcArrow, -plat2 / 2),
          point(xcArrow, tip + head), point(xcArrow, tip),
        ],
        value: '下',
      });
    }
    for (const arrow of localArrows) {
      const worldPoints = arrow.points.map(p => rectToWorld(data, p));
      primitives.push({ kind: 0, points: worldPoints });
      const base = arrow.points[0];
      const textLocal = point(base.x, base.y - 0.3 * nominal);
      const textWorld = rectToWorld(data, textLocal);
      if (nominal > 0 && finite(textWorld.x) && finite(textWorld.y)) {
        primitives.push(text(textWorld.x, textWorld.y, textWorld.z, nominal, data.rotation, arrow.value, 2));
      }
    }
  }
  return primitives;
}

interface RectRailNode {
  x: number;
  y: number;
  z: number;
}

/**
 * Floor 0/1 3D handrail path: the elevated polyline swept by the rail tube.
 * Returns null when the stored option combination is not covered by the
 * verified branch; callers keep the explicit pending diagnostic in that case.
 */
function rectRailPath(data: RectStairData): RectRailNode[] | null {
  if (data.floor === 2) return [];
  if (data.mirror) return null;
  const T = data.treadWidth;
  const len1 = (data.ascent ? data.steps1 : data.steps1 - 1) * T;
  const len2 = (data.ascent ? data.steps2 : data.steps2 - 1) * T;
  const p1 = data.platform1 ?? data.landingWidth;
  const p2 = data.platform2 ?? data.landingWidth;
  const W = data.flightWidth;
  const G = data.totalWidth;
  const half = data.railWidth / 2;
  const R = data.railOffset + half;
  const adjusted = ((data.flags ?? 0) & (1 << 17)) !== 0;
  const extTop = data.railExtTop - half;
  const extBot = data.railExtBottom - (adjusted ? half : 0);
  if (![len1, len2, p1, p2, W, G, R, extTop, extBot, data.stepHeight].every(Number.isFinite)) return null;
  if (!(len1 > 0) || !(len2 > 0) || !(W > 0)) return null;
  const z0 = data.z ?? 0;
  const H1 = data.steps1 * data.stepHeight;
  const H2 = data.steps2 * data.stepHeight;
  const halfStep = data.ascent ? 0 : data.stepHeight / 2;
  const halfTread = data.ascent ? 0 : T / 2;
  const e = 1e-9;
  const drop = H1 - (data.ascent ? 0 : data.stepHeight);
  const d20 = (extBot / len1) * drop;
  const d4c8 = (extTop / len1) * drop;
  const nodes: RectRailNode[] = [];
  const push = (x: number, y: number, z: number): void => { nodes.push({ x, y, z }); };

  if (data.floor === 1) {
    if (p1 + len1 < p2 + len2 - e) return null;
    const x0 = G - W + R;
    const y0 = -(p1 + len1) - extBot;
    let z = z0;
    if (extBot <= halfTread + e) z = z0 - halfStep + d20;
    push(x0, y0, z);
  }

  if (extBot > halfTread + e || extTop > halfTread + e) return null;
  if (p2 > p1 + e) return null;

  push(W - R, -(p1 + len1) - extBot, z0 - d20 + halfStep);
  push(W - R, -p1 + extTop, z0 + H1 - halfStep + d4c8);
  if (p1 > p2 + e) {
    const prev = nodes[nodes.length - 1];
    push(W - R, -p2 + extTop, prev.z);
  }
  push(G - W + R, -p2 + extTop, z0 + H1 + halfStep - d4c8);
  push(G - W + R, -(p2 + len2) - extBot, z0 + H1 + H2 - halfStep + d20);
  return nodes;
}

/** True when a floor 0/1 rect stair handrail uses a still-pending branch. */
export function rectStairHandrailPending(data: RectStairData): boolean {
  return rectRailPath(data) === null;
}

/** Swept rectangular rail tube for floor 0/1 (width railWidth, height 120). */
function rectRailCurveMesh(data: RectStairData): Array<[Point3, Point3]> | null {
  const path = rectRailPath(data);
  if (path === null || path.length < 2) return path === null ? null : [];
  const half = data.railWidth / 2;
  const railHeight = data.railHeight ?? 0;
  const segments: Array<{ dx: number; dy: number }> = [];
  for (let i = 0; i + 1 < path.length; i += 1) {
    const dx = path[i + 1].x - path[i].x;
    const dy = path[i + 1].y - path[i].y;
    const len = Math.hypot(dx, dy) || 1;
    segments.push({ dx: dx / len, dy: dy / len });
  }
  const normalAt = (i: number): { x: number; y: number } => ({
    x: -segments[i].dy,
    y: segments[i].dx,
  });
  const offsetAt = (i: number, sign: number): { x: number; y: number } => {
    const p = path[i];
    if (i === 0) {
      const n = normalAt(0);
      return { x: p.x + n.x * sign * half, y: p.y + n.y * sign * half };
    }
    if (i === path.length - 1) {
      const n = normalAt(segments.length - 1);
      return { x: p.x + n.x * sign * half, y: p.y + n.y * sign * half };
    }
    const n1 = normalAt(i - 1);
    const n2 = normalAt(i);
    const ax = p.x + n1.x * sign * half;
    const ay = p.y + n1.y * sign * half;
    const bx = p.x + n2.x * sign * half;
    const by = p.y + n2.y * sign * half;
    const d1 = segments[i - 1];
    const d2 = segments[i];
    const det = d1.dx * d2.dy - d1.dy * d2.dx;
    if (Math.abs(det) < 1e-9) return { x: ax, y: ay };
    const t = ((bx - ax) * d2.dy - (by - ay) * d2.dx) / det;
    return { x: ax + d1.dx * t, y: ay + d1.dy * t };
  };
  const rings = path.map((node, i) => {
    const left = offsetAt(i, 1);
    const right = offsetAt(i, -1);
    const zBot = node.z + railHeight - 120;
    const zTop = node.z + railHeight;
    return {
      Lbot: { x: left.x, y: left.y, z: zBot },
      Ltop: { x: left.x, y: left.y, z: zTop },
      Rbot: { x: right.x, y: right.y, z: zBot },
      Rtop: { x: right.x, y: right.y, z: zTop },
    };
  });
  const faces: Point3[][] = [];
  for (let i = 0; i + 1 < rings.length; i += 1) {
    const a = rings[i];
    const b = rings[i + 1];
    faces.push(
      [a.Lbot, a.Ltop, b.Ltop, b.Lbot],
      [a.Rbot, a.Rtop, b.Rtop, b.Rbot],
      [a.Ltop, a.Rtop, b.Rtop, b.Ltop],
      [a.Lbot, a.Rbot, b.Rbot, b.Lbot],
    );
  }
  const out: Array<[Point3, Point3]> = [];
  const world = (p: Point3): Point3 => rectToWorld(data, p);
  for (const [a, b] of faceEdges(faces)) out.push([world(a), world(b)]);
  // Both ends are closed by a two-triangle cap; only its diagonal is new.
  out.push([world(rings[0].Rbot), world(rings[0].Ltop)]);
  const last = rings[rings.length - 1];
  out.push([world(last.Rbot), world(last.Ltop)]);
  return out;
}

/** Native 3D representation of a rect stair as child flight, slab and rail edges. */
export function rectStairViewSegments(data: RectStairData): Array<[Point3, Point3]> {
  if (!(data.totalWidth > 0) || !(data.stepHeight > 0) || !(data.treadWidth > 0)) return [];
  const { f1, f2, W, G } = rectFlightGeometry(data);
  const segments: Array<[Point3, Point3]> = [];
  const worldPoint = (x: number, y: number, z: number): Point3 => ({
    ...rectToWorld(data, point(x, y)), z,
  });
  const addFace = (vertices: Point3[]): void => {
    segments.push(...faceEdges([vertices.map(v => ({ ...v, z: v.z }))]));
  };
  if (data.floor === 2) {
    const rw = data.railWidth;
    const x2 = f2.inner + (data.mirror ? -rw / 2 : rw / 2);
    const xEnd = f1.outer === G ? G : f1.outer;
    const yCenter = f2.y0 - data.railExtBottom;
    const zTop = (data.z ?? 0) + (data.railHeight ?? 0);
    const zBot = zTop - 120;
    const xa = Math.min(x2, xEnd); const xb = Math.max(x2, xEnd);
    const p = (x: number, y: number, z: number): Point3 => ({ ...rectToWorld(data, point(x, y)), z });
    const a = p(xa, yCenter - rw / 2, zBot); const b = p(xa, yCenter + rw / 2, zBot);
    const c = p(xa, yCenter + rw / 2, zTop); const d = p(xa, yCenter - rw / 2, zTop);
    const e = p(xb, yCenter - rw / 2, zBot); const f = p(xb, yCenter + rw / 2, zBot);
    const g = p(xb, yCenter + rw / 2, zTop); const h = p(xb, yCenter - rw / 2, zTop);
    segments.push(...faceEdges([
      [a, b, c, d], [e, f, g, h], [a, b, f, e], [c, d, h, g], [a, d, h, e], [b, c, g, f],
      [a, b, c, a], [e, f, g, e],
    ]));
    return segments;
  }

  const handrail = rectRailCurveMesh(data);
  if (handrail) segments.push(...handrail);

  const child3d = (flight: RectFlight, which: 1 | 2, zBase: number): LineStairData => ({
    steps: flight.steps,
    breakMode: 0x11,
    breakStart: 0,
    breakEnd: 0,
    tread: data.treadWidth,
    width: W,
    x: rectToWorld(data, point(flight.xStart, which === 1 ? flight.y0 : flight.top)).x,
    y: rectToWorld(data, point(flight.xStart, which === 1 ? flight.y0 : flight.top)).y,
    rotation: data.rotation + (which === 2 ? Math.PI : 0),
    z: zBase,
    stepHeight: data.stepHeight,
    slopeLength: 0,
    groundFlags: data.ascent ? 2 : 0,
    beamHeight: 0,
    sideBeamWidth: 0,
    stairThickness: 120,
  });
  const baseZ = data.z ?? 0;
  segments.push(...lineStairViewSegments(child3d(f1, 1, baseZ)));
  segments.push(...lineStairViewSegments(child3d(f2, 2, baseZ + data.steps1 * data.stepHeight)));

  // Slab: extruded landing footprint at the top landing elevation.
  const zTop = baseZ + data.steps1 * data.stepHeight;
  const zBot = zTop - 120;
  const p1 = data.platform1 ?? data.landingWidth;
  const p2 = data.platform2 ?? data.landingWidth;
  let polygon: Array<[number, number]>;
  if (Math.abs(p1 - p2) < 1e-9) {
    polygon = [[0, 0], [G, 0], [G, -p2], [0, -p2]];
  } else if (p1 > p2) {
    polygon = data.mirror
      ? [[0, 0], [G, 0], [G, -p1], [G - W, -p1], [G - W, -p2], [0, -p2]]
      : [[0, 0], [G, 0], [G, -p2], [W, -p2], [W, -p1], [0, -p1]];
  } else {
    polygon = data.mirror
      ? [[0, 0], [G, 0], [G, -p1], [G - W, -p1], [G - W, -p2], [0, -p2]]
      : [[0, 0], [G, 0], [G, -p2], [W, -p2], [W, -p1], [0, -p1]];
  }
  const top = polygon.map(([x, y]) => worldPoint(x, y, zTop));
  const bottom = polygon.map(([x, y]) => worldPoint(x, y, zBot));
  const n = polygon.length;
  const topTriangles: number[][] = n === 4
    ? (Math.abs(Math.sin(data.rotation)) > Math.abs(Math.cos(data.rotation))
      ? [[1, 0, 3], [3, 2, 1]]
      : [[0, 3, 2], [2, 1, 0]])
    : [[0, 5, 4], [0, 4, 3], [3, 2, 1], [3, 1, 0]];
  for (const tri of topTriangles) {
    addFace(tri.map(i => top[i]));
    addFace(tri.map(i => bottom[i]));
  }
  for (let index = 0; index < n; index += 1) {
    const next = (index + 1) % n;
    addFace([top[index], top[next], bottom[next], bottom[index]]);
  }
  return segments;
}
