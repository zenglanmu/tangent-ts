// `TCH_TRENCHFITTING`: trench fitting (TDbTrenchFitting).
// Its body uses the TDbPipeFitting layout: TDbPipeNode + byte version<3
// + one point3d. The point is drawn as a small cross.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface TrenchFittingData { point: Point3; version: number; scale: number }

export function parseTrenchFitting(record: VendorRecord, reasons: Map<string, number>): TrenchFittingData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.trenchfitting_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.trenchfitting_geometry_invalid');
      return null;
    }
    return { point, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.trenchfitting_layout');
    return null;
  }
}

export function trenchFittingPrimitives(data: TrenchFittingData, reasons: Map<string, number>): Primitive[] {
  // Fitting records are valid no-display entities: the connected trench owns
  // the visible geometry in both plan and spatial passes.
  void data;
  void reasons;
  return [];
}
