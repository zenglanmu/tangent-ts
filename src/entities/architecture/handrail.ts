// `TCH_HANDRAIL`: 3D rail polyline (points + sweep angles).
//
// Plain versions 1…2: version(byte) → type(byte; 100 carries a style handle)
// → closed(byte) → count(BS) → count × (3×BD point, BD sweep angle)
// → width(BD) → optional thickness(BD) → height(BD) → alignment(byte) → flags(byte).
//
// The 2D drawing offsets the base path into two side polylines; the 3D
// drawing sweeps the type 1/2/3 profile along the base path.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import {
  buildSweepMeshPrimitives, offsetPolyline2d, sampleSweepPolyline,
} from '../general/curve-mesh-plain.ts';
import type { SweepShape } from '../general/curve-mesh-plain.ts';
import { buildLineStair, parseLineStair } from './stair.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface RailVertex extends Point3 {
  /** Arc sweep angle in radians (0 = straight segment). */
  sweepAngle: number;
}

export interface HandRailData {
  version: number;
  type: number;
  closed: boolean;
  vertices: RailVertex[];
  width: number;
  /** Thickness field; version 1 has no thickness. */
  thickness: number;
  height: number;
  alignment: number;
  flags: number;
  scale: number;
}

interface Point2 { x: number; y: number }

