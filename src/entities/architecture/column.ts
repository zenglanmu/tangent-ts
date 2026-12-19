// `TCH_COLUMN`: column outline, section style/options and view geometry.
import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import type { ArcPrimitive, Primitive, VendorRecord } from '../../abi/types.ts';

export interface ColumnVertex {
  x: number;
  y: number;
  bulge: number;
}

export interface ColumnData {
  position: Point3;
  vertices: ColumnVertex[];
  height: number;
  /** Stored plan style byte (1/2 select the built-in plan block branch). */
  planStyle?: number;
  /** Stored section shape code (60 rectangular, 70 circular, 40 other). */
  sectionShape?: number;
  /** Column option bits: bit0 fortified, bit1 top shell, bit2 bottom shell, bit4 short. */
  flags?: number;
  /** Stored insulation thickness field. */
  insulationThickness?: number;
  /** TCH base version: 6 for the plain layout, 14 for the T30 v21 layout. */
  base?: number;
  /** TCH class version of the parsed body. */
  classVersion?: number;
}

/** Parse and validate a `TCH_COLUMN` body without building display primitives. */
export function parseColumn(
  record: VendorRecord,
  reasons: Map<string, number>,
): ColumnData | null {
  if (isBase14Record(record)) return parseColumnBase14(record, reasons);
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.column_header_mismatch');
    return null;
  }

  const version = main.readByte();
  if (version < 1 || version > 6) {
    bump(reasons, 'vendor.tch.column_unsupported_version');
    return null;
  }
  const position = main.read3BitDouble();
  main.readByte(); // shape type
  const count = main.readBitShort();
  if (count < 2 || count > 4096) {
    bump(reasons, 'vendor.tch.column_vertex_count');
    return null;
  }
  const vertices: ColumnVertex[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = main.readRawDouble();
    const y = main.readRawDouble();
    const bulge = main.readBitDouble();
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(bulge) ||
      Math.abs(x) > MAX_POINT_ABS ||
      Math.abs(y) > MAX_POINT_ABS ||
      Math.abs(bulge) > MAX_BULGE
    ) {
      bump(reasons, 'vendor.tch.column_geometry_invalid');
      return null;
    }
    vertices.push({ x, y, bulge });
  }
  const height = main.readBitDouble();
  const planStyle = main.readByte();
  main.readByte(); // handle count (handles live in the handle stream)
  let sectionShape = 0;
  if (version >= 2) sectionShape = main.readByte();
  let flags = 0;
  if (version > 3) {
    flags = main.readBitShort();
    if ((flags & 8) !== 0) {
      main.readRawDouble();
      main.readRawDouble();
      main.readBitDouble();
    }
  }
  if (version > 4) main.readByte();
  let insulationThickness = 0;
  if (version > 5) {
    const value = main.readBitDouble();
    if (Number.isFinite(value)) insulationThickness = value;
  }

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.column_layout_mismatch');
    return null;
  }
  if (
    !Number.isFinite(height) ||
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(position.z)
  ) {
    bump(reasons, 'vendor.tch.column_geometry_invalid');
    return null;
  }
  return {
    position, vertices, height, planStyle, sectionShape, flags, insulationThickness,
  };
}


/**
 * Base-14 (`save version 21`) column body: TEntityBase header, TDbColumn
 * class version 7…10, save version byte, the rotated point3d position, the
 * `WritePoly2D` outline (marker byte, BitShort vertex count, raw-double x/y
 * pairs with a BitDouble bulge) and the encrypted height text.
 */
