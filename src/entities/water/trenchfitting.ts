// `TCH_TRENCHFITTING`: trench fitting (TDbTrenchFitting, tch_pipewire).
// Its vtable uses TDbPipeFitting::dwgInFields: TDbPipeNode + byte version<3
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
  const p = data.point; const size = 50;
  return [
    { kind: 0, points: [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }] },
  ];
}
