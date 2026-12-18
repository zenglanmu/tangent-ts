// `TCH_SPACE`: room boundary, number/name and the room metric block.
//
// The body is a plain base 6 record (the AC1027 sample agrees; the earlier
// "cipher only" note came from the reference reader). Official field order:
//
//   version(byte) → subtype(int16) → label point(3×BD)
//   → number(string) → name(string) → ten doubles
//   → boundary: closed(byte), count(BS),
//               count × (x raw double, y raw double, bulge BD)
//   → version > 1: flags(byte)
//
// The boundary is what makes a room visible; the ten doubles are the label and
// area metrics and are kept as parameters (they also feed the property panel).
// Every record is validated before anything is built, and a room without a
// usable boundary is refused by name rather than drawn as a stray label.

import { MAX_BULGE, MAX_POINT_ABS, reader } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { T20Streams } from '../../core/t20.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface SpaceVertex {
  x: number;
  y: number;
  bulge: number;
}

export interface SpaceData {
  version: number;
  /** Small integer stored before the label point (colour/enum in T30). */
  subtype: number;
  /** Label insertion point in world coordinates. */
  position: Point3;
  number: string;
  name: string;
  /** Ten class doubles after the two strings (label/area metrics). */
  metrics: number[];
  closed: boolean;
  vertices: SpaceVertex[];
  /** World height used for the room label. */
  labelHeight: number;
  /** Drawing scale from the base header. */
  scale: number;
}

const METRIC_COUNT = 10;

/** Parse and validate one `TCH_SPACE` body. */
export function parseSpace(
  record: VendorRecord,
  reasons: Map<string, number>,
): SpaceData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.space_header_mismatch');
    return null;
  }

  const version = main.readByte();
  if (version < 1 || version > 7) {
    bump(reasons, 'vendor.tch.space_unsupported_version');
    return null;
  }
  const subtype = main.readBitShort();
  const position = main.read3BitDouble();
  const number = readClassString(streams, reasons);
  const name = readClassString(streams, reasons);
  const metrics: number[] = [];
  let metricsRepaired = false;
  for (let index = 0; index < METRIC_COUNT; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value)) {
      // One real AC1027 room stores a NaN metric; the boundary that follows is
      // still valid, so keep the room and zero the unusable metric.
      metricsRepaired = true;
      metrics.push(0);
      continue;
    }
    metrics.push(value);
  }
  if (metricsRepaired) bump(reasons, 'vendor.tch.space_metrics_nan');

  const closedByte = main.readByte();
  if (closedByte !== 0 && closedByte !== 1) {
    bump(reasons, 'vendor.tch.space_boundary_layout');
    return null;
  }
  const count = main.readBitShort();
  if (count < 3 || count > 4096) {
    bump(reasons, 'vendor.tch.space_boundary_count');
    return null;
  }
  const vertices: SpaceVertex[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = main.readRawDouble();
    const y = main.readRawDouble();
    const bulge = main.readBitDouble();
    if (
      !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(bulge) ||
      Math.abs(x) > MAX_POINT_ABS || Math.abs(y) > MAX_POINT_ABS ||
      Math.abs(bulge) > MAX_BULGE
    ) {
      bump(reasons, 'vendor.tch.space_boundary_invalid');
      return null;
    }
    vertices.push({ x, y, bulge });
  }
  if (!finitePoint(position)) {
    bump(reasons, 'vendor.tch.space_geometry_invalid');
    return null;
  }
  if (vertices.length >= 3 && verticesHaveArea(vertices) === false) {
    bump(reasons, 'vendor.tch.space_boundary_degenerate');
    return null;
  }

  return {
    version,
    subtype,
    position,
    number,
    name,
    metrics,
    closed: closedByte === 1,
    vertices,
    labelHeight: labelHeight(metrics, scale),
    scale,
  };
}

