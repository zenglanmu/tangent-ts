// `TCH_VERTICALSECTION`: fixed vertical-profile drawing.
//
// The legacy body used by the checked samples stores an insert point, three
// scale shorts, four doubles, a header string, a list of well/pipe rows and a
// profile point list. The plan view draws the fixed elevation ruler, profile
// graph and station table; the 3D/spatial view intentionally emits nothing.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

const HALF_PI = Math.PI / 2;
const TEXT_HEIGHT_FACTOR = 0.85;
const TEXT_UNIT_BASE = 0.08;
const TEXT_UNIT_HEIGHT = 4.4625;
const DEFAULT_TEXT_HEIGHT = 3.5;
const DEFAULT_SCALE_X = 1000;
const DEFAULT_SCALE_Y = 200;
const ELEVATION_SPLIT_FACTOR = 0.8 / 1.5;
// The document pipe-length precision and label prefix are not stored in this
// entity record; these defaults reproduce the fixed-drawing table layout used
// by the checked sample and are reported through an assumption diagnostic.
const PIPE_LENGTH_PRECISION_ASSUMED = 99;
const PIPE_LABEL_PREFIX_ASSUMED = 'DN';

export interface VerticalSectionWell {
  name: string;
  ushort: number;
  doubles: number[];
  flag1: boolean;
  flag2: boolean;
  handle: bigint;
  extra?: number;
  extraText?: string;
}

export interface VerticalSectionData {
  point: Point3;
  label: string;
  wellCount: number;
  points: Point3[];
  version: number;
  scale: number;
  labelVersion?: number;
  textHeight?: number;
  styleSecond?: number;
  scaleX?: number;
  scaleY?: number;
  mode?: number;
  startDepth?: number;
  second?: number;
  maxElev?: number;
  minElev?: number;
  header?: string;
  trailer?: string;
  wells?: VerticalSectionWell[];
}

function readHandleSlots(record: VendorRecord): bigint[] {
  try {
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    const values: bigint[] = [];
    while (handles.remaining >= 8 && values.length < 4096) {
      values.push(handles.readHandle(record.handle));
    }
    return values;
  } catch {
    return [];
  }
}

