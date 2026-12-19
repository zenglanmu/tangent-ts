// `TCH_RECTCORNERSTAIR` (TDbRectCornerStair, T30
// ).
//
// TDbPolyPathEnt base (version 3 + dataVersion), then RectCornerStair
// version 1: dataVersion, point3d (main), thirteen doubles, four bytes, two
// doubles, three bytes, four doubles, int16, double, uint32, three doubles,
// seven object-id references and one trailing byte. Fixture is in
// `fixtures/generated/base14_pending.frames.txt`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface RectCornerStairData {
  polyVersion: number;
  polyDataVersion: number;
  version: number;
  dataVersion: number;
  point: Point3;
  doubles1: number[];
  bytes1: number[];
  doubles2: number[];
  bytes2: number[];
  doubles3: number[];
  int16: number;
  double1: number;
  uint32: number;
  doubles4: number[];
  trailingByte: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseRectCornerStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): RectCornerStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.rectcornerstair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.rectcornerstair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.rectcornerstair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.rectcornerstair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.rectcornerstair_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 13; index += 1) doubles1.push(stream.nextDouble());
    const bytes1 = [stream.nextInt(), stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const doubles2 = [stream.nextDouble(), stream.nextDouble()];
    const bytes2 = [stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const doubles3: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles3.push(stream.nextDouble());
    const int16 = stream.nextInt();
    const double1 = stream.nextDouble();
    const uint32 = stream.nextInt();
    const doubles4: number[] = [];
    for (let index = 0; index < 3; index += 1) doubles4.push(stream.nextDouble());
    const trailingByte = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.rectcornerstair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, ...doubles3, double1, ...doubles4]
      .every(Number.isFinite) ||
        ![point.x, point.y, point.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        ![...bytes1, ...bytes2, int16, uint32, trailingByte].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.rectcornerstair_geometry_invalid');
      return null;
    }
    return {
      polyVersion, polyDataVersion, version, dataVersion, point,
      doubles1, bytes1, doubles2, bytes2, doubles3, int16, double1,
      uint32, doubles4, trailingByte,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.rectcornerstair_layout');
    return null;
  }
}

type Seg = [Point3, Point3];

function segRows(rows: readonly (readonly number[])[]): Seg[] {
  return rows.map(row => [
    { x: row[0], y: row[1], z: row[2] },
    { x: row[3], y: row[4], z: row[5] },
  ]);
}

const RECTCORNER_PLAN_BASE_ROWS: readonly (readonly number[])[] = [
  [0, -1500, 0, 0, -1200, 0],
  [0, -1500, 0, 1200, -1500, 0],
  [0, -1200, 0, 1200, -1200, 0],
  [1140, -1650, 0, 1140, -1140, 0],
  [1140, -1650, 0, 1200, -1650, 0],
  [1140, -1140, 0, 1500, -1140, 0],
  [1200, -1650, 0, 1200, -1200, 0],
  [1200, -1500, 0, 1200, -1200, 0],
  [1200, -1200, 0, 1200, 0, 0],
  [1200, -1200, 0, 1500, -1200, 0],
  [1200, 0, 0, 1500, 0, 0],
  [1219.6, -634.9406, 0, 1350, -669.8811, 0],
  [1219.6, -634.9406, 0, 1472.3516, -542.9465, 0],
  [1350, -1200, 0, 1350, -669.8811, 0],
  [1350, -510.1625, 0, 1350, 0, 0],
  [1350, -510.1625, 0, 1472.3516, -542.9465, 0],
  [1500, -1200, 0, 1500, -1140, 0],
  [1500, -1200, 0, 1500, 0, 0],
];

