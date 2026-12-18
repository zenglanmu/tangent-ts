// `TCH_APRON`: apron (散水) along a 3D polyline.
//
// `TDbPolyCurveEnt` base (inline polyline) → class version(byte, <2)
// → two doubles (width/offset) → count(BS) × BD (edge widths)
// → material/type(BL). The visible geometry is the base polyline; the widths
// stay parameters.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { polyCurvePrimitives, readPolyCurveBase } from '../general/polycurve.ts';
import type { PolyCurveData } from '../general/polycurve.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface ApronData {
  version: number;
  width: number;
  offset: number;
  edgeWidths: number[];
  material: number;
  curve: PolyCurveData;
}

export function parseApron(record: VendorRecord, reasons: Map<string, number>): ApronData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.apron_header_mismatch');
    return null;
  }
  const base = readPolyCurveBase(main, reasons, 'vendor.tch.apron');
  if (!base) return null;
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.apron_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.apron_unsupported_version');
    return null;
  }
  const width = main.readBitDouble();
  const offset = main.readBitDouble();
  const count = main.readBitShort();
  if (count < 0 || count > 8192 || !Number.isFinite(width) || !Number.isFinite(offset)) {
    bump(reasons, 'vendor.tch.apron_geometry_invalid');
    return null;
  }
  const edgeWidths: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value) || Math.abs(value) > MAX_POINT_ABS) {
      bump(reasons, 'vendor.tch.apron_geometry_invalid');
      return null;
    }
    edgeWidths.push(value);
  }
  const material = main.readBitLong();
  return {
    version, width, offset, edgeWidths, material,
    curve: { ...base, scale },
  };
}

export function apronPrimitives(data: ApronData, reasons: Map<string, number>): Primitive[] {
  return polyCurvePrimitives(data.curve, reasons);
}
