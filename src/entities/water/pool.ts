// `TCH_POOL`: pool (TDbPool, tch_pipewire ).
//
// THDbEquipment base (TDbPipeNode + TLabelStyle + equipment fields) then the
// pool version<3: four doubles, a BitShort and one string.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface PoolData {
  point: Point3;
  width: number;
  height: number;
  version: number;
  scale: number;
}

export function parsePool(record: VendorRecord, reasons: Map<string, number>): PoolData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.pool_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pool_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pool_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble();
    const equipmentVersion = main.readByte();
    if (equipmentVersion < 1 || equipmentVersion > 2) {
      bump(reasons, 'vendor.tch.pool_unsupported_version');
      return null;
    }
    if (equipmentVersion === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pool_cipher_unsupported');
        return null;
      }
    }
    const point = main.read3BitDouble();
    main.read3BitDouble(); main.read3BitDouble();
    main.read3BitDouble(); // direction
    const d1 = main.readBitDouble();
    main.readBitDouble(); main.readBitDouble();
    main.readByte();
    streams.text.next();
    main.readBit();
    main.readBitDouble();
    main.readByte();
    const version = main.readByte();
    if (version < 1 || version > 3) {
      bump(reasons, 'vendor.tch.pool_unsupported_version');
      return null;
    }
    if (version >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pool_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pool_unsupported_version');
      return null;
    }
    const d4 = main.readBitDouble();
    const d5 = main.readBitDouble();
    main.readBitDouble(); main.readBitDouble();
    main.readBitShort();
    streams.text.next();
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pool_geometry_invalid');
      return null;
    }
    return {
      point,
      width: d4 > 0 ? d4 : (d1 > 0 ? d1 : 200),
      height: d5 > 0 ? d5 : 200,
      version, scale: base.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pool_layout');
    return null;
  }
}

export function poolPrimitives(data: PoolData, reasons: Map<string, number>): Primitive[] {
  const hw = data.width / 2;
  const hh = data.height / 2;
  const p = data.point;
  return [{ kind: 0, points: [
    { x: p.x - hw, y: p.y - hh, z: p.z }, { x: p.x + hw, y: p.y - hh, z: p.z },
    { x: p.x + hw, y: p.y + hh, z: p.z }, { x: p.x - hw, y: p.y + hh, z: p.z },
    { x: p.x - hw, y: p.y - hh, z: p.z },
  ] }];
}