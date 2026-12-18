// `TCH_SYMB_CUT`: cut symbol outline plus per-limb flags.
//
// Plain version 1: version(byte) → outline(`ReadPoly2D`) → type(byte)
// → one boolean per outline vertex (the "limb" flags). The outline is drawn
// as-is; the flags are retained as parameters.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CutData {
  version: number;
  boundary: Poly2D;
  type: number;
  limbs: boolean[];
  scale: number;
}

export function parseCut(record: VendorRecord, reasons: Map<string, number>): CutData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.cut_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.cut_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.cut_unsupported_version');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.cut');
  if (!boundary) return null;
  const type = main.readByte();
  const limbs: boolean[] = [];
  for (let index = 0; index < boundary.vertices.length; index += 1) {
    limbs.push(main.readBit() !== 0);
  }
  return { version, boundary, type, limbs, scale };
}

export function cutPrimitives(data: CutData, reasons: Map<string, number>): Primitive[] {
  return poly2dPrimitives(data.boundary, 0, reasons, 'vendor.tch.cut');
}
