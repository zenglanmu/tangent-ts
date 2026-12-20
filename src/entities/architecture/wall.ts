// `TCH_WALL`: base-6 protected geometry and opening-driven side/jamb cuts.
import { MAX_POINT_ABS, reader } from '../../core/bit-reader.ts';
import { readVariableText } from '../../core/t20.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { add, bump } from '../../core/diagnostics.ts';
import type { OpeningCut } from './opening.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const WALL_GEOMETRY_BYTES = 84;

export interface WallData {
  start: Point3; end: Point3; left: number; right: number; height: number;
  joins: number[]; openings: number; length: number;
  angle: number; material: number; insulation: number;
  /** Stored wall kind: 3 is the virtual wall (centerline only). */
  kind?: number;
  /** Stored wall option bits: 0x10 profile, 0x20/0x40 side insulation. */
  flags?: number;
  /** Drawing scale from the base-6 header (provenance, not applied here). */
  scale: number;
  /** TCH base version: 6 for the plain layout, 14 for the T30 v21 layout. */
  base?: number;
  /** TCH class version (12 for the base-14 wall). */
  classVersion?: number;
  /** Stored patch count (handle-stream slots sit before the trailing slots). */
  patches?: number;
  /** Connection handles decoded from the record handle stream. */
  handles?: WallHandles;
}

export interface WallHandles {
  startColumn?: bigint;
  endColumn?: bigint;
  leftStart?: bigint;
  rightStart?: bigint;
  leftEnd?: bigint;
  rightEnd?: bigint;
}

export interface WallPlanColumn {
  vertices: ReadonlyArray<{ x: number; y: number; bulge: number }>;
}

export interface WallPlanContext {
  walls?: ReadonlyMap<bigint, WallData>;
  columns?: ReadonlyMap<bigint, WallPlanColumn>;
}

export function parseWall(record: VendorRecord, reasons: Map<string, number>): WallData | null {
  return parseWallAt(record, reasons, false)?.data ?? null;
}

/**
 * Parse the wall fields and optionally stop before the record end.
 *
 * `TCH_CURTAIN_WALL` embeds the full `TDbWall` body and then appends its own
 * fields to the same stream, so the wall parser must be able to stop at the
 * wall's signature and hand the cursor back. The default path keeps the exact
 * end check used by `TCH_WALL`.
 */
export function parseWallAt(
  record: VendorRecord,
  reasons: Map<string, number>,
  allowTrailing: boolean,
): { data: WallData; main: ReturnType<typeof reader> } | null {
  if (isBase14Record(record)) {
    if (allowTrailing) {
      // `TCH_CURTAIN_WALL` appends its own fields after TDbWall; the base-14
      // curtain layout has no fixture and stays explicitly pending.
      bump(reasons, 'vendor.tch.wall_base14_curtain_unsupported');
      return null;
    }
    return parseWallBase14(record, reasons);
  }
  const main = reader(record.main, record.mainBits, record.mainSkipBits);

  const base = main.readByte();
  if (base === 4) {
    const legacy = parseWallBase4(main, reasons);
    if (legacy && !allowTrailing) {
      legacy.handles = decodeWallHandles(record, legacy.openings, legacy.patches ?? 0);
    }
    return legacy ? { data: legacy, main } : null;
  }
  if (base !== 6 && base !== 5) {
    bump(reasons, 'vendor.tch.wall_unsupported_base');
    return null;
  }
  const scale = main.readBitDouble();
  const headerShort = main.readBitShort();
  const headerByte = main.readByte();
  const headerBits = main.readBits(2);
  const headerRaw = main.readRawShort();
  const mark = main.readByte();
  const key = main.readByte();
  if (mark !== 7 && mark !== 8 && mark !== 9) {
    // 147 real AC1027 walls carry mark 0x40; the surrounding header is intact
    // but the protected-geometry variant is not decoded yet.
    bump(reasons, 'vendor.tch.wall_mark_unsupported');
    return null;
  }
  if (
    !Number.isFinite(scale) ||
    scale <= 0 ||
    headerShort !== 0 ||
    headerByte !== 3 ||
    headerBits !== 0 ||
    headerRaw !== 512
  ) {
    bump(reasons, 'vendor.tch.wall_header_mismatch');
    return null;
  }

  const protectedBytes = new Uint8Array(WALL_GEOMETRY_BYTES);
  for (let index = 0; index < WALL_GEOMETRY_BYTES; index += 1) {
    protectedBytes[index] = main.readByte();
  }
  unprotect(protectedBytes, mark, key);

  const geometry = new DataView(protectedBytes.buffer);
  const start = geometryPoint(geometry, 0);
  const end = geometryPoint(geometry, 24);
  const angle = geometry.getFloat64(48, true);
  const flags = geometry.getUint32(56, true);
  const left = geometry.getFloat64(60, true);
  const right = geometry.getFloat64(68, true);
  const height = geometry.getFloat64(76, true);
  if (!wallGeometryValid(start, end, angle, left, right, height)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return null;
  }
  if (angle !== 0 && !(Math.abs(angle) > 1e-9 && Math.abs(angle) < 2 * Math.PI - 1e-9)) {
    bump(reasons, 'vendor.tch.wall_arc_unsupported');
    return null;
  }
  if ((flags & 0x10) !== 0) {
    bump(reasons, 'vendor.tch.wall_profile_unsupported');
    return null;
  }

  const kind = main.readByte();
  const openings = main.readBitShort();
  const material = main.readByte();
  const patches = main.readByte();
  const insulation = main.readBitDouble();
  const joins = [
    main.readBitDouble(),
    main.readBitDouble(),
    main.readBitDouble(),
    main.readBitDouble(),
  ];
  const signatureByte = main.readByte();
  const signatureBits = main.readBits(3);
  // R2004 walls carry one inline string after the signature (MiniCAD
  // `ReadVariableText`); the value is not used by the display builder.
  if (record.dwgVersion < 1021) readVariableText(main, record.dwgVersion);
  // Trailing bytes are padding (observed 0) for a standalone wall. A curtain
  // wall appends its own fields, so the caller keeps the cursor instead.
  if (!allowTrailing) {
    while (main.remaining >= 8) main.readByte();
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.wall_layout_mismatch');
      return null;
    }
  }
  if (signatureByte !== 0 || signatureBits !== 2) {
    bump(reasons, 'vendor.tch.wall_layout_mismatch');
    return null;
  }
  if (openings < 0 || openings > 1024 || patches > 1) {
    bump(reasons, 'vendor.tch.wall_layout_mismatch');
    return null;
  }
  if (!Number.isFinite(insulation) || !joins.every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return null;
  }

  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const joinLimit = length + 2 * (left + right);
  if (!joins.every(join => Math.abs(join) < joinLimit)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return null;
  }
  const data: WallData = {
    start, end, left, right, height, joins, openings, length, angle, material,
    insulation, scale, kind, flags, patches,
  };
  if (!allowTrailing) {
    data.handles = decodeWallHandles(record, openings, patches);
  }
  return { data, main };
}


