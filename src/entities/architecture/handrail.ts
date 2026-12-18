// `TCH_HANDRAIL`: 3D rail polyline (points + bulges).
//
// Plain versions 1…2: version(byte) → type(byte; 100 carries a style handle)
// → closed(byte) → count(BS) → count × (3×BD point, BD bulge)
// → height(BD) → optional second height(BD) → spacing(BD) → two bytes.
//
// The rail is drawn as the path itself; post spacing/heights stay parameters.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { ArcPrimitive, Primitive, VendorRecord } from '../../abi/types.ts';

export interface RailVertex extends Point3 {
  /** Full sweep angle in radians (T30 stores the angle, not tan(bulge)). */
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

export function handRailPrimitives(
  data: HandRailData,
  reasons: Map<string, number>,
): Primitive[] {
  const points: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
  const segments = data.vertices.length - (data.closed ? 0 : 1);
  const hasArc = data.vertices.some(vertex => vertex.sweepAngle !== 0);
  if (!hasArc) {
    const outline = data.closed ? [...points, { ...points[0] }] : points;
    return outline.length >= 2 ? [{ kind: 0, points: outline }] : [];
  }
  const primitives: Primitive[] = [];
  const firstArc = data.vertices.findIndex(vertex => vertex.sweepAngle !== 0);
  const start = data.closed ? firstArc : -1;
  let run: Point3[] = [];
  for (let step = 0; step < segments; step += 1) {
    const index = data.closed
      ? (start + 1 + step) % data.vertices.length
      : step;
    const next = data.closed ? (index + 1) % data.vertices.length : index + 1;
    if (data.vertices[index].sweepAngle === 0) {
      if (run.length === 0) run.push(points[index]);
      run.push(points[next]);
      continue;
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
    const arc = sweepArc(points[index], points[next], data.vertices[index].sweepAngle);
    if (arc === null) {
      bump(reasons, 'vendor.tch.handrail_arc_invalid');
      return primitives;
    }
    primitives.push({ ...arc, cz: points[index].z });
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives;
}

function sweepArc(from: Point3, to: Point3, angle: number): ArcPrimitive | null {
  if (!Number.isFinite(angle) || angle === 0) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-12) return null;
  const radius = length / 2 / Math.sin(angle / 2);
  const height = radius * Math.cos(angle / 2);
  const cx = (from.x + to.x) / 2 - (dy / length) * height;
  const cy = (from.y + to.y) / 2 + (dx / length) * height;
  const startAngle = Math.atan2(from.y - cy, from.x - cx);
  if (![cx, cy, radius, startAngle, angle].every(Number.isFinite)) return null;
  return { kind: 2, cx, cy, cz: from.z, radius: Math.abs(radius), startAngle, sweep: angle };
}

function wireProfile(data: HandRailData): Array<{ x: number; y: number }> {
  if (data.type === 1) {
    return [
      { x: 0, y: 0 }, { x: 0, y: data.height },
      { x: -data.width, y: data.height }, { x: -data.width, y: 0 },
    ];
  }
  if (data.type === 2) {
    const top = data.height;
    const bottom = data.height - data.thickness;
    if (!(bottom >= 0) || !(data.width > 0)) return [];
    return [
      { x: 0, y: bottom }, { x: 0, y: top },
      { x: -data.width, y: top }, { x: -data.width, y: bottom },
    ];
  }
  if (data.type === 3) {
    if (!(data.width > 0)) return [];
    const radius = data.width * 0.5;
    const centerX = -data.width * 0.5;
    const centerY = data.height - radius;
    const sides = 16;
    const profile: Array<{ x: number; y: number }> = [];
    for (let index = 0; index < sides; index += 1) {
      const angle = index * (Math.PI * 2 / sides);
      profile.push({
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius,
      });
    }
    return profile;
  }
  return [];
}

function wirePathPoints(data: HandRailData): Point3[] {
  const vertices = data.vertices;
  if (vertices.length < 2) return [];
  const segmentCount = data.closed ? vertices.length : vertices.length - 1;
  const points: Point3[] = [];
  const addPoint = (point: Point3): void => {
    const previous = points[points.length - 1];
    if (previous && Math.hypot(previous.x - point.x, previous.y - point.y,
      previous.z - point.z) < 1e-9) return;
    points.push(point);
  };
  for (let segment = 0; segment < segmentCount; segment += 1) {
    const from = vertices[segment];
    const to = vertices[(segment + 1) % vertices.length];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const chord = Math.hypot(dx, dy);
    const angle = from.sweepAngle;
    addPoint({ x: from.x, y: from.y, z: from.z });
    if (angle === 0 || !(chord > 1e-9)) {
      addPoint({ x: to.x, y: to.y, z: to.z });
      continue;
    }
    const half = Math.abs(angle) / 2;
    const radius = chord / 2 / Math.sin(half);
    const toCentre = (chord / 2 / Math.tan(half)) * (angle > 0 ? 1 : -1);
    const cx = (from.x + to.x) / 2 - (dy / chord) * toCentre;
    const cy = (from.y + to.y) / 2 + (dx / chord) * toCentre;
    const startAngle = Math.atan2(from.y - cy, from.x - cx);
    const count = Math.max(2, Math.ceil(Math.abs(angle) / (Math.PI / 12)));
    for (let index = 1; index <= count; index += 1) {
      const ratio = index / count;
      const theta = startAngle + angle * ratio;
      addPoint({
        x: cx + Math.cos(theta) * Math.abs(radius),
        y: cy + Math.sin(theta) * Math.abs(radius),
        z: from.z + (to.z - from.z) * ratio,
      });
    }
  }
  return points;
}

export function handrailWireSegments(data: HandRailData): Array<[Point3, Point3]> {
  if (data.vertices.length < 2 || !(data.width > 0) || !(data.height > 0)) return [];
  const profile = wireProfile(data);
  const path = wirePathPoints(data);
  if (data.closed && path.length > 1) {
    const first = path[0];
    const last = path[path.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z) < 1e-9) {
      path.pop();
    }
  }
  if (profile.length < 2 || path.length < 2) return [];
  const shapeBaseX = data.alignment === 1
    ? -data.width
    : data.alignment === 0 ? -data.width / 2 : 0;
  const rings: Point3[][] = [];
  for (let index = 0; index < path.length; index += 1) {
    const point = path[index];
    const previous = path[index > 0 ? index - 1 : (data.closed ? path.length - 1 : 0)];
    const next = path[index + 1 < path.length ? index + 1 : (data.closed ? 0 : path.length - 1)];
    const tx = next.x - previous.x;
    const ty = next.y - previous.y;
    const length = Math.hypot(tx, ty);
    const nx = length > 1e-9 ? -ty / length : 0;
    const ny = length > 1e-9 ? tx / length : 0;
    rings.push(profile.map(vertex => ({
      x: point.x + nx * (vertex.x - shapeBaseX),
      y: point.y + ny * (vertex.x - shapeBaseX),
      z: point.z + vertex.y,
    })));
  }
  const segments: Array<[Point3, Point3]> = [];
  for (let row = 0; row < rings.length; row += 1) {
    const ring = rings[row];
    for (let column = 0; column < ring.length; column += 1) {
      segments.push([ring[column], ring[(column + 1) % ring.length]]);
      const nextRow = rings[(row + 1) % rings.length];
      if (row + 1 < rings.length || data.closed) {
        segments.push([ring[column], nextRow[column]]);
      }
    }
  }
  return segments;
}
