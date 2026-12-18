// `TCH_STEP`: step outline at an elevation.
//
// Plain version 1: version(byte) → type(BL) → elevation(BD) → outline
// (`ReadPoly2D`) → two doubles (nosing/height parameters). The outline is a
// closed loop; the remaining scalars are kept as parameters.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface StepData {
  version: number;
  type: number;
  elevation: number;
  boundary: Poly2D;
  parameters: [number, number];
  scale: number;
}

export function parseStep(record: VendorRecord, reasons: Map<string, number>): StepData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.step_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.step_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.step_unsupported_version');
    return null;
  }
  const type = main.readBitLong();
  const elevation = main.readBitDouble();
  if (!Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.step_geometry_invalid');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.step');
  if (!boundary) return null;
  const a = main.readBitDouble();
  const b = main.readBitDouble();
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    bump(reasons, 'vendor.tch.step_geometry_invalid');
    return null;
  }
  return { version, type, elevation, boundary, parameters: [a, b], scale };
}

export function stepPrimitives(data: StepData, reasons: Map<string, number>): Primitive[] {
  return poly2dPrimitives(data.boundary, data.elevation, reasons, 'vendor.tch.step');
}
