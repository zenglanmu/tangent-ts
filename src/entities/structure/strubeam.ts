// `TCH_STRUBEAM`: TDbStruBeam on TDbBaseWall.
// The beam's start/end geometry lives in the base wall; the class-specific
// handle/enum fields follow and are not needed to draw the plan line yet.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { parseBaseWall } from '../../core/basewall.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruBeamData { start: Point3; end: Point3; scale: number }

export function parseStruBeam(record: VendorRecord, reasons: Map<string, number>): StruBeamData | null {
  const streams = openRecord(record);
  try {
    const base = readBase6(streams);
    const wall = parseBaseWall(streams, reasons);
    if (!wall) return null;
    const version = streams.main.readByte();
    if (version > 3) {
      bump(reasons, 'vendor.tch.strubeam_unsupported_version');
      return null;
    }
    return { start: wall.start, end: wall.end, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strubeam_layout');
    return null;
  }
}

export function struBeamPrimitives(data: StruBeamData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
