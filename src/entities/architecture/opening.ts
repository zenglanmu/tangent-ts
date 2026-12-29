// `TCH_OPENING`: base-6 fields, owning wall, 2D block, band-window segments and
// composite (group) parts.
import { MAX_POINT_ABS, reader } from '../../core/bit-reader.ts';
import type { BitReader, Point3 } from '../../core/bit-reader.ts';
import { readBase6, ClassText, openRecord } from '../../core/base6.ts';
import { add, bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { tchBuiltinBlock } from '../../blocks/builtin.ts';
import {
  BLOCK_FIT_ANCHOR_CENTER_XY,
  BLOCK_FIT_FLAG_MIRROR_X,
  BLOCK_FIT_FLAG_MIRROR_Y,
  blockFitPrimitive,
  doorWinBlockFit,
} from '../../view/block-fit.ts';
import type { Primitive } from '../../abi/types.ts';
import type { WallData } from './wall.ts';
import type { VendorRecord } from '../../abi/types.ts';

export interface OpeningCut { x: number; y: number; width: number }

export interface OpeningSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bulge: number;
}

export interface OpeningData {
  wall: bigint;
  cut: OpeningCut;
  block2d: bigint;
  /** 3D symbol block (0 = none); not rendered here, persisted as a ref. */
  block3d: bigint;
  /** Style record (0 = none); not rendered here, persisted as a ref. */
  style: bigint;
  kind: number;
  mirror: number;
  angle: number;
  width: number;
  thickness: number;
  height: number;
  position: Point3;
  version: number;
  label: string;
  labelHeight: number;
  labelX: number;
  labelY: number;
  flags: number;
  /** Extra width stored for the two-leaf opening kinds (6 and 7). */
  panelWidth?: number;
  /** Extra vertical offset stored for kind 6. */
  topOffset?: number;
  /** Extra double stored from version 5 records (kind 4 slab width). */
  versionExtra?: number;
  /** Native bay-window style object stored for kind 4 records. */
  bayStyle?: number;
  bayDepth?: number;
  bayWidth?: number;
  bayAux?: number;
  bayRadius?: number;
  /** Native frame/slab sizes stored after the label height in the body. */
  slabThickness?: number;
  frameSizeX?: number;
  frameSizeY?: number;
  /** Native extra 3D/bay flags (record version > 2 long). */
  modeFlags?: number;
  segments: OpeningSegment[];
  /** Composite (`kind === 8`) children; empty for every other kind. */
  parts: OpeningData[];
  /** Drawing scale from the base-6 header (provenance, not applied here). */
  scale: number;
}

export interface OpeningFrameLike {
  position: Point3;
  width: number;
  height: number;
  angle: number;
  thickness: number;
  kind: number;
}

/** Shared depth-aware frame wireframe for spatial and projected fallbacks. */
export function openingFrameSegments(opening: OpeningFrameLike): Array<[Point3, Point3]> {
  const half = opening.width / 2;
  const ux = Math.cos(opening.angle);
  const uy = Math.sin(opening.angle);
  const nx = -uy;
  const ny = ux;
  const depth = opening.thickness > 0 && Number.isFinite(opening.thickness)
    ? opening.thickness : 0;
  const halfDepth = depth / 2;
  const edges = depth > 0
    ? [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ]
    : [[0, 1], [1, 2], [2, 3], [3, 0]];
  const spans = opening.kind === 7 && depth > 0
    ? [[-half, 0], [0, half]]
    : [[-half, half]];
  const segments: Array<[Point3, Point3]> = [];
  for (const [fromAlong, toAlong] of spans) {
    const corner = (along: number, side: number, up: number): Point3 => ({
      x: opening.position.x + ux * along + nx * side,
      y: opening.position.y + uy * along + ny * side,
      z: opening.position.z + up,
    });
    const corners: Point3[] = depth > 0
      ? [
          corner(fromAlong, -halfDepth, 0), corner(toAlong, -halfDepth, 0),
          corner(toAlong, halfDepth, 0), corner(fromAlong, halfDepth, 0),
          corner(fromAlong, -halfDepth, opening.height), corner(toAlong, -halfDepth, opening.height),
          corner(toAlong, halfDepth, opening.height), corner(fromAlong, halfDepth, opening.height),
        ]
      : [
          corner(fromAlong, 0, 0), corner(toAlong, 0, 0),
          corner(toAlong, 0, opening.height), corner(fromAlong, 0, opening.height),
        ];
    for (const [from, to] of edges) segments.push([corners[from], corners[to]]);
  }
  return segments;
}

export interface OpeningSourceLike extends OpeningFrameLike {
  mirror: number;
  block2d?: bigint;
  block3d?: bigint;
  wall?: bigint;
  flags?: number;
  panelWidth?: number;
  topOffset?: number;
  versionExtra?: number;
}

export function openingSourceBlockPrimitives(opening: OpeningSourceLike): Primitive[] {
  if (opening.kind !== 0 && opening.kind !== 1) return [];
  if (!(opening.width > 0) || !(opening.height > 0) || !(opening.thickness > 0)) return [];
  if (![opening.width, opening.height, opening.thickness, opening.angle].every(Number.isFinite)) return [];
  const block3d = opening.block3d ?? 0n;
  const block2d = opening.block2d ?? 0n;
  const xSign = opening.mirror === 1 || opening.mirror === 2 ? -1 : 1;
  const sy = opening.mirror === 2 || opening.mirror === 3 ? -opening.thickness : opening.thickness;
  if (block3d !== 0n) {
    // Source 3D door/window blocks are drawn at their nominal size (a real-size
    // `$TCHSYS$DOOR3D` / `$TCHSYS$WIN3D` definition measured in drawing units),
    // not unit-sized like the 2D symbol blocks. Scale them to fit the opening's
    // width/thickness/height; the mirror flags keep the opening's handedness.
    const flags = (xSign < 0 ? BLOCK_FIT_FLAG_MIRROR_X : 0)
      | (sy < 0 ? BLOCK_FIT_FLAG_MIRROR_Y : 0);
    const fit = blockFitPrimitive({
      block: block3d,
      origin: opening.position,
      targetSize: { x: opening.width, y: opening.thickness, z: opening.height },
      rotation: opening.angle,
      anchor: BLOCK_FIT_ANCHOR_CENTER_XY,
      flags,
    });
    return fit === null ? [] : [fit];
  }
  if (block2d === 0n) return [];
  // The 2D symbol blocks are unit-sized, so the plain affine scale is exact.
  return [{
    kind: 5,
    block: block2d,
    origin: opening.position,
    scale: { x: xSign * opening.width, y: sy, z: opening.height },
    rotation: opening.angle,
  }];
}

/**
 * Parse one `TCH_OPENING` and expose the parsed data (owning wall handle,
 * width/thickness/height, position, segments, composite parts). Display
 * primitives are a separate step in `openingPrimitives`.
 */
