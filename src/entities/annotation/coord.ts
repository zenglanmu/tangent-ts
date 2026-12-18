// `TCH_COORD`: coordinate symbol (TDbSymbCoord).
//
// Base `TDbSymbWithText`: style handle → text height → (v>1) second height/style
// → (v>2) attachment.
// Class fields (version 1…6):
//   byte → byte → point2d → point2d → (v>1) point2d turn point
//   → (v>2) byte → (v>3) double → (v>4) double
//   → (v>5) byte → point2d label position → string label.
//
// The leader (first two points) and the label are drawn; all values persist.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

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
  const flags: [number, number] = [main.readByte(), main.readByte()];
  const first = { x: main.readBitDouble(), y: main.readBitDouble() };
  const second = { x: main.readBitDouble(), y: main.readBitDouble() };
  const turn = version > 1
    ? { x: main.readBitDouble(), y: main.readBitDouble() }
    : null;
  if (version > 2) main.readByte();
  const values: number[] = [];
  if (version > 3) values.push(main.readBitDouble());
  if (version > 4) values.push(main.readBitDouble());
  let labelPosition: { x: number; y: number } | null = null;
  let label = '';
  if (version > 5) {
    main.readByte();
    labelPosition = { x: main.readBitDouble(), y: main.readBitDouble() };
    try {
      if (streams.text.reader.remaining >= 8) label = streams.text.next();
    } catch {
      bump(reasons, 'vendor.tch.coord_text');
    }
  }
  if (![textHeight, first.x, first.y, second.x, second.y, ...values].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(textHeight > 0)) {
    bump(reasons, 'vendor.tch.coord_geometry_invalid');
    return null;
  }
  return {
    version, textHeight, attachment, flags, first, second, turn,
    values, labelPosition, label, scale,
  };
}

export function coordPrimitives(data: CoordData): Primitive[] {
  const primitives: Primitive[] = [];
  if (Math.hypot(data.second.x - data.first.x, data.second.y - data.first.y) > 1e-9) {
    primitives.push({
      kind: 1,
      points: [
        { x: data.first.x, y: data.first.y, z: 0 },
        { x: data.second.x, y: data.second.y, z: 0 },
      ],
    });
  }
  const label = data.label.trim();
  if (label.length > 0) {
    primitives.push({
      kind: 4,
      origin: {
        x: data.labelPosition?.x ?? data.second.x,
        y: data.labelPosition?.y ?? data.second.y,
        z: 0,
      },
      height: data.textHeight,
      rotation: 0,
      wrapWidth: 0,
      attachment: data.attachment >= 1 && data.attachment <= 9 ? data.attachment : 7,
      text: label,
    });
  }
  return primitives;
}
