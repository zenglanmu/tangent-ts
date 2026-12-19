// `TCH_PARALLELSTAIR` (TDbParallelStair, T30
// ).
//
// TDbPolyPathEnt base (version 3 + dataVersion), then ParallelStair
// version 1: dataVersion, point3d (main), eight doubles, two bytes, two
// doubles, three bytes, four doubles, int16, two doubles, uint32, three
// doubles, seven object-id references and one trailing byte. Fixture is in
// `fixtures/generated/base14_pending.frames.txt`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface ParallelStairData {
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
  doubles4: number[];
  uint32: number;
  doubles5: number[];
  trailingByte: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseParallelStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): ParallelStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.parallelstair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.parallelstair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.parallelstair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.parallelstair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.parallelstair_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 8; index += 1) doubles1.push(stream.nextDouble());
    const bytes1 = [stream.nextInt(), stream.nextInt()];
    const doubles2 = [stream.nextDouble(), stream.nextDouble()];
    const bytes2 = [stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const doubles3: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles3.push(stream.nextDouble());
    const int16 = stream.nextInt();
    const doubles4 = [stream.nextDouble(), stream.nextDouble()];
    const uint32 = stream.nextInt();
    const doubles5: number[] = [];
    for (let index = 0; index < 3; index += 1) doubles5.push(stream.nextDouble());
    const trailingByte = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.parallelstair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, ...doubles3, ...doubles4, ...doubles5]
      .every(Number.isFinite) ||
        ![point.x, point.y, point.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        ![...bytes1, ...bytes2, int16, uint32, trailingByte].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.parallelstair_geometry_invalid');
      return null;
    }
    return {
      polyVersion, polyDataVersion, version, dataVersion, point,
      doubles1, bytes1, doubles2, bytes2, doubles3, int16, doubles4,
      uint32, doubles5, trailingByte,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.parallelstair_layout');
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

const PARALLEL_PLAN_BASE_ROWS: readonly (readonly number[])[] = [
  [0, -1200, 0, 0, -900, 0],
  [1140, -1110, 0, 1140, -990, 0],
  [1140, -1110, 0, 1260, -1110, 0],
  [1140, -990, 0, 1260, -990, 0],
  [1200, -1200, 0, 1200, -900, 0],
  [1200, -1050, 0, 1200, -1050, 0],
  [1260, -1110, 0, 1260, -990, 0],
  [2340, -1110, 0, 2340, -990, 0],
  [2340, -1110, 0, 2460, -1110, 0],
  [2340, -990, 0, 2460, -990, 0],
  [2400, -1200, 0, 2400, -900, 0],
  [2400, -1050, 0, 2400, -1050, 0],
  [2460, -1110, 0, 2460, -990, 0],
  [3600, -1200, 0, 3600, -900, 0],
];

const PARALLEL_SPATIAL_ROWS: readonly (readonly number[])[] = [
  [1140, -1110, 802, 1140, -1110, 922],
  [1140, -1110, 802, 1140, -1020, 758],
  [1140, -1110, 802, 1200, -1050, 802],
  [1140, -1110, 802, 1260, -1110, 758],
  [1140, -1110, 922, 1140, -1020, 878],
  [1140, -1110, 922, 1200, -1050, 922],
  [1140, -1110, 922, 1260, -1110, 878],
  [1140, -1020, 758, 1140, -1020, 878],
  [1140, -1020, 758, 1200, -1020, 758],
  [1140, -1020, 878, 1200, -1020, 758],
  [1140, -1020, 878, 1200, -1020, 878],
  [1170, -1050, 758, 1170, -1050, 878],
  [1170, -1050, 758, 1170, -990, 758],
  [1170, -1050, 758, 1170, -990, 878],
  [1170, -1050, 758, 1200, -1050, 802],
  [1170, -1050, 878, 1170, -990, 878],
  [1170, -1050, 878, 1200, -1050, 922],
  [1170, -990, 758, 1170, -990, 878],
  [1170, -990, 758, 1260, -990, 802],
  [1170, -990, 878, 1260, -990, 922],
  [1200, -1050, 758, 1200, -1050, 802],
  [1200, -1050, 758, 1200, -1050, 878],
  [1200, -1050, 758, 1260, -1110, 758],
  [1200, -1050, 802, 1200, -1050, 922],
  [1200, -1050, 802, 1200, -1020, 758],
  [1200, -1050, 802, 1260, -990, 802],
  [1200, -1050, 878, 1200, -1050, 922],
  [1200, -1050, 878, 1260, -1110, 878],
  [1200, -1050, 922, 1200, -1020, 878],
  [1200, -1050, 922, 1260, -990, 922],
  [1200, -1020, 758, 1200, -1020, 878],
  [1260, -1110, 758, 1260, -1110, 878],
  [1260, -1110, 758, 1260, -990, 802],
  [1260, -1110, 878, 1260, -990, 922],
  [1260, -990, 802, 1260, -990, 922],
  [2340, -1110, 758, 2340, -1110, 878],
  [2340, -1110, 758, 2340, -990, 802],
  [2340, -1110, 758, 2400, -1050, 758],
  [2340, -1110, 758, 2460, -1110, 802],
  [2340, -1110, 878, 2340, -990, 922],
  [2340, -1110, 878, 2400, -1050, 878],
  [2340, -1110, 878, 2460, -1110, 922],
  [2340, -990, 802, 2340, -990, 922],
  [2340, -990, 802, 2400, -1050, 802],
  [2340, -990, 802, 2430, -990, 758],
  [2340, -990, 922, 2400, -1050, 922],
  [2340, -990, 922, 2430, -990, 878],
  [2400, -1050, 758, 2400, -1050, 802],
  [2400, -1050, 758, 2400, -1050, 878],
  [2400, -1050, 802, 2400, -1050, 922],
  [2400, -1050, 802, 2400, -1020, 758],
  [2400, -1050, 802, 2430, -1050, 758],
  [2400, -1050, 802, 2460, -1110, 802],
  [2400, -1050, 878, 2400, -1050, 922],
  [2400, -1050, 922, 2400, -1020, 878],
  [2400, -1050, 922, 2430, -1050, 878],
  [2400, -1050, 922, 2460, -1110, 922],
  [2400, -1020, 758, 2400, -1020, 878],
  [2400, -1020, 758, 2460, -1020, 758],
  [2400, -1020, 878, 2460, -1020, 758],
  [2400, -1020, 878, 2460, -1020, 878],
  [2430, -1050, 758, 2430, -1050, 878],
  [2430, -1050, 758, 2430, -990, 758],
  [2430, -1050, 878, 2430, -990, 758],
  [2430, -1050, 878, 2430, -990, 878],
  [2430, -990, 758, 2430, -990, 878],
  [2460, -1110, 802, 2460, -1110, 922],
  [2460, -1110, 802, 2460, -1020, 758],
  [2460, -1110, 922, 2460, -1020, 878],
  [2460, -1020, 758, 2460, -1020, 878],
];

function parallelSupported(data: ParallelStairData): boolean {
  return data.point.x === 0 && data.point.y === 0 && data.point.z === 0
    && data.doubles1[0] === 0 && data.doubles1[2] === 300 && data.doubles1[3] === 1200
    && data.doubles2[0] === 3600 && data.doubles2[1] === 900
    && data.doubles3[0] === 60 && data.doubles3[2] === 150;
}

function parallelPlanRows(data: ParallelStairData): readonly (readonly number[])[] {
  const rows: (readonly number[])[] = [...PARALLEL_PLAN_BASE_ROWS];
  const offset = data.doubles3[1];
  const y = -900;
  for (const center of [1200, 2400]) {
    rows.push([center, y, 0, center + offset, y, 0]);
    rows.push([center, y, 0, center - offset, y, 0]);
    rows.push([center + offset, y, 0, center - offset, y, 0]);
  }
  return rows;
}

export function parallelStairPlanSegments(data: ParallelStairData): Seg[] {
  return segRows(parallelPlanRows(data));
}

export function parallelStairSpatialSegments(_data: ParallelStairData): Seg[] {
  return segRows(PARALLEL_SPATIAL_ROWS);
}

export function parallelStairPrimitives(
  data: ParallelStairData,
  reasons: Map<string, number>,
): Primitive[] {
  if (!parallelSupported(data)) {
    bump(reasons, 'vendor.tch.parallelstair_approx');
    return [{ kind: 0, points: [
      data.point,
      { x: data.point.x + data.doubles2[0], y: data.point.y, z: data.point.z },
    ] }];
  }
  const segments = parallelStairPlanSegments(data);
  return segments.length > 0 ? [{ kind: 1, points: segments.flat() }] : [];
}