export function decodeOpening(
  record: VendorRecord,
  reasons: Map<string, number>,
): OpeningData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let base;
  try {
    base = readBase6(streams);
  } catch {
    bump(reasons, 'vendor.tch.opening_header_mismatch');
    return null;
  }
  const scale = base.scale;
  let handleCount = base.handles;
  const classText = new ClassText(streams.text);

  const fields = readOpeningFields(main, classText, reasons);
  if (fields === null || !validOpening(fields, reasons)) return null;

  const partFields: Array<{ fields: OpeningFields; handles: number; scale: number }> = [];
  if (fields.kind === 8) {
    if (main.readByte() !== 0) {
      bump(reasons, 'vendor.tch.opening_group_version');
      return null;
    }
    const count = main.readBitLong();
    if (count < 1 || count > 64) {
      bump(reasons, 'vendor.tch.opening_group_count');
      return null;
    }
    for (let index = 0; index < count; index += 1) {
      // Embedded AcDbEntity common fields: exactly one known layout.
      const headerStart = main.position;
      let header = false;
      for (const prefix of GROUP_PART_PREFIXES) {
        main.position = headerStart;
        header = prefix.every(bit => main.readBit() === bit);
        if (header) break;
      }
      if (!header) {
        main.position = headerStart;
        bump(reasons, 'vendor.tch.opening_group_header');
        return null;
      }
      let partBase;
      try {
        partBase = readBase6(streams);
      } catch {
        bump(reasons, 'vendor.tch.opening_group_part_base');
        return null;
      }
      const part = readOpeningFields(main, classText, reasons);
      if (part === null || !validOpening(part, reasons)) return null;
      if (part.kind !== 0 && part.kind !== 1) {
        bump(reasons, 'vendor.tch.opening_group_part_kind');
        return null;
      }
      partFields.push({ fields: part, handles: partBase.handles, scale: partBase.scale });
    }
  }

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.opening_layout_mismatch');
    return null;
  }

  // Handle stream order: base handles, 2D block, 3D block, owning wall, style,
  // then four more. Real records also carry leading common handles before the
  // class slots, so the class slots are always the final eight handles.
  const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  let block2d: bigint;
  let block3d: bigint;
  let wall: bigint;
  let style: bigint;
  if (fields.kind === 8) {
    for (let index = 0; index < handleCount; index += 1) handles.readHandle(record.handle);
    block2d = handles.readHandle(record.handle);
    block3d = handles.readHandle(record.handle);
    wall = handles.readHandle(record.handle);
    style = handles.readHandle(record.handle);
    for (let index = 0; index < 4; index += 1) handles.readHandle(record.handle);
  } else {
    const all: bigint[] = [];
    while (handles.remaining >= 8) {
      const start = handles.position;
      try {
        const value = handles.readHandle(record.handle);
        if (handles.position > handles.bitLength) {
          handles.position = start;
          break;
        }
        all.push(value);
      } catch {
        handles.position = start;
        break;
      }
    }
    if (all.length < 8) {
      bump(reasons, 'vendor.tch.opening_layout_mismatch');
      return null;
    }
    const classHandles = all.slice(-8);
    block2d = classHandles[0];
    block3d = classHandles[1];
    wall = classHandles[2];
    style = classHandles[3];
  }
  if (wall === 0n) {
    // The owning wall may have been erased while the opening stayed. The 2D
    // symbol and the thickness are stored on the opening itself, so the record
    // still draws; only the wall cut is unavailable (there is no wall).
    bump(reasons, 'vendor.tch.opening_no_wall');
  }

  // Group parts: `4 + partBase.handleCount` slots, then the part's own handles.
  const parts: OpeningData[] = [];
  for (const part of partFields) {
    for (let index = 0; index < 4 + part.handles; index += 1) handles.readHandle(record.handle);
    const partBlock2d = handles.readHandle(record.handle);
    const partBlock3d = handles.readHandle(record.handle);
    const partWall = handles.readHandle(record.handle);
    const partStyle = handles.readHandle(record.handle); // style
    for (let index = 0; index < 4; index += 1) handles.readHandle(record.handle);
    // A missing child block handle is not fatal: openingPrimitives falls back
    // to the embedded TCHSYS door/window symbol for kind 0/1 parts, so a
    // composite opening whose source DWG lacks the child block definition
    // still draws from the built-in library.
    if (partBlock2d === 0n) bump(reasons, 'vendor.tch.opening_group_part_block_missing');
    parts.push(buildOpening(
      part.fields, partBlock2d, partBlock3d, partWall, partStyle, [], part.scale,
    ));
  }

  return buildOpening(fields, block2d, block3d, wall, style, parts, scale);
}

interface OpeningFields {
  version: number;
  position: Point3;
  width: number;
  thickness: number;
  height: number;
  angle: number;
  mirror: number;
  kind: number;
  label: string;
  labelX: number;
  labelY: number;
  flags: number;
  panelWidth: number;
  topOffset: number;
  versionExtra: number;
  bayStyle: number;
  bayDepth: number;
  bayWidth: number;
  bayAux: number;
  bayRadius: number;
  slabThickness: number;
  frameSizeX: number;
  frameSizeY: number;
  modeFlags: number;
  labelHeight: number;
  segments: OpeningSegment[];
}

// Embedded AcDbEntity common fields. MiniCAD records the 37-bit sample below;
// the real fixture also has one composite record (`0xbc731`) whose children
// carry a 50-bit extension in the middle of that header (identical on all
// three parts). Both observed layouts are accepted exactly; anything else is
// rejected rather than guessed at.
const GROUP_PART_PREFIXES = [
  '0010101101111100000000000001000011101',
  '001010000000000100100001000000000000000000000000000000001101111100000000000001000011100',
].map(bits => [...bits].map(bit => (bit === '1' ? 1 : 0)));

/** MiniCAD `Detail::ReadOpeningFields` (version 2..5). */
function readOpeningFields(
  main: BitReader,
  classText: ClassText,
  reasons: Map<string, number>,
): OpeningFields | null {
  const version = main.readByte();
  if (version < 2 || version > 5) {
    bump(reasons, 'vendor.tch.opening_unsupported_version');
    return null;
  }
  const position = main.read3BitDouble();
  const width = main.readBitDouble();
  const thickness = main.readBitDouble();
  const height = main.readBitDouble();
  const angle = main.readBitDouble();
  const mirror = main.readByte();
  const kind = main.readByte();
  main.readBitDouble(); // unused
  const label = classText.next();
  const labelX = main.readBitDouble();
  const labelY = main.readBitDouble();
  main.readBitDouble();
  const flags = main.readBitShort();
  if ((flags & 1) !== 0 || kind === 10) {
    main.readBitDouble();
    main.readBitDouble();
  }
  let panelWidth = 0;
  let topOffset = 0;
  let versionExtra = 0;
  let bayStyle = 4;
  let bayDepth = 600;
  let bayWidth = 900;
  let bayAux = 120;
  let bayRadius = 120;
  if (kind === 4) {
    // Native allocates the style object with its defaults before reading the
    // persisted fields; the fourth double stays at its default on older bodies.
    bayStyle = main.readByte();
    bayDepth = main.readBitDouble();
    bayWidth = main.readBitDouble();
    bayAux = main.readBitDouble();
    if (version > 4) bayRadius = main.readBitDouble();
  } else if (kind === 6 || kind === 7) {
    panelWidth = main.readBitDouble();
    if (kind === 6) topOffset = main.readBitDouble();
  }
  const labelHeight = main.readBitDouble();
  const slabThickness = main.readBitDouble();
  const frameSizeX = main.readBitDouble();
  const frameSizeY = main.readBitDouble();
  const segmentCount = main.readBitShort();
  if (segmentCount < 0 || segmentCount > 1024) {
    bump(reasons, 'vendor.tch.opening_layout_mismatch');
    return null;
  }
  const segments: OpeningSegment[] = [];
  for (let index = 0; index < segmentCount; index += 1) {
    segments.push({
      x1: main.readRawDouble(),
      y1: main.readRawDouble(),
      x2: main.readRawDouble(),
      y2: main.readRawDouble(),
      bulge: main.readBitDouble(),
    });
  }
  let modeFlags = 0;
  if (version > 2) {
    modeFlags = main.readBitLong();
    main.readBitShort();
    main.readBit();
    classText.next();
    for (let index = 0; index < 4; index += 1) main.readBitDouble();
  }
  if (version > 3) versionExtra = main.readBitDouble();
  return {
    version,
    position,
    width,
    thickness,
    height,
    angle,
    mirror,
    kind,
    label,
    labelX,
    labelY,
    flags,
    panelWidth,
    topOffset,
    versionExtra,
    bayStyle,
    bayDepth,
    bayWidth,
    bayAux,
    bayRadius,
    slabThickness,
    frameSizeX,
    frameSizeY,
    modeFlags,
    labelHeight,
    segments,
  };
}

function validOpening(fields: OpeningFields, reasons: Map<string, number>): boolean {
  const { position, width } = fields;
  if (
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(position.z) ||
    !Number.isFinite(width) ||
    width <= 0 ||
    Math.abs(position.x) > MAX_POINT_ABS ||
    Math.abs(position.y) > MAX_POINT_ABS ||
    width > MAX_POINT_ABS
  ) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return false;
  }
  return true;
}

