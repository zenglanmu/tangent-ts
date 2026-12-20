// `TCH_BALCONY`: balcony outline at an elevation.
//
// `TDbPolyPathEnt` reads one soft-pointer handle first (handle stream only),
// then the class body: version(byte, <5) → type(BL) → elevation(BD)
// → outline(`ReadPoly2D`) → four doubles → optional style handle/handles.
// The outline is the visible plan geometry; the remaining values stay params.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface BalconyData {
  version: number;
  type: number;
  elevation: number;
  boundary: Poly2D;
  values: [number, number, number, number];
  scale: number;
}

export function parseBalcony(
  record: VendorRecord,
  reasons: Map<string, number>,
): BalconyData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.balcony_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 5) {
    bump(reasons, 'vendor.tch.balcony_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.balcony_unsupported_version');
    return null;
  }
  const type = main.readBitLong();
  const elevation = main.readBitDouble();
  const boundary = readPoly2D(main, reasons, 'vendor.tch.balcony');
  if (!boundary) return null;
  const values: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value)) {
      bump(reasons, 'vendor.tch.balcony_geometry_invalid');
      return null;
    }
    values.push(value);
  }
  if (!Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.balcony_geometry_invalid');
    return null;
  }
  return {
    version, type, elevation, boundary,
    values: [values[0], values[1], values[2], values[3]], scale,
  };
}

export function balconyPrimitives(
  data: BalconyData,
  reasons: Map<string, number>,
): Primitive[] {
  return poly2dPrimitives(data.boundary, data.elevation, reasons, 'vendor.tch.balcony');
}
