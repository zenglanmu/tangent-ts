// `TCH_FLANGE`: flange fitting (TDbFlangeFitting).
//
// TDbPipeFitting (TDbPipeNode + byte version + point3d) followed by the flange
// version <4 (version 2 stores a layer handle, version 3 a key + hard pointer).

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface FlangeData {
  point: Point3;
  version: number;
  scale: number;
}

export function parseFlange(record: VendorRecord, reasons: Map<string, number>): FlangeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const fittingVersion = main.readByte();
    if (fittingVersion >= 3) {
      bump(reasons, 'vendor.tch.flange_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    const version = main.readByte();
    if (version >= 4) {
      bump(reasons, 'vendor.tch.flange_unsupported_version');
      return null;
    }
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.flange_cipher_unsupported');
        return null;
      }
    }
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.flange_geometry_invalid');
      return null;
    }
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.flange_layout');
      return null;
    }
    return { point, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.flange_layout');
    return null;
  }
}

export function flangePrimitives(data: FlangeData, reasons: Map<string, number>): Primitive[] {
  const size = 60;
  const p = data.point;
  return [
    { kind: 0, points: [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }] },
  ];
}
