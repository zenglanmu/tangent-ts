// `TCH_EEQUIPMENT`: electrical equipment box (TDbEEquipment).
//
// Base 5 records place a class-level TDBXDATAMAP after the interfaces and
// equipment-base versions. The map carries Start/End and width/height; the box
// is drawn as the rectangle around the Start→End run.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { peekIsMapStart, readXDataMap } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface EEquipmentData {
  start: Point3;
  end: Point3;
  width: number;
  height: number;
  scale: number;
}

export function parseEEquipment(
  record: VendorRecord,
  reasons: Map<string, number>,
): EEquipmentData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  let map;
  try {
    const base = readBase6(streams);
    scale = base.scale;
    map = base.map;
    if (base.version === 5) {
      const interfaces = main.readBitShort();
      if (interfaces < 1 || interfaces > 3) {
        bump(reasons, 'vendor.tch.eequipment_layout');
        return null;
      }
      if (interfaces >= 2) {
        main.readByte();
        if (interfaces > 2) {
          main.readByte();
          main.readBitShort();
        }
      }
      const version = main.readBitShort();
      if (version < 1 || version > 2) {
        bump(reasons, 'vendor.tch.eequipment_layout');
        return null;
      }
      if (peekIsMapStart(streams.text)) map = readXDataMap(main, streams.text).map;
    }
  } catch {
    bump(reasons, 'vendor.tch.eequipment_layout');
    return null;
  }
  const start = map.point('Start');
  const end = map.point('End');
  const width = map.number('W');
  const height = map.number('H');
  if (!start || !end || width === undefined || !Number.isFinite(width) ||
      !Number.isFinite(start.x) || !Number.isFinite(end.x) || !(width > 0)) {
    bump(reasons, 'vendor.tch.eequipment_geometry');
    return null;
  }
  return {
    start, end, width,
    height: height !== undefined && Number.isFinite(height) ? height : width,
    scale,
  };
}

export function eEquipmentPrimitives(data: EEquipmentData, reasons: Map<string, number>): Primitive[] {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length >= 1e-9)) {
    bump(reasons, 'vendor.tch.eequipment_geometry');
    return [];
  }
  const nx = -dy / length * data.width / 2;
  const ny = dx / length * data.width / 2;
  const corners: Point3[] = [
    { x: data.start.x + nx, y: data.start.y + ny, z: data.start.z },
    { x: data.end.x + nx, y: data.end.y + ny, z: data.end.z },
    { x: data.end.x - nx, y: data.end.y - ny, z: data.end.z },
    { x: data.start.x - nx, y: data.start.y - ny, z: data.start.z },
    { x: data.start.x + nx, y: data.start.y + ny, z: data.start.z },
  ];
  return [{ kind: 0, points: corners }];
}