/**
 * Base-14 (`save version 21`) wall body: TEntityBase header, then TDbWall
 * class version 12, save version byte, start/end point3d, angle, flags, the
 * two side widths and height; the remaining fields (openings, material,
 * insulation, joins) are encrypted text strings in the same order.
 */
function parseWallBase14(
  record: VendorRecord,
  reasons: Map<string, number>,
): { data: WallData; main: ReturnType<typeof reader> } | null {
  const stream = openBase14(record);
  const main = stream.main;
  const classVersion = main.readByte();
  if (classVersion !== 12) {
    bump(reasons, 'vendor.tch.wall_unsupported_version');
    return null;
  }
  const saveVersion = main.readByte();
  if (saveVersion < 17) {
    bump(reasons, 'vendor.tch.wall_unsupported_version');
    return null;
  }
  const start = readBase14Point3d(main, saveVersion);
  const end = readBase14Point3d(main, saveVersion);
  const angle = stream.nextDouble();
  const flags = stream.nextInt();
  const left = stream.nextDouble();
  const right = stream.nextDouble();
  const height = stream.nextDouble();
  // Six soft-pointer ids and the trailing lists live in the handle stream;
  // they do not move the main/text cursors.
  const kind = stream.nextInt();
  if ((flags & 0x10) !== 0) {
    bump(reasons, 'vendor.tch.wall_profile_unsupported');
    return null;
  }
  const openings = stream.nextInt();
  const material = stream.nextInt();
  const patches = stream.nextInt();
  const insulation = stream.nextDouble();
  const joins = [
    stream.nextDouble(),
    stream.nextDouble(),
    stream.nextDouble(),
    stream.nextDouble(),
  ];
  if (!wallGeometryValid(start, end, angle, left, right, height)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return null;
  }
  if (angle !== 0 && !(Math.abs(angle) > 1e-9 && Math.abs(angle) < 2 * Math.PI - 1e-9)) {
    bump(reasons, 'vendor.tch.wall_arc_unsupported');
    return null;
  }
  if (openings < 0 || openings > 1024 || patches < 0 || patches > 1) {
    bump(reasons, 'vendor.tch.wall_layout_mismatch');
    return null;
  }
  if (!Number.isFinite(insulation) || !joins.every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return null;
  }
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const joinLimit = length + 2 * (left + right);
  if (!joins.every(join => Math.abs(join) < joinLimit)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return null;
  }
  return {
    data: {
      start, end, left, right, height, joins, openings, length, angle, material,
      insulation, scale: stream.scale, base: 14, classVersion, kind, flags,
      patches,
    },
    main,
  };
}

function readWallHandleValues(record: VendorRecord): bigint[] | null {
  if (record.handleBits < 8) return null;
  try {
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    const values: bigint[] = [];
    while (handles.remaining >= 8) {
      const start = handles.position;
      try {
        const value = handles.readHandle(record.handle);
        if (handles.position > handles.bitLength) {
          handles.position = start;
          break;
        }
        values.push(value);
      } catch {
        handles.position = start;
        break;
      }
    }
    return values;
  } catch {
    return null;
  }
}

function decodeWallHandles(
  record: VendorRecord,
  openings: number,
  patches: number,
): WallHandles | undefined {
  const values = readWallHandleValues(record);
  if (!values) return undefined;
  const classEnd = values.length - 6 - patches - openings;
  if (classEnd < 6 || classEnd > values.length) return undefined;
  const slots = values.slice(classEnd - 6, classEnd);
  return {
    startColumn: slots[0],
    endColumn: slots[1],
    leftStart: slots[2],
    rightStart: slots[3],
    leftEnd: slots[4],
    rightEnd: slots[5],
  };
}

interface WallPlanPoint { x: number; y: number }

function wallSideFacePoint(wall: WallData, side: number, t: number): Point3 {
  const ux = (wall.end.x - wall.start.x) / wall.length;
  const uy = (wall.end.y - wall.start.y) / wall.length;
  const nx = -uy;
  const ny = ux;
  const baseX = wall.start.x + ux * t;
  const baseY = wall.start.y + uy * t;
  const z = wall.start.z + (wall.end.z - wall.start.z) * (wall.length > 1e-9 ? t / wall.length : 0);
  if (side === 0) {
    return { x: baseX + nx * wall.left, y: baseY + ny * wall.left, z };
  }
  return { x: baseX - nx * wall.right, y: baseY - ny * wall.right, z };
}

function wallLineIntersection(
  a: WallPlanPoint, b: WallPlanPoint,
  c: WallPlanPoint, d: WallPlanPoint,
): (WallPlanPoint & { u: number; v: number }) | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  const magnitude = Math.hypot(rx, ry) * Math.hypot(sx, sy);
  if (!(magnitude > 1e-12) || Math.abs(den) <= 1e-6 * magnitude) return null;
  const qx = c.x - a.x;
  const qy = c.y - a.y;
  const u = (qx * sy - qy * sx) / den;
  const v = (qx * ry - qy * rx) / den;
  return { x: a.x + u * rx, y: a.y + u * ry, u, v };
}

