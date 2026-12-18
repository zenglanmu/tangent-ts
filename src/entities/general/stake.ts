// `TCH_STAKE`: stake marker (TDbStake).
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
  stakeType?: number;
  labelPlace?: number;
  textHeight?: number;
  lineLength?: number;
  lineWidth?: number;
  angle?: number;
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
    const textHeight = main.readBitDouble();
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
    const stakeType = main.readBit();
    const labelPlace = main.readBit();
    main.readBitShort();
    const point = main.read3BitDouble();
    const direction = main.read3BitDouble();
    const lineLength = main.readBitDouble();
    main.readBitDouble();
    const lineWidth = main.readBitDouble();
    main.readBitDouble();
    const angle = main.readBitDouble();
    streams.text.next();
    const label = streams.text.next();
    if (![point.x, point.y, point.z, direction.x, direction.y, direction.z,
      textHeight, lineLength, lineWidth, angle].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.stake_geometry_invalid');
      return null;
    }
    return {
      point, direction, label, version, scale: base.scale,
      stakeType, labelPlace, textHeight, lineLength, lineWidth, angle,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.stake_layout');
    return null;
  }
}

export function stakePrimitives(data: StakeData, reasons: Map<string, number>): Primitive[] {
  const p = data.point;
  const d = data.direction;
  const scale = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
  const textHeight = data.textHeight ?? 3;
  const lineLength = data.lineLength ?? 7.5;
  const labelPlace = data.labelPlace ?? 1;
  const stakeType = data.stakeType ?? 0;
  const out: Primitive[] = [];
  if (stakeType !== 0) {
    bump(reasons, 'vendor.tch.stake_type_pending');
  } else {
    const half = 2 * scale;
    out.push({
      kind: 0,
      points: [
        { x: p.x + d.x * half, y: p.y + d.y * half, z: p.z + d.z * half },
        { x: p.x - d.x * half, y: p.y - d.y * half, z: p.z - d.z * half },
      ],
    });
  }
  if (labelPlace === 2) {
    bump(reasons, 'vendor.tch.stake_label_place_pending');
  } else {
    const length = Math.hypot(d.x, d.y, d.z);
    const sign = labelPlace === 1 ? -1 : 1;
    const ux = length > 1e-12 ? (d.x / length) * sign : 0;
    const uy = length > 1e-12 ? (d.y / length) * sign : 0;
    const uz = length > 1e-12 ? (d.z / length) * sign : 0;
    const end = {
      x: p.x + ux * lineLength,
      y: p.y + uy * lineLength,
      z: p.z + uz * lineLength,
    };
    out.push({ kind: 0, points: [{ ...p }, end] });
    if (data.label) {
      const gap = 0.5 * scale;
      let rotation = Math.atan2(uy, ux);
      if (rotation < 0) rotation += Math.PI * 2;
      out.push({
        kind: 4,
        text: data.label,
        origin: { x: end.x + ux * gap, y: end.y + uy * gap, z: end.z + uz * gap },
        height: textHeight * scale,
        rotation,
        wrapWidth: 0,
        attachment: 4,
      });
    }
  }
  if (out.length === 0) bump(reasons, 'vendor.tch.stake_no_display');
  return out;
}