/** Straight cut chord of an overlapping stair break section. */
export interface HandrailClipLine {
  from: Point2;
  to: Point2;
  reverse: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function clipLineForStair(record: VendorRecord): HandrailClipLine | null {
  if (record.className !== 'TCH_LINESTAIR') return null;
  let data;
  try {
    data = parseLineStair(record, new Map());
  } catch {
    return null;
  }
  if (!data) return null;
  const mode2d = data.breakMode & 0xf;
  if (mode2d !== 2 && mode2d !== 4) return null;
  const ascent = ((data.groundFlags ?? 0) & 2) !== 0;
  const length = (ascent ? data.steps : data.steps - 1) * data.tread;
  const dir = data.rotation + Math.PI / 2;
  const s0 = { x: data.x, y: data.y };
  const s1 = {
    x: data.x + Math.cos(data.rotation) * data.width,
    y: data.y + Math.sin(data.rotation) * data.width,
  };
  const from = {
    x: s0.x + Math.cos(dir) * data.breakStart * length,
    y: s0.y + Math.sin(dir) * data.breakStart * length,
  };
  const to = {
    x: s1.x + Math.cos(dir) * data.breakEnd * length,
    y: s1.y + Math.sin(dir) * data.breakEnd * length,
  };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let primitives: Primitive[] = [];
  try {
    primitives = buildLineStair(data);
  } catch {
    primitives = [];
  }
  for (const primitive of primitives) {
    if (primitive.kind !== 0 && primitive.kind !== 1) continue;
    for (const point of primitive.points) {
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    minX = Math.min(from.x, to.x); maxX = Math.max(from.x, to.x);
    minY = Math.min(from.y, to.y); maxY = Math.max(from.y, to.y);
  }
  return { from, to, reverse: mode2d === 4, minX, maxX, minY, maxY };
}

/** Collect stair break chords that can clip handrail side polylines. */
export function handrailStairClipLines(records: readonly VendorRecord[]): HandrailClipLine[] {
  const clips: HandrailClipLine[] = [];
  for (const record of records) {
    const clip = clipLineForStair(record);
    if (clip) clips.push(clip);
  }
  return clips;
}

function clipFirstPiece(points: readonly Point2[], clip: HandrailClipLine): Point2[] {
  if (points.length < 2) return points.map(point => ({ ...point }));
  const lx = clip.to.x - clip.from.x;
  const ly = clip.to.y - clip.from.y;
  const lineLength2 = lx * lx + ly * ly;
  if (!(lineLength2 > 1e-18)) return points.map(point => ({ ...point }));
  for (let index = 0; index + 1 < points.length; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const denom = dx * ly - dy * lx;
    if (Math.abs(denom) <= 1e-12) continue;
    const relativeX = a.x - clip.from.x;
    const relativeY = a.y - clip.from.y;
    const t = -(relativeX * ly - relativeY * lx) / denom;
    if (t < -1e-9 || t > 1 + 1e-9) continue;
    const hit = {
      x: a.x + dx * t,
      y: a.y + dy * t,
    };
    const u = ((hit.x - clip.from.x) * lx + (hit.y - clip.from.y) * ly) / lineLength2;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const out = points.slice(0, index + 1).map(point => ({ ...point }));
    const last = out[out.length - 1];
    if (Math.hypot(last.x - hit.x, last.y - hit.y) > 1e-9) out.push(hit);
    return out;
  }
  return points.map(point => ({ ...point }));
}

function clipSideByStair(points: readonly Point2[], clip: HandrailClipLine): Point2[] {
  if (!clip.reverse) return clipFirstPiece(points, clip);
  const reversed = [...points].reverse();
  const clipped = clipFirstPiece(reversed, clip);
  return clipped.reverse();
}

function boundsOverlap(
  sides: readonly (readonly Point2[])[],
  clip: HandrailClipLine,
): boolean {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const side of sides) {
    for (const point of side) {
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return false;
  const epsilon = 1e-6;
  return minX <= clip.maxX + epsilon && maxX >= clip.minX - epsilon &&
    minY <= clip.maxY + epsilon && maxY >= clip.minY - epsilon;
}

export function parseHandRail(
  record: VendorRecord,
  reasons: Map<string, number>,
): HandRailData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.handrail_header_mismatch');
    return null;
  }
  const polyVersion = main.readByte();
  if (polyVersion < 1 || polyVersion > 3) {
    bump(reasons, 'vendor.tch.handrail_unsupported_version');
    return null;
  }
  if (polyVersion === 3) {
    const key = main.readByte();
    if (key >= 16) {
      bump(reasons, 'vendor.tch.handrail_cipher_unsupported');
      return null;
    }
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.handrail_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.handrail_unsupported_version');
    return null;
  }
  const type = main.readByte();
  // Type 100 carries a hard-pointer style handle in the handle stream; the
  // handle stream is not consumed here, so the main cursor is unaffected.
  const closedByte = main.readByte();
  if (closedByte !== 0 && closedByte !== 1) {
    bump(reasons, 'vendor.tch.handrail_layout');
    return null;
  }
  const count = main.readBitShort();
  if (count < 2 || count > 8192) {
    bump(reasons, 'vendor.tch.handrail_vertex_count');
    return null;
  }
  const vertices: RailVertex[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    const sweepAngle = main.readBitDouble();
    if (
      ![point.x, point.y, point.z, sweepAngle].every(
        value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
      ) || Math.abs(sweepAngle) > MAX_BULGE
    ) {
      bump(reasons, 'vendor.tch.handrail_geometry_invalid');
      return null;
    }
    vertices.push({ ...point, sweepAngle });
  }
  const width = main.readBitDouble();
  const thickness = version > 1 ? main.readBitDouble() : 0;
  const height = main.readBitDouble();
  const alignment = main.readByte();
  const flags = main.readByte();
  if (![width, thickness, height].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.handrail_geometry_invalid');
    return null;
  }
  return {
    version, type, closed: closedByte === 1, vertices,
    width, thickness, height, alignment, flags, scale,
  };
}

function buildBaseline(data: HandRailData, reasons: Map<string, number>): Point2[] {
  let points: Point2[];
  const hasArc = data.vertices.some(vertex => vertex.sweepAngle !== 0);
  if (hasArc) {
    bump(reasons, 'vendor.tch.handrail_arc_plan_pending');
    points = sampleSweepPolyline(data.vertices, data.closed)
      .map(point => ({ x: point.x, y: point.y }));
  } else {
    points = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y }));
  }
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) points.pop();
  }
  if (!hasArc && points.length >= 3) {
    const compressed: Point2[] = [points[0]];
    for (let index = 1; index < points.length - 1; index += 1) {
      const previous = compressed[compressed.length - 1];
      const current = points[index];
      const next = points[index + 1];
      const ax = current.x - previous.x;
      const ay = current.y - previous.y;
      const bx = next.x - current.x;
      const by = next.y - current.y;
      const cross = ax * by - ay * bx;
      const dot = ax * bx + ay * by;
      const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
      if (scale > 1e-12 && Math.abs(cross) <= 1e-9 * scale && dot > 0) continue;
      compressed.push(current);
    }
    compressed.push(points[points.length - 1]);
    points = compressed;
  }
  return points;
}

function sideOffsets(data: HandRailData): [number, number] {
  if (data.alignment === 1) return [0, data.width];
  if (data.alignment === 2) return [-data.width, 0];
  return [-data.width * 0.5, data.width * 0.5];
}

