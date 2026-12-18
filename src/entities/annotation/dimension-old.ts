// Legacy `TCH_DIMENSION` (the older dimension class, distinct from
// `TCH_DIMENSION2`).
//
// Plain versions 1…4 after the shared base:
//
//   version(byte) → base point(3×BD) → two doubles (third only for v1)
//   → style handle → value list(BS count, count × BD)
//   → flags(BS)
//   → segments when v1 or flags&2: count(BS) × (type(BS), point2d(2×BD))
//   → texts when v1<version and flags&4: count(BS) × (index(BS), string)
//   → optional point handle when flags&1
//
// The segment list is the dimension line geometry; texts carry the measured
// labels. Angular tail fields are read only when the record still has bits and
// are treated as parameters, so an unknown tail never discards the lines.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface LegacyDimensionSegment {
  type: number;
  point: { x: number; y: number };
}

export interface LegacyDimensionData {
  version: number;
  base: Point3;
  values: number[];
  flags: number;
  segments: LegacyDimensionSegment[];
  texts: string[];
  labelHeight: number;
  /** Leading angle stored before the value list (radians). */
  startAngle: number;
  /** Angular tail: two radii read after the texts (flags & 0x10). */
  angular: { radius0: number; radius1: number } | null;
  /** Second header double: label offset (linear) or height factor (angular). */
  offset: number;
  scale: number;
}

export function parseLegacyDimension(
  record: VendorRecord,
  reasons: Map<string, number>,
): LegacyDimensionData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.dimension_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version < 1 || version > 4) {
    bump(reasons, 'vendor.tch.dimension_unsupported_version');
    return null;
  }
  const base = main.read3BitDouble();
  const a = main.readBitDouble();
  const b = main.readBitDouble();
  if (version < 2) main.readBitDouble();
  if (![base.x, base.y, base.z, a, b].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.dimension_geometry_invalid');
    return null;
  }

  const valueCount = main.readBitShort();
  if (valueCount < 0 || valueCount > 256) {
    bump(reasons, 'vendor.tch.dimension_value_count');
    return null;
  }
  const values: number[] = [];
  for (let index = 0; index < valueCount; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value)) {
      bump(reasons, 'vendor.tch.dimension_geometry_invalid');
      return null;
    }
    values.push(value);
  }
  const flags = main.readBitShort();
  if (flags < 0) {
    bump(reasons, 'vendor.tch.dimension_layout');
    return null;
  }

  const segments: LegacyDimensionSegment[] = [];
  if (version === 1 || (flags & 2) !== 0) {
    const count = main.readBitShort();
    if (count < 0 || count > 4096) {
      bump(reasons, 'vendor.tch.dimension_segment_count');
      return null;
    }
    for (let index = 0; index < count; index += 1) {
      const type = main.readBitShort();
      const x = main.readBitDouble();
      const y = main.readBitDouble();
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        bump(reasons, 'vendor.tch.dimension_geometry_invalid');
        return null;
      }
      segments.push({ type, point: { x, y } });
    }
  }

  const texts: string[] = [];
  if (version > 1 && (flags & 4) !== 0) {
    const count = main.readBitShort();
    if (count < 0 || count > 256) {
      bump(reasons, 'vendor.tch.dimension_text_count');
      return null;
    }
    for (let index = 0; index < count; index += 1) {
      main.readBitShort();
      let text = '';
      try {
        if (streams.text.reader.remaining >= 8) text = streams.text.next();
      } catch {
        bump(reasons, 'vendor.tch.dimension_text');
      }
      texts.push(text);
    }
  }

  let angular: { radius0: number; radius1: number } | null = null;
  if (version > 2 && (flags & 0x10) !== 0) {
    const radius0 = main.readBitDouble();
    const radius1 = main.readBitDouble();
    if (!Number.isFinite(radius0) || !Number.isFinite(radius1)) {
      bump(reasons, 'vendor.tch.dimension_geometry_invalid');
      return null;
    }
    angular = { radius0, radius1 };
  }
  return {
    version, base, values, flags, segments, texts,
    labelHeight: (flags & 0x10) !== 0 && b >= 1 && b <= 10000 ? b * scale : scale * 3,
    startAngle: a,
    angular,
    offset: b,
    scale,
  };
}

