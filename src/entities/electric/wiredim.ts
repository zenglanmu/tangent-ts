// `TCH_WIREDIM`: electrical wire dimension (TWireDim).
//
// Plain version 1: three 3×BD points → boolean → two doubles → two strings
// → one double. The three points form the wire run; the first non-empty label
// is placed at the middle point. All values persist.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface WireDimData {
  version: number;
  points: [Point3, Point3, Point3];
  flag: boolean;
  values: [number, number, number];
  labels: [string, string];
  scale: number;
}

export function parseWireDim(record: VendorRecord, reasons: Map<string, number>): WireDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.wiredim_header_mismatch');
    return null;
  }
  const version = main.readBitShort();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.wiredim_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.wiredim_unsupported_version');
    return null;
  }
  const first = main.read3BitDouble();
  const second = main.read3BitDouble();
  const third = main.read3BitDouble();
  const flag = main.readBit() !== 0;
  const values: number[] = [main.readBitDouble(), main.readBitDouble()];
  const labelA = readString(streams, reasons);
  const labelB = readString(streams, reasons);
  values.push(main.readBitDouble());
  if (![first.x, first.y, first.z, second.x, second.y, second.z, third.x, third.y, third.z, ...values]
    .every(value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS)) {
    bump(reasons, 'vendor.tch.wiredim_geometry_invalid');
    return null;
  }
  return {
    version,
    points: [first, second, third],
    flag,
    values: [values[0], values[1], values[2]],
    labels: [labelA, labelB],
    scale,
  };
}

export function wireDimPrimitives(data: WireDimData): Primitive[] {
  const primitives: Primitive[] = [{
    kind: 0,
    points: [{ ...data.points[0] }, { ...data.points[1] }, { ...data.points[2] }],
  }];
  const label = data.labels[0].trim().length > 0
    ? data.labels[0].trim()
    : data.labels[1].trim();
  if (label.length > 0) {
    const height = data.values[1] >= 1 && data.values[1] <= 10000
      ? data.values[1]
      : data.scale * 3;
    primitives.push({
      kind: 4,
      origin: { ...data.points[1] },
      height,
      rotation: 0,
      wrapWidth: 0,
      attachment: 7,
      text: label,
    });
  }
  return primitives;
}

function readString(streams: ReturnType<typeof openRecord>, reasons: Map<string, number>): string {
  try {
    if (streams.text.reader.remaining < 8) return '';
    return streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.wiredim_text');
    return '';
  }
}
