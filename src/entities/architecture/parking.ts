// `TCH_PARKING`: parking area entity.
// Base-14 class body: five Point2d fields, three booleans, one BitDouble and
// one final Point2d field.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14, readBase14Point2d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface ParkingData {
  points: Array<{ x: number; y: number }>;
  bools: boolean[];
  double1: number;
  lastPoint: { x: number; y: number };
  scale: number;
  base: number;
}

export function parseParking(
  record: VendorRecord,
  reasons: Map<string, number>,
): ParkingData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.parking_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const points: Array<{ x: number; y: number }> = [];
    for (let index = 0; index < 5; index += 1) {
      points.push(readBase14Point2d(main, stream.saveVersion));
    }
    const bools = [main.readBit() !== 0, main.readBit() !== 0, main.readBit() !== 0];
    const double1 = main.readBitDouble();
    const lastPoint = readBase14Point2d(main, stream.saveVersion);
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.parking_layout');
      return null;
    }
    if (![...points, lastPoint].every(point =>
      Number.isFinite(point.x) && Number.isFinite(point.y))) {
      bump(reasons, 'vendor.tch.parking_geometry_invalid');
      return null;
    }
    return { points, bools, double1, lastPoint, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.parking_layout');
    return null;
  }
}

export function parkingPrimitives(
  data: ParkingData,
  reasons: Map<string, number>,
): Primitive[] {
  const all = [...data.points, data.lastPoint];
  const distinct = all.some(point => point.x !== all[0].x || point.y !== all[0].y);
  if (!distinct) {
    bump(reasons, 'vendor.tch.parking_no_geometry');
    return [];
  }
  bump(reasons, 'vendor.tch.parking_outline_only');
  return [{
    kind: 0,
    points: all.map(point => ({ x: point.x, y: point.y, z: 0 })),
  }];
}