function buildOpening(
  fields: OpeningFields,
  block2d: bigint,
  block3d: bigint,
  wall: bigint,
  style: bigint,
  parts: OpeningData[],
  scale: number,
): OpeningData {
  return {
    wall,
    cut: { x: fields.position.x, y: fields.position.y, width: fields.width },
    block2d,
    block3d,
    style,
    kind: fields.kind,
    mirror: fields.mirror,
    angle: fields.angle,
    width: fields.width,
    thickness: fields.thickness,
    height: fields.height,
    position: fields.position,
    version: fields.version,
    label: fields.label,
    labelHeight: fields.labelHeight,
    labelX: fields.labelX,
    labelY: fields.labelY,
    flags: fields.flags,
    panelWidth: fields.panelWidth,
    topOffset: fields.topOffset,
    versionExtra: fields.versionExtra,
    ...(fields.kind === 4
      ? {
          bayStyle: fields.bayStyle,
          bayDepth: fields.bayDepth,
          bayWidth: fields.bayWidth,
          bayAux: fields.bayAux,
          bayRadius: fields.bayRadius,
        }
      : {}),
    slabThickness: fields.slabThickness,
    frameSizeX: fields.frameSizeX,
    frameSizeY: fields.frameSizeY,
    modeFlags: fields.modeFlags,
    segments: fields.segments,
    parts,
    scale,
  };
}

/** A native planar polyline: points plus per-segment included angles (radians). */
interface BayPolyline {
  points: Point3[];
  arcs: number[];
}

interface BayArc {
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  startAngle: number;
  sweep: number;
}

interface BaySource {
  position: Point3;
  width: number;
  bayStyle?: number;
  bayDepth?: number;
  bayWidth?: number;
  bayAux?: number;
  bayRadius?: number;
}

/** Convert a chord and its signed included angle to a circle arc. */
function arcFromChord(start: Point3, end: Point3, angle: number): BayArc | null {
  if (!Number.isFinite(angle) || Math.abs(angle) <= OPENING_EPS) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  if (!(chord > OPENING_EPS)) return null;
  const halfChord = chord / 2;
  const magnitude = Math.abs(angle);
  const sinHalf = Math.sin(magnitude / 2);
  if (!(Math.abs(sinHalf) > 1e-12)) return null;
  const radius = halfChord / sinHalf;
  const offset = Math.abs(Math.cos(magnitude / 2) * radius);
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const chordAngle = Math.atan2(dy, dx);
  const sideA = {
    x: mid.x + Math.cos(chordAngle - HALF_PI) * offset,
    y: mid.y + Math.sin(chordAngle - HALF_PI) * offset,
  };
  const sideB = {
    x: mid.x + Math.cos(chordAngle + HALF_PI) * offset,
    y: mid.y + Math.sin(chordAngle + HALF_PI) * offset,
  };
  let center: { x: number; y: number };
  if (angle <= 0) center = magnitude <= Math.PI ? sideA : sideB;
  else center = magnitude <= Math.PI ? sideB : sideA;
  if (![center.x, center.y, radius].every(Number.isFinite)) return null;
  const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
  return {
    cx: center.x, cy: center.y, cz: start.z,
    radius, startAngle, sweep: angle,
  };
}

function bayStyleValues(opening: BaySource): {
  style: number;
  depth: number;
  width: number;
  aux: number;
  radius: number;
} | null {
  const style = opening.bayStyle;
  const depth = opening.bayDepth;
  const width = opening.bayWidth;
  const aux = opening.bayAux;
  const radius = opening.bayRadius;
  if (style === undefined || depth === undefined || width === undefined ||
      aux === undefined || radius === undefined) return null;
  if (![style, depth, width, aux, radius].every(Number.isFinite)) return null;
  return { style, depth, width, aux, radius };
}

/**
 * Native bay-window outline generator. Styles 2-4 are decoded from the T30
 * style object; style 1 remains an explicit pending
 * branch. Angles follow the same per-segment included-angle convention as
 * the native polyline (radians, signed).
 */
function bayPolyCurves(
  opening: BaySource,
  angle: number,
  wallWidth: number,
  flag1: number,
  flag2: number,
  insulation: number,
  origin: Point3 = opening.position,
): { polylines: BayPolyline[]; pending?: string } {
  const values = bayStyleValues(opening);
  if (!values) return { polylines: [], pending: 'opening_bay_style_pending' };
  const { style, depth, width, radius } = values;
  if (style === 1) return { polylines: [], pending: 'opening_bay_style_pending' };
  if (style < 2 || style > 4) {
    return { polylines: [], pending: 'opening_bay_style_unsupported' };
  }
  const baseDist = wallWidth * 0.5 - (style >= 1 && style <= 3 ? insulation : 0);
  const base = polarPoint(origin, angle, baseDist);
  const offsets = [0, 40, radius];
  const polylines: BayPolyline[] = [];
  for (const offset of offsets) {
    const poly = bayPolyCurveForStyle(
      style, opening.width, angle, base, depth, width, radius,
      offset, flag1, flag2, insulation,
    );
    if (poly === null) continue;
    if (poly.points.length > 0 && poly.points.every(finitePoint)) polylines.push(poly);
  }
  if (polylines.length === 0) return { polylines: [], pending: 'opening_bay_geometry_invalid' };
  return { polylines };
}

function bayPolyCurveForStyle(
  style: number,
  width: number,
  angle: number,
  base: Point3,
  depth: number,
  bayWidth: number,
  radius: number,
  offset: number,
  flag1: number,
  flag2: number,
  insulation: number,
): BayPolyline | null {
  const half = width / 2;
  if (style === 4) {
    const hasInsulation = insulation > 0.01;
    const pushStart = (point: Point3): Point3[] => {
      if (!hasInsulation) return [point];
      return [polarPoint(point, angle - Math.PI, insulation)];
    };
    const depthOffset = (ins: number): number => depth - ins - radius + offset;
    if (flag1 === 0 && flag2 === 0) {
      const start = polarPoint(base, angle - HALF_PI, half + offset);
      const points = hasInsulation ? pushStart(start) : [start];
      points.push(polarPoint(start, angle, depthOffset(hasInsulation ? insulation : 0)));
      points.push(polarPoint(points[points.length - 1], angle + HALF_PI, 2 * offset + width));
      const end = polarPoint(base, angle + HALF_PI, half + offset);
      points.push(hasInsulation ? polarPoint(end, angle - Math.PI, insulation) : end);
      return { points, arcs: points.map(() => 0) };
    }
    if (flag1 === 0 && flag2 !== 0) {
      const start = polarPoint(base, angle - HALF_PI, half);
      const points = hasInsulation ? pushStart(start) : [start];
      points.push(polarPoint(start, angle, depthOffset(hasInsulation ? insulation : 0)));
      points.push(polarPoint(points[points.length - 1], angle + HALF_PI, width + offset));
      return { points, arcs: points.map(() => 0) };
    }
    if (flag1 !== 0 && flag2 === 0) {
      const start = polarPoint(base, angle - HALF_PI, half + offset);
      const points = hasInsulation ? pushStart(start) : [start];
      points.push(polarPoint(start, angle, depthOffset(hasInsulation ? insulation : 0)));
      points.push(polarPoint(points[points.length - 1], angle + HALF_PI, width + offset));
      return { points, arcs: points.map(() => 0) };
    }
    const start = polarPoint(base, angle - HALF_PI, half);
    const front = polarPoint(start, angle, depthOffset(hasInsulation ? insulation : 0));
    const far = polarPoint(front, angle + HALF_PI, width);
    const points = [front, far];
    return { points, arcs: points.map(() => 0) };
  }
  if (style === 2) {
    const a = depth;
    const d = radius;
    const q = a / half;
    const coefA = q * q + 1;
    const coefB = -2 * a * d / (half * half);
    const coefC = (d / half) * (d / half) - 1;
    const disc = coefB * coefB - 4 * coefA * coefC;
    if (!(disc >= 0)) return null;
    const root = Math.sqrt(disc);
    const t1 = (root - coefB) * 0.5 / coefA;
    const t2 = (-coefB - root) * 0.5 / coefA;
    const t = t1 > 0 && t1 < 1 ? t1 : t2 > 0 && t2 < 1 ? t2 : null;
    if (t === null || !Number.isFinite(t) || Math.abs(t) <= OPENING_EPS) return null;
    const denom = Math.abs((a * t - d) / half);
    if (!(denom > OPENING_EPS)) return null;
    const side = half + offset / denom;
    const front = a - d / Math.abs(t) + offset / Math.abs(t);
    const left = polarPoint(base, angle - HALF_PI, side);
    const frontPoint = polarPoint(base, angle, front);
    const right = polarPoint(base, angle + HALF_PI, side);
    return { points: [left, frontPoint, right], arcs: [0, 0, 0] };
  }
  // style === 3: two wall points with one included-angle arc segment.
  const q = depth - radius;
  if (Math.abs(q) <= OPENING_EPS) return null;
  const halfTerm = 0.5 * (half * half / q + q);
  const radicandSq = halfTerm * 2 * q + offset * offset + 2 * offset * halfTerm - q * q;
  if (!(radicandSq > 0)) return null;
  const radicand = Math.sqrt(radicandSq);
  if (!(radicand >= 0.001)) return null;
  const arcAngle = 4 * Math.atan((q + offset) / radicand);
  const start = polarPoint(base, angle - HALF_PI, radicand);
  const end = polarPoint(base, angle + HALF_PI, radicand);
  return { points: [start, end], arcs: [arcAngle, 0] };
}

