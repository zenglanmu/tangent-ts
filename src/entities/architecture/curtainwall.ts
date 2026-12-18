// `TCH_CURTAIN_WALL`: wall body plus curtain-wall grid parameters.
//
// `TDbCurtainWall::dwgInFields` first runs the full `TDbWall` reader, then
// appends its own fields to the same stream:
//   version(byte, <3) → byte → six doubles → two bytes → optional lists.
//
// The wall body (thickness, height, protected geometry) is what the plan view
// needs; the appended grid values are kept as parameters. Openings are not cut
// here because the record carries its own grid instead of opening handles.

import { bump } from '../../core/diagnostics.ts';
import { parseWallAt, wallPrimitives } from './wall.ts';
import type { WallData } from './wall.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CurtainWallData {
  version: number;
  wall: WallData;
  marker: number;
  values: [number, number, number, number, number, number];
  flags: [number, number];
}

export function parseCurtainWall(
  record: VendorRecord,
  reasons: Map<string, number>,
): CurtainWallData | null {
  const parsed = parseWallAt(record, reasons, true);
  if (!parsed) return null;
  const main = parsed.main;
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.curtainwall_cipher_unsupported');
    return null;
  }
  const marker = main.readByte();
  const values: number[] = [];
  for (let index = 0; index < 6; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value)) {
      bump(reasons, 'vendor.tch.curtainwall_geometry_invalid');
      return null;
    }
    values.push(value);
  }
  const flags: [number, number] = [main.readByte(), main.readByte()];
  return {
    version,
    wall: parsed.data,
    marker,
    values: [values[0], values[1], values[2], values[3], values[4], values[5]],
    flags,
  };
}

export function curtainWallPrimitives(
  data: CurtainWallData,
  reasons: Map<string, number>,
): Primitive[] {
  return wallPrimitives(data.wall, [], reasons);
}