function wallPointOnSegmentDistance(point: WallPlanPoint, a: WallPlanPoint, b: WallPlanPoint): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const length = Math.hypot(vx, vy);
  if (!(length > 1e-12)) return Math.hypot(point.x - a.x, point.y - a.y);
  return Math.abs(vx * (point.y - a.y) - vy * (point.x - a.x)) / length;
}

function wallPointInOrOnPolygon(poly: readonly WallPlanPoint[], point: WallPlanPoint): boolean {
  let inside = false;
  for (let index = 0, previous = poly.length - 1; index < poly.length; previous = index, index += 1) {
    const a = poly[previous];
    const b = poly[index];
    if (wallPointOnSegmentDistance(point, a, b) <= 1e-3) {
      const dot = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) /
        Math.max(1e-12, (b.x - a.x) ** 2 + (b.y - a.y) ** 2);
      if (dot >= -1e-6 && dot <= 1 + 1e-6) return true;
    }
    if (((b.y > point.y) !== (a.y > point.y)) &&
        (point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x)) {
      inside = !inside;
    }
  }
  return inside;
}

function clipWallSpanByPolygon(
  tStart: number,
  tEnd: number,
  pointAt: (t: number) => Point3,
  poly: readonly WallPlanPoint[],
): Array<[number, number]> {
  if (!(tEnd > tStart + 1e-9) || poly.length < 3) return [[tStart, tEnd]];
  const a = pointAt(tStart);
  const b = pointAt(tEnd);
  const split: number[] = [tStart, tEnd];
  for (let index = 0; index < poly.length; index += 1) {
    const c = poly[index];
    const d = poly[(index + 1) % poly.length];
    const hit = wallLineIntersection(a, b, c, d);
    if (hit) {
      if (hit.v >= -1e-6 && hit.v <= 1 + 1e-6 && hit.u > 1e-9 && hit.u < 1 - 1e-9) {
        split.push(tStart + (tEnd - tStart) * hit.u);
      }
      continue;
    }
    if (wallPointOnSegmentDistance(c, a, b) <= 1e-3 &&
        wallPointOnSegmentDistance(d, a, b) <= 1e-3) {
      for (const point of [c, d]) {
        const u = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) /
          Math.max(1e-12, (b.x - a.x) ** 2 + (b.y - a.y) ** 2);
        if (u > 1e-9 && u < 1 - 1e-9) split.push(tStart + (tEnd - tStart) * u);
      }
    }
  }
  split.sort((left, right) => left - right);
  const unique: number[] = [];
  for (const value of split) {
    if (!unique.length || value - unique[unique.length - 1] > 1e-6) unique.push(value);
  }
  const kept: Array<[number, number]> = [];
  for (let index = 0; index + 1 < unique.length; index += 1) {
    const lo = unique[index];
    const hi = unique[index + 1];
    if (!(hi > lo + 1e-9)) continue;
    const middle = pointAt((lo + hi) / 2);
    if (!wallPointInOrOnPolygon(poly, middle)) kept.push([lo, hi]);
  }
  return kept;
}

function extendWallSideRange(
  wall: WallData,
  side: number,
  start: number,
  end: number,
  context: WallPlanContext | undefined,
): { start: number; end: number } {
  const handles = wall.handles;
  if (!handles || !context?.walls) return { start, end };
  const tolerance = Math.max(5, wall.length * 0.01);
  const ux = (wall.end.x - wall.start.x) / wall.length;
  const uy = (wall.end.y - wall.start.y) / wall.length;
  let extendedStart = start;
  let extendedEnd = end;
  const extend = (
    handle: bigint | undefined,
    wallPoint: Point3,
    atStart: boolean,
  ): void => {
    if (!handle) return;
    const neighbor = context.walls?.get(handle);
    if (!neighbor) return;
    const meeting = atStart ? neighbor.end : neighbor.start;
    const near = Math.hypot(meeting.x - wallPoint.x, meeting.y - wallPoint.y) <= tolerance;
    if (!near) return;
    const p1 = wallSideFacePoint(wall, side, 0);
    const p2 = wallSideFacePoint(wall, side, wall.length);
    const q1 = wallSideFacePoint(neighbor, side, 0);
    const q2 = wallSideFacePoint(neighbor, side, neighbor.length);
    const hit = wallLineIntersection(p1, p2, q1, q2);
    if (!hit) return;
    const t = (hit.x - wall.start.x) * ux + (hit.y - wall.start.y) * uy;
    if (atStart && t < extendedStart - 1e-6) extendedStart = t;
    if (!atStart && t > extendedEnd + 1e-6) extendedEnd = t;
  };
  extend(side === 0 ? handles.leftStart : handles.rightStart, wall.start, true);
  extend(side === 0 ? handles.leftEnd : handles.rightEnd, wall.end, false);
  return { start: extendedStart, end: extendedEnd };
}