function formatLength(value: number): string {
  if (!Number.isFinite(value)) return '';
  const text = value.toFixed(2).replace(/\.?0+$/, '');
  return text === '' || text === '-0' ? '0' : text;
}

export function legacyDimensionPrimitives(
  data: LegacyDimensionData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (data.angular === null && data.segments.length === 0 &&
      data.values.length === 1 && (data.flags & 0x80) !== 0) {
    // Linear dimension stored as point + direction + measured length.
    const length = Math.abs(data.values[0]);
    const angle = data.startAngle;
    if (length > 1e-6 && Number.isFinite(angle)) {
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const end = {
        x: data.base.x + ux * length,
        y: data.base.y + uy * length,
        z: data.base.z,
      };
      primitives.push({
        kind: 1,
        points: [{ ...data.base }, end],
      });
      const offset = Number.isFinite(data.offset) ? data.offset : 0;
      const mid = {
        x: data.base.x + ux * length / 2 - uy * offset,
        y: data.base.y + uy * length / 2 + ux * offset,
        z: data.base.z,
      };
      const label = formatLength(data.values[0]);
      if (label.length > 0) {
        primitives.push({
          kind: 4,
          origin: mid,
          height: data.labelHeight,
          rotation: angle,
          wrapWidth: 0,
          attachment: 7,
          text: label,
        });
      }
      return primitives;
    }
  }
  if (data.angular !== null && data.values.length > 0) {
    const radius = Math.abs(data.angular.radius0 + data.angular.radius1) / 2;
    const sweep = data.values[0];
    if (radius > 1e-6 && Number.isFinite(sweep) && Math.abs(sweep) > 1e-9) {
      primitives.push({
        kind: 2,
        cx: data.base.x,
        cy: data.base.y,
        cz: data.base.z,
        radius,
        startAngle: data.startAngle,
        sweep,
      });
      const mid = data.startAngle + sweep / 2;
      const degrees = Math.abs(sweep) * 180 / Math.PI;
      const label = `${Number(degrees.toFixed(2))}°`;
      primitives.push({
        kind: 4,
        origin: {
          x: data.base.x + Math.cos(mid) * radius,
          y: data.base.y + Math.sin(mid) * radius,
          z: data.base.z,
        },
        height: data.labelHeight,
        rotation: 0,
        wrapWidth: 0,
        attachment: 7,
        text: label,
      });
      return primitives;
    }
  }
  if (data.segments.length >= 2) {
    primitives.push({
      kind: 0,
      points: data.segments.map(segment => ({
        x: segment.point.x,
        y: segment.point.y,
        z: data.base.z,
      })),
    });
  } else if (data.segments.length === 1) {
    const segment = data.segments[0];
    primitives.push({
      kind: 1,
      points: [
        { x: segment.point.x, y: segment.point.y, z: data.base.z },
        { x: data.base.x, y: data.base.y, z: data.base.z },
      ],
    });
  } else if (data.values.length >= 2) {
    // No explicit segments: the value list still gives the measured span.
    primitives.push({
      kind: 1,
      points: [
        { x: data.values[0], y: data.base.y, z: data.base.z },
        { x: data.values[data.values.length - 1], y: data.base.y, z: data.base.z },
      ],
    });
  }
  for (const text of data.texts) {
    const value = text.trim();
    if (value.length === 0) continue;
    primitives.push({
      kind: 4,
      origin: { ...data.base },
      height: data.labelHeight,
      rotation: 0,
      wrapWidth: 0,
      attachment: 7,
      text: value,
    });
  }
  if (primitives.length === 0) bump(reasons, 'vendor.tch.dimension_no_geometry');
  return primitives;
}