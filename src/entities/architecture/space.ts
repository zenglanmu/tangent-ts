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