// `TCH_COMPOSING`: composed text block with leader (TDbSymbComposing).
//
// Base symbol-with-text fields, then version 1: type, value (stored block
// width, negative for leftward), raw 2D first/second points and the multiline
// label string. Each label row is drawn reversed from the second point with
// script-run text pieces; the row box uses `value * scale`.
import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface ComposingData {
  version: number;
  type: number;
  value: number;
  textHeight: number;
  attachment: number;
  first: { x: number; y: number };
  second: { x: number; y: number };
  label: string;
  extras: number[];
  scale: number;
}

export function parseComposing(
  record: VendorRecord,
  reasons: Map<string, number>,
): ComposingData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.composing_header_mismatch');
    return null;
  }
  const baseVersion = main.readByte();
  if (baseVersion < 1 || baseVersion >= 4) {
    bump(reasons, 'vendor.tch.composing_base_version');
    return null;
  }
  const textHeight = main.readBitDouble();
  if (baseVersion > 1) main.readBitDouble();
  const attachment = baseVersion > 2 ? main.readBitShort() : 7;
  const version = main.readByte();
  if (version < 1 || version >= 4) {
    bump(reasons, 'vendor.tch.composing_cipher_unsupported');
    return null;
  }
  const type = main.readByte();
  const value = main.readBitDouble();
  const first = { x: main.readRawDouble(), y: main.readRawDouble() };
  const second = { x: main.readRawDouble(), y: main.readRawDouble() };
  let label = '';
  try {
    label = streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.composing_text');
  }
  const extras: number[] = [];
  if (version > 1) {
    for (let index = 0; index < 5; index += 1) extras.push(main.readBitDouble());
    extras.push(main.readByte());
  }
  if (![textHeight, value, first.x, first.y, second.x, second.y, ...extras].every(
    v => Number.isFinite(v) && Math.abs(v) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.composing_geometry_invalid');
    return null;
  }
  return { version, type, value, textHeight, attachment, first, second, label, extras, scale };
}

function isWide(ch: string): boolean {
  return (ch.codePointAt(0) ?? 0) >= 0x80;
}

function splitRuns(value: string): string[] {
  const runs: string[] = [];
  let current = '';
  let currentWide = false;
  for (const ch of value) {
    const wide = isWide(ch);
    if (current.length > 0 && wide !== currentWide) {
      runs.push(current);
      current = '';
    }
    current += ch;
    currentWide = wide;
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

export function composingPrimitives(data: ComposingData): Primitive[] {
  const primitives: Primitive[] = [];
  const s = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
  const height = data.textHeight * s;
  const p1 = { x: data.first.x, y: data.first.y, z: 0 };
  const p2 = { x: data.second.x, y: data.second.y, z: 0 };
  primitives.push({ kind: 0, points: [p1, p2] });
  const rawLines = data.label.split(/\r?\n/);
  const lines = rawLines.filter(line => line.length > 0);
  if (lines.length === 0) return primitives;
  const left = p2.x + data.value * s;
  const right = p2.x;
  const spacing = (data.textHeight + 1) * s;
  const baselineOffset = 0.3 * height;
  const unit = height / 5.25;
  const wideAdvance = (33 / 47) * height;
  const wideHeight = height * (136 / 141);
  const asciiAdvance = (ch: string): number => {
    if (ch === '1') return 2.129166666666667 * unit;
    if (ch === '9') return 3.456954362566666 * unit;
    if (ch === '.') return 0.525 * unit;
    if (ch === '(' || ch === ')') return 2.1 * unit;
    return 3.15 * unit;
  };
  for (let row = 0; row < lines.length; row += 1) {
    const lineY = p2.y + (lines.length - 1 - row) * spacing;
    primitives.push({ kind: 0, points: [{ x: right, y: lineY, z: 0 }, { x: left, y: lineY, z: 0 }] });
    let cursor = left + s;
    for (const run of splitRuns(lines[row])) {
      const wide = isWide(run[0]);
      primitives.push({
        kind: 4,
        origin: { x: cursor, y: lineY + baselineOffset, z: 0 },
        height: wide ? wideHeight : height,
        rotation: 0,
        wrapWidth: 0,
        attachment: 7,
        text: run,
      });
      cursor += wide
        ? [...run].length * wideAdvance
        : [...run].reduce((sum, ch) => sum + asciiAdvance(ch), 0);
    }
  }
  const topY = p2.y + (lines.length - 1) * spacing;
  primitives.push({ kind: 0, points: [{ x: right, y: p2.y, z: 0 }, { x: right, y: topY, z: 0 }] });
  return primitives;
}