/** Native vertical side slabs for a style-4 bay window. */
function bayVerticalSlabs(
  opening: BaySource & { versionExtra?: number },
  angle: number,
  wallWidth: number,
): { left: Point3[]; right: Point3[] } | null {
  const values = bayStyleValues(opening);
  if (!values || values.style !== 4) return null;
  const slabWidth = opening.versionExtra ?? 0;
  if (!Number.isFinite(slabWidth)) return null;
  const base = polarPoint(opening.position, angle, wallWidth * 0.5);
  const half = opening.width / 2;
  const left = [
    polarPoint(base, angle + HALF_PI, half + slabWidth),
  ];
  left.push(polarPoint(left[0], angle, values.depth));
  left.push(polarPoint(left[1], angle - HALF_PI, slabWidth));
  left.push(polarPoint(base, angle + HALF_PI, half));
  const right = [
    polarPoint(base, angle - HALF_PI, half + slabWidth),
  ];
  right.push(polarPoint(right[0], angle, values.depth));
  right.push(polarPoint(right[1], angle + HALF_PI, slabWidth));
  right.push(polarPoint(base, angle - HALF_PI, half));
  if (![...left, ...right].every(finitePoint)) return null;
  return { left, right };
}

function emitBayPolyline2d(poly: BayPolyline, primitives: Primitive[]): void {
  let run: Point3[] = [];
  const flush = (): void => {
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
  };
  for (let index = 0; index + 1 < poly.points.length; index += 1) {
    const arcAngle = poly.arcs[index] ?? 0;
    if (Math.abs(arcAngle) > OPENING_EPS) {
      const arc = arcFromChord(poly.points[index], poly.points[index + 1], arcAngle);
      if (arc) {
        flush();
        primitives.push({ kind: 2, ...arc });
        continue;
      }
    }
    if (run.length === 0) run.push(poly.points[index]);
    run.push(poly.points[index + 1]);
  }
  flush();
}

function emitBayPolyline3d(poly: BayPolyline, primitives: Primitive[], height: number): void {
  for (let index = 0; index + 1 < poly.points.length; index += 1) {
    const start = poly.points[index];
    const end = poly.points[index + 1];
    const arcAngle = poly.arcs[index] ?? 0;
    if (Math.abs(arcAngle) > OPENING_EPS) {
      const arc = arcFromChord(start, end, arcAngle);
      if (arc) {
        pushExtrudedArc(
          primitives, arc.cx, arc.cy, arc.cz, arc.radius,
          arc.startAngle, arc.sweep, height,
        );
        continue;
      }
    }
    pushExtrudedLine(primitives, start, end, height);
  }
}

function emitBayPolygon3d(points: readonly Point3[], primitives: Primitive[], height: number): void {
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    pushExtrudedLine(primitives, start, end, height);
  }
}

/** Emit the real 2D symbol(s) for one opening. */
function openingLabelPrimitive(opening: OpeningData): Primitive | null {
  const text = opening.label;
  if (text.trim().length === 0) return null;
  const scale = opening.scale > 0 ? opening.scale : 1;
  const height = opening.labelHeight * scale;
  if (![opening.labelX, opening.labelY, height, opening.angle].every(Number.isFinite)) return null;
  if (!(height > 0)) return null;
  return {
    kind: 4,
    origin: { x: opening.labelX, y: opening.labelY, z: 0 },
    height,
    rotation: opening.angle,
    wrapWidth: 0,
    attachment: 5,
    text,
  };
}

export function openingPrimitives(
  opening: OpeningData,
  walls: ReadonlyMap<bigint, WallData>,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives = openingPrimitivesCore(opening, walls, reasons);
  const label = openingLabelPrimitive(opening);
  if (label) {
    primitives.push(label);
    add(reasons, 'vendor.tch.opening_label', 1);
  }
  return primitives;
}

function openingPrimitivesCore(
  opening: OpeningData,
  walls: ReadonlyMap<bigint, WallData>,
  reasons: Map<string, number>,
): Primitive[] {
  const { block2d, kind, mirror, angle, width, thickness, position } = opening;
  const wall = walls.get(opening.wall);

  if (kind === 8) {
    const primitives: Primitive[] = [];
    for (const part of opening.parts) {
      primitives.push(...openingPrimitives(part, walls, reasons));
    }
    add(reasons, 'vendor.tch.opening_group_parts', opening.parts.length);
    return primitives;
  }

  if (kind === 5) return bandWindowPrimitives(opening, wall, reasons);
  if (kind === 6) return doorWinPrimitives2d(opening, wall, reasons);
  if (kind === 7) return twoDoorPrimitives2d(opening, reasons);
  if (kind === 4) return bayWindowPrimitives2d(opening, wall, reasons);
  if (kind === 3) {
    // The native 2D path for an arc window falls through to the common tail
    // without a dedicated symbol; only its label is drawn there.
    bump(reasons, 'vendor.tch.opening_arc_window_2d_no_geometry');
    return [];
  }

  const symbolKind = kind === 0 ? 0 : kind === 1 ? 1 : -1;
  if (symbolKind >= 0) {
    let depth: number;
    if (symbolKind === 0) depth = width;
    else if (wall) depth = wall.left + wall.right;
    else if (thickness > 0) depth = thickness;
    else depth = width;
    if (
      !Number.isFinite(depth) ||
      depth <= 0 ||
      !Number.isFinite(angle) ||
      !Number.isFinite(position.x) ||
      !Number.isFinite(position.y)
    ) {
      bump(reasons, 'vendor.tch.opening_invalid');
      return [];
    }
    const sx = mirror === 1 || mirror === 2 ? -width : width;
    const sy = mirror === 2 || mirror === 3 ? -depth : depth;
    if (block2d === 0n) {
      bump(reasons, 'vendor.tch.opening_block_missing');
      // The source DWG carries the door/window symbol as a block handle. When
      // that handle is empty (or the source block definition is absent), fall
      // back to the built-in Tianzheng TCHSYS 2D symbol for this opening kind.
      const builtin = builtinOpeningSymbol(kind, position, angle, sx, sy, width, reasons);
      if (builtin !== null) {
        if (kind !== 0) return [builtin];
        return [builtin, ...doorThresholds(opening, wall, sy, reasons)];
      }
      if (wall) return [];
      const ux = Math.cos(angle); const uy = Math.sin(angle);
      const nx = -uy; const ny = ux;
      const halfW = width / 2; const halfD = depth / 2;
      const corner = (along: number, side: number): Point3 => ({
        x: position.x + ux * along + nx * side,
        y: position.y + uy * along + ny * side,
        z: 0,
      });
      return [{
        kind: 0,
        points: [
          corner(-halfW, halfD), corner(halfW, halfD),
          corner(halfW, -halfD), corner(-halfW, -halfD),
          corner(-halfW, halfD),
        ],
      }];
    }
    const block: Primitive = {
      kind: 5,
      block: block2d,
      origin: { x: position.x, y: position.y, z: 0 },
      scale: { x: sx, y: sy, z: sx },
      rotation: angle,
    };
    add(reasons, 'vendor.tch.opening_symbols', 1);
    if (kind !== 0) return [block];
    return [block, ...doorThresholds(opening, wall, sy, reasons)];
  }

  if (kind === 2) {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const nx = -uy;
    const ny = ux;
    const left = wall ? wall.left : thickness / 2;
    const right = wall ? wall.right : thickness / 2;
    const values = [ux, uy, nx, ny, left, right, width, position.x, position.y];
    if (!values.every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.opening_invalid');
      return [];
    }
    const points: Point3[] = [];
    for (const t of [-width / 2, width / 2]) {
      points.push({
        x: position.x + ux * t + nx * left,
        y: position.y + uy * t + ny * left,
        z: 0,
      });
      points.push({
        x: position.x + ux * t - nx * right,
        y: position.y + uy * t - ny * right,
        z: 0,
      });
    }
    add(reasons, 'vendor.tch.opening_holes', 1);
    return [{ kind: 1, points }];
  }

  bump(reasons, 'vendor.tch.opening_kind_unsupported');
  return [];
}

