// `TCH_AREAREDLINE`: area redline with labelled boundary points.
//
// Plain version 1 after the shared base:
//   base point(3×BD) → subtype(BS) → closed(1 bit) → height(BD)
//   → count(BL) → count × (3×BD point, string label) → style handle.
//
// The boundary is drawn through the labelled points; each label is placed at
// its own point. The style handle stays in the handle stream.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface AreaRedLinePoint {
  point: Point3;
  label: string;
}

export interface AreaRedLineData {
  version: number;
  base: Point3;
  subtype: number;
  closed: boolean;
  height: number;
  points: AreaRedLinePoint[];
  scale: number;
}

export function parseAreaRedLine(
  record: VendorRecord,
  reasons: Map<string, number>,
): AreaRedLineData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.arearedline_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.arearedline_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.arearedline_unsupported_version');
    return null;
  }
  const base = main.read3BitDouble();
  const subtype = main.readBitShort();
  const closed = main.readBit() !== 0;
  const height = main.readBitDouble();
  const count = main.readBitLong();
  if (count < 3 || count > 8192 || !Number.isFinite(height)) {
    bump(reasons, 'vendor.tch.arearedline_point_count');
    return null;
  }
  const points: AreaRedLinePoint[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    let label = '';
    try {
      if (streams.text.reader.remaining >= 8) label = streams.text.next();
    } catch {
      bump(reasons, 'vendor.tch.arearedline_text');
    }
    if (![point.x, point.y, point.z].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    )) {
      bump(reasons, 'vendor.tch.arearedline_geometry_invalid');
      return null;
    }
    points.push({ point, label });
  }
  return {
    version, base, subtype, closed,
    height: height > 0 ? height : scale * 3,
    points, scale,
  };
}

export function areaRedLinePrimitives(
  data: AreaRedLineData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (data.points.length >= 2) {
    const points = data.points.map(entry => ({ ...entry.point }));
    if (data.closed) points.push({ ...points[0] });
    primitives.push({ kind: 0, points });
  }
  for (const entry of data.points) {
    const label = entry.label.trim();
    if (label.length === 0) continue;
    primitives.push({
      kind: 4,
      origin: { ...entry.point },
      height: data.height,
      rotation: 0,
      wrapWidth: 0,
      attachment: 7,
      text: label,
    });
  }
  if (primitives.length === 0) bump(reasons, 'vendor.tch.arearedline_no_geometry');
  return primitives;
}
