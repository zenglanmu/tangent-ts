// `TCH_INDEXINSIGHT` (general annotation/index helper).
//
// The base-14 fixture consumes its whole class body in the shared TEntityBase
// header; there are no additional persisted fields (fields=0, TDBXDATAMAP=0).
// The display builder reports no fields and produces no geometry.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface IndexInsightData {
  scale: number;
  base: number;
}

export function parseIndexInsight(
  record: VendorRecord,
  reasons: Map<string, number>,
): IndexInsightData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.indexinsight_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.indexinsight_layout');
      return null;
    }
    return { scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.indexinsight_layout');
    return null;
  }
}

export function indexInsightPrimitives(
  _data: IndexInsightData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.indexinsight_no_fields');
  return [];
}