/**
 * Built-in fallback for a missing `TCH_OPENING` 2D symbol block. The official
 * T30 libraries store the door/window as block definitions; the project embeds
 * the TCHSYS 2D definitions so a record with an empty block handle still draws
 * the same symbol. The insert transform mirrors the host's block expansion
 * (`origin` + rotation around Z with per-axis scale).
 */
function builtinOpeningSymbol(
  kind: number,
  position: Point3,
  angle: number,
  sx: number,
  sy: number,
  width: number,
  reasons: Map<string, number>,
): Primitive | null {
  const name = kind === 0 || kind === 6 || kind === 7
    ? '$TCHSYS$DOOR2D'
    : kind === 1 || kind === 3 || kind === 4 ? '$TCHSYS$WIN2D' : null;
  if (name === null) return null;
  const block = tchBuiltinBlock(name);
  if (!block || block.segments.length < 4) return null;
  if (![angle, sx, sy, width, position.x, position.y].every(Number.isFinite)) return null;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const points: Point3[] = [];
  const parts = kind === 7
    ? [
        { offset: -width / 4, sx: sx / 2, sy: sy / 2 },
        { offset: width / 4, sx: -sx / 2, sy: sy / 2 },
      ]
    : [{ offset: 0, sx, sy }];
  for (const part of parts) {
    for (let index = 0; index + 3 < block.segments.length; index += 4) {
      for (const [x, y] of [
        [block.segments[index], block.segments[index + 1]],
        [block.segments[index + 2], block.segments[index + 3]],
      ]) {
        const localX = x * part.sx + part.offset;
        const localY = y * part.sy;
        points.push({
          x: position.x + cosine * localX - sine * localY,
          y: position.y + sine * localX + cosine * localY,
          z: 0,
        });
      }
    }
  }
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  add(reasons, 'vendor.tch.opening_builtin_symbol', 1);
  if (block.partial) add(reasons, 'vendor.tch.builtin_block_partial', 1);
  return { kind: 1, points };
}

/** MiniCAD `ConvertOpening` door threshold lines (`flags & 0x600`). */
function doorThresholds(
  opening: OpeningData,
  wall: WallData | undefined,
  sy: number,
  reasons: Map<string, number>,
): Primitive[] {
  const { flags, angle, width, position } = opening;
  if (!wall || (flags & 0x600) === 0) return [];
  const wl = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  if (!(wl > 0)) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return [];
  }
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const wlx = -(wall.end.y - wall.start.y) / wl;
  const wly = (wall.end.x - wall.start.x) / wl;
  const half = width / 2;
  const primitives: Primitive[] = [];
  for (const [flag, leaf] of [[0x200, 1], [0x400, -1]] as const) {
    if ((flags & flag) === 0) continue;
    const side = (sy > 0 ? 1 : -1) * leaf;
    const ox = -uy * side;
    const oy = ux * side;
    const face = ox * wlx + oy * wly > 0 ? wall.left : wall.right;
    const cx = position.x + ox * face;
    const cy = position.y + oy * face;
    const points = [
      { x: cx - ux * half, y: cy - uy * half, z: 0 },
      { x: cx + ux * half, y: cy + uy * half, z: 0 },
    ];
    if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) {
      bump(reasons, 'vendor.tch.opening_invalid');
      continue;
    }
    primitives.push({ kind: 1, points });
    add(reasons, 'vendor.tch.opening_thresholds', 1);
  }
  return primitives;
}
/** Native band-window 2D lines/arcs: wall faces and two inner offsets. */
function bandWindowPrimitives(
  opening: OpeningData,
  wall: WallData | undefined,
  reasons: Map<string, number>,
): Primitive[] {
  if (!wall) {
    bump(reasons, 'vendor.tch.opening_band_wall_missing');
    return [];
  }
  const total = openingWallThickness(opening, wall);
  const offsets = [total / 6, -total / 6, wall.left, -wall.right];
  const halfWidth = opening.width / 2;
  const primitives: Primitive[] = [];
  if (wall.angle !== 0) {
    const arc = wallArcInfo(wall);
    if (!arc) {
      bump(reasons, 'vendor.tch.opening_band_wall_invalid');
      return [];
    }
    const phi = Math.atan2(opening.position.y - arc.cy, opening.position.x - arc.cx);
    const halfAngle = halfWidth / arc.radius;
    for (const offset of offsets) {
      const radius = arc.radius - arc.direction * offset;
      if (!(radius > OPENING_EPS)) continue;
      primitives.push({
        kind: 2,
        cx: arc.cx,
        cy: arc.cy,
        cz: 0,
        radius,
        startAngle: phi - arc.direction * halfAngle,
        sweep: arc.direction * (opening.width / arc.radius),
      });
    }
  } else {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (!(length > OPENING_EPS)) {
      bump(reasons, 'vendor.tch.opening_band_wall_invalid');
      return [];
    }
    const ux = dx / length;
    const uy = dy / length;
    const nx = -uy;
    const ny = ux;
    const values = [opening.position.x, opening.position.y, ux, uy, halfWidth, total, wall.left, wall.right];
    if (!values.every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.opening_invalid');
      return [];
    }
    for (const offset of offsets) {
      primitives.push({
        kind: 1,
        points: [
          {
            x: opening.position.x - ux * halfWidth + nx * offset,
            y: opening.position.y - uy * halfWidth + ny * offset,
            z: 0,
          },
          {
            x: opening.position.x + ux * halfWidth + nx * offset,
            y: opening.position.y + uy * halfWidth + ny * offset,
            z: 0,
          },
        ],
      });
    }
  }
  add(reasons, 'vendor.tch.opening_band_symbols', 1);
  return primitives;
}

