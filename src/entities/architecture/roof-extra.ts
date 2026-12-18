// `TCH_CUSPROOF` / `TCH_MOUNTROOF`: roof-base polygons plus roof parameters.
//
// Both classes run `TDbPolyPathEnt` then `TRoofBase::Read`, then:
//   CUSPROOF (v<4): point3d → three doubles → byte → (v>1) double.
//   MOUNTROOF (v<3): point3d → six doubles → boolean.
//
// The roof-base polygon list is the visible roof surface; the parameters persist.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives } from '../../core/poly2d.ts';
import { readRoofBase } from './roofbase.ts';
import type { RoofBaseData } from './roofbase.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface RoofExtraData {
  version: number;
  roofBase: RoofBaseData;
  origin: Point3;
  values: number[];
  flag: number;
  scale: number;
}

function parseCommon(
  record: VendorRecord,
  reasons: Map<string, number>,
  prefix: string,
  maxVersion: number,
  valueCount: number,
  hasBoolTail: boolean,
): RoofExtraData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, `${prefix}_header_mismatch`);
    return null;
  }
  const version = main.readByte();
  if (version >= maxVersion) {
    bump(reasons, `${prefix}_cipher_unsupported`);
    return null;
  }
  if (version < 1) {
    bump(reasons, `${prefix}_unsupported_version`);
    return null;
  }
  const roofBase = readRoofBase(main, reasons, prefix);
  if (!roofBase) return null;
  const origin = main.read3BitDouble();
  const values: number[] = [];
  for (let index = 0; index < valueCount; index += 1) values.push(main.readBitDouble());
  let flag = 0;
  if (hasBoolTail) {
    flag = main.readBit() !== 0 ? 1 : 0;
  } else {
    flag = main.readByte();
    if (version > 1) main.readBitDouble();
  }
  if (![origin.x, origin.y, origin.z, ...values].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, `${prefix}_geometry_invalid`);
    return null;
  }
  return { version, roofBase, origin, values, flag, scale };
}

export function parseCuspRoof(
  record: VendorRecord,
  reasons: Map<string, number>,
): RoofExtraData | null {
  return parseCommon(record, reasons, 'vendor.tch.cusproof', 4, 3, false);
}

export function parseMountRoof(
  record: VendorRecord,
  reasons: Map<string, number>,
): RoofExtraData | null {
  return parseCommon(record, reasons, 'vendor.tch.mountroof', 3, 6, true);
}

export function roofExtraPrimitives(
  data: RoofExtraData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  for (const polygon of data.roofBase.polygons) {
    primitives.push(...poly2dPrimitives(polygon, 0, reasons, 'vendor.tch.roofbase'));
  }
  if (primitives.length === 0) {
    bump(reasons, 'vendor.tch.roof_geometry_invalid');
  }
  return primitives;
}