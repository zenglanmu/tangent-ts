// `TCH_COMPOSING`: text symbol with a leader (composed annotation).
//
// Base `TDbSymbWithText`: version(byte, <4) → style handle → text height(BD)
// → (v>1) second height + text style handle → (v>2) attachment(BS).
// Class fields: version(byte, <4) → type(byte) → value(BD)
// → two points (2×BD) → label(string) → (v>1) five doubles + one byte.
//
// The visible part is the label at the first point and the leader to the
// second; the extra scalars stay parameters.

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
  if (baseVersion > 1) {
    main.readBitDouble();
  }
  const attachment = baseVersion > 2 ? main.readBitShort() : 7;

  const version = main.readByte();
  if (version < 1 || version >= 4) {
    bump(reasons, 'vendor.tch.composing_cipher_unsupported');
    return null;
  }
  const type = main.readByte();
  const value = main.readBitDouble();
  const first = { x: main.readBitDouble(), y: main.readBitDouble() };
  const second = { x: main.readBitDouble(), y: main.readBitDouble() };
  let label = '';
  try {
    if (streams.text.reader.remaining >= 8) label = streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.composing_text');
  }
  const extras: number[] = [];
  if (version > 1) {
    for (let index = 0; index < 5; index += 1) extras.push(main.readBitDouble());
    extras.push(main.readByte());
  }
  if (![textHeight, value, first.x, first.y, second.x, second.y].every(
    v => Number.isFinite(v) && Math.abs(v) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.composing_geometry_invalid');
    return null;
  }
  return {
    version, type, value, textHeight, attachment, first, second, label, extras, scale,
  };
}

export function composingPrimitives(data: ComposingData): Primitive[] {
  const primitives: Primitive[] = [];
  const label = data.label.trim();
  const height = data.textHeight > 0 ? data.textHeight : data.scale * 3;
  if (label.length > 0) {
    primitives.push({
      kind: 4,
      origin: { x: data.first.x, y: data.first.y, z: 0 },
      height,
      rotation: 0,
      wrapWidth: 0,
      attachment: data.attachment >= 1 && data.attachment <= 9 ? data.attachment : 7,
      text: label,
    });
  }
  const dx = data.second.x - data.first.x;
  const dy = data.second.y - data.first.y;
  if (Math.hypot(dx, dy) > 1e-6) {
    primitives.push({
      kind: 1,
      points: [
        { x: data.first.x, y: data.first.y, z: 0 },
        { x: data.second.x, y: data.second.y, z: 0 },
      ],
    });
  }
  return primitives;
}
