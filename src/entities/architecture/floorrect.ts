// `TCH_FLOORRECT`: rectangular floor annotation with two labels.
//
// Plain version 1: two strings, two bytes, three doubles, one boolean, one
// double and the two corner points in world coordinates. The rectangle is
// rebuilt from the corners; the labels are drawn at the first corner when
// present.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface FloorRectData {
  version: number;
  labels: [string, string];
  flags: [number, number];
  values: [number, number, number];
  enabled: boolean;
  height: number;
  first: Point3;
  second: Point3;
  scale: number;
}

export function parseFloorRect(
  record: VendorRecord,
  reasons: Map<string, number>,
): FloorRectData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.floorrect_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.floorrect_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.floorrect_unsupported_version');
    return null;
  }
  const labelA = readTextOrEmpty(streams, reasons);
  const labelB = readTextOrEmpty(streams, reasons);
  const flags: [number, number] = [main.readByte(), main.readByte()];
  const x = main.readBitDouble();
  const y = main.readBitDouble();
  const height = main.readBitDouble();
  const enabled = main.readBit() !== 0;
  const thickness = main.readBitDouble();
  const first = main.read3BitDouble();
  const second = main.read3BitDouble();
  if (![x, y, height, thickness, first.x, first.y, second.x, second.y].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.floorrect_geometry_invalid');
    return null;
  }
  return {
    version,
    labels: [labelA, labelB],
    flags,
    values: [x, y, height],
    enabled,
    height: thickness,
    first,
    second,
    scale,
  };
}

export function floorRectPrimitives(
  data: FloorRectData,
  reasons: Map<string, number>,
): Primitive[] {
  const { first, second } = data;
  if (Math.abs(first.x - second.x) < 1e-9 || Math.abs(first.y - second.y) < 1e-9) {
    bump(reasons, 'vendor.tch.floorrect_geometry_invalid');
    return [];
  }
  const z = first.z;
  const corners: Point3[] = [
    { x: first.x, y: first.y, z },
    { x: second.x, y: first.y, z },
    { x: second.x, y: second.y, z },
    { x: first.x, y: second.y, z },
    { x: first.x, y: first.y, z },
  ];
  const primitives: Primitive[] = [{ kind: 0, points: corners }];
  const textHeight = data.values[2] > 0 ? data.values[2] : data.scale * 3;
  const attach = (label: string, origin: Point3): void => {
    if (label.trim().length === 0) return;
    primitives.push({
      kind: 4, origin, height: textHeight, rotation: 0, wrapWidth: 0,
      attachment: 7, text: label,
    });
  };
  attach(data.labels[0], { x: (first.x + second.x) / 2, y: first.y, z });
  attach(data.labels[1], { x: (first.x + second.x) / 2, y: second.y, z });
  return primitives;
}

function readTextOrEmpty(
  streams: ReturnType<typeof openRecord>,
  reasons: Map<string, number>,
): string {
  try {
    if (streams.text.reader.remaining < 8) return '';
    return streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.floorrect_text');
    return '';
  }
}