export function handRailPrimitives(
  data: HandRailData,
  reasons: Map<string, number>,
  clips: readonly HandrailClipLine[] = [],
): Primitive[] {
  if ((data.flags & 1) === 0) return [];
  const baseline = buildBaseline(data, reasons);
  if (baseline.length < 2) return [];
  const offsets = sideOffsets(data);
  let sides = offsets.map(offset => offsetPolyline2d(baseline, data.closed, offset));
  let stairClipped = false;
  if (!data.closed && clips.length > 0) {
    for (const clip of clips) {
      if (!boundsOverlap(sides, clip)) continue;
      sides = sides.map(side => clipSideByStair(side, clip));
      stairClipped = true;
    }
  }
  const primitives: Primitive[] = [];
  for (const side of sides) {
    const points: Point3[] = side.map(point => ({ x: point.x, y: point.y, z: 0 }));
    if (data.closed && points.length > 0) points.push({ ...points[0] });
    if (points.length >= 2) primitives.push({ kind: 0, points });
  }
  if (!data.closed && sides[0].length >= 2 && sides[1].length >= 2) {
    const first = sides[0];
    const second = sides[1];
    if (stairClipped) {
      primitives.push({
        kind: 1,
        points: [
          { x: second[0].x, y: second[0].y, z: 0 },
          { x: first[0].x, y: first[0].y, z: 0 },
        ],
      });
      return primitives;
    }
    primitives.push({
      kind: 1,
      points: [
        { x: second[second.length - 1].x, y: second[second.length - 1].y, z: 0 },
        { x: first[first.length - 1].x, y: first[first.length - 1].y, z: 0 },
      ],
    });
    primitives.push({
      kind: 1,
      points: [
        { x: first[0].x, y: first[0].y, z: 0 },
        { x: second[0].x, y: second[0].y, z: 0 },
      ],
    });
  }
  if (!stairClipped) bump(reasons, 'vendor.tch.handrail_stair_clip_pending');
  return primitives;
}

function handrailProfile(data: HandRailData): SweepShape | null {
  if (!(data.width > 0) || !(data.height > 0)) return null;
  const width = data.width;
  const height = data.height;
  if (data.type === 1) {
    return {
      closed: true,
      vertices: [
        { x: 0, y: 0, sweepAngle: 0 },
        { x: 0, y: height, sweepAngle: 0 },
        { x: -width, y: height, sweepAngle: 0 },
        { x: -width, y: 0, sweepAngle: 0 },
      ],
    };
  }
  if (data.type === 2) {
    const bottom = height - data.thickness;
    if (!(bottom >= 0)) return null;
    return {
      closed: true,
      vertices: [
        { x: 0, y: bottom, sweepAngle: 0 },
        { x: 0, y: height, sweepAngle: 0 },
        { x: -width, y: height, sweepAngle: 0 },
        { x: -width, y: bottom, sweepAngle: 0 },
      ],
    };
  }
  if (data.type === 3) {
    return {
      closed: true,
      vertices: [
        { x: 0, y: height - width * 0.5, sweepAngle: Math.PI },
        { x: -width, y: height - width * 0.5, sweepAngle: Math.PI },
      ],
    };
  }
  return null;
}

export function handrailSpatialPrimitives(
  data: HandRailData,
  reasons: Map<string, number>,
): Primitive[] {
  if ((data.flags & 2) === 0) return [];
  if (data.vertices.length < 2) return [];
  const shape = handrailProfile(data);
  if (shape === null) {
    bump(reasons, 'vendor.tch.handrail_profile_unsupported');
    return [];
  }
  const shapeBaseX = data.alignment === 1
    ? -data.width
    : data.alignment === 0 ? -data.width * 0.5 : 0;
  const base = data.vertices.map(vertex => ({
    x: vertex.x, y: vertex.y, z: vertex.z, sweepAngle: vertex.sweepAngle,
  }));
  return buildSweepMeshPrimitives(
    base,
    data.closed,
    shape,
    { x: shapeBaseX, y: 0 },
    reasons,
    'vendor.tch.handrail',
  );
}

export function handrailWireSegments(
  data: HandRailData,
  reasons: Map<string, number> = new Map(),
): Array<[Point3, Point3]> {
  const primitives = handrailSpatialPrimitives(data, reasons);
  const segments: Array<[Point3, Point3]> = [];
  for (const primitive of primitives) {
    if (primitive.kind !== 1) continue;
    for (let index = 0; index + 1 < primitive.points.length; index += 2) {
      segments.push([primitive.points[index], primitive.points[index + 1]]);
    }
  }
  return segments;
}
