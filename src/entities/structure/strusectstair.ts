// `TCH_STRUSECTSTAIR`: TDbStruSectStair on TDbStruEntityBase.
// The version-2 branch stores two handle ids followed by Start/End point3d;
// the remaining parameter fields are not needed for the plan line.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruSectStairData { start: Point3; end: Point3; version: number; scale: number }

export function parseStruSectStair(record: VendorRecord, reasons: Map<string, number>): StruSectStairData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.strusectstair_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    if (![start, end].every(p => [p.x, p.y, p.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.strusectstair_geometry_invalid');
      return null;
    }
    return { start, end, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.strusectstair_layout');
    return null;
  }
}

export function struSectStairPrimitives(data: StruSectStairData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
