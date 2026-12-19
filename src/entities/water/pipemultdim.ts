// `TCH_PIPEMULTDIM`: multi-pipe dimension (TDbPipeMultDim).
//
// TDbSymbWithText base + version<4: handle list count, double, two point2d,
// optional BitShort and label string.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import { text } from '../../core/geometry.ts';
import { cachedRecord } from '../../plugin/properties.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { parsePipe } from './pipe.ts';

/** Fields copied from the referenced pipe for the three label rows. */
export interface PipeMultDimPipe {
  labelPrefix: string;
  labelSuffix: string;
  diameter: number;
  slope: number;
  length: number;
  /** 2D pipe start/end used for the native dimension tick intersection. */
  start?: { x: number; y: number };
  end?: { x: number; y: number };
}

export interface PipeMultDimData {
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  label: string;
  version: number;
  scale: number;
  /** Symbol text height before the drawing scale and run-height factor. */
  textHeight?: number;
  /** Optional symbol baseline angle. */
  baseAngle?: number;
  /** Stored dimension-line length in drawing units before scaling. */
  lineLength?: number;
  /** Soft pointer to the pipe that supplies the DN/slope/length rows. */
  pipeHandle?: bigint;
  /** Referenced pipe fields when that record is present in the same frame. */
  pipe?: PipeMultDimPipe;
}

function readHandleSlots(record: VendorRecord): bigint[] {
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
    // A missing or malformed handle stream leaves the pipe reference unresolved.
  }
  return out;
}

function referencedPipe(handle: bigint | undefined): PipeMultDimPipe | undefined {
  if (handle === undefined || handle === 0n) return undefined;
  const record = cachedRecord(handle);
  if (!record || (record.className !== 'TCH_PIPE' && record.className !== 'TCH_DOUBLELINEPIPE')) {
    return undefined;
  }
  try {
    const pipe = parsePipe(record, new Map());
    if (!pipe) return undefined;
    const dx = pipe.end.x - pipe.start.x;
    const dy = pipe.end.y - pipe.start.y;
    const dz = pipe.end.z - pipe.start.z;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const slope = pipe.riserRadius2 ?? 0;
    if (![pipe.diameter, slope, length].every(Number.isFinite)) return undefined;
    return {
      labelPrefix: pipe.labelPrefix,
      labelSuffix: pipe.labelSuffix,
      diameter: pipe.diameter,
      slope,
      length,
      start: { x: pipe.start.x, y: pipe.start.y },
      end: { x: pipe.end.x, y: pipe.end.y },
    };
  } catch {
    return undefined;
  }
}

export function parsePipeMultDim(record: VendorRecord, reasons: Map<string, number>): PipeMultDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipemultdim_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    const textHeight = main.readBitDouble();
    const baseAngle = symbolVersion >= 2 ? main.readBitDouble() : 0;
    main.readBitShort();
    const version = main.readByte();
    if (version < 1 || version > 3) {
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    if (version === 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipemultdim_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    const count = main.readByte();
    // one soft pointer per count in the handle stream
    const lineLength = main.readBitDouble();
    const x1 = main.readRawDouble(); const y1 = main.readRawDouble();
    const x2 = main.readRawDouble(); const y2 = main.readRawDouble();
    let label = '';
    if (version >= 2) {
      main.readBitShort();
      label = streams.text.next();
    }
    if (![x1, y1, x2, y2, textHeight, baseAngle, lineLength].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pipemultdim_geometry_invalid');
      return null;
    }
    const handles = readHandleSlots(record);
    const pipeHandle = handles.length > 0 ? handles[handles.length - 1] : undefined;
    const pipe = referencedPipe(pipeHandle);
    return {
      p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, label, version, scale: base.scale,
      textHeight, baseAngle, lineLength, pipeHandle, pipe,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipemultdim_layout');
    return null;
  }
}

/** Label layout uses 15 decimals padded with zeros to 99 decimals. */
function formatLength(length: number): string {
  const fixed = length.toFixed(15);
  const dot = fixed.indexOf('.');
  if (dot < 0) return `${fixed}.${'0'.repeat(99)}`;
  const decimals = fixed.length - dot - 1;
  return decimals < 99 ? `${fixed}${'0'.repeat(99 - decimals)}` : fixed;
}

function formatScalar(value: number): string {
  return Number.isFinite(value) ? String(value) : '0';
}

/** Calibrated narrow-label advance per stored text-height unit (frames: 5 chars, height 2.5). */
const LABEL_ADVANCE = 0.69231346082022;

function normalizeAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let value = angle % (Math.PI * 2);
  if (value < 0) value += Math.PI * 2;
  return value;
}

/**
 * 2D line intersection in the same operation order as the native geometry
 * kernel (evaluated at drawing coordinates, so the rounding matches).
 */
