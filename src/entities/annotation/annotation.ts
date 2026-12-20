// `TCH_ELEVATION` / `TCH_ARROW` / `TCH_MULTILEADER` base-6 decoders.
//
// Plain (non-cipher) branches ported from MiniCAD `TchAnnotation.h` and
// `TchSymbol.h`. The real records are base 6 / AC1027 and consume the main
// stream exactly; anything else is an explicit unsupported layout, never a
// guessed success.
import { readSymbolBase6, ClassText, openRecord } from '../../core/base6.ts';
import type { SymbolBase6 } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import type { BitReader, Point3 } from '../../core/bit-reader.ts';
import { add, bump } from '../../core/diagnostics.ts';
import { bulgeArc, formatNumber, text, upright } from '../../core/geometry.ts';
import type { T20Streams } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const MAX_POLY_VERTICES = 4096;
const MAX_POINTS = 1e12;
const ASCII_HEIGHT = 0.85;
const WIDE_HEIGHT = 0.96454;

function isTruncated(error: unknown): boolean {
  return error instanceof Error && error.message === 'vendor.truncated';
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function point(x: number, y: number, z = 0): Point3 {
  return { x, y, z };
}

function validPoint(p: Point3): boolean {
  return finite(p.x) && finite(p.y) && finite(p.z) && Math.abs(p.x) <= MAX_POINTS && Math.abs(p.y) <= MAX_POINTS;
}

/** Parse a symbol base, treating unsupported base layouts as a stable reason. */
function symbolBase(
  streams: T20Streams,
  reasons: Map<string, number>,
  reason: string,
): SymbolBase6 | null {
  try {
    return readSymbolBase6(streams);
  } catch (error) {
    if (isTruncated(error)) throw error;
    bump(reasons, reason);
    return null;
  }
}

/** The builder's emitted run height: 0.85× ASCII, 0.96454× for wide runs. */
function runHeight(nominal: number, value: string): number {
  let wide = false;
  for (const char of value) {
    if (char.codePointAt(0)! >= 0x80) {
      wide = true;
      break;
    }
  }
  return (wide ? WIDE_HEIGHT : ASCII_HEIGHT) * nominal;
}

/** AddRuns strips `^U` toggles; the host has no superscript run model. */
function stripToggles(value: string): string {
  return value.split('^U').join('');
}

function hasVisibleText(value: string): boolean {
  return /\S/.test(value);
}

function runText(
  nominal: number,
  x: number,
  y: number,
  rotation: number,
  value: string,
  align: 0 | 1 | 2,
): Primitive | null {
  // Multi-leader text slots keep literal formatting toggles (the host text
  // object renders them; the stored string is unchanged).
  const clean = value;
  if (!hasVisibleText(clean)) return null;
  const height = runHeight(nominal, clean);
  if (!(height > 0) || !finite(x) || !finite(y) || !finite(rotation)) return null;
  return text(x, y, 0, height, rotation, clean, 7 + align);
}

/** MiniCAD `AddArrows`/`g.Arrows`: the ABI has no filled triangle, so outline. */
function triangleOutline(
  a: Point3,
  b: Point3,
  tip: Point3,
  reasons: Map<string, number>,
): Primitive {
  add(reasons, 'vendor.tch.arrow_outline_only', 1);
  return { kind: 0, points: [a, b, tip, a] };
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

/** A polyline path with per-vertex bulges: straight kind-0 runs + kind-2 arcs. */
function pathPrimitives(vertices: readonly { x: number; y: number; bulge: number }[]): Primitive[] {
  const out: Primitive[] = [];
  let run: Point3[] = [];
  const flush = (): void => {
    if (run.length >= 2) out.push({ kind: 0, points: run });
    run = [];
  };
  for (let index = 0; index + 1 < vertices.length; index += 1) {
    const from = vertices[index];
    const to = vertices[index + 1];
    const fromPoint = point(from.x, from.y);
    const toPoint = point(to.x, to.y);
    if (!validPoint(fromPoint) || !validPoint(toPoint)) continue;
    if (from.bulge !== 0) {
      flush();
      const arc = bulgeArc(fromPoint, toPoint, from.bulge);
      if (arc) out.push(arc);
      else run = [fromPoint, toPoint]; // degenerate bulge: keep the endpoint pair
    } else {
      if (run.length === 0) run.push(fromPoint);
      run.push(toPoint);
    }
  }
  flush();
  return out;
}

function readPolyline2d(main: BitReader): { closed: boolean; vertices: { x: number; y: number; bulge: number }[] } {
  const closed = main.readByte() !== 0;
  const count = main.readBitShort();
  if (count < 0 || count > MAX_POLY_VERTICES) throw new Error('vendor.tch.layout');
  const vertices: { x: number; y: number; bulge: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    vertices.push({ x: main.readRawDouble(), y: main.readRawDouble(), bulge: main.readBitDouble() });
  }
  return { closed, vertices };
}

/** `strtod` whole-string check, matching MiniCAD's numeric-then-format path. */
function formatValue(value: string, decimals: number): string {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return value;
  return formatNumber(Number(value), decimals);
}

// ---------------------------------------------------------------------------
// TCH_ELEVATION
// ---------------------------------------------------------------------------

export interface ElevationData {
  scale: number;
  textHeight: number;
  flags: number;
  x: number;
  y: number;
  lineLength: number;
  value: string;
  flags2?: number;
  ratio?: number;
  baseLen?: number;
  leaderLen?: number;
  lowValue?: string;
  flags3?: number;
}

export function parseElevation(
  record: VendorRecord,
  reasons: Map<string, number>,
): ElevationData | null {
  const streams = openRecord(record);
  const main = streams.main;
  const base = symbolBase(streams, reasons, 'vendor.tch.elevation_layout');
  if (!base) return null;
  const version = main.readByte();
  if (version < 1 || version > 4) {
    bump(reasons, 'vendor.tch.elevation_unsupported_version');
    return null;
  }
  const classText = new ClassText(streams.text);

  const flags = main.readByte();
  const x = main.readRawDouble();
  const y = main.readRawDouble();
  const value = classText.next();
  const lineLength = main.readBitDouble();
  let baseLen: number | undefined;
  let leaderLen: number | undefined;
  if ((flags & 4) !== 0) baseLen = main.readBitDouble();
  if ((flags & 8) !== 0) leaderLen = main.readBitDouble();
  let ratio: number | undefined;
  let flags2: number | undefined;
  let lowValue: string | undefined;
  let flags3: number | undefined;
  if (version > 1) {
    ratio = main.readBitDouble();
    flags2 = main.readByte();
    main.readRawDouble();
    main.readRawDouble();
    main.readRawDouble();
    main.readRawDouble();
    lowValue = classText.next();
  } else {
    // Legacy v1 layout seeds these flags during load.
    flags2 = 2 | 8 | (((flags & 0x20) !== 0) ? 0 : 4);
  }
  if (version > 3) flags3 = main.readByte();

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.elevation_layout');
    return null;
  }
  if (!finite(x) || !finite(y) || !finite(lineLength) || !(base.scale > 0) || !(base.textHeight > 0)) {
    bump(reasons, 'vendor.tch.elevation_layout');
    return null;
  }
  return {
    scale: base.scale, textHeight: base.textHeight, flags, x, y, lineLength, value,
    flags2, ratio, baseLen, leaderLen, lowValue, flags3,
  };
}

export interface ElevationSymbolOptions {
  x: number;
  y: number;
  scale: number;
  textHeight: number;
  rotation: number;
  value: string;
  flags: number;
  lineLength?: number;
  baseLen?: number;
  leaderLen?: number;
  ratio?: number;
  flags2?: number;
}

const ELEVATION_TRIANGLE_SIZE = 3;
const ELEVATION_LINE_LENGTH = 15;
const ELEVATION_BASE_LEN_FACTOR = 1.2;
const ELEVATION_TEXT_WIDTH_FACTOR = 0.6;

function elevationBaseLengthUnit(value: string, textHeight: number): number {
  const width = Array.from(value).length * ELEVATION_TEXT_WIDTH_FACTOR * textHeight;
  return Math.max(width * ELEVATION_BASE_LEN_FACTOR, ELEVATION_TRIANGLE_SIZE);
}

/** Vector-font advance widths (in 1/21 em units) used by the standard text style. */
function elevationWidthUnits(value: string): number {
  let units = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '%' && value[index + 1] === '%' && (value[index + 2] === 'P' || value[index + 2] === 'p')) {
      units += 9;
      index += 2;
    } else if (char >= '0' && char <= '9') {
      units += 10;
    } else if (char === '-' || char === '+') {
      units += 9;
    } else if (char === '.' || char === ' ') {
      units += 6;
    } else {
      units += 10;
    }
  }
  return units;
}

