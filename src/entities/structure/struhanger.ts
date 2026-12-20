// `TCH_STRUHANGER`: structure hanger (TDbStruHanger).
// TDbStruEntityBase base, class version 2: point3d, handle, height, two
// vector3d, label, three doubles, flag and color.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruHangerData {
  point: Point3; height: number; direction: Point3; direction2: Point3;
  label: string; width: number; width2: number; value: number;
  flag: boolean; color: number; scale: number;
}

export function parseStruHanger(record: VendorRecord, reasons: Map<string, number>): StruHangerData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.struhanger_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    const height = main.readBitDouble();
    const direction = main.read3BitDouble();
    const direction2 = main.read3BitDouble();
    const label = streams.text.next();
    const width = main.readBitDouble();
    const width2 = main.readBitDouble();
    const value = main.readBitDouble();
    const flag = main.readBit() !== 0;
    const color = main.readByte();
    if (![point, direction, direction2].every(p => [p.x, p.y, p.z].every(Number.isFinite)) ||
        ![height, width, width2, value].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.struhanger_geometry_invalid');
      return null;
    }
    return { point, height, direction, direction2, label, width, width2, value, flag, color, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.struhanger_layout');
    return null;
  }
}

export function struHangerPrimitives(data: StruHangerData, reasons: Map<string, number>): Primitive[] {
  const p = data.point;
  const d = data.direction; const len = Math.hypot(d.x, d.y, d.z);
  if (len > 1e-9) {
    return [{ kind: 0, points: [p, { x: p.x + d.x / len * data.width, y: p.y + d.y / len * data.width, z: p.z + d.z / len * data.width }] }];
  }
  const size = 50;
  return [{ kind: 0, points: [{ x: p.x - size, y: p.y - size, z: p.z }, { x: p.x + size, y: p.y + size, z: p.z }] }];
}