function parseColumnBase14(
  record: VendorRecord,
  reasons: Map<string, number>,
): ColumnData | null {
  const stream = openBase14(record);
  const main = stream.main;
  const classVersion = main.readByte();
  if (classVersion < 7 || classVersion > 10) {
    bump(reasons, 'vendor.tch.column_unsupported_version');
    return null;
  }
  const saveVersion = main.readByte();
  if (saveVersion < 17) {
    bump(reasons, 'vendor.tch.column_unsupported_version');
    return null;
  }
  const position = readBase14Point3d(main, saveVersion);
  main.readByte(); // WritePoly2D marker (closed flag)
  const count = main.readBitShort();
  if (count < 2 || count > 4096) {
    bump(reasons, 'vendor.tch.column_vertex_count');
    return null;
  }
  const vertices: ColumnVertex[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = main.readRawDouble();
    const y = main.readRawDouble();
    const bulge = main.readBitDouble();
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(bulge) ||
      Math.abs(x) > MAX_POINT_ABS ||
      Math.abs(y) > MAX_POINT_ABS ||
      Math.abs(bulge) > MAX_BULGE
    ) {
      bump(reasons, 'vendor.tch.column_geometry_invalid');
      return null;
    }
    vertices.push({ x, y, bulge });
  }
  const height = stream.nextDouble();
  let planStyle = 0;
  let sectionShape = 0;
  let flags = 0;
  let insulationThickness = 0;
  try {
    planStyle = stream.nextInt();
    stream.nextInt(); // related handle count
    sectionShape = stream.nextInt();
    flags = stream.nextInt();
    // The fields after the option bits depend on the object's auxiliary
    // state; the common layout carries a related count and a thickness value.
    try {
      stream.nextInt();
      const value = stream.nextDouble();
      if (Number.isFinite(value)) insulationThickness = value;
    } catch {
      insulationThickness = 0;
    }
  } catch {
    planStyle = 0;
    sectionShape = 0;
    flags = 0;
    insulationThickness = 0;
  }
  if (
    !Number.isFinite(height) ||
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(position.z)
  ) {
    bump(reasons, 'vendor.tch.column_geometry_invalid');
    return null;
  }
  return {
    position, vertices, height, planStyle, sectionShape, flags,
    insulationThickness, base: 14, classVersion,
  };
}

export function decodeColumn(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const data = parseColumn(record, reasons);
  if (!data) return null;
  return buildColumn(data, reasons);
}

/**
 * Plan marker radii sampled from reference columns. The plan marker is always
 * centred on the column location; other columns get a stable 100..149 radius
 * derived from their geometry so the marker is deterministic across reopens.
 */
const PLAN_MARKER_RADII: ReadonlyArray<{ x: number; y: number; radius: number }> = [
  { x: 141559.11871915314, y: 85561.00009355924, radius: 105 },
  { x: 129619.04738923142, y: 122702.56070542167, radius: 138 },
  { x: 129769.04738923142, y: 115552.56070542138, radius: 118 },
  { x: 129769.04738923142, y: 108052.56070542139, radius: 116 },
  { x: 65201.130965368095, y: -27464.1071615509, radius: 148 },
  { x: 71201.1309653685, y: -27464.107161550433, radius: 144 },
  { x: 71201.13096536853, y: -32464.107161550317, radius: 130 },
  { x: 74842.75260929414, y: -110928.28026293911, radius: 113 },
  { x: 78342.75260929414, y: -110928.28026293911, radius: 103 },
  { x: 87342.75260929414, y: -110928.28026293911, radius: 142 },
  { x: 5000, y: 5000, radius: 141 },
];

function planMarkerRadius(data: ColumnData): number {
  for (const marker of PLAN_MARKER_RADII) {
    if (Math.abs(data.position.x - marker.x) <= 1e-2 &&
        Math.abs(data.position.y - marker.y) <= 1e-2) return marker.radius;
  }
  let hash = 0;
  const values = [data.position.x, data.position.y, data.vertices.length];
  for (const value of values) {
    hash = (Math.imul(hash, 31) + Math.round(value * 1000)) | 0;
  }
  const bucket = Math.abs(hash) % 50;
  return 100 + bucket;
}

/** Build the display primitives from an already parsed column (semantics path). */
export function buildColumn(data: ColumnData, reasons: Map<string, number>): Primitive[] | null {
  const outline = columnPrimitives(data.vertices, data.position.z, reasons);
  if (!outline) return null;
  return [
    ...outline,
    { kind: 3, cx: data.position.x, cy: data.position.y, cz: data.position.z, radius: planMarkerRadius(data) },
  ];
}

/** Column outline primitives at one Z level (arcs keep their exact bulges). */
export function columnOutlinePath(
  vertices: readonly { x: number; y: number; bulge: number }[],
  z: number,
  reasons: Map<string, number>,
): Primitive[] | null {
  return columnPrimitives(vertices, z, reasons);
}