/** Native bay-window plan geometry for straight (or absent) walls. */
function bayWindowPrimitives2d(
  opening: OpeningData,
  wall: WallData | undefined,
  reasons: Map<string, number>,
): Primitive[] {
  if (wall && wall.angle !== 0) {
    bump(reasons, 'vendor.tch.opening_bay_curved_wall_pending');
    return [];
  }
  const bayAngle = opening.angle + (opening.mirror < 2 ? HALF_PI : -HALF_PI);
  const modeFlags = opening.modeFlags ?? 0;
  const flag1 = (modeFlags & 2) !== 0 ? 1 : 0;
  const flag2 = (modeFlags & 4) !== 0 ? 1 : 0;
  const wallWidth = wall ? openingWallThickness(opening, wall) : 200;
  const insulation = bayWallInsulation(wall, opening.position, bayAngle);
  const planOrigin: Point3 = { x: opening.position.x, y: opening.position.y, z: 0 };
  const outline = bayPolyCurves(
    opening, bayAngle, wallWidth, flag1, flag2, insulation, planOrigin,
  );
  if (outline.pending) {
    bump(reasons, `vendor.tch.${outline.pending}`);
    return [];
  }
  const primitives: Primitive[] = [];
  const direction = wall
    ? Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x)
    : opening.angle;
  const sideA = polarPoint(planOrigin, direction + Math.PI, opening.width / 2);
  const sideB = polarPoint(planOrigin, direction, opening.width / 2);
  const shiftedA = polarPoint(sideA, bayAngle - Math.PI, wallWidth / 2);
  const shiftedB = polarPoint(sideB, bayAngle - Math.PI, wallWidth / 2);
  const wallElevation = wall ? wall.start.z : 0;
  if (opening.position.z - wallElevation > 1e-9) {
    pushLine(primitives, shiftedA, shiftedB);
  }
  for (const polyline of outline.polylines) emitBayPolyline2d(polyline, primitives);
  add(reasons, 'vendor.tch.opening_bay_symbols', 1);
  return primitives;
}

const OPENING_EPS = 1e-6;
const HALF_PI = Math.PI / 2;

function polarPoint(base: Point3, angle: number, distance: number): Point3 {
  return {
    x: base.x + Math.cos(angle) * distance,
    y: base.y + Math.sin(angle) * distance,
    z: base.z,
  };
}

function finitePoint(point: Point3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function openingWallThickness(opening: OpeningFrameLike, wall: WallData | undefined): number {
  if (wall) {
    const total = wall.left + wall.right +
      wallInsulationThickness(wall, 0) + wallInsulationThickness(wall, 1);
    if (Number.isFinite(total)) return total;
  }
  return opening.thickness;
}

/** Wall-side insulation thickness stored in the packed wall double. */
function wallInsulationThickness(wall: WallData, side: number): number {
  const flags = wall.flags ?? 0;
  const bit = side === 0 ? 0x20 : 0x40;
  if ((flags & bit) === 0) return 0;
  if (!Number.isFinite(wall.insulation)) return 0;
  const text = Math.abs(wall.insulation).toFixed(3);
  const dot = text.indexOf('.');
  if (dot < 0) return 0;
  const left = Number.parseInt(text.slice(0, dot), 10);
  let right = Number.parseInt(text.slice(dot + 1, dot + 4), 10);
  if (!Number.isFinite(right) || right < 1e-5) right = left;
  return side === 0 ? left : right;
}

/** Insulation thickness on the wall side faced by the bay projection. */
function bayWallInsulation(
  wall: WallData | undefined,
  position: Point3,
  bayAngle: number,
): number {
  if (!wall) return 0;
  const flags = wall.flags ?? 0;
  if ((flags & 0x60) === 0) return 0;
  const far = polarPoint(position, bayAngle, 10000);
  let side = 0;
  if (wall.angle !== 0) {
    const arc = wallArcInfo(wall);
    if (arc) {
      const distance = Math.hypot(far.x - arc.cx, far.y - arc.cy);
      const inside = arc.direction > 0 ? distance < arc.radius : distance > arc.radius;
      side = inside ? 0 : 1;
    }
  } else {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length > OPENING_EPS) {
      const nx = -dy / length;
      const ny = dx / length;
      side = (far.x - wall.start.x) * nx + (far.y - wall.start.y) * ny > 0 ? 0 : 1;
    }
  }
  return wallInsulationThickness(wall, side);
}

function offsetSegment(
  start: Point3,
  end: Point3,
  distance: number,
): [Point3, Point3] {
  const angle = Math.atan2(end.y - start.y, end.x - start.x) - HALF_PI;
  return [polarPoint(start, angle, distance), polarPoint(end, angle, distance)];
}

function pushLine(primitives: Primitive[], start: Point3, end: Point3): void {
  if (!finitePoint(start) || !finitePoint(end)) return;
  if (Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z) <= OPENING_EPS) return;
  primitives.push({ kind: 1, points: [start, end] });
}

/** Two offset lines plus the wall-face band lines for kinds 6/7 in plan. */
function doorWinPrimitives2d(
  opening: OpeningData,
  wall: WallData | undefined,
  reasons: Map<string, number>,
): Primitive[] {
  const { position, width, angle, mirror } = opening;
  const split = opening.panelWidth ?? 0;
  if (![position.x, position.y, width, angle, split, opening.thickness].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return [];
  }
  const wallT = openingWallThickness(opening, wall);
  if (!Number.isFinite(wallT)) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return [];
  }
  const origin: Point3 = { x: position.x, y: position.y, z: 0 };
  const branchA = mirror === 0 || mirror === 3;
  let lineStart: Point3;
  let lineEnd: Point3;
  let center: Point3;
  let arcStart: number;
  let edgeAngle: number;
  if (branchA) {
    lineStart = polarPoint(origin, angle + Math.PI, width * 0.5);
    lineEnd = polarPoint(lineStart, angle, width - split);
    center = polarPoint(origin, angle, width * 0.5);
    arcStart = mirror === 0 ? angle + HALF_PI : angle + Math.PI;
    edgeAngle = mirror === 0 ? angle + HALF_PI : angle - HALF_PI;
  } else {
    const outer = polarPoint(origin, angle, width * 0.5);
    lineStart = polarPoint(outer, angle + Math.PI, width - split);
    lineEnd = outer;
    center = polarPoint(origin, angle + Math.PI, width * 0.5);
    arcStart = mirror === 1 ? angle : angle - HALF_PI;
    edgeAngle = mirror === 1 ? angle + HALF_PI : angle - HALF_PI;
  }
  const primitives: Primitive[] = [];
  const upper = offsetSegment(lineStart, lineEnd, wallT / 6);
  const lower = offsetSegment(lineStart, lineEnd, -wallT / 6);
  const faceA = offsetSegment(lineStart, lineEnd, wallT * 0.5);
  const faceB = offsetSegment(lineStart, lineEnd, -wallT * 0.5);
  pushLine(primitives, upper[0], upper[1]);
  pushLine(primitives, lower[0], lower[1]);
  pushLine(primitives, faceA[0], faceA[1]);
  pushLine(primitives, faceB[0], faceB[1]);
  pushLine(primitives, faceA[1], faceB[1]);
  const radius = split;
  if (Number.isFinite(radius) && radius > OPENING_EPS) {
    primitives.push({
      kind: 2,
      cx: center.x,
      cy: center.y,
      cz: 0,
      radius,
      startAngle: arcStart,
      sweep: HALF_PI,
    });
    const edge = polarPoint(center, edgeAngle, radius);
    pushLine(primitives, center, edge);
  }
  add(reasons, 'vendor.tch.opening_doorwin_symbols', 1);
  return primitives;
}

/** Two-leaf door: two jambs and two quarter-circle swing arcs. */
function twoDoorPrimitives2d(
  opening: OpeningData,
  reasons: Map<string, number>,
): Primitive[] {
  const { position, width, angle, mirror } = opening;
  const split = opening.panelWidth ?? 0;
  if (![position.x, position.y, width, angle, split].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return [];
  }
  const transform = (x: number, y: number): Point3 => {
    let lx = x;
    let ly = y;
    if (mirror === 1) lx = -x;
    else if (mirror === 2) { lx = -x; ly = -y; }
    else if (mirror === 3) ly = -y;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return {
      x: position.x + cosine * lx - sine * ly,
      y: position.y + sine * lx + cosine * ly,
      z: 0,
    };
  };
  const p1 = transform(-width / 2, 0);
  const p4 = transform(-width / 2, width - split);
  const p2 = transform(width / 2 - split, 0);
  const p5 = transform(width / 2, split);
  const p3 = transform(width / 2, 0);
  const bulge = mirror === 1 || mirror === 3
    ? Math.tan(Math.PI / 8) : -Math.tan(Math.PI / 8);
  const primitives: Primitive[] = [];
  if ([p1, p4, p2, p5, p3].every(finitePoint)) {
    primitives.push({ kind: 0, points: [p1, p4] });
    const arcA = bulgeArc(p4, p2, bulge);
    if (arcA) primitives.push(arcA);
    const arcB = bulgeArc(p2, p5, bulge);
    if (arcB) primitives.push(arcB);
    primitives.push({ kind: 0, points: [p5, p3] });
  }
  add(reasons, 'vendor.tch.opening_twodoor_symbols', 1);
  return primitives;
}

