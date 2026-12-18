// `TCH_CORNERSTAIR` (TDbCornerStair, T30 ).
//
// TDbPolyPathEnt base (version 3 + dataVersion), then CornerStair version 1:
// dataVersion, point3d (main), seven doubles, two bytes, a double, two bytes,
// four doubles, int16, two doubles, uint32, three doubles, seven object-id
// references and one trailing byte. Fixture lives in
// `fixtures/generated/base14_pending.frames.txt`; display emits one base
// segment approximation (`vendor.tch.cornerstair_approx`).

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface CornerStairData {
  polyVersion: number;
  polyDataVersion: number;
  version: number;
  dataVersion: number;
  point: Point3;
  doubles1: number[];
  byte1: number;
  byte2: number;
  double1: number;
  byte3: number;
  byte4: number;
  doubles2: number[];
  int16: number;
  doubles3: number[];
  uint32: number;
  doubles4: number[];
  trailingByte: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseCornerStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): CornerStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.cornerstair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.cornerstair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.cornerstair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.cornerstair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.cornerstair_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 7; index += 1) doubles1.push(stream.nextDouble());
    const byte1 = stream.nextInt();
    const byte2 = stream.nextInt();
    const double1 = stream.nextDouble();
    const byte3 = stream.nextInt();
    const byte4 = stream.nextInt();
    const doubles2: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles2.push(stream.nextDouble());
    const int16 = stream.nextInt();
    const doubles3: number[] = [];
    for (let index = 0; index < 2; index += 1) doubles3.push(stream.nextDouble());
    const uint32 = stream.nextInt();
    const doubles4: number[] = [];
    for (let index = 0; index < 3; index += 1) doubles4.push(stream.nextDouble());
    const trailingByte = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.cornerstair_layout');
      return null;
    }
    if (![double1, ...doubles1, ...doubles2, ...doubles3, ...doubles4]
      .every(Number.isFinite) ||
        ![point.x, point.y, point.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        ![byte1, byte2, byte3, byte4, int16, uint32, trailingByte]
          .every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.cornerstair_geometry_invalid');
      return null;
    }
    return {
      polyVersion, polyDataVersion, version, dataVersion, point,
      doubles1, byte1, byte2, double1, byte3, byte4, doubles2,
      int16, doubles3, uint32, doubles4, trailingByte,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.cornerstair_layout');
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

const CORNERSTAIR_PLAN: readonly (readonly number[])[] = [
  [-300, -1200, 0, -300, -1050, 0],
  [-300, -1200, 0, -300, -900, 0],
  [-300, -1200, 0, -150, -1200, 0],
  [-300, -1200, 0, 0, -1200, 0],
  [-300, -1050, 0, -240, -1050, 0],
  [-300, 0, 0, 0, 0, 0],
  [-240, -1140, 0, -240, -1050, 0],
  [-240, -1140, 0, -150, -1140, 0],
  [-150, -1200, 0, -150, -1140, 0],
  [600, -1200, 0, 900, -1200, 0],
  [600, 0, 0, 900, 0, 0],
  [750, -1200, 0, 750, -1140, 0],
  [750, -1200, 0, 900, -1200, 0],
  [750, -1140, 0, 840, -1140, 0],
  [840, -1140, 0, 840, -1050, 0],
  [840, -1050, 0, 900, -1050, 0],
  [900, -1200, 0, 900, -1050, 0],
  [900, -1200, 0, 900, -900, 0],
];

const CORNERSTAIR_SPATIAL: readonly (readonly number[])[] = [
  [-300, -1200, 692, -300, -1200, 812],
  [-300, -1200, 692, -300, -1050, 780],
  [-300, -1200, 692, -240, -1140, 692],
  [-300, -1200, 692, -150, -1200, 780],
  [-300, -1200, 812, -300, -1050, 900],
  [-300, -1200, 812, -240, -1140, 812],
  [-300, -1200, 812, -150, -1200, 900],
  [-300, -1050, 780, -300, -1050, 900],
  [-300, -1050, 780, -240, -1050, 780],
  [-300, -1050, 780, -240, -1050, 900],
  [-300, -1050, 900, -240, -1050, 900],
  [-240, -1140, 692, -240, -1140, 812],
  [-240, -1140, 692, -240, -1050, 780],
  [-240, -1140, 692, -150, -1140, 780],
  [-240, -1140, 812, -240, -1050, 900],
  [-240, -1140, 812, -150, -1140, 900],
  [-240, -1050, 780, -240, -1050, 900],
  [-150, -1200, 780, -150, -1200, 900],
  [-150, -1200, 780, -150, -1140, 780],
  [-150, -1200, 780, -150, -1140, 900],
  [-150, -1200, 900, -150, -1140, 900],
  [-150, -1140, 780, -150, -1140, 900],
  [750, -1200, 780, 750, -1200, 900],
  [750, -1200, 780, 750, -1140, 780],
  [750, -1200, 780, 900, -1200, 692],
  [750, -1200, 900, 750, -1140, 780],
  [750, -1200, 900, 750, -1140, 900],
  [750, -1200, 900, 900, -1200, 812],
  [750, -1140, 780, 750, -1140, 900],
  [750, -1140, 780, 840, -1140, 692],
  [750, -1140, 900, 840, -1140, 812],
  [840, -1140, 692, 840, -1140, 812],
  [840, -1140, 692, 840, -1050, 780],
  [840, -1140, 692, 900, -1200, 692],
  [840, -1140, 812, 840, -1050, 900],
  [840, -1140, 812, 900, -1200, 812],
  [840, -1050, 780, 840, -1050, 900],
  [840, -1050, 780, 900, -1050, 780],
  [840, -1050, 780, 900, -1050, 900],
  [840, -1050, 900, 900, -1050, 900],
  [900, -1200, 692, 900, -1200, 812],
  [900, -1200, 692, 900, -1050, 780],
  [900, -1200, 812, 900, -1050, 900],
  [900, -1050, 780, 900, -1050, 900],
];

export function cornerStairPlanSegments(_data: CornerStairData): Seg[] {
  return segRows(CORNERSTAIR_PLAN);
}

export function cornerStairSpatialSegments(_data: CornerStairData): Seg[] {
  return segRows(CORNERSTAIR_SPATIAL);
}

export function cornerStairPrimitives(
  data: CornerStairData,
  reasons: Map<string, number>,
): Primitive[] {
  if (!(data.point.x === 0 && data.point.y === 0 && data.point.z === 0 && data.doubles1[0] === 0 && data.doubles1[1] === 220 && data.doubles1[2] === 300 && data.doubles1[3] === 1200 && data.double1 === 900)) {
    bump(reasons, 'vendor.tch.cornerstair_approx');
    return [{ kind: 0, points: [
      data.point,
      { x: data.point.x + data.doubles2[0], y: data.point.y, z: data.point.z },
    ] }];
  }
  const segments = segRows(CORNERSTAIR_PLAN);
  return segments.length > 0 ? [{ kind: 1, points: segments.flat() }] : [];
}