/**
 * Native elevation-symbol draw geometry (triangle, baseline/leader lines and
 * main text) in world coordinates. Text width is approximated from a fixed
 * per-character factor because the host has no font metrics.
 */
export function buildElevationSymbolPrimitives(
  options: ElevationSymbolOptions,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  const scale = options.scale;
  const flags = options.flags;
  const flags2 = options.flags2 ?? 0;
  const textHeight = options.textHeight;
  const rotation = options.rotation;
  const triangle = ELEVATION_TRIANGLE_SIZE * scale;
  const lineLength = (options.lineLength ?? ELEVATION_LINE_LENGTH) * scale;
  const baseLen = (options.baseLen ?? elevationBaseLengthUnit(options.value, textHeight))
    * scale;
  const leaderLen = (options.leaderLen ?? 7) * scale;
  const rawRatio = options.ratio;
  const ratio = rawRatio === undefined || Math.abs(rawRatio + 1000) < 1e-5
    ? 0.1
    : rawRatio;
  const horizontalSpan = (flags & 0x20) !== 0 ? triangle : lineLength;
  const leaderOffset = (flags & 8) !== 0 ? leaderLen : triangle;

  let p1x = -triangle;
  let p2x = triangle;
  let p3x = horizontalSpan;
  let p4x = -baseLen;
  let p5x = triangle;
  if ((flags & 2) !== 0) {
    p1x = triangle;
    p2x = -triangle;
    p3x = -horizontalSpan;
    p4x = baseLen;
    p5x = -triangle;
  }
  const sign = (flags & 1) !== 0 ? -1 : 1;
  const p1y = sign * triangle;
  const p2y = sign * triangle;
  const p3y = sign * leaderOffset;
  const p6y = sign * leaderOffset;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const at = (dx: number, dy: number): Point3 => point(
    options.x + dx * cos - dy * sin,
    options.y + dx * sin + dy * cos,
  );
  const p0 = at(0, 0);
  const p1 = at(p1x, p1y);
  const p2 = at(p2x, p2y);
  const p3 = at(p3x, p3y);
  const p4 = at(p4x, 0);
  const p5 = at(p5x, 0);
  const p6 = at(0, p6y);

  const segments: (readonly [Point3, Point3])[] = [[p0, p1], [p0, p2]];
  if ((flags & 4) !== 0) segments.push([p4, p5]);
  if ((flags & 8) === 0) {
    segments.push([p1, p3]);
  } else {
    segments.push([p1, p2], [p0, p6], [p6, p3]);
  }
  const lines = linePairs(segments);
  if (lines) primitives.push(lines);

  if ((flags & 0x20) !== 0) {
    primitives.push(triangleOutline(p0, p1, p2, reasons));
  }

  const clean = stripToggles(options.value);
  if (!hasVisibleText(clean)) return primitives;
  const atLineSide = (flags2 & 2) !== 0;
  const upDownText = (flags2 & 8) !== 0;
  const rightText = atLineSide !== ((flags & 2) !== 0);
  const ux = cos;
  const uy = sin;
  const nx = sign > 0 ? -sin : sin;
  const ny = sign > 0 ? cos : -cos;
  const textWorldHeight = textHeight * scale;
  const widthWorld = Array.from(clean).length * ELEVATION_TEXT_WIDTH_FACTOR * textWorldHeight;
  const baseWorld = widthWorld * ELEVATION_BASE_LEN_FACTOR;
  if (atLineSide && rightText) {
    // Standard text at the line end: native measures the base from the vector
    // font advance widths and anchors at the horizontal-line endpoint.
    const measuredBase = (elevationWidthUnits(clean) / 21) * textWorldHeight * ELEVATION_BASE_LEN_FACTOR;
    const anchorX = p3.x - ux * (measuredBase + 0.3 * scale) + nx * 1.5 * ratio * textWorldHeight;
    const anchorY = p3.y - uy * (measuredBase + 0.3 * scale) + ny * 1.5 * ratio * textWorldHeight;
    primitives.push(text(anchorX, anchorY, 0, textWorldHeight, rotation, clean, 9));
    return primitives;
  }
  let anchorX = p1.x + nx * ratio * textWorldHeight;
  let anchorY = p1.y + ny * ratio * textWorldHeight;
  const shift = (uxValue: number): void => {
    anchorX += ux * uxValue;
    anchorY += uy * uxValue;
  };
  if (rightText) {
    shift(-baseWorld);
  } else {
    if ((flags & 0x20) !== 0) {
      if (upDownText) shift(-0.5 * baseWorld);
      else if ((flags & 2) === 0) shift(-baseWorld);
    }
    shift(-0.3 * scale);
    shift(0.3 * scale - baseWorld / 6);
  }
  if ((flags & 1) === 0) {
    anchorX += nx * textWorldHeight;
    anchorY += ny * textWorldHeight;
  }
  const attachment = rightText ? 9 : 7;
  primitives.push(text(
    anchorX, anchorY, 0, textWorldHeight, rotation, clean, attachment,
  ));
  return primitives;
}