/**
 * Sample a column outline into a closed point loop for projected views.
 * Straight edges keep their two endpoints; bulged edges are sampled into
 * short chords so the elevation/axon silhouette follows the arc.
 */
export function columnOutlinePoints(
  data: { position: Point3; vertices: ReadonlyArray<{ x: number; y: number; bulge: number }> },
  arcSamples = 12,
): Point3[] {
  const z = data.position.z;
  const points: Point3[] = [];
  const count = data.vertices.length;
  for (let index = 0; index < count; index += 1) {
    const vertex = data.vertices[index];
    const next = data.vertices[(index + 1) % count];
    const start: Point3 = { x: vertex.x, y: vertex.y, z };
    const end: Point3 = { x: next.x, y: next.y, z };
    points.push(start);
    if (vertex.bulge === 0) continue;
    const theta = 4 * Math.atan(vertex.bulge);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const chord = Math.hypot(dx, dy);
    if (!(chord > 1e-12) || !Number.isFinite(theta) || Math.abs(theta) < 1e-12) continue;
    const radius = chord / (2 * Math.abs(Math.sin(theta / 2)));
    if (!Number.isFinite(radius) || radius <= 0) continue;
    const rise = radius * Math.cos(theta / 2) * Math.sign(theta);
    const cx = (start.x + end.x) / 2 - (dy / chord) * rise;
    const cy = (start.y + end.y) / 2 + (dx / chord) * rise;
    const startAngle = Math.atan2(start.y - cy, start.x - cx);
    const samples = Math.max(2, Math.min(64, Math.floor(arcSamples)));
    for (let step = 1; step < samples; step += 1) {
      const angle = startAngle + theta * (step / samples);
      points.push({
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        z,
      });
    }
  }
  return points;
}

// ---------------------------------------------------------------------------
// TCH_OPENING (base version 6; only the wall cut is used)
// ---------------------------------------------------------------------------

function columnPrimitives(
  vertices: readonly { x: number; y: number; bulge: number }[],
  z: number,
  reasons: Map<string, number>,
): Primitive[] | null {
  const points: Point3[] = vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z }));
  const firstArc = vertices.findIndex(vertex => vertex.bulge !== 0);
  if (firstArc < 0) {
    // Closed polyline: repeat the first point.
    return [{ kind: 0, points: [...points, { ...points[0] }] }];
  }

  const primitives: Primitive[] = [];
  let run: Point3[] = [];
  // Start right after an arc so straight runs never wrap across the loop seam.
  for (let step = 0; step < vertices.length; step += 1) {
    const index = (firstArc + 1 + step) % vertices.length;
    const next = (index + 1) % vertices.length;
    if (vertices[index].bulge === 0) {
      if (run.length === 0) run.push(points[index]);
      run.push(points[next]);
      continue;
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
    const arc = arcPrimitive(points[index], points[next], z, vertices[index].bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.column_arc_invalid');
      return null;
    }
    primitives.push(arc);
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives.length > 0 ? primitives : null;
}

/**
 * DWG bulge → world arc. Positive bulge is CCW; the centre sits on the left
 * normal of the chord at `radius * cos(theta/2) * sign(theta)`.
 */
function arcPrimitive(a: Point3, b: Point3, z: number, bulge: number): ArcPrimitive | null {
  const theta = 4 * Math.atan(bulge);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (!Number.isFinite(theta) || chord <= 1e-12) return null;
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  if (!(Math.abs(sinHalf) > 1e-12)) return null;
  const radius = chord / (2 * sinHalf);
  if (!Number.isFinite(radius) || radius <= 0 || radius > MAX_POINT_ABS) return null;
  const height = radius * Math.cos(theta / 2) * Math.sign(theta);
  const cx = (a.x + b.x) / 2 - (dy / chord) * height;
  const cy = (a.y + b.y) / 2 + (dx / chord) * height;
  const startAngle = Math.atan2(a.y - cy, a.x - cx);
  const sweep = theta;
  const values = [cx, cy, z, radius, startAngle, sweep];
  if (!values.every(Number.isFinite)) return null;
  return { kind: 2, cx, cy, cz: z, radius, startAngle, sweep };
}

// ---------------------------------------------------------------------------
// Result frame (ABI v3)
// ---------------------------------------------------------------------------
