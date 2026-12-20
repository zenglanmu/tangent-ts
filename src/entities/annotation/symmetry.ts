// `TCH_SYMMETRY`: symmetry axis line between two points.
//
// Plain version 1: point2d start → point2d end → three doubles (symbol size
// parameters). The axis is the visible geometry; the doubles are parameters.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface SymmetryData {
  version: number;
  first: { x: number; y: number };
  second: { x: number; y: number };
  values: [number, number, number];
  scale: number;
}

export function parseSymmetry(
  record: VendorRecord,
  reasons: Map<string, number>,
): SymmetryData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.symmetry_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.symmetry_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.symmetry_unsupported_version');
    return null;
  }
  const first = { x: main.readBitDouble(), y: main.readBitDouble() };
  const second = { x: main.readBitDouble(), y: main.readBitDouble() };
  const values: number[] = [];
  for (let index = 0; index < 3; index += 1) values.push(main.readBitDouble());
  if (![first.x, first.y, second.x, second.y, ...values].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.symmetry_geometry_invalid');
    return null;
  }
  return {
    version, first, second,
    values: [values[0], values[1], values[2]], scale,
  };
}

export function symmetryPrimitives(data: SymmetryData, reasons: Map<string, number>): Primitive[] {
  if (Math.hypot(data.second.x - data.first.x, data.second.y - data.first.y) < 1e-9) {
    bump(reasons, 'vendor.tch.symmetry_geometry_invalid');
    return [];
  }
  return [{
    kind: 1,
    points: [
      { x: data.first.x, y: data.first.y, z: 0 },
      { x: data.second.x, y: data.second.y, z: 0 },
    ],
  }];
}
