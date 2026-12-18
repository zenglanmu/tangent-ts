// Shared no-body decoder for base-14 entity classes whose generated fixture
// consumes the whole class payload in the shared TEntityBase header.
// `TCH_LAYOUTLEGEND`, `TCH_PARKINGSPACE`, `TCH_SECT_MSTAIR` and
// `TCH_SECT_STAIR` currently have main.remaining=0 and text.remaining=0 with
// fields=0 and map=0. The display builder is therefore empty and reports the
// class-specific no-fields diagnostic.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface EmptyBodyData {
  prefix: string;
  scale: number;
  base: number;
}

export function parseEmptyBody(
  record: VendorRecord,
  reasons: Map<string, number>,
  prefix: string,
): EmptyBodyData | null {
  if (!isBase14Record(record)) {
    bump(reasons, `${prefix}_unsupported_base`);
    return null;
  }
  try {
    const stream = openBase14(record);
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, `${prefix}_layout`);
      return null;
    }
    return { prefix, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : `${prefix}_layout`);
    return null;
  }
}

export function emptyBodyPrimitives(
  data: EmptyBodyData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, `${data.prefix}_no_fields`);
  return [];
}
