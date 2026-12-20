// `TCH_DORMER`: dormer label (the roof/eaves geometry is owned by linked roofs).
//
// Plain versions 1…3 after the shared base:
//   six handles (handle stream) → int16 → eleven doubles → point3d
//   → vector3d → boolean.
// Version ≥2 appends: style handle → handle → text height → string
//   → label point2d.
//
// Only the label is drawn; the dormer body is derived from the linked roof
// records, which the plugin does not own. Version 1 has no label and is a
// valid `no_display` record.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface DormerData {
  version: number;
  values: number[];
  point: Point3;
  normal: Point3;
  flag: boolean;
  label: string;
  labelPosition: { x: number; y: number } | null;
  textHeight: number;
  scale: number;
}

export function parseDormer(record: VendorRecord, reasons: Map<string, number>): DormerData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.dormer_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 4) {
    bump(reasons, 'vendor.tch.dormer_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.dormer_unsupported_version');
    return null;
  }
  main.readBitShort(); // divider flag
  const values: number[] = [];
  for (let index = 0; index < 11; index += 1) values.push(main.readBitDouble());
  const point = main.read3BitDouble();
  const normal = main.read3BitDouble();
  const flag = main.readBit() !== 0;
  let label = '';
  let labelPosition: { x: number; y: number } | null = null;
  let textHeight = scale * 3;
  if (version >= 2) {
    textHeight = main.readBitDouble();
    try {
      if (streams.text.reader.remaining >= 8) label = streams.text.next();
    } catch {
      bump(reasons, 'vendor.tch.dormer_text');
    }
    labelPosition = { x: main.readBitDouble(), y: main.readBitDouble() };
  }
  if (![...values, point.x, point.y, point.z, normal.x, normal.y, normal.z, textHeight].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(textHeight > 0)) {
    bump(reasons, 'vendor.tch.dormer_geometry_invalid');
    return null;
  }
  return {
    version, values, point, normal, flag, label, labelPosition, textHeight, scale,
  };
}

export function dormerPrimitives(data: DormerData, reasons: Map<string, number>): Primitive[] {
  const label = data.label.trim();
  if (label.length === 0) {
    bump(reasons, 'vendor.tch.dormer_no_label');
    return [];
  }
  const origin = data.labelPosition
    ? { x: data.labelPosition.x, y: data.labelPosition.y, z: 0 }
    : { ...data.point };
  return [{
    kind: 4,
    origin,
    height: data.textHeight,
    rotation: 0,
    wrapWidth: 0,
    attachment: 7,
    text: label,
  }];
}