/** Build the room outline and its label. */
export function spacePrimitives(data: SpaceData, reasons: Map<string, number>): Primitive[] {
  if (data.version === 4) return roomLabelPrimitives(data);
  if (data.version === 5) return roomAreaLabelPrimitives(data);
  bump(reasons, 'vendor.tch.space_version_pending');
  return legacySpacePrimitives(data, reasons);
}

/** Room number/name/area labels carried by the version-4 room body. */
function roomLabelPrimitives(data: SpaceData): Primitive[] {
  const scale = effectiveScale(data.scale);
  const height = 3 * scale;
  const step = height * 1.2;
  const primitives: Primitive[] = [];
  const number = data.number.trim();
  const name = data.name.trim();
  const area = formatArea(data.metrics[0]);
  if (number.length > 0) {
    primitives.push(labelText(data.position.x, data.position.y + step, data.position.z, height, `房间号:${data.number}`));
  }
  if (name.length > 0) {
    primitives.push(labelText(data.position.x, data.position.y, data.position.z, height, `房间名称:${data.name}`));
  }
  if (area.length > 0) {
    primitives.push(labelText(data.position.x, data.position.y - step, data.position.z, height, `面积:${area}`));
  }
  return primitives;
}

/** Room name/area labels carried by the version-5 room body. */
function roomAreaLabelPrimitives(data: SpaceData): Primitive[] {
  const scale = effectiveScale(data.scale);
  const primitives: Primitive[] = [];
  const nameHeight = 5 * scale;
  const areaHeight = 3.5 * scale;
  if (data.name.trim().length > 0) {
    primitives.push(labelText(data.position.x, data.position.y + 0.7 * nameHeight, data.position.z, nameHeight, data.name));
  }
  const area = formatArea(data.metrics[0]);
  if (area.length > 0) {
    primitives.push(labelText(data.position.x, data.position.y - 0.5 * nameHeight, data.position.z, areaHeight, area));
  }
  return primitives;
}

function labelText(x: number, y: number, z: number, height: number, text: string): Primitive {
  return { kind: 4, origin: { x, y, z }, height, rotation: 0, wrapWidth: 0, attachment: 5, text };
}

function formatArea(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '';
}

function effectiveScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 100;
}

/** 3D room faces as world-space wireframe primitives, one per face. */
export function spaceSpatialPrimitives(
  data: SpaceData,
  reasons?: Map<string, number>,
): Primitive[] {
  if (data.version !== 4) return [];
  if (data.vertices.length < 3) return [];
  if (data.vertices.some(vertex => vertex.bulge !== 0)) {
    if (reasons) bump(reasons, 'vendor.tch.space_bulge_pending');
  }
  const depth = 1.2 * effectiveScale(data.scale);
  const primitives: Primitive[] = [];
  const quad = (a: Point3, b: Point3, c: Point3, d: Point3): void => {
    const points: Point3[] = [];
    const edge = (from: Point3, to: Point3): void => {
      if (from.x === to.x && from.y === to.y && from.z === to.z) return;
      points.push(from, to);
    };
    edge(a, b); edge(b, c); edge(c, d); edge(d, a);
    if (points.length >= 2) primitives.push({ kind: 1, points });
  };
  const triangle = (a: Point3, b: Point3, c: Point3): void => {
    quad(a, b, c, a);
  };
  const top: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: 0 }));
  const bottom: Point3[] = top.map(point => ({ x: point.x, y: point.y, z: -depth }));
  const count = data.closed ? top.length : Math.max(0, top.length - 1);
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % top.length;
    quad(top[index], top[next], bottom[next], bottom[index]);
  }
  for (const face of triangulatePolygon(data.vertices, reasons)) {
    triangle(top[face[0]], top[face[1]], top[face[2]]);
  }
  for (const face of triangulatePolygon(data.vertices, reasons)) {
    triangle(bottom[face[0]], bottom[face[1]], bottom[face[2]]);
  }
  return primitives;
}

interface TriPoint {
  x: number;
  y: number;
  index: number;
}

const TRI_EPS = 1e-5;

