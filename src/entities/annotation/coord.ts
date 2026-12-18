// `TCH_COORD`: coordinate symbol (TDbSymbCoord).
//
// Base symbol-with-text fields, then two flag bytes, raw 2D leader points,
// turn point (version > 1), optional flags/values and label fields. The native
// drawing emits one leader segment, the axis-parallel base line and the two
// X/Y coordinate labels derived from the stored grid point.
import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const COORD_CHAR_ADVANCE = 0.5233807439696367;

export interface CoordData {
  version: number;
  textHeight: number;
  attachment: number;
  flags: [number, number];
  first: { x: number; y: number };
  second: { x: number; y: number };
  turn: { x: number; y: number } | null;
  values: number[];
  labelPosition: { x: number; y: number } | null;
  label: string;
  scale: number;
}

export function parseCoord(record: VendorRecord, reasons: Map<string, number>): CoordData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.coord_header_mismatch');
    return null;
  }
  const baseVersion = main.readByte();
  if (baseVersion >= 4 || baseVersion < 1) {
    bump(reasons, 'vendor.tch.coord_base_version');
    return null;
  }
  const textHeight = main.readBitDouble();
  if (baseVersion > 1) main.readBitDouble();
  const attachment = baseVersion > 2 ? main.readBitShort() : 7;
  const version = main.readByte();
  if (version >= 7) {
    bump(reasons, 'vendor.tch.coord_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.coord_unsupported_version');
    return null;
  }
  if (version > 3) {
    bump(reasons, 'vendor.tch.coord_version_pending');
    return null;
  }
  const flags: [number, number] = [main.readByte(), main.readByte()];
  const first = { x: main.readRawDouble(), y: main.readRawDouble() };
  const second = { x: main.readRawDouble(), y: main.readRawDouble() };
  let turn: { x: number; y: number } | null = null;
  if (version > 1) turn = { x: main.readRawDouble(), y: main.readRawDouble() };
  if (version > 2) main.readByte();
  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.coord_layout');
    return null;
  }
  const values: number[] = [];
  if (![textHeight, first.x, first.y, second.x, second.y,
    ...(turn ? [turn.x, turn.y] : [])].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(textHeight > 0)) {
    bump(reasons, 'vendor.tch.coord_geometry_invalid');
    return null;
  }
  return {
    version, textHeight, attachment, flags, first, second, turn,
    values, labelPosition: null, label: '', scale,
  };
}

function formatCoord(value: number): string {
  return Number.isFinite(value) ? value.toFixed(3) : '0.000';
}

export function coordPrimitives(data: CoordData): Primitive[] {
  const s = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
  const p1 = { x: data.first.x, y: data.first.y, z: 0 };
  const p2 = { x: data.second.x, y: data.second.y, z: 0 };
  const p3 = data.turn ? { x: data.turn.x, y: data.turn.y, z: 0 } : p2;
  const height = data.textHeight * s;
  const xLabel = `X=${formatCoord(p2.y)}`;
  const yLabel = `Y=${formatCoord(p2.x)}`;
  const width = (value: string): number => [...value].length * COORD_CHAR_ADVANCE * height;
  const baseLen = 1.2 * Math.max(width(xLabel), width(yLabel));
  const labelX = p3.x - baseLen;
  const out: Primitive[] = [
    { kind: 1, points: [p1, p3] },
    {
      kind: 4, text: xLabel,
      origin: { x: labelX, y: p3.y + 0.3 * height, z: 0 },
      height, rotation: 0, wrapWidth: 0, attachment: 7,
    },
    {
      kind: 4, text: yLabel,
      origin: { x: labelX, y: p3.y - 1.3 * height, z: 0 },
      height, rotation: 0, wrapWidth: 0, attachment: 1,
    },
    { kind: 1, points: [p3, { x: labelX, y: p3.y, z: 0 }] },
  ];
  return out;
}