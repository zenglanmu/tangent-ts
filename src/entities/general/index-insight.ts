// `TCH_INDEXINSIGHT` (general annotation/index helper).
//
// The base-14 fixture consumes its whole class body in the shared TEntityBase
// header; there are no additional persisted fields (fields=0, TDBXDATAMAP=0).
// The display builder reports no fields and emits the fixed default index
// marker (a closed five-node outline, its filled loop and the inner ring).

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';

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
  bump(reasons, 'vendor.tch.indexinsight_default_symbol');
  const outer = [
    { x: 0, y: 500, z: 0 },
    { x: 0, y: -500, z: 0 },
    { x: 0, y: -707.1067811865476, z: 0 },
    { x: 707.1067811865476, y: 0, z: 0 },
    { x: 0, y: 707.1067811865476, z: 0 },
  ];
  const outerArc = bulgeArc(outer[0], outer[1], -1);
  const innerFirst = bulgeArc(outer[0], outer[1], 1);
  const innerSecond = bulgeArc(outer[1], outer[0], 1);
  if (!outerArc || !innerFirst || !innerSecond) {
    bump(reasons, 'vendor.tch.indexinsight_geometry_invalid');
    return [];
  }
  return [
    outerArc,
    { kind: 0, points: [outer[1], outer[2], outer[3], outer[4], outer[0]] },
    innerFirst,
    innerSecond,
  ];
}