/** Build the wall body, splitting both sides around merged opening intervals. */
export function wallPrimitives(
  data: WallData,
  openings: readonly OpeningCut[],
  reasons: Map<string, number>,
  context?: WallPlanContext,
): Primitive[] {
  if (data.kind === 3) {
    const center = wallCenterlinePrimitive(data);
    return center ? [center] : [];
  }
  if (((data.flags ?? 0) & 0x60) !== 0) {
    bump(reasons, 'vendor.tch.wall_insulation_side_pending');
  }
  if (data.handles && !context) {
    bump(reasons, 'vendor.tch.wall_plan_native_side_pending');
  }
  if (data.angle !== 0) {
    bump(reasons, 'vendor.tch.wall_plan_native_side_pending');
    return wallArcPrimitives(data, openings, reasons);
  }
  const { start, end, left, right, joins, length } = data;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const p0 = {
    x: start.x + nx * left + ux * joins[0],
    y: start.y + ny * left + uy * joins[0],
    z: start.z,
  };
  const p1 = {
    x: end.x + nx * left - ux * joins[1],
    y: end.y + ny * left - uy * joins[1],
    z: end.z,
  };
  const p2 = {
    x: end.x - nx * right - ux * joins[3],
    y: end.y - ny * right - uy * joins[3],
    z: end.z,
  };
  const p3 = {
    x: start.x - nx * right + ux * joins[2],
    y: start.y - ny * right + uy * joins[2],
    z: start.z,
  };

  const tol = 1e-6;
  const leftFrom = joins[0];
  const leftTo = length - joins[1];
  const rightFrom = joins[2];
  const rightTo = length - joins[3];

  const intervals: Array<[number, number]> = [];
  let used = 0;
  for (const opening of openings) {
    const t = (opening.x - start.x) * ux + (opening.y - start.y) * uy;
    const lo = Math.max(0, t - opening.width / 2);
    const hi = Math.min(length, t + opening.width / 2);
    if (hi - lo > 1e-9) {
      intervals.push([lo, hi]);
      used += 1;
    }
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const cuts: Array<[number, number]> = [];
  for (const interval of intervals) {
    const last = cuts[cuts.length - 1];
    if (last && interval[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], interval[1]);
    else cuts.push([interval[0], interval[1]]);
  }
  if (used > 0) add(reasons, 'vendor.tch.opening_cuts', used);
  if (data.openings > 0 && used === 0) bump(reasons, 'vendor.tch.wall_openings_unmatched');

  const columns: WallPlanColumn[] = [];
  const seenColumns = new Set<bigint>();
  for (const handle of [data.handles?.startColumn, data.handles?.endColumn]) {
    if (!handle || seenColumns.has(handle)) continue;
    seenColumns.add(handle);
    const column = context?.columns?.get(handle);
    if (!column) continue;
    if (column.vertices.some(vertex => Math.abs(vertex.bulge) > 1e-9)) {
      bump(reasons, 'vendor.tch.wall_column_clip_pending');
      continue;
    }
    columns.push(column);
  }

  const points: Point3[] = [];
  for (const side of [0, 1]) {
    const baseFrom = side === 0 ? leftFrom : rightFrom;
    const baseTo = side === 0 ? leftTo : rightTo;
    const range = extendWallSideRange(data, side, baseFrom, baseTo, context);
    if (!(range.end > range.start + tol)) continue;
    const spans: Array<[number, number]> = [];
    let cursor = range.start;
    for (const [cutLo, cutHi] of cuts) {
      if (cutHi <= cursor || cutLo >= range.end) continue;
      if (cutLo > cursor + tol) spans.push([cursor, Math.min(cutLo, range.end)]);
      cursor = Math.max(cursor, cutHi);
    }
    if (cursor < range.end - tol) spans.push([cursor, range.end]);
    const pointAt = (t: number): Point3 => wallSideFacePoint(data, side, t);
    for (const [spanLo, spanHi] of spans) {
      let pieces: Array<[number, number]> = [[spanLo, spanHi]];
      for (const column of columns) {
        const poly = column.vertices.map(vertex => ({ x: vertex.x, y: vertex.y }));
        const next: Array<[number, number]> = [];
        for (const [lo, hi] of pieces) {
          next.push(...clipWallSpanByPolygon(lo, hi, pointAt, poly));
        }
        pieces = next;
        if (!pieces.length) break;
      }
      for (const [lo, hi] of pieces) {
        if (hi > lo + tol) points.push(pointAt(lo), pointAt(hi));
      }
    }
  }

  const jambFrom = Math.max(leftFrom, rightFrom);
  const jambTo = Math.min(leftTo, rightTo);
  for (const [c0, c1] of cuts) {
    for (const t of [c0, c1]) {
      if (t > jambFrom + tol && t < jambTo - tol) {
        points.push(wallSideFacePoint(data, 0, t), wallSideFacePoint(data, 1, t));
      }
    }
  }
  const hasHandles = data.handles !== undefined;
  const connectedStart = hasHandles && Boolean(data.handles?.leftStart || data.handles?.rightStart);
  const connectedEnd = hasHandles && Boolean(data.handles?.leftEnd || data.handles?.rightEnd);
  const flags = data.flags ?? 0;
  const terminalStart = !hasHandles || !connectedStart || (flags & 0x2000) !== 0;
  const terminalEnd = !hasHandles || !connectedEnd || (flags & 0x4000) !== 0;
  if (terminalStart) points.push(p0, p3);
  if (terminalEnd) points.push(p1, p2);
  return [{ kind: 1, points }];
}

export interface WallArcGeometry {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  sweep: number;
  direction: number;
  leftRadius: number;
  rightRadius: number;
}

/** Shared circular geometry for a wall whose stored included angle is non-zero. */
export function wallArcGeometry(wall: WallData): WallArcGeometry | null {
  if (wall.angle === 0) return null;
  const theta = wall.angle;
  const half = Math.abs(theta) / 2;
  const sinHalf = Math.sin(half);
  if (!(sinHalf > 1e-9) || !(wall.length > 1e-9) || !(wall.height > 0)) return null;
  const radius = wall.length / (2 * sinHalf);
  const direction = Math.sign(theta);
  const rise = radius * Math.cos(half) * direction;
  const cx = (wall.start.x + wall.end.x) / 2 -
    ((wall.end.y - wall.start.y) / wall.length) * rise;
  const cy = (wall.start.y + wall.end.y) / 2 +
    ((wall.end.x - wall.start.x) / wall.length) * rise;
  const startAngle = Math.atan2(wall.start.y - cy, wall.start.x - cx);
  const sweep = Math.abs(theta);
  const leftRadius = direction > 0 ? radius - wall.left : radius + wall.left;
  const rightRadius = direction > 0 ? radius + wall.right : radius - wall.right;
  const values = [cx, cy, radius, startAngle, sweep, leftRadius, rightRadius];
  if (!values.every(Number.isFinite) || !(leftRadius > 1e-6) || !(rightRadius > 1e-6)) {
    return null;
  }
  return { cx, cy, radius, startAngle, sweep, direction, leftRadius, rightRadius };
}

/** Centerline curve used by the virtual-wall branch (no wall thickness extrusion). */
export function wallCenterlinePrimitive(wall: WallData): Primitive | null {
  const values = [
    wall.start.x, wall.start.y, wall.start.z,
    wall.end.x, wall.end.y, wall.end.z,
  ];
  if (!values.every(Number.isFinite)) return null;
  if (wall.angle === 0) {
    return { kind: 1, points: [{ ...wall.start }, { ...wall.end }] };
  }
  const arc = wallArcGeometry(wall);
  if (!arc) return null;
  return {
    kind: 2, cx: arc.cx, cy: arc.cy, cz: wall.start.z,
    radius: arc.radius, startAngle: arc.startAngle, sweep: arc.direction * arc.sweep,
  };
}

export interface WallOpeningSpec {
  position: Point3;
  width: number;
  height: number;
  kind?: number;
  topOffset?: number;
}

export interface WallViewGeometry {
  primitives: Primitive[];
  pending: Map<string, number>;
}

type WallSideCurve =
  | { kind: 'line'; start: Point3; end: Point3; from: number; to: number }
  | {
      kind: 'arc'; cx: number; cy: number; radius: number;
      startAngle: number; sweep: number; z: number;
      startOff: number; endOff: number;
    };

function wallSideCurves(wall: WallData): { left: WallSideCurve; right: WallSideCurve } | null {
  if (wall.angle !== 0) {
    const arc = wallArcGeometry(wall);
    if (!arc) return null;
    const sideArc = (radius: number, startJoin: number, endJoin: number): WallSideCurve => {
      let startOff = startJoin / radius;
      let endOff = arc.sweep - endJoin / radius;
      if (!(endOff > startOff + 1e-9)) {
        startOff = 0;
        endOff = arc.sweep;
      }
      const startAngle = arc.startAngle + arc.direction * startOff;
      const endAngle = arc.startAngle + arc.direction * endOff;
      return {
        kind: 'arc', cx: arc.cx, cy: arc.cy, radius, z: wall.start.z,
        startAngle, sweep: endAngle - startAngle, startOff, endOff,
      };
    };
    return {
      left: sideArc(arc.leftRadius, wall.joins[0] ?? 0, wall.joins[1] ?? 0),
      right: sideArc(arc.rightRadius, wall.joins[2] ?? 0, wall.joins[3] ?? 0),
    };
  }
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) return null;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const z = wall.start.z;
  const joins = wall.joins;
  const leftFrom = joins[0] ?? 0;
  const leftTo = length - (joins[1] ?? 0);
  const rightFrom = joins[2] ?? 0;
  const rightTo = length - (joins[3] ?? 0);
  const at = (x: number, y: number, side: number, along: number): Point3 => ({
    x: x + nx * side + ux * along,
    y: y + ny * side + uy * along,
    z,
  });
  return {
    left: {
      kind: 'line',
      start: at(wall.start.x, wall.start.y, wall.left, leftFrom),
      end: at(wall.end.x, wall.end.y, wall.left, leftTo - length),
      from: leftFrom, to: leftTo,
    },
    right: {
      kind: 'line',
      start: at(wall.start.x, wall.start.y, -wall.right, rightFrom),
      end: at(wall.end.x, wall.end.y, -wall.right, rightTo - length),
      from: rightFrom, to: rightTo,
    },
  };
}

