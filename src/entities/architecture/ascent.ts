// `TCH_ASCENT`: stair ascent/descent arrow.
//
// Plain version 1: text point(3×BD) → text height(BD) → direction(byte)
// → four doubles (start x, start y, end x, end y).
//
// The four doubles define the arrow run; the point/height place the 上/下
// label. Direction 0 maps to 上 and 1 to 下 (the two observed enum values).

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface AscentData {
  version: number;
  textPoint: Point3;
  textHeight: number;
  direction: number;
  start: { x: number; y: number };
  end: { x: number; y: number };
  scale: number;
}

export function parseAscent(record: VendorRecord, reasons: Map<string, number>): AscentData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.ascent_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.ascent_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.ascent_unsupported_version');
    return null;
  }
  const textPoint = main.read3BitDouble();
  const textHeight = main.readBitDouble();
  const direction = main.readByte();
  const start = { x: main.readBitDouble(), y: main.readBitDouble() };
  const end = { x: main.readBitDouble(), y: main.readBitDouble() };
  if (![textPoint.x, textPoint.y, textPoint.z, textHeight, start.x, start.y, end.x, end.y].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(textHeight > 0)) {
    bump(reasons, 'vendor.tch.ascent_geometry_invalid');
    return null;
  }
  return { version, textPoint, textHeight, direction, start, end, scale };
}

export function ascentPrimitives(data: AscentData, reasons: Map<string, number>): Primitive[] {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) {
    bump(reasons, 'vendor.tch.ascent_geometry_invalid');
    return [];
  }
  const ux = dx / length;
  const uy = dy / length;
  const head = data.textHeight * 0.5;
  const nx = -uy;
  const ny = ux;
  const baseX = data.end.x - ux * head;
  const baseY = data.end.y - uy * head;
  const primitives: Primitive[] = [
    {
      kind: 1,
      points: [
        { x: data.start.x, y: data.start.y, z: 0 },
        { x: data.end.x, y: data.end.y, z: 0 },
      ],
    },
    {
      kind: 1,
      points: [
        { x: data.end.x, y: data.end.y, z: 0 },
        { x: baseX + nx * head * 0.5, y: baseY + ny * head * 0.5, z: 0 },
        { x: data.end.x, y: data.end.y, z: 0 },
        { x: baseX - nx * head * 0.5, y: baseY - ny * head * 0.5, z: 0 },
      ],
    },
    {
      kind: 4,
      origin: { ...data.textPoint },
      height: data.textHeight,
      rotation: 0,
      wrapWidth: 0,
      attachment: 7,
      text: data.direction === 0 ? '上' : '下',
    },
  ];
  return primitives;
}