export function parseVerticalSection(
  record: VendorRecord,
  reasons: Map<string, number>,
): VerticalSectionData | null {
  const handles = readHandleSlots(record);
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.verticalsection_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    const textHeight = main.readBitDouble();
    const styleSecond = main.readBitDouble();
    const version = main.readByte();
    if (version < 1 || version > 4) {
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    if (version === 4) {
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    const scaleX = main.readBitShort();
    const scaleY = main.readBitShort();
    const mode = main.readBitShort();
    const startDepth = main.readBitDouble();
    const second = main.readBitDouble();
    const maxElev = main.readBitDouble();
    const minElev = main.readBitDouble();
    const label = streams.text.next();
    const wellCount = main.readBitShort();
    if (wellCount < 0 || wellCount > 4096) {
      bump(reasons, 'vendor.tch.verticalsection_layout');
      return null;
    }
    const wells: VerticalSectionWell[] = [];
    for (let index = 0; index < wellCount; index += 1) {
      const name = streams.text.next();
      const ushort = main.readBitShort();
      const doubles: number[] = [];
      for (let i = 0; i < 9; i += 1) doubles.push(main.readBitDouble());
      const flag1 = main.readBit() === 1;
      const flag2 = main.readBit() === 1;
      let extra: number | undefined;
      let extraText: string | undefined;
      if (version > 1) {
        extra = main.readBitDouble();
        if (version < 3) main.readBitShort();
        else main.readBitDouble();
        extraText = streams.text.next();
      }
      wells.push({
        name, ushort, doubles, flag1, flag2, handle: 0n,
        ...(extra !== undefined ? { extra } : {}),
        ...(extraText !== undefined ? { extraText } : {}),
      });
    }
    if (handles.length >= wells.length) {
      const offset = handles.length - wells.length;
      for (let index = 0; index < wells.length; index += 1) {
        wells[index].handle = handles[offset + index];
      }
    } else if (wells.length > 0) {
      bump(reasons, 'vendor.tch.verticalsection_handles_missing');
    }
    const pointCount = main.readBitShort();
    if (pointCount < 0 || pointCount > 4096) {
      bump(reasons, 'vendor.tch.verticalsection_layout');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < pointCount; index += 1) points.push(main.read3BitDouble());
    const trailer = version > 1 ? streams.text.next() : '';
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.verticalsection_layout');
      return null;
    }
    if (![point.x, point.y, point.z].every(Number.isFinite) ||
        points.some(p => ![p.x, p.y, p.z].every(Number.isFinite)) ||
        !wells.every(w => w.doubles.every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.verticalsection_geometry_invalid');
      return null;
    }
    return {
      point, label, wellCount, points, version, scale: base.scale,
      labelVersion, textHeight, styleSecond, scaleX, scaleY, mode,
      startDepth, second, maxElev, minElev, header: label, trailer, wells,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.verticalsection_layout');
    return null;
  }
}

function linePrimitive(from: Point3, to: Point3): Primitive {
  return { kind: 0, points: [from, to] };
}

function segmentPrimitive(
  out: Primitive[],
  x1: number, y1: number, x2: number, y2: number,
): void {
  out.push(linePrimitive({ x: x1, y: y1, z: 0 }, { x: x2, y: y2, z: 0 }));
}

function textWidthUnits(value: string): number {
  if (value.length === 0) return 0;
  let units = 0;
  for (let index = 0; index + 1 < value.length; index += 1) {
    const ch = value[index];
    if (ch === '1') units += 32;
    else if (ch === '.') units += 0;
    else if (ch === ':') units += 10;
    else if (ch === 'Y') units += 20;
    else if (ch === 'D' || ch === 'N') units += 33;
    else units += 40;
  }
  const last = value[value.length - 1];
  if (last === '1') units += 30;
  else if (last === '4') units += 50;
  else if (last === '6' || last === '9') units += 46;
  else units += 48;
  return units;
}

/** Per-character advance table for the fixed-drawing text extents. */
function sectionTextWidth(value: string, textHeight: number): number {
  if (value.length === 0) return 0;
  const unit = TEXT_UNIT_BASE * (textHeight / TEXT_UNIT_HEIGHT);
  return textWidthUnits(value) * unit;
}

function pushText(
  out: Primitive[],
  value: string,
  x: number,
  y: number,
  height: number,
  rotation: number,
): void {
  out.push({
    kind: 4,
    origin: { x, y, z: 0 },
    height,
    rotation,
    wrapWidth: 0,
    attachment: 7,
    text: value,
  });
}

function pushCross(
  out: Primitive[],
  baseX: number,
  baseY: number,
  width: number,
  height: number,
): void {
  if (width === 0 || height === 0) {
    const point: Point3 = { x: baseX, y: baseY, z: 0 };
    out.push(linePrimitive(point, { ...point }));
    out.push(linePrimitive(point, { ...point }));
    return;
  }
  // First diagonal carries the text height in Z in the stored drawing; the
  // second is planar.
  out.push(linePrimitive(
    { x: baseX, y: baseY, z: 0 },
    { x: baseX + width, y: baseY + height, z: height },
  ));
  out.push(linePrimitive(
    { x: baseX, y: baseY + height, z: 0 },
    { x: baseX + width, y: baseY, z: 0 },
  ));
}

function finitePositive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function formatFixed(value: number, decimals = 2): string {
  return Number.isFinite(value) ? value.toFixed(decimals) : '0.00';
}

function formatPipeLengthValue(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  // Fixed-drawing formatting rounds to 17 significant digits, then zero-pads
  // to the configured decimal count.
  const decimals = PIPE_LENGTH_PRECISION_ASSUMED;
  let raw = value.toPrecision(17);
  let sign = '';
  if (raw.startsWith('-')) {
    sign = '-';
    raw = raw.slice(1);
  }
  const [mantissa, exponentText] = raw.toLowerCase().split('e');
  const exponent = exponentText ? Number.parseInt(exponentText, 10) : 0;
  const [intPart, fracPart = ''] = mantissa.split('.');
  let digits = intPart + fracPart;
  let point = intPart.length + exponent;
  if (point <= 0) {
    digits = '0'.repeat(-point) + digits;
    point = 0;
  }
  const outInt = digits.slice(0, point) || '0';
  let outFrac = digits.slice(point);
  outFrac = outFrac.length < decimals
    ? outFrac.padEnd(decimals, '0')
    : outFrac.slice(0, decimals);
  return `${sign}${outInt}.${outFrac}`;
}

function formatPipeDiameterValue(ushort: number): string {
  return `${PIPE_LABEL_PREFIX_ASSUMED}${Number.isFinite(ushort) ? ushort : 0}`;
}

function formatPipeSlopeValue(slope: number): string {
  if (!Number.isFinite(slope)) return '0.00';
  if (Math.trunc(slope * 1000) * 10 === Math.trunc(slope * 10000)) {
    if (Math.trunc(slope * 100) * 10 === Math.trunc(slope * 1000)) {
      return slope.toFixed(2);
    }
    return slope.toFixed(3);
  }
  return slope.toFixed(4);
}

function pipeRowStrings(ctx: SectionGeometryContext, token: string): string[] | null {
  const value = token.trim();
  if (value.startsWith('管道长度')) {
    return ctx.pipes.map(pipe => formatPipeLengthValue(pipe.doubles[0]));
  }
  if (value.startsWith('管径')) {
    return ctx.pipes.map(pipe => formatPipeDiameterValue(pipe.ushort));
  }
  if (value.startsWith('管道坡度')) {
    return ctx.pipes.map(pipe => formatPipeSlopeValue(pipe.doubles[6]));
  }
  return null;
}

function rowKind(token: string): string | null {
  const value = token.trim();
  if (value === '桩号') return 'stake';
  if (value === '井编号') return 'well';
  if (value.startsWith('设计地面标高')) return 'designGround';
  if (value.startsWith('埋设深度')) return 'buriedDepth';
  if (value.startsWith('覆土厚度')) return 'coverDepth';
  if (value.startsWith('管标高')) return 'pipeElevation';
  return null;
}

interface SectionGeometryContext {
  pscale: number;
  hScale: number;
  vScale: number;
  textHeight: number;
  styleHeight: number;
  insert: Point3;
  x0: number;
  baseY: number;
  wells: VerticalSectionWell[];
  pipes: VerticalSectionWell[];
  xs: number[];
}

function elevationY(ctx: SectionGeometryContext, elevation: number, firstDesign: number): number {
  return ctx.baseY + (elevation - firstDesign) * ctx.vScale;
}

function ceilingTick(maxElev: number): number {
  let tick = Math.trunc(maxElev + 1.0);
  if (Math.abs(maxElev - tick) < 0.2) tick += 1;
  return tick;
}

function floorTick(minElev: number): number {
  let tick = Math.trunc(minElev);
  if (minElev < 0 && tick < Math.abs(minElev)) tick -= 1;
  if (Math.abs(minElev - tick) < 0.2) tick -= 1;
  return tick;
}

function wellAdjacentPipe(ctx: SectionGeometryContext, index: number): VerticalSectionWell | null {
  if (ctx.pipes.length === 0) return null;
  if (index < ctx.pipes.length) return ctx.pipes[index];
  return ctx.pipes[ctx.pipes.length - 1];
}

function sectionCellTexts(
  ctx: SectionGeometryContext,
  kind: string,
): string[][] {
  const rows: string[][] = [];
  for (let index = 0; index < ctx.wells.length; index += 1) {
    const well = ctx.wells[index];
    const d = well.doubles;
    const d3 = d[3];
    const d4 = d[4];
    const pipe = wellAdjacentPipe(ctx, index);
    const pipeDiameter = pipe ? Math.abs(pipe.ushort) / 1000 : 0;
    if (kind === 'well') rows.push([well.name]);
    else if (kind === 'designGround') rows.push([formatFixed(d[2])]);
    else if (kind === 'buriedDepth') rows.push([formatFixed(d[5])]);
    else if (kind === 'coverDepth') rows.push([formatFixed(d[5] - pipeDiameter)]);
    else if (kind === 'pipeElevation') {
      if (d4 === 0 || Math.abs(d4 - d3) < 1e-9) rows.push([formatFixed(d3)]);
      else rows.push([formatFixed(d4), formatFixed(d3)]);
    }
  }
  return rows;
}

function emitSectionCells(
  out: Primitive[],
  ctx: SectionGeometryContext,
  token: string,
  centerY: number,
): void {
  const kind = rowKind(token);
  if (kind === null) return;
  const textHeight = ctx.textHeight;
  if (kind === 'stake') {
    for (const x of ctx.xs) pushCross(out, x, centerY, 0, 0);
    return;
  }
  const rows = sectionCellTexts(ctx, kind);
  for (let index = 0; index < rows.length; index += 1) {
    const values = rows[index];
    const x = ctx.xs[index];
    if (kind === 'well') {
      const value = values[0] ?? '';
      const width = sectionTextWidth(value, textHeight);
      if (width === 0) {
        pushCross(out, x, centerY, 0, 0);
        continue;
      }
      pushCross(out, x, centerY, width, textHeight);
      pushText(out, value, x - width / 2, centerY - textHeight / 2, textHeight, 0);
      continue;
    }
    if (values.length === 1) {
      const value = values[0];
      const width = sectionTextWidth(value, textHeight);
      const baseY = centerY + width / 2;
      pushCross(out, x, baseY, width, textHeight);
      pushText(out, value, x + textHeight / 2, centerY - width / 2, textHeight, HALF_PI);
      continue;
    }
    const split = ELEVATION_SPLIT_FACTOR * ctx.pscale;
    const left = values[0];
    const leftWidth = sectionTextWidth(left, textHeight);
    const leftBaseY = centerY + leftWidth / 2;
    const leftX = x - split;
    pushCross(out, leftX, leftBaseY, leftWidth, textHeight);
    pushText(out, left, leftX, centerY - leftWidth / 2, textHeight, HALF_PI);
    const right = values[1];
    const rightWidth = sectionTextWidth(right, textHeight);
    const rightBaseY = centerY + rightWidth / 2;
    const rightX = x + split;
    pushCross(out, rightX, rightBaseY, rightWidth, textHeight);
    pushText(out, right, rightX + textHeight, centerY - rightWidth / 2, textHeight, HALF_PI);
  }
}

function sectionTableRowHeights(
  ctx: SectionGeometryContext,
  tokens: string[],
): number[] {
  const baseRow = (ctx.styleHeight + 3) * ctx.pscale;
  const minimumRow = baseRow * 1.2;
  const heights: number[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const pipeStrings = pipeRowStrings(ctx, tokens[index]);
    if (pipeStrings !== null) {
      let maxWidth = 0;
      for (const value of pipeStrings) {
        maxWidth = Math.max(maxWidth, sectionTextWidth(value, ctx.textHeight));
      }
      heights.push(Math.max(minimumRow, maxWidth * 1.2));
      continue;
    }
    const kind = rowKind(tokens[index]);
    if (index === 0 || kind === 'stake') {
      heights.push(baseRow);
      continue;
    }
    if (kind === null) {
      heights.push(minimumRow);
      continue;
    }
    let maxWidth = 0;
    for (const values of sectionCellTexts(ctx, kind)) {
      for (const value of values) {
        maxWidth = Math.max(maxWidth, sectionTextWidth(value, ctx.textHeight));
      }
    }
    heights.push(Math.max(minimumRow, maxWidth * 1.2));
  }
  return heights;
}

function emitSectionTable(
  out: Primitive[],
  ctx: SectionGeometryContext,
  header: string,
  sheetTopY: number,
  reasons: Map<string, number>,
): void {
  const tokens = header.trim().length > 0 ? header.trim().split(/\s+/) : [];
  if (tokens.length === 0) {
    bump(reasons, 'vendor.tch.verticalsection_table_pending');
    return;
  }
  const heights = sectionTableRowHeights(ctx, tokens);
  const outerLeft = ctx.insert.x - 45 * ctx.pscale;
  const outerRight = ctx.xs.length > 0
    ? ctx.xs[ctx.xs.length - 1] + 5 * ctx.pscale
    : outerLeft;
  const bottomY = sheetTopY - heights.reduce((sum, height) => sum + height, 0);
  out.push({
    kind: 0,
    points: [
      { x: outerLeft, y: bottomY, z: 0 },
      { x: outerRight, y: bottomY, z: 0 },
      { x: outerRight, y: sheetTopY, z: 0 },
      { x: outerLeft, y: sheetTopY, z: 0 },
      { x: outerLeft, y: bottomY, z: 0 },
    ],
  });
  let topY = sheetTopY;
  for (let row = 0; row < heights.length; row += 1) {
    const height = heights[row];
    const centerY = topY - height / 2;
    emitSectionCells(out, ctx, tokens[row], centerY);
    topY -= height;
    if (row < heights.length - 1) {
      segmentPrimitive(out, outerLeft, topY, outerRight, topY);
    }
  }
  if (ctx.xs.length > 0) {
    const innerLeft = ctx.xs[0] - 20 * ctx.pscale;
    segmentPrimitive(out, innerLeft, bottomY, innerLeft, sheetTopY);
    const mergedStarts = [
      '桩号', '井编号', '设计地面标高', '埋设深度', '覆土厚度', '管标高',
      '管道基础', '自然地面标高', '管材', '管线平面', '井径（mm）',
    ];
    let stationTopRow = 0;
    while (stationTopRow < tokens.length &&
           mergedStarts.some(prefix => tokens[stationTopRow].trim().startsWith(prefix))) {
      stationTopRow += 1;
    }
    let stationTopY = sheetTopY;
    for (let row = 0; row < stationTopRow && row < heights.length; row += 1) {
      stationTopY -= heights[row];
    }
    for (const x of ctx.xs) {
      segmentPrimitive(out, x, bottomY, x, stationTopY);
    }
  }
}

export function verticalSectionPrimitives(data: VerticalSectionData, reasons: Map<string, number>): Primitive[] {
  if (!data.wells || data.wells.length === 0) {
    if (data.points.length >= 2) {
      return [{ kind: 0, points: data.points.map(p => ({ x: p.x, y: p.y, z: p.z })) }];
    }
    const p = data.points[0] ?? data.point;
    const size = 50;
    return [
      { kind: 0, points: [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }] },
      { kind: 0, points: [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }] },
    ];
  }
  const wells = data.wells.filter(w => w.flag1);
  const pipes = data.wells.filter(w => !w.flag1);
  if (wells.length === 0) {
    bump(reasons, 'vendor.tch.verticalsection_layout');
    return data.points.length >= 2
      ? [{ kind: 0, points: data.points.map(p => ({ x: p.x, y: p.y, z: p.z })) }]
      : [];
  }
  const pscale = finitePositive(data.scale, 1);
  const scaleX = finitePositive(data.scaleX, DEFAULT_SCALE_X);
  const scaleY = finitePositive(data.scaleY, DEFAULT_SCALE_Y);
  const hScale = (pscale / scaleX) * 1000;
  const vScale = (pscale / scaleY) * 1000;
  const styleHeight = finitePositive(data.textHeight, DEFAULT_TEXT_HEIGHT);
  const textHeight = styleHeight * pscale * TEXT_HEIGHT_FACTOR;
  const xs: number[] = [data.point.x];
  for (let index = 1; index < wells.length; index += 1) {
    const pipe = pipes[index - 1];
    const length = pipe && Number.isFinite(pipe.doubles[0]) ? pipe.doubles[0] : 0;
    xs.push(xs[index - 1] + length * hScale);
  }
  const ctx: SectionGeometryContext = {
    pscale, hScale, vScale, textHeight, styleHeight,
    insert: data.point, x0: data.point.x, baseY: data.point.y,
    wells, pipes, xs,
  };
  const out: Primitive[] = [];
  const firstDesign = wells[0].doubles[2];
  let maxElev = data.maxElev;
  if (typeof maxElev !== 'number' || !Number.isFinite(maxElev)) {
    maxElev = Math.max(...wells.map(w => w.doubles[2]));
  }
  let minElev = data.minElev;
  if (typeof minElev !== 'number' || !Number.isFinite(minElev)) {
    minElev = Math.min(...wells.map(w => Math.min(w.doubles[3], w.doubles[4] || w.doubles[3])));
  }
  const maxTick = ceilingTick(maxElev);
  const minTick = floorTick(minElev);
  const yOf = (elevation: number): number => elevationY(ctx, elevation, firstDesign);
  const sheetTopY = yOf(minTick) - 10 * pscale;

  const axisX = data.point.x - 20 * pscale;
  const labelBaseX = axisX - 3 * pscale;
  for (let elevation = maxTick; elevation >= minTick; elevation -= 1) {
    const y = yOf(elevation);
    const value = formatFixed(elevation);
    const width = sectionTextWidth(value, textHeight);
    pushCross(out, labelBaseX, y, width, textHeight);
    pushText(out, value, labelBaseX - width, y, textHeight, 0);
    if (elevation > minTick) {
      const band = maxTick - elevation;
      const middleX = axisX - (band % 2 === 0 ? 1.5 : 0.5) * pscale;
      segmentPrimitive(out, middleX, y, middleX, yOf(elevation - 1));
      segmentPrimitive(out, axisX, y, axisX, yOf(elevation - 1));
      segmentPrimitive(out, axisX - 2 * pscale, y, axisX - 2 * pscale, yOf(elevation - 1));
    }
  }
  const maxScale = Math.max(scaleX, scaleY);
  const scaleMeasureWidth = sectionTextWidth(`1:${maxScale}`, textHeight);
  const minimumLabelWidth = sectionTextWidth(formatFixed(minTick), textHeight);
  const arrowUnit = scaleMeasureWidth / pscale + 2.0;
  const arrowLength = pscale * arrowUnit;
  const arrowStartShift = pscale * (arrowUnit + minimumLabelWidth / pscale + 3.0 + 2.0);
  const arrowStart = { x: axisX - arrowStartShift, y: yOf(minTick), z: 0 };
  const arrowSize = 2.0 * pscale;
  const scaleTextHeight = styleHeight * pscale;
  const scaleTextOffset = 0.3 * scaleTextHeight;
  out.push({
    kind: 0,
    points: [
      { ...arrowStart },
      { x: arrowStart.x + arrowLength, y: arrowStart.y, z: 0 },
      { x: arrowStart.x + arrowLength - arrowSize, y: arrowStart.y, z: 0 },
    ],
  });
  pushText(
    out, `1:${scaleX}`,
    arrowStart.x + arrowLength / 2, arrowStart.y + scaleTextOffset,
    scaleTextHeight, 0,
  );
  out.push({
    kind: 0,
    points: [
      { ...arrowStart },
      { x: arrowStart.x, y: arrowStart.y + arrowLength, z: 0 },
      { x: arrowStart.x, y: arrowStart.y + arrowLength - arrowSize, z: 0 },
    ],
  });
  pushText(
    out, `1:${scaleY}`,
    arrowStart.x - scaleTextOffset, arrowStart.y + arrowLength / 2,
    scaleTextHeight, HALF_PI,
  );

  for (let index = 0; index < wells.length; index += 1) {
    const well = wells[index];
    const d = well.doubles;
    const d2 = d[2];
    const d3 = d[3];
    const d4 = d[4];
    const groundY = yOf(d2);
    const halfWidth = d[7] !== 0 ? hScale * Math.abs(d[7]) / 1000 : 0.5 * pscale;
    const x = xs[index];
    const outgoingPipe = index < pipes.length ? pipes[index] : null;
    const incomingPipe = index > 0 ? pipes[index - 1] : null;
    const outDiameter = outgoingPipe ? Math.abs(outgoingPipe.ushort) / 1000 : 0;
    const inDiameter = incomingPipe ? Math.abs(incomingPipe.ushort) / 1000 : 0;
    const outgoingInvert = d3;
    const incomingInvert = d4 !== 0 ? d4 : d3;
    segmentPrimitive(out, x - halfWidth, groundY, x + halfWidth, groundY);
    const leftTop = index === 0 ? outgoingInvert : incomingInvert + inDiameter;
    segmentPrimitive(out, x - halfWidth, groundY, x - halfWidth, yOf(leftTop));
    if (Math.abs(incomingInvert - outgoingInvert) > 1e-9) {
      segmentPrimitive(out, x - halfWidth, yOf(incomingInvert), x - halfWidth, yOf(outgoingInvert));
    }
    const rightTop = outgoingPipe ? outgoingInvert + outDiameter : outgoingInvert;
    segmentPrimitive(out, x + halfWidth, groundY, x + halfWidth, yOf(rightTop));
    segmentPrimitive(out, x - halfWidth, yOf(outgoingInvert), x + halfWidth, yOf(outgoingInvert));
    if (d4 === 0) {
      const px = x + halfWidth;
      const py = yOf(outgoingInvert);
      out.push(linePrimitive({ x: px, y: py, z: 0 }, { x: px, y: py, z: 0 }));
    }
    if (outgoingPipe && index + 1 < wells.length) {
      const next = wells[index + 1];
      const nextD = next.doubles;
      const nextX = xs[index + 1];
      const nextGroundY = yOf(nextD[2]);
      const nextHalf = nextD[7] !== 0 ? hScale * Math.abs(nextD[7]) / 1000 : 0.5 * pscale;
      const nextIncoming = nextD[4] !== 0 ? nextD[4] : nextD[3];
      segmentPrimitive(out, x + halfWidth, groundY, nextX - nextHalf, nextGroundY);
      segmentPrimitive(out, x + halfWidth, yOf(outgoingInvert + outDiameter),
        nextX - nextHalf, yOf(nextIncoming + outDiameter));
      segmentPrimitive(out, x + halfWidth, yOf(outgoingInvert),
        nextX - nextHalf, yOf(nextIncoming));
    }
  }
  // Each interval between adjacent wells carries a closed hatch boundary that
  // follows the ground line and extends 3*pscale below it. The strip starts
  // at the right edge of the left well and ends at the left edge of the
  // right well; its top edge coincides with the ground line above.
  const hatchDepth = 3 * pscale;
  for (let index = 0; index < wells.length - 1; index += 1) {
    const current = wells[index];
    const next = wells[index + 1];
    const currentHalf = current.doubles[7] !== 0
      ? hScale * Math.abs(current.doubles[7]) / 1000
      : 0.5 * pscale;
    const nextHalf = next.doubles[7] !== 0
      ? hScale * Math.abs(next.doubles[7]) / 1000
      : 0.5 * pscale;
    const leftX = xs[index] + currentHalf;
    const rightX = xs[index + 1] - nextHalf;
    const leftY = data.points.length === wells.length && Number.isFinite(data.points[index].y)
      ? data.points[index].y
      : yOf(current.doubles[2]);
    const rightY = data.points.length === wells.length && Number.isFinite(data.points[index + 1].y)
      ? data.points[index + 1].y
      : yOf(next.doubles[2]);
    out.push({
      kind: 0,
      points: [
        { x: leftX, y: leftY, z: 0 },
        { x: leftX, y: leftY - hatchDepth, z: 0 },
        { x: rightX, y: rightY - hatchDepth, z: 0 },
        { x: rightX, y: rightY, z: 0 },
        { x: leftX, y: leftY, z: 0 },
      ],
    });
  }

  for (let index = 0; index < wells.length; index += 1) {
    const x = xs[index];
    const groundY = yOf(wells[index].doubles[2]);
    segmentPrimitive(out, x, groundY, x, sheetTopY);
  }
  for (let index = 1; index < wells.length; index += 1) {
    const prev = wells[index - 1].doubles[1];
    const current = wells[index].doubles[1];
    if (Number.isFinite(prev) && Number.isFinite(current) &&
        Math.abs(prev) > 1e-4 && Math.abs(current) > 1e-4) {
      segmentPrimitive(out, xs[index - 1], yOf(prev), xs[index], yOf(current));
    }
  }

  emitSectionTable(out, ctx, data.header ?? data.label, sheetTopY, reasons);
  bump(reasons, 'vendor.tch.verticalsection_text_metrics_assumed');
  if (pipes.length > 0) bump(reasons, 'vendor.tch.verticalsection_pipe_precision_assumed');
  return out;
}
