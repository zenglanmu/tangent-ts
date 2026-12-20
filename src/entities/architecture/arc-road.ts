// `TCH_ARCROAD`: arc road entity.
// Base-14 class body: one BitDouble field followed by three Point2d fields.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14, readBase14Point2d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface ArcRoadData {
  double1: number;
  points: Array<{ x: number; y: number }>;
  scale: number;
  base: number;
}

export function parseArcRoad(
  record: VendorRecord,
  reasons: Map<string, number>,
): ArcRoadData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.arcroad_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const double1 = stream.main.readBitDouble();
    const points = [
      readBase14Point2d(stream.main, stream.saveVersion),
      readBase14Point2d(stream.main, stream.saveVersion),
      readBase14Point2d(stream.main, stream.saveVersion),
    ];
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.arcroad_layout');
      return null;
    }
    if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) {
      bump(reasons, 'vendor.tch.arcroad_geometry_invalid');
      return null;
    }
    return { double1, points, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.arcroad_layout');
    return null;
  }
}

export function arcRoadPrimitives(
  data: ArcRoadData,
  reasons: Map<string, number>,
): Primitive[] {
  const distinct = data.points.some(point =>
    point.x !== data.points[0].x || point.y !== data.points[0].y);
  if (!distinct) {
    bump(reasons, 'vendor.tch.arcroad_no_geometry');
    return [];
  }
  bump(reasons, 'vendor.tch.arcroad_outline_only');
  return [{
    kind: 0,
    points: data.points.map(point => ({ x: point.x, y: point.y, z: 0 })),
  }];
}
