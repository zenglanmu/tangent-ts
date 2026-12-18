// `TCH_EQURELATIVEDIM` (TDbEquRelativeDim, T30).
//
// The class does not override dwgInFields; its persisted layout is the shared
// TDbEntity base-14 header only (the fixture consumes the whole main/text
// stream in openBase14). The TEntitySet at +0x150 and label at +0x1c8 are
// runtime/derived fields; GetDimContent returns empty for the fixture, so the
// display builder reports no fields and emits no geometry.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface EquRelativeDimData {
  scale: number;
  base: number;
}

export function parseEquRelativeDim(
  record: VendorRecord,
  reasons: Map<string, number>,
): EquRelativeDimData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.equrelativedim_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.equrelativedim_layout');
      return null;
    }
    return { scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equrelativedim_layout');
    return null;
  }
}

export function equRelativeDimPrimitives(
  _data: EquRelativeDimData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.equrelativedim_no_fields');
  return [];
}
