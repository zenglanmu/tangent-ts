// `TCH_RECT`: rotated rectangle primitive.
//
// Plain versions 1…2: version(byte) → type(BS) → base point(3×BD)
// → four doubles (width, height, rotation and one spare)
// → normal(3×BD) → (v>1) byte → tail byte.
//
// The rectangle is rebuilt from the base point, width/height and rotation; the
// normal orients the plane (XY for (0,0,1)). Values are parameters.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface RectData {
  version: number;
  type: number;
  base: Point3;
  width: number;
  height: number;
  rotation: number;
  spare: number;
  normal: Point3;
  tail: number;
  scale: number;
}

export function parseRect(record: VendorRecord, reasons: Map<string, number>): RectData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.rect_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.rect_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.rect_unsupported_version');
    return null;
  }
  const type = main.readBitShort();
  const base = main.read3BitDouble();
  const width = main.readBitDouble();
  const height = main.readBitDouble();
  const rotation = main.readBitDouble();
  const spare = main.readBitDouble();
  const normal = main.read3BitDouble();
  if (version > 1) main.readByte();
  const tail = main.readByte();
  if (![base.x, base.y, base.z, width, height, rotation, spare].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(Math.abs(width) > 1e-9) || !(Math.abs(height) > 1e-9)) {
    bump(reasons, 'vendor.tch.rect_geometry_invalid');
    return null;
  }
  return { version, type, base, width, height, rotation, spare, normal, tail, scale };
}

export function rectPrimitives(data: RectData, reasons: Map<string, number>): Primitive[] {
  const cos = Math.cos(data.rotation);
  const sin = Math.sin(data.rotation);
  const corners: Point3[] = [
    { x: 0, y: 0 },
    { x: data.width, y: 0 },
    { x: data.width, y: data.height },
    { x: 0, y: data.height },
    { x: 0, y: 0 },
  ].map(point => ({
    x: data.base.x + point.x * cos - point.y * sin,
    y: data.base.y + point.x * sin + point.y * cos,
    z: data.base.z,
  }));
  if (!corners.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) {
    bump(reasons, 'vendor.tch.rect_geometry_invalid');
    return [];
  }
  return [{ kind: 0, points: corners }];
}
