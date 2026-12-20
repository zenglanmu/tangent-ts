// `TCH_LINEROAD`: line road entity.
// Base-14 class body: one BitDouble field followed by two Point2d fields.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14, readBase14Point2d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface LineRoadData {
  double1: number;
  points: Array<{ x: number; y: number }>;
  scale: number;
  base: number;
}

export function parseLineRoad(
  record: VendorRecord,
  reasons: Map<string, number>,
): LineRoadData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.lineroard_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const double1 = stream.main.readBitDouble();
    const points = [
      readBase14Point2d(stream.main, stream.saveVersion),
      readBase14Point2d(stream.main, stream.saveVersion),
    ];
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.lineroard_layout');
      return null;
    }
    if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) {
      bump(reasons, 'vendor.tch.lineroard_geometry_invalid');
      return null;
    }
    return { double1, points, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.lineroard_layout');
    return null;
  }
}

export function lineRoadPrimitives(
  data: LineRoadData,
  reasons: Map<string, number>,
): Primitive[] {
  const [start, end] = data.points;
  if (!start || !end || (start.x === end.x && start.y === end.y)) {
    bump(reasons, 'vendor.tch.lineroard_no_geometry');
    return [];
  }
  bump(reasons, 'vendor.tch.lineroard_outline_only');
  return [{
    kind: 0,
    points: [{ x: start.x, y: start.y, z: 0 }, { x: end.x, y: end.y, z: 0 }],
  }];
}