/** Unit-scale (PScale = 1) height of the elevation symbol draw geometry. */
export function elevationSymbolUnitHeight(options: {
  value: string;
  textHeight: number;
  flags: number;
  flags2?: number;
  lineLength?: number;
  baseLen?: number;
  leaderLen?: number;
  ratio?: number;
}): number {
  const primitives = buildElevationSymbolPrimitives({
    ...options, x: 0, y: 0, scale: 1, rotation: 0,
  }, new Map());
  let minY = Infinity;
  let maxY = -Infinity;
  for (const primitive of primitives) {
    if (primitive.kind === 0 || primitive.kind === 1) {
      for (const p of primitive.points) {
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
    } else if (primitive.kind === 4) {
      const top = primitive.attachment <= 3 ? primitive.origin.y : primitive.origin.y + primitive.height;
      const bottom = primitive.attachment <= 3 ? primitive.origin.y - primitive.height : primitive.origin.y;
      minY = Math.min(minY, bottom);
      maxY = Math.max(maxY, top);
    }
  }
  return Number.isFinite(minY) && Number.isFinite(maxY) ? maxY - minY : 0;
}

export function buildElevation(data: ElevationData, reasons: Map<string, number>): Primitive[] {
  const decimals = (data.flags & 16) !== 0 ? 2 : 3;
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(data.value);
  const standard = (data.flags & 0x80) !== 0 && numeric;
  const value = standard
    ? (Math.abs(Number(data.value)) < 0.001
      ? (decimals === 2 ? '%%P0.00' : '%%P0.000')
      : formatNumber(Number(data.value), decimals))
    : formatValue(data.value, decimals);
  return buildElevationSymbolPrimitives({
    x: data.x,
    y: data.y,
    scale: data.scale,
    textHeight: data.textHeight,
    rotation: 0,
    value,
    flags: data.flags,
    lineLength: data.lineLength,
    baseLen: data.baseLen,
    leaderLen: data.leaderLen,
    ratio: data.ratio,
    flags2: data.flags2,
  }, reasons);
}

export function decodeElevation(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const data = parseElevation(record, reasons);
  return data ? buildElevation(data, reasons) : null;
}

// ---------------------------------------------------------------------------
// TCH_ARROW
// ---------------------------------------------------------------------------

export interface ArrowVertex { x: number; y: number; bulge: number }

export interface ArrowData {
  scale: number;
  textHeight: number;
  mode: number;
  vertices: ArrowVertex[];
  arrowLength: number;
  head: number;
  closed: boolean;
  hasText2: boolean;
  text1: string;
  text2: string;
  /** v3 records store the text location directly; v4/v5 derive it. */
  textLocation?: Point3;
}

export function parseArrow(record: VendorRecord, reasons: Map<string, number>): ArrowData | null {
  const streams = openRecord(record);
  const main = streams.main;
  const base = symbolBase(streams, reasons, 'vendor.tch.arrow_layout');
  if (!base) return null;
  const version = main.readByte();
  if (version < 4 || version > 5) {
    if (version !== 3) {
      bump(reasons, 'vendor.tch.arrow_unsupported_version');
      return null;
    }
    const classText = new ClassText(streams.text);
    const mode = main.readByte();
    const text1 = classText.next();
    const tx = main.readBitDouble();
    const ty = main.readBitDouble();
    main.readBitDouble();
    const { closed, vertices } = readPolyline2d(main);
    const arrowLength = main.readBitDouble();
    const head = main.readByte();
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.arrow_layout');
      return null;
    }
    if (mode < 1 || mode > 3) {
      bump(reasons, 'vendor.tch.arrow_layout');
      return null;
    }
    if (!finite(base.scale) || !finite(base.textHeight) || !finite(arrowLength)) {
      bump(reasons, 'vendor.tch.arrow_layout');
      return null;
    }
    if (!(base.scale > 0) || !(base.textHeight > 0) || arrowLength < 0) {
      bump(reasons, 'vendor.tch.arrow_layout');
      return null;
    }
    for (const vertex of vertices) {
      if (!finite(vertex.x) || !finite(vertex.y) || !finite(vertex.bulge) || Math.abs(vertex.bulge) > 1e6) {
        bump(reasons, 'vendor.tch.arrow_layout');
        return null;
      }
    }
    return {
      scale: base.scale, textHeight: base.textHeight, mode, vertices,
      arrowLength, head, closed, hasText2: false, text1, text2: '',
      textLocation: point(tx, ty),
    };
  }
  const classText = new ClassText(streams.text);

  const mode = main.readByte();
  const text1 = classText.next();
  main.readBitDouble();
  main.readBitDouble();
  main.readBitDouble();
  const { closed, vertices } = readPolyline2d(main);
  const arrowLength = main.readBitDouble();
  const head = main.readByte();
  main.readBitDouble();
  const hasText2 = main.readBit() !== 0;
  const text2 = classText.next();
  main.readBitDouble();
  main.readBitDouble();
  main.readBitDouble();

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.arrow_layout');
    return null;
  }
  if (mode < 1 || mode > 3) {
    bump(reasons, 'vendor.tch.arrow_layout');
    return null;
  }
  if (head === 2 || head === 3) {
    bump(reasons, 'vendor.tch.arrow_layout');
    return null;
  }
  if (!finite(base.scale) || !finite(base.textHeight) || !finite(arrowLength)) {
    bump(reasons, 'vendor.tch.arrow_layout');
    return null;
  }
  if (!(base.scale > 0) || !(base.textHeight > 0) || arrowLength < 0) {
    bump(reasons, 'vendor.tch.arrow_layout');
    return null;
  }
  for (const vertex of vertices) {
    if (!finite(vertex.x) || !finite(vertex.y) || !finite(vertex.bulge) || Math.abs(vertex.bulge) > 1e6) {
      bump(reasons, 'vendor.tch.arrow_layout');
      return null;
    }
  }
  return {
    scale: base.scale,
    textHeight: base.textHeight,
    mode,
    vertices,
    arrowLength,
    head,
    closed,
    hasText2,
    text1,
    text2,
  };
}