function wallSidePointAt(curve: WallSideCurve, length: number, t: number): Point3 {
  if (curve.kind === 'line') {
    const span = curve.to - curve.from;
    if (Math.abs(span) < 1e-9) return { ...curve.start };
    const k = (Math.min(Math.max(t, curve.from), curve.to) - curve.from) / span;
    return {
      x: curve.start.x + (curve.end.x - curve.start.x) * k,
      y: curve.start.y + (curve.end.y - curve.start.y) * k,
      z: curve.start.z,
    };
  }
  const k = length > 1e-9 ? Math.min(Math.max(t / length, 0), 1) : 0;
  const angle = curve.startAngle + curve.sweep * k;
  return {
    x: curve.cx + Math.cos(angle) * curve.radius,
    y: curve.cy + Math.sin(angle) * curve.radius,
    z: curve.z,
  };
}

function bumpPending(pending: Map<string, number>, code: string): void {
  pending.set(code, (pending.get(code) ?? 0) + 1);
}

interface WallFaceOpening {
  t0: number;
  t1: number;
  lo: number;
  hi: number;
}

/**
 * Side-face edge set for a straight wall. Each long side face is split into
 * triangles; the emitted wireframe keeps those face edges without changing
 * the end caps or opening frames.
 */
function pushStraightSideFaceEdges(
  side: WallSideCurve,
  wallLength: number,
  z0: number,
  z1: number,
  openings: readonly WallFaceOpening[],
  linePoints: Point3[],
  pending: Map<string, number>,
): void {
  if (side.kind !== 'line') return;
  const at = (t: number, z: number): Point3 => {
    const point = wallSidePointAt(side, wallLength, t);
    return { x: point.x, y: point.y, z };
  };
  const edge = (a: Point3, b: Point3): void => {
    if (Math.abs(a.x - b.x) <= 1e-9 &&
        Math.abs(a.y - b.y) <= 1e-9 &&
        Math.abs(a.z - b.z) <= 1e-9) {
      return;
    }
    linePoints.push(a, b);
  };
  const triangle = (a: Point3, b: Point3, c: Point3): void => {
    edge(a, b);
    edge(b, c);
    edge(c, a);
  };
  const startBottom = at(side.from, z0);
  const startTop = at(side.from, z1);
  const endBottom = at(side.to, z0);
  const endTop = at(side.to, z1);
  if (openings.length === 0) {
    edge(startBottom, endTop);
    return;
  }
  if (openings.some(opening => opening.t1 <= side.from + 1e-9 || opening.t0 >= side.to - 1e-9)) {
    bumpPending(pending, 'wall_face_triangulation_pending');
    return;
  }
  const lo = openings[0].lo;
  const hi = openings[0].hi;
  if (openings.some(opening =>
    Math.abs(opening.lo - lo) > 1e-6 || Math.abs(opening.hi - hi) > 1e-6)) {
    bumpPending(pending, 'wall_face_triangulation_pending');
    return;
  }
  const sorted = [...openings].sort((a, b) => a.t0 - b.t0);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const firstLow = at(first.t0, lo);
  const firstHigh = at(first.t0, hi);
  const lastLow = at(last.t1, lo);
  const lastHigh = at(last.t1, hi);
  triangle(startBottom, firstLow, firstHigh);
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    const previousLow = at(previous.t1, lo);
    const previousHigh = at(previous.t1, hi);
    const currentLow = at(current.t0, lo);
    const currentHigh = at(current.t0, hi);
    triangle(previousHigh, currentLow, currentHigh);
    triangle(currentLow, previousHigh, previousLow);
  }
  triangle(lastLow, firstLow, startBottom);
  triangle(lastLow, startBottom, endBottom);
  triangle(endBottom, lastHigh, lastLow);
  triangle(endTop, firstHigh, lastHigh);
  triangle(lastHigh, endBottom, endTop);
  triangle(startTop, startBottom, firstHigh);
  triangle(firstHigh, endTop, startTop);
}