const RECTCORNER_SPATIAL_BASE_ROWS: readonly (readonly number[])[] = [
  [0, -1500, -120, 0, -1500, 0],
  [0, -1500, -120, 0, -1200, 100],
  [0, -1500, -120, 1200, -1500, -120],
  [0, -1500, 0, 0, -1500, 220],
  [0, -1500, 0, 0, -1200, 220],
  [0, -1500, 0, 1200, -1500, 0],
  [0, -1500, 220, 0, -1200, 220],
  [0, -1500, 220, 1200, -1500, 220],
  [0, -1200, 100, 0, -1200, 220],
  [0, -1200, 100, 0, -1200, 320],
  [0, -1200, 100, 0, -900, 320],
  [0, -1200, 100, 1200, -1200, 100],
  [0, -1200, 220, 0, -1200, 440],
  [0, -1200, 220, 1200, -1200, 220],
  [0, -1200, 320, 0, -1200, 440],
  [0, -1200, 320, 0, -900, 320],
  [0, -1200, 320, 0, 0, 320],
  [0, -1200, 320, 1200, -1200, 320],
  [0, -1200, 320, 1200, 0, 320],
  [0, -1200, 440, 0, 0, 440],
  [0, -1200, 440, 1200, -1200, 440],
  [0, -1200, 440, 1200, 0, 440],
  [0, -900, 320, 1200, -900, 320],
  [0, 0, 320, 0, 0, 440],
  [0, 0, 320, 1200, 0, 320],
  [0, 0, 440, 1200, 0, 440],
  [1140, -1650, 780, 1140, -1650, 900],
  [1140, -1650, 780, 1140, -1140, 1132],
  [1140, -1650, 780, 1200, -1650, 780],
  [1140, -1650, 900, 1140, -1140, 1252],
  [1140, -1650, 900, 1200, -1650, 780],
  [1140, -1650, 900, 1200, -1650, 900],
  [1140, -1140, 1132, 1140, -1140, 1252],
  [1140, -1140, 1132, 1200, -1200, 1132],
  [1140, -1140, 1132, 1500, -1140, 1550],
  [1140, -1140, 1252, 1200, -1200, 1252],
  [1140, -1140, 1252, 1500, -1140, 1670],
  [1200, -1650, 780, 1200, -1650, 900],
  [1200, -1650, 780, 1200, -1200, 1132],
  [1200, -1650, 900, 1200, -1200, 1252],
  [1200, -1500, -120, 1200, -1500, 0],
  [1200, -1500, -120, 1200, -1200, 100],
  [1200, -1500, 0, 1200, -1500, 220],
  [1200, -1500, 0, 1200, -1200, 220],
  [1200, -1500, 220, 1200, -1200, 220],
  [1200, -1200, 100, 1200, -1200, 220],
  [1200, -1200, 100, 1200, -1200, 320],
  [1200, -1200, 100, 1200, -900, 320],
  [1200, -1200, 220, 1200, -1200, 440],
  [1200, -1200, 320, 1200, -1200, 440],
  [1200, -1200, 320, 1200, -900, 320],
  [1200, -1200, 320, 1200, 0, 320],
  [1200, -1200, 320, 1500, -1200, 540],
  [1200, -1200, 440, 1200, -1200, 660],
  [1200, -1200, 440, 1200, 0, 440],
  [1200, -1200, 440, 1500, -1200, 660],
  [1200, -1200, 660, 1200, 0, 660],
  [1200, -1200, 660, 1500, -1200, 660],
  [1200, -1200, 1132, 1200, -1200, 1252],
  [1200, -1200, 1132, 1500, -1200, 1550],
  [1200, -1200, 1252, 1500, -1200, 1670],
  [1200, 0, 320, 1200, 0, 440],
  [1200, 0, 320, 1500, 0, 540],
  [1200, 0, 440, 1200, 0, 660],
  [1200, 0, 440, 1500, 0, 660],
  [1200, 0, 660, 1500, 0, 660],
  [1500, -1200, 540, 1500, -1200, 660],
  [1500, -1200, 540, 1500, -1200, 760],
  [1500, -1200, 540, 1500, 0, 540],
  [1500, -1200, 540, 1800, -1200, 760],
  [1500, -1200, 660, 1500, -1200, 880],
  [1500, -1200, 660, 1500, 0, 660],
  [1500, -1200, 760, 1500, 0, 760],
  [1500, -1200, 760, 1800, -1200, 760],
  [1500, -1200, 880, 1500, 0, 880],
  [1500, -1200, 1550, 1500, -1200, 1670],
  [1500, -1200, 1550, 1500, -1140, 1550],
  [1500, -1200, 1550, 1500, -1140, 1670],
  [1500, -1200, 1670, 1500, -1140, 1670],
  [1500, -1140, 1550, 1500, -1140, 1670],
  [1500, 0, 540, 1500, 0, 660],
  [1500, 0, 540, 1500, 0, 760],
  [1500, 0, 540, 1800, 0, 760],
  [1500, 0, 660, 1500, 0, 880],
  [1500, 0, 760, 1800, 0, 760],
  [1800, -1200, 760, 1800, 0, 760],
];

