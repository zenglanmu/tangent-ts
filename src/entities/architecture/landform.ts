// `TCH_LANDFORM`: terrain boundary with holes at their own elevations.
//
// Plain versions 1…2: version(byte) → boundary(\`ReadPoly2D\`) → elevation(BD)
// → hole count(BL) × (hole(\`ReadPoly2D\`) + elevation(BD))
// → two int16 → two doubles → one int32.
//
// Boundary and holes are drawn at their elevations; the tail scalars stay
// parameters.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface LandformHole {
  boundary: Poly2D;
  elevation: number;
}

export interface LandformData {
  version: number;
  boundary: Poly2D;
  elevation: number;
  holes: LandformHole[];
  tail: [number, number, number, number, number];
  scale: number;
}

export function parseLandform(
  record: VendorRecord,
  reasons: Map<string, number>,
): LandformData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.landform_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.landform_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.landform_unsupported_version');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.landform');
  if (!boundary) return null;
  const elevation = main.readBitDouble();
  const count = main.readBitLong();
  if (count < 0 || count > 4096 || !Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.landform_hole_count');
    return null;
  }
  const holes: LandformHole[] = [];
  for (let index = 0; index < count; index += 1) {
    const hole = readPoly2D(main, reasons, 'vendor.tch.landform_hole');
    if (!hole) return null;
    const holeElevation = main.readBitDouble();
    if (!Number.isFinite(holeElevation)) {
      bump(reasons, 'vendor.tch.landform_geometry_invalid');
      return null;
    }
    holes.push({ boundary: hole, elevation: holeElevation });
  }
  const a = main.readBitShort();
  const b = main.readBitShort();
  const c = main.readBitDouble();
  const d = main.readBitDouble();
  const e = main.readBitLong();
  if (![c, d].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.landform_geometry_invalid');
    return null;
  }
  return {
    version, boundary, elevation, holes,
    tail: [a, b, c, d, e], scale,
  };
}

export function landformPrimitives(
  data: LandformData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives = poly2dPrimitives(data.boundary, data.elevation, reasons, 'vendor.tch.landform');
  for (const hole of data.holes) {
    primitives.push(...poly2dPrimitives(hole.boundary, hole.elevation, reasons, 'vendor.tch.landform_hole'));
  }
  return primitives;
}