interface WallArcInfo {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  sweep: number;
  direction: number;
}

function wallArcInfo(wall: WallData): WallArcInfo | null {
  const theta = wall.angle;
  if (!(Math.abs(theta) > OPENING_EPS)) return null;
  const half = Math.abs(theta) / 2;
  const sinHalf = Math.sin(half);
  if (!(sinHalf > 1e-9)) return null;
  const chord = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  const length = wall.length > 0 ? wall.length : chord;
  if (!(length > 0)) return null;
  const radius = length / (2 * sinHalf);
  const direction = Math.sign(theta);
  const rise = radius * Math.cos(half) * direction;
  const cx = (wall.start.x + wall.end.x) / 2 - ((wall.end.y - wall.start.y) / length) * rise;
  const cy = (wall.start.y + wall.end.y) / 2 + ((wall.end.x - wall.start.x) / length) * rise;
  const startAngle = Math.atan2(wall.start.y - cy, wall.start.x - cx);
  const sweep = Math.abs(theta);
  if (![cx, cy, radius, startAngle, sweep, direction].every(Number.isFinite)) return null;
  if (!(radius > OPENING_EPS)) return null;
  return { cx, cy, radius, startAngle, sweep, direction };
}

export interface OpeningNative3dResult {
  primitives: Primitive[];
  /** Reason codes for native branches whose data is not available here. */
  pending: string[];
}

function pushExtrudedLine(
  primitives: Primitive[],
  start: Point3,
  end: Point3,
  top: number,
): void {
  const z0 = start.z;
  const baseStart = { x: start.x, y: start.y, z: z0 };
  const baseEnd = { x: end.x, y: end.y, z: z0 };
  const topStart = { x: start.x, y: start.y, z: z0 + top };
  const topEnd = { x: end.x, y: end.y, z: z0 + top };
  const points: Point3[] = [];
  const append = (a: Point3, b: Point3): void => {
    if (!finitePoint(a) || !finitePoint(b)) return;
    if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) <= OPENING_EPS) return;
    points.push(a, b);
  };
  append(baseStart, baseEnd);
  if (top > OPENING_EPS) {
    append(topStart, topEnd);
    append(baseStart, topStart);
    append(baseEnd, topEnd);
  }
  if (points.length > 0) primitives.push({ kind: 1, points });
}

function pushExtrudedArc(
  primitives: Primitive[],
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  startAngle: number,
  sweep: number,
  height: number,
): void {
  if (![cx, cy, cz, radius, startAngle, sweep, height].every(Number.isFinite)) return;
  if (!(radius > OPENING_EPS) || !(height > OPENING_EPS)) return;
  primitives.push({ kind: 2, cx, cy, cz, radius, startAngle, sweep });
  primitives.push({ kind: 2, cx, cy, cz: cz + height, radius, startAngle, sweep });
  const ends: Point3[] = [];
  for (const angle of [startAngle, startAngle + sweep]) {
    ends.push({
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      z: cz,
    });
  }
  const vertical: Point3[] = [];
  for (const point of ends) {
    vertical.push(point, { x: point.x, y: point.y, z: point.z + height });
  }
  if (vertical.length >= 4) primitives.push({ kind: 1, points: vertical });
}

/**
 * Native 3D geometry for the dedicated opening kinds (3 arc window, 4 bay
 * window, 5 band window, 6 door/window, 7 two-door). Returns pending reasons
 * for branches that depend on records not available in this model.
 */
