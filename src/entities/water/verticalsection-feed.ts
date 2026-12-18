// `TCH_VERTICALSECTION_FEED` (TDbVerticalSectionFeed,
// T30 ).
//
// TDbEntity base + TLabelStyle (version 3, two mode-0 encrypted doubles +
// handle) then class version 3: dataVersion, point3d, three ushorts, four
// doubles, a plain header string, well count (TFeedWellData list — non-empty
// well lists are refused explicitly as pending), point count + point3d list,
// and a trailing ushort for version > 1.
//
// The native 2D draw renders the vertical section/scale and civil-sheet table.
// This decoder exposes all fields and emits a simplified base: the profile
// polyline through the stored points plus the header label; the table/scale
// construction is flagged with `verticalsection_feed_approx`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { text } from '../../core/geometry.ts';

export interface VerticalSectionFeedData {
  labelVersion: number;
  labelDataVersion: number;
  labelHeight: number;
  labelSecond: number;
  version: number;
  dataVersion: number;
  position: Point3;
  ushort1: number;
  ushort2: number;
  ushort3: number;
  doubles: number[];
  header: string;
  wellCount: number;
  points: Point3[];
  trailer: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseVerticalSectionFeed(
  record: VendorRecord,
  reasons: Map<string, number>,
): VerticalSectionFeedData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.verticalsection_feed_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const labelVersion = main.readByte();
    if (labelVersion !== 3) {
      bump(reasons, 'vendor.tch.verticalsection_feed_label_version');
      return null;
    }
    const labelDataVersion = main.readByte();
    if (labelDataVersion < 17) {
      bump(reasons, 'vendor.tch.verticalsection_feed_label_version');
      return null;
    }
    const labelHeight = stream.nextDoubleForMode(0);
    const labelSecond = stream.nextDoubleForMode(0);
    const version = main.readByte();
    if (version !== 3) {
      bump(reasons, 'vendor.tch.verticalsection_feed_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.verticalsection_feed_unsupported_version');
      return null;
    }
    const position = readBase14Point3d(main, dataVersion);
    const ushort1 = stream.nextInt();
    const ushort2 = stream.nextInt();
    const ushort3 = stream.nextInt();
    const doubles = [
      stream.nextDouble(), stream.nextDouble(),
      stream.nextDouble(), stream.nextDouble(),
    ];
    const header = stream.nextPlain();
    const wellCount = stream.nextInt();
    if (wellCount < 0 || wellCount > 4096) {
      bump(reasons, 'vendor.tch.verticalsection_feed_layout');
      return null;
    }
    if (wellCount > 0) {
      bump(reasons, 'vendor.tch.verticalsection_feed_wells_pending');
      return null;
    }
    const pointCount = stream.nextInt();
    if (pointCount < 0 || pointCount > 4096) {
      bump(reasons, 'vendor.tch.verticalsection_feed_layout');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < pointCount; index += 1) {
      points.push(readBase14Point3d(main, dataVersion));
    }
    const trailer = version > 1 ? stream.nextInt() : 0;
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.verticalsection_feed_layout');
      return null;
    }
    if (![labelHeight, labelSecond, ...doubles].every(Number.isFinite) ||
        ![position, ...points].every(point =>
          [point.x, point.y, point.z].every(value =>
            Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        ![ushort1, ushort2, ushort3, trailer].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.verticalsection_feed_geometry_invalid');
      return null;
    }
    return {
      labelVersion, labelDataVersion, labelHeight, labelSecond,
      version, dataVersion, position,
      ushort1, ushort2, ushort3, doubles, header, wellCount, points, trailer,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.verticalsection_feed_layout');
    return null;
  }
}

export function verticalSectionFeedPrimitives(
  data: VerticalSectionFeedData,
  reasons: Map<string, number>,
): Primitive[] {
  const out: Primitive[] = [];
  if (data.points.length >= 2) {
    out.push({ kind: 0, points: [...data.points] });
  }
  if (data.header.trim().length > 0 && data.labelHeight > 0) {
    out.push(text(
      data.position.x, data.position.y, data.position.z,
      data.labelHeight, 0, data.header, 7, 0,
    ));
  }
  bump(reasons, 'vendor.tch.verticalsection_feed_approx');
  return out;
}
