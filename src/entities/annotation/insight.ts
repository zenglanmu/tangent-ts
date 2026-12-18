// `TCH_INSIGHT`: sight-line annotation with a label.
//
// Base `TDbSymbWithText`: version(byte, <4) → style handle → text height
// → (v>1) second height + style → (v>2) attachment(BS).
// Class fields: type(BS) → two strings → anchor(3×BD) → three doubles
// → mode(BL) → byte → double → (mode==1) version + three strings.
//
// The first non-empty label is drawn at the anchor; the remaining values stay
// parameters. The class carries no outline of its own.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface InsightData {
  version: number;
  type: number;
  labels: [string, string];
  anchor: Point3;
  values: [number, number, number];
  mode: number;
  flag: number;
  scale: number;
  textHeight: number;
  attachment: number;
}

export function parseInsight(
  record: VendorRecord,
  reasons: Map<string, number>,
): InsightData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.insight_header_mismatch');
    return null;
  }
  const baseVersion = main.readByte();
  if (baseVersion >= 4 || baseVersion < 1) {
    bump(reasons, 'vendor.tch.insight_base_version');
    return null;
  }
  const textHeight = main.readBitDouble();
  if (baseVersion > 1) {
    main.readBitDouble();
  }
  const attachment = baseVersion > 2 ? main.readBitShort() : 7;

  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.insight_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.insight_unsupported_version');
    return null;
  }
  const type = main.readBitShort();
  const labelA = readString(streams, reasons);
  const labelB = readString(streams, reasons);
  const anchor = main.read3BitDouble();
  const values: number[] = [];
  for (let index = 0; index < 3; index += 1) values.push(main.readBitDouble());
  const mode = main.readBitLong();
  const flag = main.readByte();
  const tail = main.readBitDouble();
  let extra: string[] = [];
  if (mode === 1) {
    const extraVersion = main.readByte();
    if (extraVersion > 1) {
      bump(reasons, 'vendor.tch.insight_extra_version');
      return null;
    }
    extra = [readString(streams, reasons), readString(streams, reasons), readString(streams, reasons)];
  }
  if (![textHeight, anchor.x, anchor.y, anchor.z, ...values, tail].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(textHeight > 0)) {
    bump(reasons, 'vendor.tch.insight_geometry_invalid');
    return null;
  }
  return {
    version, type, labels: [labelA, labelB], anchor,
    values: [values[0], values[1], values[2]],
    mode, flag, scale, textHeight, attachment,
  };
}

function readString(streams: ReturnType<typeof openRecord>, reasons: Map<string, number>): string {
  try {
    if (streams.text.reader.remaining < 8) return '';
    return streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.insight_text');
    return '';
  }
}

export function insightPrimitives(data: InsightData): Primitive[] {
  const label = data.labels[0].trim().length > 0
    ? data.labels[0].trim()
    : data.labels[1].trim();
  if (label.length === 0) return [];
  return [{
    kind: 4,
    origin: { ...data.anchor },
    height: data.textHeight,
    rotation: 0,
    wrapWidth: 0,
    attachment: data.attachment >= 1 && data.attachment <= 9 ? data.attachment : 7,
    text: label,
  }];
}