function triCross(a: TriPoint, b: TriPoint, c: TriPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function triArea2(points: readonly TriPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

function triOnSegment(a: TriPoint, b: TriPoint, p: TriPoint): boolean {
  if (Math.abs(triCross(a, b, p)) >= 1e-4) return false;
  return p.x >= Math.min(a.x, b.x) - 1e-4 && p.x <= Math.max(a.x, b.x) + 1e-4 &&
    p.y >= Math.min(a.y, b.y) - 1e-4 && p.y <= Math.max(a.y, b.y) + 1e-4;
}

function triPointInside(points: readonly TriPoint[], x: number, y: number): boolean {
  let inside = false;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const probe: TriPoint = { x, y, index: -1 };
    if (triOnSegment(a, b, probe)) return false;
    if ((a.y > y) !== (b.y > y)) {
      const crossX = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x < crossX) inside = !inside;
    }
  }
  return inside;
}

function triProperIntersect(a: TriPoint, b: TriPoint, c: TriPoint, d: TriPoint): boolean {
  const orient = (p: TriPoint, q: TriPoint, r: TriPoint): number => {
    const value = triCross(p, q, r);
    return value > TRI_EPS ? 1 : value < -TRI_EPS ? -1 : 0;
  };
  return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

function triClean(points: readonly TriPoint[]): TriPoint[] {
  const out: TriPoint[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(point.x - last.x) <= TRI_EPS && Math.abs(point.y - last.y) <= TRI_EPS) continue;
    out.push(point);
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(first.x - last.x) <= TRI_EPS && Math.abs(first.y - last.y) <= TRI_EPS) out.pop();
  }
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let index = 0; index < out.length; index += 1) {
      const prev = out[(index + out.length - 1) % out.length];
      const current = out[index];
      const next = out[(index + 1) % out.length];
      if (Math.abs(triCross(prev, current, next)) <= TRI_EPS) {
        out.splice(index, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/** Triangulate a room cap: split on the first valid diagonal from the rightmost
 *  outer vertex, keeping sub-polygon order; degenerate caps fall back to a fan. */
function triangulatePolygon(
  vertices: readonly SpaceVertex[],
  reasons?: Map<string, number>,
): Array<[number, number, number]> {
  const faces: Array<[number, number, number]> = [];
  const suitable = (points: readonly TriPoint[], ia: number, ib: number): boolean => {
    const count = points.length;
    if (ia === ib) return false;
    if ((ia - ib + count) % count === 1 || (ib - ia + count) % count === 1) return false;
    const a = points[ia];
    const b = points[ib];
    if (!triPointInside(points, (a.x + b.x) / 2, (a.y + b.y) / 2)) return false;
    for (let index = 0; index < count; index += 1) {
      if (index === ia || index === ib) continue;
      if (triOnSegment(a, b, points[index])) return false;
    }
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count;
      if (index === ia || index === ib || next === ia || next === ib) continue;
      if (triProperIntersect(a, b, points[index], points[next])) return false;
    }
    return true;
  };
  const cut = (input: readonly TriPoint[], depth: number): void => {
    const points = triClean(input);
    if (points.length < 3) return;
    if (points.length === 3) {
      faces.push([points[0].index, points[1].index, points[2].index]);
      return;
    }
    if (triArea2(points) > 0) points.reverse();
    if (depth === 0) {
      let head = 0;
      let maxX = points[0].x;
      for (let index = 1; index < points.length; index += 1) {
        if (points[index].x > maxX) {
          maxX = points[index].x;
          head = index;
        }
      }
      if (head > 0) points.push(...points.splice(0, head));
    }
    const count = points.length;
    let split = false;
    for (let ai = 0; ai < count && !split; ai += 1) {
      for (let bi = ai + 2; bi < count; bi += 1) {
        if (!suitable(points, ai, bi)) continue;
        const first = points.slice(ai, bi + 1);
        const second = [...points.slice(bi), ...points.slice(0, ai + 1)];
        cut(first, depth + 1);
        cut(second, depth + 1);
        split = true;
        break;
      }
    }
    if (!split) {
      if (reasons) bump(reasons, 'vendor.tch.space_cap_triangulation_pending');
      for (let index = 1; index < count - 1; index += 1) {
        faces.push([points[0].index, points[index].index, points[index + 1].index]);
      }
    }
  };
  cut(vertices.map((vertex, index) => ({ x: vertex.x, y: vertex.y, index })), 0);
  return faces;
}

function legacySpacePrimitives(data: SpaceData, reasons: Map<string, number>): Primitive[] {
  const primitives: Primitive[] = [];
  const points: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: 0 }));
  const segments = data.vertices.length - (data.closed ? 0 : 1);
  const hasArc = data.vertices.some(vertex => vertex.bulge !== 0);
  if (!hasArc) {
    const outline = data.closed ? [...points, { ...points[0] }] : points;
    if (outline.length >= 2) primitives.push({ kind: 0, points: outline });
  } else {
    // Split the loop into straight runs and bulged arcs. A closed loop starts
    // right after an arc so a straight run never wraps across the seam.
    const firstArc = data.vertices.findIndex(vertex => vertex.bulge !== 0);
    const start = data.closed ? firstArc : -1;
    let run: Point3[] = [];
    for (let step = 0; step < segments; step += 1) {
      const index = data.closed
        ? (start + 1 + step) % data.vertices.length
        : step;
      const next = data.closed ? (index + 1) % data.vertices.length : index + 1;
      if (data.vertices[index].bulge === 0) {
        if (run.length === 0) run.push(points[index]);
        run.push(points[next]);
        continue;
      }
      if (run.length >= 2) primitives.push({ kind: 0, points: run });
      run = [];
      const arc = bulgeArc(points[index], points[next], data.vertices[index].bulge);
      if (arc === null) {
        bump(reasons, 'vendor.tch.space_arc_invalid');
        return primitives;
      }
      primitives.push(arc);
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
  }

  const label = data.name.trim().length > 0 ? data.name.trim() : data.number.trim();
  if (label.length > 0) {
    primitives.push({
      kind: 4,
      origin: { ...data.position },
      height: data.labelHeight,
      rotation: 0,
      wrapWidth: 0,
      attachment: 7,
      text: label,
    });
    if (data.number.trim().length > 0 && data.name.trim().length > 0) {
      primitives.push({
        kind: 4,
        origin: {
          x: data.position.x,
          y: data.position.y - data.labelHeight * 1.2,
          z: data.position.z,
        },
        height: data.labelHeight * 0.8,
        rotation: 0,
        wrapWidth: 0,
        attachment: 7,
        text: data.number.trim(),
      });
    }
  }
  return primitives;
}

/** Room label height: a stored paper height when the metrics carry one. */
function labelHeight(metrics: readonly number[], scale: number): number {
  // The metric block carries a paper text height (about 3.5 mm at 1:100); use
  // the value closest to that when present, otherwise a scale-relative default.
  let best: number | undefined;
  for (const value of metrics) {
    if (value < 1 || value > 10) continue;
    if (best === undefined || Math.abs(value - 3.5) < Math.abs(best - 3.5)) best = value;
  }
  const effectiveScale = Number.isFinite(scale) && scale > 0 ? scale : 100;
  return best === undefined ? effectiveScale * 3 : best * effectiveScale;
}

function readClassString(streams: T20Streams, reasons: Map<string, number>): string {
  try {
    if (streams.text.reader.remaining < 8) return '';
    return streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.space_text');
    return '';
  }
}

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  );
}

/** Reject a boundary whose vertices all sit on one line (zero enclosed area). */
function verticesHaveArea(vertices: readonly SpaceVertex[]): boolean {
  let area = 0;
  for (let index = 0; index < vertices.length; index += 1) {
    const a = vertices[index];
    const b = vertices[(index + 1) % vertices.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) > 1e-6;
}