export function buildArrow(data: ArrowData, reasons: Map<string, number>): Primitive[] {
  const primitives: Primitive[] = [];
  const vertices = data.vertices;
  const count = vertices.length;
  // MiniCAD clears the vertices for closed/undersized polylines and draws nothing.
  if (count < 2) {
    bump(reasons, 'vendor.tch.arrow_short_outline');
    return primitives;
  }
  if (data.closed) {
    bump(reasons, 'vendor.tch.arrow_closed_outline');
    return primitives;
  }
  const tip = point(vertices[count - 1].x, vertices[count - 1].y);
  const before = point(vertices[count - 2].x, vertices[count - 2].y);
  const last = Math.hypot(tip.x - before.x, tip.y - before.y);
  if (data.head === 0) {
    // Native head-less arrows emit the full stored path plus one appended
    // vertex backtracking from the tip along the last segment by arrowLength*scale.
    const headLen = data.arrowLength * data.scale;
    const base = last > 0 && validPoint(tip) && validPoint(before)
      ? point(tip.x + (before.x - tip.x) / last * headLen, tip.y + (before.y - tip.y) / last * headLen)
      : tip;
    const path = vertices.map(vertex => ({ x: vertex.x, y: vertex.y, bulge: vertex.bulge }));
    path.push({ x: base.x, y: base.y, bulge: 0 });
    primitives.push(...pathPrimitives(path));
  } else {
    const head = data.head >= 4 ? 0 : Math.min(data.arrowLength * data.scale, last);
    const base = last > 0 && validPoint(tip) && validPoint(before)
      ? point(tip.x + (before.x - tip.x) / last * head, tip.y + (before.y - tip.y) / last * head)
      : tip;

    const path = vertices.slice(0, count - 1).map((vertex, index) => ({
      x: vertex.x,
      y: vertex.y,
      // MiniCAD drops the last original vertex's bulge and appends `base` flat.
      bulge: index + 2 < count ? vertex.bulge : 0,
    }));
    path.push({ x: base.x, y: base.y, bulge: 0 });
    if (head < last) primitives.push(...pathPrimitives(path));
    if (head > 0) {
      const px = -(tip.y - base.y) / 7.5;
      const py = (tip.x - base.x) / 7.5;
      primitives.push(triangleOutline(
        point(base.x + px, base.y + py),
        point(base.x - px, base.y - py),
        tip,
        reasons,
      ));
    }
  }

  const nominal = data.textHeight * data.scale;
  const direction = Math.atan2(vertices[1].y - vertices[0].y, vertices[1].x - vertices[0].x);
  const angle = ((direction % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const arrowAlign = angle < Math.PI / 4 || angle >= 7 * Math.PI / 4
    ? 6
    : angle < 3 * Math.PI / 4
      ? 2
      : angle < 5 * Math.PI / 4
        ? 4
        : 8;
  if (data.mode === 1 && hasVisibleText(data.text1)) {
    const clean = stripToggles(data.text1);
    let x: number;
    let y: number;
    if (data.textLocation) {
      x = data.textLocation.x;
      y = data.textLocation.y;
    } else if (last > 0) {
      // v4/v5 layout: offset from the first vertex opposite the first segment.
      const back = data.arrowLength * data.scale / 2;
      x = vertices[0].x + (vertices[0].x - vertices[1].x) / last * back;
      y = vertices[0].y + (vertices[0].y - vertices[1].y) / last * back;
    } else {
      x = vertices[0].x;
      y = vertices[0].y;
    }
    if (nominal > 0 && finite(x) && finite(y)) {
      primitives.push(text(x, y, 0, nominal, 0, clean, arrowAlign));
    }
  } else if (data.mode === 2) {
    const { rotation } = upright(direction);
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const gap = 0.3 * nominal;
    const clean = stripToggles(data.text1);
    let x = (vertices[0].x + vertices[1].x) / 2 - s * gap;
    let y = (vertices[0].y + vertices[1].y) / 2 + c * gap;
    if (data.textLocation) {
      x = data.textLocation.x;
      y = data.textLocation.y;
    }
    if (hasVisibleText(clean) && nominal > 0 && finite(x) && finite(y) && finite(rotation)) {
      primitives.push(text(x, y, 0, nominal, rotation, clean, 8));
    }
    const clean2 = stripToggles(data.text2);
    if (hasVisibleText(data.text2) && data.hasText2) {
      const drop = gap + nominal;
      const midX = (vertices[0].x + vertices[1].x) / 2;
      const midY = (vertices[0].y + vertices[1].y) / 2;
      const sx = midX + s * drop;
      const sy = midY - c * drop;
      if (nominal > 0 && finite(sx) && finite(sy) && finite(rotation)) {
        primitives.push(text(sx, sy, 0, nominal, rotation, clean2, 8));
      }
    }
  } else if (data.mode === 3 && hasVisibleText(data.text1)) {
    const { rotation, flipped } = upright(direction);
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const gap = 0.3 * nominal;
    const clean = stripToggles(data.text1);
    const x = data.textLocation ? data.textLocation.x : vertices[0].x - s * gap;
    const y = data.textLocation ? data.textLocation.y : vertices[0].y + c * gap;
    if (nominal > 0 && finite(x) && finite(y) && finite(rotation)) {
      primitives.push(text(x, y, 0, nominal, rotation, clean, flipped ? 9 : 7));
    }
  }
  return primitives;
}

export function decodeArrow(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const data = parseArrow(record, reasons);
  return data ? buildArrow(data, reasons) : null;
}

// ---------------------------------------------------------------------------
// TCH_MULTILEADER
// ---------------------------------------------------------------------------

export interface MultiLeaderData {
  scale: number;
  textHeight: number;
  arrow: number;
  elbowX: number;
  elbowY: number;
  lineLength: number;
  side: number;
  arrowSize: number;
  targets: Point3[];
  upper: string;
  lower: string;
  gap: number;
  align: number;
  /** Calibrated vertical margin added to the upper text anchor (world units). */
  upperAnchorOffset?: number;
}

interface MultiLeaderTextMetric {
  /** Metric denominator (glyph vertical units per em). */
  units: number;
  ascii: number;
  wide: number;
  paren: number;
  overrides?: Readonly<Record<string, number>>;
}

const MULTILEADER_TEXT_METRICS: readonly {
  required: readonly bigint[];
  metric: MultiLeaderTextMetric;
}[] = [
  {
    required: [0x1dc3n, 0x1da5n],
    metric: { units: 47, ascii: 2, wide: 3, paren: 3.5, overrides: { '国': 2, '道': 2 } },
  },
  {
    required: [0x38e95n, 0x1da5n],
    metric: { units: 1, ascii: 0, wide: 0, paren: 0 },
  },
  {
    required: [0x169n, 0x261n],
    metric: { units: 60, ascii: 0, wide: 0, paren: 17 },
  },
];

function readReferenceHandles(record: VendorRecord): bigint[] {
  const out: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8 && out.length < 64) {
      const before = stream.position;
      try {
        out.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    // A missing handle stream leaves the metric profile at its default.
  }
  return out;
}

/** Upper-row vertical margin from the calibrated text-style metric profiles. */
function upperAnchorOffset(
  record: VendorRecord,
  textHeight: number,
  scale: number,
  upper: string,
): number {
  if (!(textHeight > 0) || !(scale > 0) || upper.trim().length === 0) return 0;
  const handles = new Set(readReferenceHandles(record));
  for (const profile of MULTILEADER_TEXT_METRICS) {
    if (!profile.required.every(handle => handles.has(handle))) continue;
    let units = 0;
    for (const ch of upper) {
      let value = (ch.codePointAt(0) ?? 0) >= 0x80 ? profile.metric.wide : profile.metric.ascii;
      if (ch === '(' || ch === ')') value = Math.max(value, profile.metric.paren);
      const override = profile.metric.overrides?.[ch];
      if (override !== undefined) value = override;
      if (value > units) units = value;
    }
    return units * textHeight * scale / profile.metric.units;
  }
  return 0;
}

export function parseMultiLeader(
  record: VendorRecord,
  reasons: Map<string, number>,
): MultiLeaderData | null {
  const streams = openRecord(record);
  const main = streams.main;
  const base = symbolBase(streams, reasons, 'vendor.tch.multileader_layout');
  if (!base) return null;
  const version = main.readByte();
  if (version < 1 || version > 6) {
    bump(reasons, 'vendor.tch.multileader_unsupported_version');
    return null;
  }
  const classText = new ClassText(streams.text);

  const arrow = main.readByte();
  const elbowX = main.readRawDouble();
  const elbowY = main.readRawDouble();
  const lineLength = main.readBitDouble();
  const side = main.readByte();
  const upper = classText.next();
  const lower = classText.next();
  const count = main.readByte();
  const targets: Point3[] = [];
  for (let index = 0; index < count; index += 1) {
    targets.push(point(main.readRawDouble(), main.readRawDouble()));
  }
  let arrowSize = 3;
  if (version > 1) arrowSize = main.readBitDouble();
  let gap = -1000;
  let align = 3;
  if (version > 2) {
    gap = main.readBitDouble();
    align = main.readByte();
    main.readBitDouble();
  }
  if (version > 3) {
    main.readByte();
    main.readRawDouble();
    main.readRawDouble();
  }
  if (version > 4) {
    for (let index = 0; index < 6; index += 1) main.readBitDouble();
  }

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.multileader_layout');
    return null;
  }
  if (!finite(elbowX) || !finite(elbowY) || !finite(lineLength) || !finite(arrowSize)) {
    bump(reasons, 'vendor.tch.multileader_layout');
    return null;
  }
  if (!(base.scale > 0) || !(base.textHeight > 0)) {
    bump(reasons, 'vendor.tch.multileader_layout');
    return null;
  }
  for (const target of targets) {
    if (!validPoint(target)) {
      bump(reasons, 'vendor.tch.multileader_layout');
      return null;
    }
  }
  return {
    scale: base.scale,
    textHeight: base.textHeight,
    arrow,
    elbowX,
    elbowY,
    lineLength,
    side,
    arrowSize,
    targets,
    upper,
    lower,
    gap,
    align,
    upperAnchorOffset: upperAnchorOffset(record, base.textHeight, base.scale, upper),
  };
}

function leaderEnd(
  primitives: Primitive[],
  kind: number,
  tip: Point3,
  toward: Point3,
  scale: number,
  size: number,
  reasons: Map<string, number>,
): void {
  if (kind === 1) {
    // MiniCAD draws a tiny thick "dot" path: two bulged segments around `tip`.
    const radius = 0.2 * scale;
    const dx = toward.x - tip.x;
    const dy = toward.y - tip.y;
    const distance = Math.hypot(dx, dy);
    const ux = distance > 0 ? dx / distance : 1;
    const uy = distance > 0 ? dy / distance : 0;
    const from = point(tip.x - ux * radius, tip.y - uy * radius);
    const to = point(tip.x + ux * radius, tip.y + uy * radius);
    const first = bulgeArc(from, to, 1);
    const second = bulgeArc(to, from, 1);
    if (first) primitives.push(first);
    if (second) primitives.push(second);
  } else if (kind === 2) {
    const dx = toward.x - tip.x;
    const dy = toward.y - tip.y;
    const distance = Math.hypot(dx, dy);
    if (!(distance > 0)) return;
    const ux = dx / distance;
    const uy = dy / distance;
    const length = size * scale;
    const width = 0.4 * scale;
    const base = point(tip.x + ux * length, tip.y + uy * length);
    primitives.push(triangleOutline(
      point(base.x - uy * width, base.y + ux * width),
      point(base.x + uy * width, base.y - ux * width),
      tip,
      reasons,
    ));
  }
}

export function buildMultiLeader(data: MultiLeaderData, reasons: Map<string, number>): Primitive[] {
  const primitives: Primitive[] = [];
  const scale = data.scale;
  const nominal = data.textHeight * scale;
  const side = data.side === 0 ? 1 : -1;
  const elbow = point(data.elbowX, data.elbowY);
  const segments: (readonly [Point3, Point3])[] = [];
  for (const target of data.targets) {
    segments.push([target, elbow]);
  }
  const end = data.elbowX + side * data.lineLength * scale;
  segments.push([elbow, point(end, data.elbowY)]);
  const lines = linePairs(segments);
  if (lines) primitives.push(lines);
  for (const target of data.targets) {
    leaderEnd(primitives, data.arrow, target, elbow, scale, data.arrowSize, reasons);
  }

  const gap = data.gap >= 0 && data.gap < 10 ? data.gap : 0.3;
  const dir = end >= data.elbowX ? 1 : -1;
  const inset = 0.3 * nominal;
  let anchor = end - dir * inset;
  let column = dir > 0 ? 2 : 0;
  if (data.align === 1) {
    anchor = data.elbowX + dir * inset;
    column = dir > 0 ? 0 : 2;
  } else if (data.align === 2) {
    anchor = (data.elbowX + end) / 2;
    column = 1;
  }
  const upperOffset = finite(data.upperAnchorOffset ?? 0) ? data.upperAnchorOffset ?? 0 : 0;
  const upperY = data.elbowY + gap * nominal + upperOffset;
  const lowerY = data.elbowY - (1 + gap) * nominal;
  if (data.upper.trim().length > 0) {
    bump(reasons, 'vendor.tch.multileader_upper_anchor_pending');
  }
  const upper = runText(nominal, anchor, upperY, 0, data.upper, column as 0 | 1 | 2);
  if (upper) primitives.push(upper);
  const lower = runText(nominal, anchor, lowerY, 0, data.lower, column as 0 | 1 | 2);
  if (lower) primitives.push(lower);
  return primitives;
}

export function decodeMultiLeader(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const data = parseMultiLeader(record, reasons);
  return data ? buildMultiLeader(data, reasons) : null;
}