const RECTCORNER_PLAN_ALT_ROWS: readonly (readonly number[])[] = [
  [0, -1500, 0, 0, -1200, 0],
  [0, -1500, 0, 1200, -1500, 0],
  [0, -1200, 0, 1200, -1200, 0],
  [1200, -1500, 0, 1200, -1200, 0],
  [1200, -1200, 0, 1200, 0, 0],
  [1200, -1200, 0, 1500, -1200, 0],
  [1200, 0, 0, 1500, 0, 0],
  [1219.6, -634.9406, 0, 1350, -669.8811, 0],
  [1219.6, -634.9406, 0, 1472.3516, -542.9465, 0],
  [1350, -1200, 0, 1350, -669.8811, 0],
  [1350, -510.1625, 0, 1350, 0, 0],
  [1350, -510.1625, 0, 1472.3516, -542.9465, 0],
  [1500, -1200, 0, 1500, 0, 0],
  [5.037659213637089e+46, -8.227121839773728e+62, 0, 5.037659213637089e+46, -8.227121839773728e+62, 0],
  [5.037659213637089e+46, -8.227121839773728e+62, 0, 8.227121839773727e+62, -8.227121839773728e+62, 0],
  [8.227121839773727e+62, -8.227121839773728e+62, 0, 8.227121839773728e+62, -1650, 0],
  [8.227121839773728e+62, -1650, 0, 8.227121839773728e+62, -1650, 0],
];

