// `TCH_WIREDIM2`: multi-wire dimension (TMutiWireDim).
//
// Plain version 1: start/end(3×BD) → count(BS) × 3×BD points
// → two booleans → two doubles → two strings → double
// → count strings.
//
// The run is drawn through start → end → extra points; the first non-empty
// label is placed at the end point. All values persist.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface WireDim2Data {
  version: number;
  start: Point3;
  end: Point3;
  points: Point3[];
  flags: [boolean, boolean];
  values: [number, number, number];
  labels: [string, string];
  labelsExtra: string[];
  scale: number;
}

export function parseWireDim2(
  record: VendorRecord,
  reasons: Map<string, number>,
): WireDim2Data | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.wiredim2_header_mismatch');
    return null;
  }
  const version = main.readBitShort();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.wiredim2_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.wiredim2_unsupported_version');
    return null;
  }
  const start = main.read3BitDouble();
  const end = main.read3BitDouble();
  const count = main.readBitShort();
  if (count < 0 || count > 8192) {
    bump(reasons, 'vendor.tch.wiredim2_point_count');
    return null;
  }
  const points: Point3[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    if (![point.x, point.y, point.z].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    )) {
      bump(reasons, 'vendor.tch.wiredim2_geometry_invalid');
      return null;
    }
    points.push(point);
  }
  const flags: [boolean, boolean] = [main.readBit() !== 0, main.readBit() !== 0];
  const values: number[] = [main.readBitDouble(), main.readBitDouble()];
  const labelA = readString(streams, reasons);
  const labelB = readString(streams, reasons);
  values.push(main.readBitDouble());
  const labelsExtra: string[] = [];
  for (let index = 0; index < count; index += 1) labelsExtra.push(readString(streams, reasons));
  if (![start.x, start.y, start.z, end.x, end.y, end.z, ...values].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.wiredim2_geometry_invalid');
    return null;
  }
  return {
    version, start, end, points, flags,
    values: [values[0], values[1], values[2]],
    labels: [labelA, labelB], labelsExtra, scale,
  };
}

export function wireDim2Primitives(data: WireDim2Data): Primitive[] {
  const primitives: Primitive[] = [{
    kind: 0,
    points: [{ ...data.start }, { ...data.end }, ...data.points.map(point => ({ ...point }))],
  }];
  const label = data.labels[0].trim().length > 0
    ? data.labels[0].trim()
    : data.labels[1].trim().length > 0
      ? data.labels[1].trim()
      : data.labelsExtra.find(item => item.trim().length > 0)?.trim() ?? '';
  if (label.length > 0) {
    const height = data.values[1] >= 1 && data.values[1] <= 10000
      ? data.values[1]
      : data.scale * 3;
    primitives.push({
      kind: 4,
      origin: { ...data.end },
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
    bump(reasons, 'vendor.tch.wiredim2_text');
    return '';
  }
}
