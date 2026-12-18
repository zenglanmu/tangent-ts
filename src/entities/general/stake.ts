// `TCH_STAKE`: stake marker (TDbStake, tch_pipewire ).
//
// TDbSymbWithText base + stake version<3: two booleans, a BitShort, a point3d,
// a vector3d, five doubles and two label strings.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StakeData {
  point: Point3;
  direction: Point3;
  label: string;
  version: number;
  scale: number;
}

export function parseStake(record: VendorRecord, reasons: Map<string, number>): StakeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.stake_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.stake_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.stake_unsupported_version');
      return null;
    }
    main.readBitDouble();
    if (symbolVersion >= 2) main.readBitDouble();
    main.readBitShort();
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.stake_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.stake_cipher_unsupported');
        return null;
      }
    }
    main.readBit(); main.readBit();
    main.readBitShort();
    const point = main.read3BitDouble();
    const direction = main.read3BitDouble();
    for (let index = 0; index < 5; index += 1) main.readBitDouble();
    const label = streams.text.next();
    streams.text.next();
    if (![point.x, point.y, point.z, direction.x, direction.y, direction.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.stake_geometry_invalid');
      return null;
    }
    return { point, direction, label, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.stake_layout');
    return null;
  }
}

export function stakePrimitives(data: StakeData, reasons: Map<string, number>): Primitive[] {
  const p = data.point;
  const size = 50;
  const out: Primitive[] = [
    { kind: 0, points: [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }] },
  ];
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { ...p },
    height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
  });
  if (out.length === 0) bump(reasons, 'vendor.tch.stake_no_display');
  return out;
}