export function openingNative3d(
  opening: OpeningFrameLike & {
    mirror: number;
    block2d?: bigint;
    block3d?: bigint;
    wall?: bigint;
    panelWidth?: number;
    topOffset?: number;
    versionExtra?: number;
    modeFlags?: number;
    bayStyle?: number;
    bayDepth?: number;
    bayWidth?: number;
    bayAux?: number;
    bayRadius?: number;
    slabThickness?: number;
    frameSizeX?: number;
    frameSizeY?: number;
  },
  wall: WallData | undefined,
): OpeningNative3dResult {
  const primitives: Primitive[] = [];
  const pending: string[] = [];
  const { kind, width, height, angle, mirror, position } = opening;
  if (!(height > OPENING_EPS)) return { primitives, pending };
  const values = [position.x, position.y, position.z, width, height, angle];
  if (!values.every(Number.isFinite)) return { primitives, pending };
  const hasWallHandle = (opening.wall ?? 0n) !== 0n;
  const wallT = openingWallThickness(opening, wall);

  if (kind === 3) {
    if (!hasWallHandle) {
      const halfWidth = width / 2;
      const halfDepth = wallT / 2;
      const at = (along: number, side: number): Point3 => {
        const p = polarPoint(position, angle, along);
        return {
          x: p.x - Math.sin(angle) * side,
          y: p.y + Math.cos(angle) * side,
          z: 0,
        };
      };
      const p0 = at(halfWidth, -halfDepth);
      const p1 = at(halfWidth, halfDepth);
      const p2 = at(-halfWidth, halfDepth);
      const p3 = at(-halfWidth, -halfDepth);
      const points: Point3[] = [];
      for (const [a, b] of [[p0, p1], [p1, p2], [p2, p3], [p3, p0]] as const) {
        points.push(a, b);
      }
      primitives.push({ kind: 1, points });
      return { primitives, pending };
    }
    if (!wall) {
      pending.push('opening_wall_undecoded');
      return { primitives, pending };
    }
    if (wall.angle !== 0) {
      const arc = wallArcInfo(wall);
      if (!arc) {
        pending.push('opening_arc_window_wall_invalid');
        return { primitives, pending };
      }
      const phi = Math.atan2(position.y - arc.cy, position.x - arc.cx);
      const radius = Math.hypot(position.x - arc.cx, position.y - arc.cy);
      if (!(radius > OPENING_EPS)) {
        pending.push('opening_arc_window_wall_invalid');
        return { primitives, pending };
      }
      const halfAngle = width / (2 * arc.radius);
      pushExtrudedArc(
        primitives, arc.cx, arc.cy, position.z, radius,
        phi - halfAngle, 2 * halfAngle, height,
      );
    } else {
      const dx = wall.end.x - wall.start.x;
      const dy = wall.end.y - wall.start.y;
      const wallLength = Math.hypot(dx, dy);
      if (!(wallLength > OPENING_EPS)) {
        pending.push('opening_arc_window_wall_invalid');
        return { primitives, pending };
      }
      const tangent = Math.atan2(dy, dx);
      const start = polarPoint(position, tangent, -width / 2);
      const end = polarPoint(position, tangent, width / 2);
      pushExtrudedLine(primitives, start, end, height);
    }
    pending.push('opening_frame_3d_pending');
    return { primitives, pending };
  }

  if (kind === 4) {
    if (!hasWallHandle || !wall) {
      pending.push('opening_bay_wall_missing');
      return { primitives, pending };
    }
    const modeFlags = opening.modeFlags ?? 0;
    const flag1 = (modeFlags & 2) !== 0 ? 1 : 0;
    const flag2 = (modeFlags & 4) !== 0 ? 1 : 0;
    const bayAngle = angle + (mirror < 2 ? HALF_PI : -HALF_PI);
    const insulation = bayWallInsulation(wall, position, bayAngle);
    const outline = bayPolyCurves(
      opening, bayAngle, wallT, flag1, flag2, insulation, position,
    );
    if (outline.pending) {
      pending.push(outline.pending);
      return { primitives, pending };
    }
    if (outline.polylines.length > 1) {
      emitBayPolyline3d(outline.polylines[1], primitives, height);
    }
    if ((modeFlags & (2 | 4)) !== 0 && bayStyleValues(opening)?.style === 4) {
      const slabs = bayVerticalSlabs(opening, bayAngle, wallT);
      if (slabs) {
        if ((modeFlags & 2) !== 0) emitBayPolygon3d(slabs.left, primitives, height);
        if ((modeFlags & 4) !== 0) emitBayPolygon3d(slabs.right, primitives, height);
      } else {
        pending.push('opening_bay_slab_invalid');
      }
    }
    const last = outline.polylines[outline.polylines.length - 1];
    if (last) emitBayPolyline3d(last, primitives, height);
    pending.push('opening_frame_3d_pending');
    return { primitives, pending };
  }

  if (kind === 5) {
    if (!wall) {
      pending.push('opening_band_wall_missing');
      return { primitives, pending };
    }
    const baseZ = wall.start.z;
    if (wall.angle !== 0) {
      const arc = wallArcInfo(wall);
      if (!arc) {
        pending.push('opening_band_wall_invalid');
        return { primitives, pending };
      }
      const phi = Math.atan2(position.y - arc.cy, position.x - arc.cx);
      const halfAngle = width / (2 * arc.radius);
      const start = phi - arc.direction * halfAngle;
      const sweep = arc.direction * (width / arc.radius);
      pushExtrudedArc(
        primitives, arc.cx, arc.cy, baseZ, arc.radius, start, sweep, height,
      );
    } else {
      const dx = wall.end.x - wall.start.x;
      const dy = wall.end.y - wall.start.y;
      const length = Math.hypot(dx, dy);
      if (!(length > OPENING_EPS)) {
        pending.push('opening_band_wall_invalid');
        return { primitives, pending };
      }
      const ux = dx / length;
      const uy = dy / length;
      const halfWidth = width / 2;
      const origin: Point3 = { x: position.x, y: position.y, z: baseZ };
      const a = { x: origin.x - ux * halfWidth, y: origin.y - uy * halfWidth, z: baseZ };
      const b = { x: origin.x + ux * halfWidth, y: origin.y + uy * halfWidth, z: baseZ };
      pushExtrudedLine(primitives, a, b, height);
    }
    pending.push('opening_frame_3d_pending');
    pending.push('opening_band_window_3d_pending');
    return { primitives, pending };
  }

  if (kind === 6) {
    const split = opening.panelWidth ?? 0;
    const topOffset = opening.topOffset ?? 0;
    if (![split, topOffset, wallT].every(Number.isFinite)) {
      return { primitives, pending };
    }
    const branchA = mirror === 0 || mirror === 3;
    let lineStart: Point3;
    let lineEnd: Point3;
    const origin: Point3 = { x: position.x, y: position.y, z: 0 };
    if (branchA) {
      lineStart = polarPoint(origin, angle + Math.PI, width * 0.5);
      lineEnd = polarPoint(lineStart, angle, width - split);
    } else {
      const outer = polarPoint(origin, angle, width * 0.5);
      lineStart = polarPoint(outer, angle + Math.PI, width - split);
      lineEnd = outer;
    }
    const lineBaseZ = position.z + height - topOffset;
    lineStart = { ...lineStart, z: lineBaseZ };
    lineEnd = { ...lineEnd, z: lineBaseZ };
    const block3d = opening.block3d ?? 0n;
    const block2d = opening.block2d ?? 0n;
    let block3dEmitted = false;
    if (block3d !== 0n) {
      const fit = doorWinBlockFit({
        block: block3d,
        origin: {
          x: (lineStart.x + lineEnd.x) / 2,
          y: (lineStart.y + lineEnd.y) / 2,
          z: (lineStart.z + lineEnd.z) / 2,
        },
        lineLength: Math.hypot(
          lineEnd.x - lineStart.x,
          lineEnd.y - lineStart.y,
          lineEnd.z - lineStart.z,
        ),
        thickness: topOffset,
        rotation: angle,
      });
      if (fit) {
        primitives.push(fit);
        block3dEmitted = true;
      } else {
        pending.push('opening_3d_block_invalid');
      }
    }
    if (!block3dEmitted) {
      const upper = offsetSegment(lineStart, lineEnd, wallT / 6);
      const lower = offsetSegment(lineStart, lineEnd, -wallT / 6);
      pushExtrudedLine(primitives, upper[0], upper[1], topOffset);
      pushExtrudedLine(primitives, lower[0], lower[1], topOffset);
    }
    const center = branchA
      ? polarPoint(origin, angle, width * 0.5)
      : polarPoint(origin, angle + Math.PI, width * 0.5);
    const centerZ = { ...center, z: position.z };
    const arcStart = branchA
      ? (mirror === 0 ? angle + HALF_PI : angle + Math.PI)
      : (mirror === 1 ? angle : angle - HALF_PI);
    const edgeAngle = branchA
      ? (mirror === 0 ? angle + HALF_PI : angle - HALF_PI)
      : (mirror === 1 ? angle + HALF_PI : angle - HALF_PI);
    let leafEmitted = false;
    if (block2d !== 0n) {
      const leafStart = centerZ;
      const leafEnd = branchA
        ? { ...lineEnd, z: position.z }
        : { ...lineStart, z: position.z };
      const fit = doorWinBlockFit({
        block: block2d,
        origin: {
          x: (leafStart.x + leafEnd.x) / 2,
          y: (leafStart.y + leafEnd.y) / 2,
          z: (leafStart.z + leafEnd.z) / 2,
        },
        lineLength: Math.hypot(
          leafEnd.x - leafStart.x,
          leafEnd.y - leafStart.y,
        ),
        thickness: height,
        rotation: angle,
      });
      if (fit) {
        primitives.push(fit);
        leafEmitted = true;
      } else {
        pending.push('opening_3d_block_invalid');
      }
    }
    const radius = split;
    if (!leafEmitted && Number.isFinite(radius) && radius > OPENING_EPS) {
      pushExtrudedArc(
        primitives, centerZ.x, centerZ.y, centerZ.z, radius, arcStart, HALF_PI, height,
      );
      const edge = polarPoint(centerZ, edgeAngle, radius);
      pushExtrudedLine(primitives, centerZ, edge, height);
    }
    return { primitives, pending };
  }

  if (kind === 7) {
    const block3d = opening.block3d ?? 0n;
    const block2d = opening.block2d ?? 0n;
    const split = opening.panelWidth ?? 0;
    if (!Number.isFinite(split)) return { primitives, pending };
    if (block3d === 0n || block2d === 0n) {
      pending.push('opening_two_door_block_missing');
    }
    const transform = (x: number, y: number): Point3 => {
      let lx = x;
      let ly = y;
      if (mirror === 1) lx = -x;
      else if (mirror === 2) { lx = -x; ly = -y; }
      else if (mirror === 3) ly = -y;
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      return {
        x: position.x + cosine * lx - sine * ly,
        y: position.y + sine * lx + cosine * ly,
        z: 0,
      };
    };
    const p1 = transform(-width / 2, 0);
    const p2 = transform(width / 2 - split, 0);
    const p3 = transform(width / 2, 0);
    const emitLeaf = (block: bigint, start: Point3, end: Point3): void => {
      if (block === 0n) return;
      const fit = doorWinBlockFit({
        block,
        origin: {
          x: (start.x + end.x) / 2,
          y: (start.y + end.y) / 2,
          z: (start.z + end.z) / 2,
        },
        lineLength: Math.hypot(end.x - start.x, end.y - start.y),
        thickness: height,
        rotation: angle,
      });
      if (fit) primitives.push(fit);
      else pending.push('opening_3d_block_invalid');
    };
    emitLeaf(block3d, p1, p2);
    emitLeaf(block2d, p2, p3);
    return { primitives, pending };
  }

  pending.push('opening_native_dispatch_unsupported');
  return { primitives, pending };
}