function nativeLineIntersection(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): { x: number; y: number } | null {
  const dVar1 = dy;
  const dVar2 = by;
  const dVar3 = cy;
  const dVar4 = ay;
  const dVar6 = ax - bx;
  const dVar5 = bx * ay - ax * by;
  const dVar10 = cx - dx;
  const dVar9 = dx * cy - cx * dy;
  const dVar8 = dVar10 * (dVar2 - dVar4) - (dVar1 - dVar3) * dVar6;
  if (!(1e-12 <= Math.abs(dVar8))) return null;
  const x = (dVar9 * dVar6 - dVar10 * dVar5) / dVar8;
  const y = ((dVar1 - dVar3) * dVar5 - dVar9 * (dVar2 - dVar4)) / dVar8;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

export function pipeMultDimPrimitives(data: PipeMultDimData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  const scale = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
  const textHeight = Number.isFinite(data.textHeight) && (data.textHeight ?? 0) > 0
    ? data.textHeight as number : 0;
  const lineLength = Number.isFinite(data.lineLength) ? data.lineLength as number : 0;
  const p1 = { x: data.p1.x, y: data.p1.y, z: 0 };
  const p2 = { x: data.p2.x, y: data.p2.y, z: 0 };
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const span = Math.sqrt(dx * dx + dy * dy);
  const ux = span > 1e-9 ? dx / span : 1;
  const uy = span > 1e-9 ? dy / span : 0;
  const nx = uy;
  const ny = -ux;

  out.push({ kind: 1, points: [p1, p2] });
  const tickHalf = textHeight * scale / 2;
  const pipe = data.pipe;
  let tickStart = { x: p1.x - ((nx + ux) / Math.SQRT2) * tickHalf, y: p1.y - ((ny + uy) / Math.SQRT2) * tickHalf };
  let tickEnd = { x: p1.x + ((nx + ux) / Math.SQRT2) * tickHalf, y: p1.y + ((ny + uy) / Math.SQRT2) * tickHalf };
  if (pipe?.start && pipe?.end) {
    const center = nativeLineIntersection(
      pipe.start.x, pipe.start.y, pipe.end.x, pipe.end.y,
      p1.x, p1.y, p2.x, p2.y,
    );
    if (center) {
      const total = textHeight * scale;
      const half = total * 0.5;
      const angle = Math.atan2(pipe.end.y - pipe.start.y, pipe.end.x - pipe.start.x) + Math.PI / 4;
      tickStart = {
        x: center.x + half * Math.cos(angle),
        y: center.y + half * Math.sin(angle),
      };
      tickEnd = {
        x: tickStart.x + total * Math.cos(angle + Math.PI),
        y: tickStart.y + total * Math.sin(angle + Math.PI),
      };
    }
  }
  out.push({
    kind: 1,
    points: [{ x: tickStart.x, y: tickStart.y, z: 0 }, { x: tickEnd.x, y: tickEnd.y, z: 0 }],
  });
  out.push({ kind: 1, points: [p2, p2] });

  if (pipe && textHeight > 0) {
    const label = `${pipe.labelPrefix}${formatScalar(pipe.diameter)}${pipe.labelSuffix}`;
    const slope = `i=${formatScalar(pipe.slope)}`;
    const length = `L=${formatLength(pipe.length)}m`;
    const height = textHeight * 0.85 * scale;
    const rotation = normalizeAngle(Math.atan2(ny, nx));
    const atText = (nUnits: number, uUnits: number) => ({
      x: p2.x + (nx * nUnits + ux * uUnits) * scale,
      y: p2.y + (ny * nUnits + uy * uUnits) * scale,
      z: 0,
    });
    const secondColumn = 0.625 + label.length * LABEL_ADVANCE * textHeight;
    out.push(text(atText(0.625, 4).x, atText(0.625, 4).y, 0, height, rotation, label, 7));
    out.push(text(atText(secondColumn, 4).x, atText(secondColumn, 4).y, 0, height, rotation, slope, 7));
    out.push(text(atText(0.625, 1).x, atText(0.625, 1).y, 0, height, rotation, length, 7));
    bump(reasons, 'vendor.tch.pipemultdim_text_metrics_assumed');
  } else if (pipe) {
    bump(reasons, 'vendor.tch.pipemultdim_text_height_pending');
  } else {
    bump(reasons, 'vendor.tch.pipemultdim_pipe_unresolved');
    if (data.label) {
      out.push(text(p1.x, p1.y, 0, textHeight > 0 ? textHeight * 0.85 * scale : 2.5,
        0, data.label, 7));
    }
  }

  out.push({
    kind: 1,
    points: [p2, { x: p2.x + nx * lineLength * scale, y: p2.y + ny * lineLength * scale, z: 0 }],
  });
  if (out.length === 0) bump(reasons, 'vendor.tch.pipemultdim_no_display');
  return out;
}