/**
 * World-space extrusion wireframe for a wall, including opening cut frames on
 * both wall faces. Native face triangulation is not representable as line
 * primitives, so the unique wall/opening edges are emitted instead.
 */
export function wallViewGeometry(
  wall: WallData,
  openings: readonly WallOpeningSpec[],
): WallViewGeometry {
  const pending = new Map<string, number>();
  const arcs: Primitive[] = [];
  const linePoints: Point3[] = [];
  if (!(wall.height > 1e-9) || !Number.isFinite(wall.height) ||
      ![wall.start.x, wall.start.y, wall.start.z, wall.end.x, wall.end.y, wall.end.z]
        .every(Number.isFinite)) {
    bumpPending(pending, 'wall_height_rejected');
    return { primitives: [], pending };
  }
  if (wall.kind === 3) {
    const center = wallCenterlinePrimitive(wall);
    return { primitives: center ? [center] : [], pending };
  }
  const flags = wall.flags ?? 0;
  if ((flags & 0x60) !== 0) bumpPending(pending, 'wall_insulation_side_pending');
  if ((flags & 0x10) !== 0) bumpPending(pending, 'wall_profile_branch_pending');
  const curves = wallSideCurves(wall);
  if (!curves) {
    bumpPending(pending, 'wall_geometry_invalid');
    return { primitives: [], pending };
  }
  const z0 = wall.start.z;
  const z1 = z0 + wall.height;
  const arc = wall.angle !== 0 ? wallArcGeometry(wall) : null;

  if (!arc) {
    const left = curves.left;
    const right = curves.right;
    if (left.kind !== 'line' || right.kind !== 'line') {
      bumpPending(pending, 'wall_geometry_invalid');
      return { primitives: [], pending };
    }
    const base: Point3[] = [left.start, left.end, right.end, right.start];
    for (let index = 0; index < 4; index += 1) {
      const a = base[index];
      const b = base[(index + 1) % 4];
      linePoints.push(
        { x: a.x, y: a.y, z: z0 }, { x: b.x, y: b.y, z: z0 },
        { x: a.x, y: a.y, z: z1 }, { x: b.x, y: b.y, z: z1 },
        { x: a.x, y: a.y, z: z0 }, { x: a.x, y: a.y, z: z1 },
      );
    }
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const faceOpenings: WallFaceOpening[] = [];
    for (const opening of openings) {
      if (opening.kind === 5) bumpPending(pending, 'wall_corner_window_branch_pending');
      if (opening.kind === 3) bumpPending(pending, 'wall_opening_kind3_branch_pending');
      if (!(opening.width > 0) || !(opening.height > 0) ||
          ![opening.position.x, opening.position.y, opening.position.z, opening.height]
            .every(Number.isFinite)) {
        bumpPending(pending, 'wall_opening_cut_pending');
        continue;
      }
      const t = (opening.position.x - wall.start.x) * ux +
        (opening.position.y - wall.start.y) * uy;
      const t0 = Math.max(0, t - opening.width / 2);
      const t1 = Math.min(length, t + opening.width / 2);
      if (!(t1 > t0 + 1e-9)) continue;
      const openLo = Math.max(z0, opening.position.z);
      const openHi = Math.min(z1, opening.position.z + opening.height);
      if (!(openHi > openLo + 1e-9)) {
        bumpPending(pending, 'wall_opening_cut_pending');
        continue;
      }
      const lA = wallSidePointAt(left, length, t0);
      const lB = wallSidePointAt(left, length, t1);
      const rA = wallSidePointAt(right, length, t0);
      const rB = wallSidePointAt(right, length, t1);
      faceOpenings.push({ t0, t1, lo: openLo, hi: openHi });
      const frame: Point3[] = [];
      for (const [a, b] of [[lA, lB], [rA, rB]] as const) {
        frame.push(
          { x: a.x, y: a.y, z: openLo }, { x: b.x, y: b.y, z: openLo },
          { x: a.x, y: a.y, z: openHi }, { x: b.x, y: b.y, z: openHi },
          { x: a.x, y: a.y, z: openLo }, { x: a.x, y: a.y, z: openHi },
          { x: b.x, y: b.y, z: openLo }, { x: b.x, y: b.y, z: openHi },
        );
      }
      for (const [a, b] of [[lA, rA], [lB, rB]] as const) {
        frame.push(
          { x: a.x, y: a.y, z: openLo }, { x: b.x, y: b.y, z: openLo },
          { x: a.x, y: a.y, z: openHi }, { x: b.x, y: b.y, z: openHi },
        );
      }
      linePoints.push(...frame);
    }
    if (openings.length > 0 && faceOpenings.length !== openings.length) {
      bumpPending(pending, 'wall_face_triangulation_pending');
    }
    const wallLength = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    for (const side of [left, right]) {
      pushStraightSideFaceEdges(
        side, wallLength, z0, z1, faceOpenings, linePoints, pending,
      );
    }
    if ((flags & 0x400) !== 0) {
      const topWedge = (center: Point3, a: Point3, b: Point3): void => {
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const span = Math.hypot(vx, vy);
        if (!(span > 1e-9)) return;
        const distance = Math.abs(vx * (center.y - a.y) - vy * (center.x - a.x)) / span;
        if (!(distance > 1e-6)) return;
        linePoints.push(
          { x: center.x, y: center.y, z: z1 }, { x: a.x, y: a.y, z: z1 },
          { x: center.x, y: center.y, z: z1 }, { x: b.x, y: b.y, z: z1 },
        );
      };
      topWedge(wall.start, base[0], base[3]);
      topWedge(wall.end, base[1], base[2]);
    }
  } else {
    bumpPending(pending, 'wall_face_triangulation_pending');
    const left = curves.left;
    const right = curves.right;
    if (left.kind !== 'arc' || right.kind !== 'arc') {
      bumpPending(pending, 'wall_geometry_invalid');
      return { primitives: [], pending };
    }
    for (const side of [left, right]) {
      arcs.push({ kind: 2, cx: side.cx, cy: side.cy, cz: z0, radius: side.radius, startAngle: side.startAngle, sweep: side.sweep });
      arcs.push({ kind: 2, cx: side.cx, cy: side.cy, cz: z1, radius: side.radius, startAngle: side.startAngle, sweep: side.sweep });
      for (const angle of [side.startAngle, side.startAngle + side.sweep]) {
        const x = side.cx + Math.cos(angle) * side.radius;
        const y = side.cy + Math.sin(angle) * side.radius;
        linePoints.push({ x, y, z: z0 }, { x, y, z: z1 });
      }
    }
    for (const opening of openings) {
      if (opening.kind === 5) bumpPending(pending, 'wall_corner_window_branch_pending');
      if (opening.kind === 3) bumpPending(pending, 'wall_opening_kind3_branch_pending');
      if (!(opening.width > 0) || !(opening.height > 0) ||
          ![opening.position.x, opening.position.y, opening.position.z, opening.height]
            .every(Number.isFinite)) {
        bumpPending(pending, 'wall_opening_cut_pending');
        continue;
      }
      const phi = Math.atan2(opening.position.y - arc.cy, opening.position.x - arc.cx);
      let along = arc.direction > 0 ? phi - arc.startAngle : arc.startAngle - phi;
      along = ((along % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (along > arc.sweep + 1e-9) continue;
      const half = opening.width / (2 * arc.radius);
      const lo = Math.max(0, along - half);
      const hi = Math.min(arc.sweep, along + half);
      if (!(hi > lo + 1e-9)) continue;
      const openLo = Math.max(z0, opening.position.z);
      const openHi = Math.min(z1, opening.position.z + opening.height);
      if (!(openHi > openLo + 1e-9)) {
        bumpPending(pending, 'wall_opening_cut_pending');
        continue;
      }
      for (const side of [left, right]) {
        const sLo = Math.max(lo, Math.min(side.startOff, side.endOff));
        const sHi = Math.min(hi, Math.max(side.startOff, side.endOff));
        if (!(sHi > sLo + 1e-9)) continue;
        const angleLo = arc.startAngle + arc.direction * sLo;
        const angleHi = arc.startAngle + arc.direction * sHi;
        const sweep = angleHi - angleLo;
        arcs.push({ kind: 2, cx: side.cx, cy: side.cy, cz: openLo, radius: side.radius, startAngle: angleLo, sweep });
        arcs.push({ kind: 2, cx: side.cx, cy: side.cy, cz: openHi, radius: side.radius, startAngle: angleLo, sweep });
        for (const angle of [angleLo, angleHi]) {
          const x = side.cx + Math.cos(angle) * side.radius;
          const y = side.cy + Math.sin(angle) * side.radius;
          linePoints.push({ x, y, z: openLo }, { x, y, z: openHi });
        }
      }
      for (const alongValue of [lo, hi]) {
        const angle = arc.startAngle + arc.direction * alongValue;
        const leftX = arc.cx + Math.cos(angle) * arc.leftRadius;
        const leftY = arc.cy + Math.sin(angle) * arc.leftRadius;
        const rightX = arc.cx + Math.cos(angle) * arc.rightRadius;
        const rightY = arc.cy + Math.sin(angle) * arc.rightRadius;
        linePoints.push(
          { x: leftX, y: leftY, z: openLo }, { x: rightX, y: rightY, z: openLo },
          { x: leftX, y: leftY, z: openHi }, { x: rightX, y: rightY, z: openHi },
        );
      }
    }
  }
  const primitives: Primitive[] = [...arcs];
  if (linePoints.length >= 2) primitives.push({ kind: 1, points: linePoints });
  return { primitives, pending };
}

/**
 * Arc wall body from the same protected geometry block.
 *
 * `TchWall` stores the included angle in the geometry block (straight walls
 * store 0). The centre is the unique point that puts `start` and `end` on a
 * circle of the given sweep, which is the same relation DWG bulges use. The
 * two wall faces are the concentric arcs at `R - left` and `R + right`
 * (mirrored for a clockwise sweep), and openings cut angular intervals instead
 * of chord intervals.
 */
function wallArcPrimitives(
  data: WallData,
  openings: readonly OpeningCut[],
  reasons: Map<string, number>,
): Primitive[] {
  const { start, end, left, right, angle, length } = data;
  const theta = angle;
  const half = Math.abs(theta) / 2;
  const sinHalf = Math.sin(half);
  if (!(sinHalf > 1e-9)) {
    bump(reasons, 'vendor.tch.wall_arc_unsupported');
    return [];
  }
  const radius = length / (2 * sinHalf);
  const height = radius * Math.cos(half) * Math.sign(theta);
  const cx = (start.x + end.x) / 2 - ((end.y - start.y) / length) * height;
  const cy = (start.y + end.y) / 2 + ((end.x - start.x) / length) * height;
  const direction = Math.sign(theta);
  const startAngle = Math.atan2(start.y - cy, start.x - cx);
  const sweep = Math.abs(theta);
  // Positive sweep is counter-clockwise: the left face points at the centre.
  const outerRadius = direction > 0 ? radius + right : radius + left;
  const innerRadius = direction > 0 ? radius - left : radius - right;
  if (![cx, cy, radius, startAngle, sweep, outerRadius, innerRadius].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return [];
  }
  if (!(innerRadius > 1e-6) || !(outerRadius > innerRadius)) {
    bump(reasons, 'vendor.tch.wall_geometry_invalid');
    return [];
  }

  const cuts: Array<[number, number]> = [];
  let used = 0;
  for (const opening of openings) {
    const dx = opening.x - cx;
    const dy = opening.y - cy;
    const phi = Math.atan2(dy, dx);
    let along = direction > 0 ? phi - startAngle : startAngle - phi;
    along = ((along % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (along > sweep + 1e-9) continue;
    const halfAngle = opening.width / 2 / radius;
    const lo = Math.max(0, along - halfAngle);
    const hi = Math.min(sweep, along + halfAngle);
    if (hi - lo > 1e-9) {
      cuts.push([lo, hi]);
      used += 1;
    }
  }
  cuts.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const interval of cuts) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], interval[1]);
    else merged.push([interval[0], interval[1]]);
  }
  if (used > 0) add(reasons, 'vendor.tch.opening_cuts', used);
  if (data.openings > 0 && used === 0) bump(reasons, 'vendor.tch.wall_openings_unmatched');

  const primitives: Primitive[] = [];
  const spans: Array<[number, number]> = [];
  let cursor = 0;
  for (const [lo, hi] of merged) {
    if (lo > cursor + 1e-9) spans.push([cursor, lo]);
    cursor = Math.max(cursor, hi);
  }
  if (cursor < sweep - 1e-9) spans.push([cursor, sweep]);

  for (const [from, to] of spans) {
    const fromAngle = startAngle + direction * from;
    const span = direction * (to - from);
    primitives.push({
      kind: 2, cx, cy, cz: start.z,
      radius: outerRadius, startAngle: fromAngle, sweep: span,
    });
    primitives.push({
      kind: 2, cx, cy, cz: start.z,
      radius: innerRadius, startAngle: fromAngle, sweep: span,
    });
  }
  // End caps and jamb lines at every cut boundary.
  const angles: number[] = [startAngle, startAngle + direction * sweep];
  for (const [lo, hi] of merged) {
    angles.push(startAngle + direction * lo, startAngle + direction * hi);
  }
  const points: Point3[] = [];
  for (const a of angles) {
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    points.push(
      { x: cx + ux * innerRadius, y: cy + uy * innerRadius, z: start.z },
      { x: cx + ux * outerRadius, y: cy + uy * outerRadius, z: start.z },
    );
  }
  if (points.length >= 2) primitives.push({ kind: 1, points });
  return primitives;
}

