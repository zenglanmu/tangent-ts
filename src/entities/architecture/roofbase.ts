// Shared `TRoofBase::Read` for the roof classes.
//
// Plain version 1 (version 0 has no polygon list):
//   version(byte, <2) → four handles → three doubles → byte → two int16
//   → int32 polygon count × `ReadPoly2D` → int32 handle count.
//
// The polygon list is the roof outline set; handles live in the handle stream.

import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import { bump } from '../../core/diagnostics.ts';
import type { BitReader } from '../../core/bit-reader.ts';

export interface RoofBaseData {
  version: number;
  values: [number, number, number];
  byte: number;
  shorts: [number, number];
  polygons: Poly2D[];
}

export function readRoofBase(
  main: BitReader,
  reasons: Map<string, number>,
  prefix: string,
): RoofBaseData | null {
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, `${prefix}_roofbase_version`);
    return null;
  }
  const values: number[] = [];
  for (let index = 0; index < 3; index += 1) values.push(main.readBitDouble());
  const byte = main.readByte();
  const shorts: [number, number] = [main.readBitShort(), main.readBitShort()];
  const polygons: Poly2D[] = [];
  if (version >= 1) {
    const count = main.readBitLong();
    if (count < 0 || count > 4096) {
      bump(reasons, `${prefix}_roofbase_polygon_count`);
      return null;
    }
    for (let index = 0; index < count; index += 1) {
      const polygon = readPoly2D(main, reasons, `${prefix}_roofbase`);
      if (!polygon) return null;
      polygons.push(polygon);
    }
    const handles = main.readBitLong();
    if (handles < 0 || handles > 4096) {
      bump(reasons, `${prefix}_roofbase_handle_count`);
      return null;
    }
  }
  if (!values.every(Number.isFinite)) {
    bump(reasons, `${prefix}_roofbase_geometry`);
    return null;
  }
  return {
    version,
    values: [values[0], values[1], values[2]],
    byte, shorts, polygons,
  };
}
