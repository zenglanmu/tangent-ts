// `TCH_HVACDIMENSIONEX` (TDbHvacDimensionEx,
// T30 ).
//
// The serializer calls TDbEntity::dwgInFields (handled by the shared base-14
// header) and then only reads a BitShort class version (T30 fixture: 1). There
// are no persisted geometry fields; the class inherits the HVAC-dimension draw
// implementation and populates dimensions from its runtime grouping. The
// decoder exposes the persisted version and reports no-display.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface HvacDimensionExData {
  version: number;
  scale: number;
  base: number;
}

export function parseHvacDimensionEx(
  record: VendorRecord,
  reasons: Map<string, number>,
): HvacDimensionExData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.hvacdimensionex_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const version = stream.main.readBitShort();
    if (version > 1) {
      bump(reasons, 'vendor.tch.hvacdimensionex_unsupported_version');
      return null;
    }
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.hvacdimensionex_layout');
      return null;
    }
    if (!Number.isInteger(version)) {
      bump(reasons, 'vendor.tch.hvacdimensionex_layout');
      return null;
    }
    return { version, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.hvacdimensionex_layout');
    return null;
  }
}

export function hvacDimensionExPrimitives(
  _data: HvacDimensionExData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.hvacdimensionex_no_display');
  return [];
}