function unprotect(bytes: Uint8Array, mark: number, key: number): void {
  for (let index = 0; index < bytes.length; index += 1) {
    let value = bytes[index];
    if (mark === 7) value = ((value << 4) | (value >>> 4)) & 0xff;
    bytes[index] = value ^ key;
  }
}

function geometryPoint(view: DataView, offset: number): Point3 {
  return {
    x: view.getFloat64(offset, true),
    y: view.getFloat64(offset + 8, true),
    z: view.getFloat64(offset + 16, true),
  };
}

function wallGeometryValid(
  start: Point3,
  end: Point3,
  angle: number,
  left: number,
  right: number,
  height: number,
): boolean {
  const values = [start.x, start.y, start.z, end.x, end.y, end.z, angle, left, right, height];
  if (!values.every(value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS)) {
    return false;
  }
  if (left < 0 || right < 0 || left + right <= 0 || height <= 0) return false;
  return Math.hypot(end.x - start.x, end.y - start.y) >= 1e-6;
}

// ---------------------------------------------------------------------------
// TCH_COLUMN (base version 6, plain `ReadTchBase` v5 layout)
// ---------------------------------------------------------------------------

/** Base-4 (legacy T20) wall geometry: T20 header then TDbWall v4..7 fields. */
function parseWallBase4(
  main: ReturnType<typeof reader>,
  reasons: Map<string, number>,
): WallData | null {
  try {
    const scale = main.readBitDouble();
    main.readBitDouble(); // angle
    const flags = main.readByte();
    if ((flags & 1) !== 0) main.readByte();
    if ((flags & 2) !== 0) main.readByte();
    const classVersion = main.readByte();
    if (classVersion < 4 || classVersion > 7) {
      bump(reasons, 'vendor.tch.wall_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    main.readBitDouble(); // bulge
    const wallFlags = main.readBitLong(); // wall option bits
    const left = main.readBitDouble();
    const right = main.readBitDouble();
    const height = main.readBitDouble();
    if (![start.x, start.y, start.z, end.x, end.y, end.z, left, right, height]
      .every(Number.isFinite) || left < 0 || right < 0 || left + right <= 0 || !(height > 0)) {
      bump(reasons, 'vendor.tch.wall_geometry_invalid');
      return null;
    }
    if ((wallFlags & 0x10) !== 0) {
      bump(reasons, 'vendor.tch.wall_profile_unsupported');
      return null;
    }
    // Old class versions keep the same logical tail as the newer wall body:
    // kind, opening count, material, patch count, insulation and four join
    // offsets, followed by the layout signature.
    const kind = main.readByte();
    const openings = main.readBitShort();
    const material = main.readByte();
    const patches = main.readByte();
    const insulation = main.readBitDouble();
    const joins = [
      main.readBitDouble(),
      main.readBitDouble(),
      main.readBitDouble(),
      main.readBitDouble(),
    ];
    const signatureByte = main.readByte();
    const signatureBits = main.readBits(3);
    if (signatureByte !== 0 || signatureBits !== 2) {
      bump(reasons, 'vendor.tch.wall_layout_mismatch');
      return null;
    }
    if (!Number.isFinite(insulation) || !joins.every(Number.isFinite) ||
        openings < 0 || openings > 1024 || patches < 0 || patches > 1) {
      bump(reasons, 'vendor.tch.wall_layout_mismatch');
      return null;
    }
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const joinLimit = length + 2 * (left + right);
    if (!joins.every(join => Math.abs(join) < joinLimit)) {
      bump(reasons, 'vendor.tch.wall_geometry_invalid');
      return null;
    }
    return {
      start, end, left, right, height, joins, openings, length,
      angle: 0, material, insulation, scale, kind, flags: wallFlags, patches,
    };
  } catch {
    bump(reasons, 'vendor.tch.wall_header_mismatch');
    return null;
  }
}
