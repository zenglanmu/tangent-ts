// `TCH_ROAD`: T30 road entity.
// Base-14 class body: one BitDouble field after the shared entity header.
// The generated fixture stores 0.0; the display builder reports
// `road_no_geometry` because the road network geometry is not present here.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface RoadData {
  double1: number;
  scale: number;
  base: number;
}

export function parseRoad(
  record: VendorRecord,
  reasons: Map<string, number>,
): RoadData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.road_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const double1 = stream.main.readBitDouble();
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.road_layout');
      return null;
    }
    return { double1, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.road_layout');
    return null;
  }
}

export function roadPrimitives(
  _data: RoadData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.road_no_geometry');
  return [];
}