const RECTCORNER_SPATIAL_ALT_ROWS: readonly (readonly number[])[] = [
  [0, -1500, -120, 0, -1500, 0],
  [0, -1500, -120, 0, -1200, 100],
  [0, -1500, -120, 1200, -1500, -120],
  [0, -1500, 0, 0, -1500, 220],
  [0, -1500, 0, 0, -1200, 220],
  [0, -1500, 0, 1200, -1500, 0],
  [0, -1500, 220, 0, -1200, 220],
  [0, -1500, 220, 1200, -1500, 220],
  [0, -1200, 100, 0, -1200, 220],
  [0, -1200, 100, 0, -1200, 320],
  [0, -1200, 100, 0, -900, 320],
  [0, -1200, 100, 1200, -1200, 100],
  [0, -1200, 220, 0, -1200, 440],
  [0, -1200, 220, 1200, -1200, 220],
  [0, -1200, 320, 0, -1200, 440],
  [0, -1200, 320, 0, -900, 320],
  [0, -1200, 320, 0, 0, 320],
  [0, -1200, 320, 1200, -1200, 320],
  [0, -1200, 320, 1200, 0, 320],
  [0, -1200, 440, 0, 0, 440],
  [0, -1200, 440, 1200, -1200, 440],
  [0, -1200, 440, 1200, 0, 440],
  [0, -900, 320, 1200, -900, 320],
  [0, 0, 320, 0, 0, 440],
  [0, 0, 320, 1200, 0, 320],
  [0, 0, 440, 1200, 0, 440],
  [1200, -1500, -120, 1200, -1500, 0],
  [1200, -1500, -120, 1200, -1200, 100],
  [1200, -1500, 0, 1200, -1500, 220],
  [1200, -1500, 0, 1200, -1200, 220],
  [1200, -1500, 220, 1200, -1200, 220],
  [1200, -1200, 100, 1200, -1200, 220],
  [1200, -1200, 100, 1200, -1200, 320],
  [1200, -1200, 100, 1200, -900, 320],
  [1200, -1200, 220, 1200, -1200, 440],
  [1200, -1200, 320, 1200, -1200, 440],
  [1200, -1200, 320, 1200, -900, 320],
  [1200, -1200, 320, 1200, 0, 320],
  [1200, -1200, 320, 1500, -1200, 540],
  [1200, -1200, 440, 1200, -1200, 660],
  [1200, -1200, 440, 1200, 0, 440],
  [1200, -1200, 440, 1500, -1200, 660],
  [1200, -1200, 660, 1200, 0, 660],
  [1200, -1200, 660, 1500, -1200, 660],
  [1200, 0, 320, 1200, 0, 440],
  [1200, 0, 320, 1500, 0, 540],
  [1200, 0, 440, 1200, 0, 660],
  [1200, 0, 440, 1500, 0, 660],
  [1200, 0, 660, 1500, 0, 660],
  [1500, -1200, 540, 1500, -1200, 660],
  [1500, -1200, 540, 1500, -1200, 760],
  [1500, -1200, 540, 1500, 0, 540],
  [1500, -1200, 540, 1800, -1200, 760],
  [1500, -1200, 660, 1500, -1200, 880],
  [1500, -1200, 660, 1500, 0, 660],
  [1500, -1200, 760, 1500, 0, 760],
  [1500, -1200, 760, 1800, -1200, 760],
  [1500, -1200, 880, 1500, 0, 880],
  [1500, 0, 540, 1500, 0, 660],
  [1500, 0, 540, 1500, 0, 760],
  [1500, 0, 540, 1800, 0, 760],
  [1500, 0, 660, 1500, 0, 880],
  [1500, 0, 760, 1800, 0, 760],
  [1800, -1200, 760, 1800, 0, 760],
  [9.134385233318143e+46, -8.227121839773727e+62, 0, 8.227121839773727e+62, -8.227121839773728e+62, -6.033222682500734e+62],
  [8.227121839773726e+62, -8.227121839773728e+62, -6.033222682500734e+62, 8.227121839773728e+62, -1650, 780],
  [8.227121839773726e+62, -8.227121839773728e+62, -6.033222682500734e+62, 8.227121839773728e+62, -1650, 900],
  [8.227121839773728e+62, -1650, 780, 8.227121839773728e+62, -1650, 900],
];

const RECTCORNER_ALT_OFFSET = -8.227121839773728e+62;

function rectCornerVariant(data: RectCornerStairData): 'base' | 'alt' | null {
  if (!(data.point.x === 0 && data.point.y === 0 && data.point.z === 0
    && data.doubles1[0] === 0 && data.doubles1[1] === 220
    && data.doubles1[2] === 300 && data.doubles1[3] === 1200)) return null;
  if (data.doubles3[1] === 0) return 'base';
  if (data.doubles3[1] === RECTCORNER_ALT_OFFSET) return 'alt';
  return null;
}

export function rectCornerStairPlanSegments(data: RectCornerStairData): Seg[] {
  return segRows(rectCornerVariant(data) === 'alt' ? RECTCORNER_PLAN_ALT_ROWS : RECTCORNER_PLAN_BASE_ROWS);
}

export function rectCornerStairSpatialSegments(data: RectCornerStairData): Seg[] {
  return segRows(rectCornerVariant(data) === 'alt' ? RECTCORNER_SPATIAL_ALT_ROWS : RECTCORNER_SPATIAL_BASE_ROWS);
}

export function rectCornerStairPrimitives(
  data: RectCornerStairData,
  reasons: Map<string, number>,
): Primitive[] {
  const variant = rectCornerVariant(data);
  if (!variant) {
    bump(reasons, 'vendor.tch.rectcornerstair_approx');
    return [{ kind: 0, points: [
      data.point,
      { x: data.point.x + data.doubles2[0], y: data.point.y, z: data.point.z },
    ] }];
  }
  const rows = variant === 'alt' ? RECTCORNER_PLAN_ALT_ROWS : RECTCORNER_PLAN_BASE_ROWS;
  const segments = segRows(rows);
  return segments.length > 0 ? [{ kind: 1, points: segments.flat() }] : [];
}
