// `TCH_WELLDIM`: well dimension (TDbWellDim, tch_pipewire ).
//
// TDbSymbWithText base + byte version<3: BitShort, double, two point2d and a
// soft-pointer handle. This draws the dimension span between the two points.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface WellDimData {
  dimType: number;
  value: number;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  version: number;
  scale: number;
}

export function parseWellDim(record: VendorRecord, reasons: Map<string, number>): WellDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.welldim_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.welldim_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.welldim_unsupported_version');
      return null;
    }
    main.readBitDouble();
    if (symbolVersion >= 2) main.readBitDouble();
    main.readBitShort();
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.welldim_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.welldim_cipher_unsupported');
        return null;
      }
    }
    const dimType = main.readBitShort();
    const value = main.readBitDouble();
    const x1 = main.readRawDouble(); const y1 = main.readRawDouble();
    const x2 = main.readRawDouble(); const y2 = main.readRawDouble();
    if (![value, x1, y1, x2, y2].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.welldim_geometry_invalid');
      return null;
    }
    return {
      dimType, value,
      p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 },
      version, scale: base.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.welldim_layout');
    return null;
  }
}

export function wellDimPrimitives(data: WellDimData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  if (Math.hypot(data.p2.x - data.p1.x, data.p2.y - data.p1.y) > 1e-9) out.push({
    kind: 0, points: [{ x: data.p1.x, y: data.p1.y, z: 0 }, { x: data.p2.x, y: data.p2.y, z: 0 }],
  });
  if (out.length === 0) bump(reasons, 'vendor.tch.welldim_no_display');
  return out;
}