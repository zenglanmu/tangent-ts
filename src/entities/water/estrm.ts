// `TCH_ESTRM`: elevation-strm entity.
// T30 class body after the shared entity fields: a byte point count, that many
// Point3d values, a bool, one BitDouble and an optional object reference in
// the handle stream. No generated fixture is available yet; the decoder is
// exercised with a synthetic body and reports `estrm_no_geometry` when the
// point list is empty.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { openT20Streams } from '../../core/t20.ts';
import { reader } from '../../core/bit-reader.ts';

export interface EstrmData {
  count: number;
  points: Point3[];
  flag: boolean;
  double1: number;
  reference: bigint;
  scale: number;
  base: number;
}

export function parseEstrm(
  record: VendorRecord,
  reasons: Map<string, number>,
): EstrmData | null {
  try {
    const streams = openT20Streams(record);
    const main = streams.main;
    const count = main.readByte();
    if (count < 0 || count > 4096) {
      bump(reasons, 'vendor.tch.estrm_point_count');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < count; index += 1) {
      points.push(readBase14Point3d(main, 21));
    }
    const flag = main.readBit() !== 0;
    const double1 = main.readBitDouble();
    if (!Number.isFinite(double1)) {
      bump(reasons, 'vendor.tch.estrm_geometry_invalid');
      return null;
    }
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.estrm_layout');
      return null;
    }
    let reference = 0n;
    if (record.handleBits > 0) {
      try {
        const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
        handles.readHandle(record.handle);
        reference = handles.readHandle(record.handle);
      } catch {
        reference = 0n;
      }
    }
    return {
      count, points, flag, double1, reference, scale: 1, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.estrm_layout');
    return null;
  }
}

export function estrmPrimitives(
  data: EstrmData,
  reasons: Map<string, number>,
): Primitive[] {
  if (data.points.length === 0) {
    bump(reasons, 'vendor.tch.estrm_no_geometry');
    return [];
  }
  if (data.points.length === 1) {
    bump(reasons, 'vendor.tch.estrm_point_only');
    return [{
      kind: 0,
      points: [{ ...data.points[0] }, { ...data.points[0] }],
    }];
  }
  bump(reasons, 'vendor.tch.estrm_points_only');
  return [{ kind: 0, points: data.points.map(point => ({ ...point })) }];
}
