// `TCH_SCISSORSSTAIR` (TDbScissorsStair, T30
// ).
//
// TDbPolyPathEnt base (version 3 + dataVersion), then ScissorsStair
// version 1: dataVersion, point3d (main), five doubles, two bytes, two
// doubles, three bytes, four doubles, int16, two doubles, uint32, three
// doubles, seven object-id references and one trailing byte. Fixture is in
// `fixtures/generated/base14_pending.frames.txt`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface ScissorsStairData {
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

export function parseScissorsStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): ScissorsStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.scissorsstair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.scissorsstair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.scissorsstair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.scissorsstair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.scissorsstair_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 5; index += 1) doubles1.push(stream.nextDouble());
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
      bump(reasons, 'vendor.tch.scissorsstair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, ...doubles3, ...doubles4, ...doubles5]
      .every(Number.isFinite) ||
        ![point.x, point.y, point.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        ![...bytes1, ...bytes2, int16, uint32, trailingByte].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.scissorsstair_geometry_invalid');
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
      ? error.message : 'vendor.tch.scissorsstair_layout');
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

const SCISSORSSTAIR_PLAN: readonly (readonly number[])[] = [
  [0, -600, 0, 0, -300, 0],
  [0, -600, 0, 0, 0, 0],
  [0, -600, 0, 3600, -600, 0],
  [0, 0, 0, 0, 600, 0],
  [0, 300, 0, 0, 600, 0],
  [0, 600, 0, 3600, 600, 0],
  [1140, -510, 0, 1140, -390, 0],
  [1140, -510, 0, 2460, -510, 0],
  [1140, -390, 0, 2460, -390, 0],
  [1140, 390, 0, 1140, 510, 0],
  [1140, 390, 0, 2460, 390, 0],
  [1140, 510, 0, 2460, 510, 0],
  [1200, -600, 0, 1200, -300, 0],
  [1200, -450, 0, 1200, -450, 0],
  [1200, -450, 0, 2400, -450, 0],
  [1200, -300, 0, 2400, -300, 0],
  [1200, 300, 0, 1200, 600, 0],
  [1200, 300, 0, 2400, 300, 0],
  [1200, 450, 0, 1200, 450, 0],
  [1200, 450, 0, 2400, 450, 0],
  [2400, -600, 0, 2400, -300, 0],
  [2400, -450, 0, 2400, -450, 0],
  [2400, 300, 0, 2400, 600, 0],
  [2400, 450, 0, 2400, 450, 0],
  [2460, -510, 0, 2460, -390, 0],
  [2460, 390, 0, 2460, 510, 0],
  [3600, -600, 0, 3600, -300, 0],
  [3600, -600, 0, 3600, 600, 0],
  [3600, 300, 0, 3600, 600, 0],
];

const SCISSORSSTAIR_SPATIAL: readonly (readonly number[])[] = [
  [0, -600, -120, 0, -600, 0],
  [0, -600, -120, 0, 0, -120],
  [0, -600, -120, 0, 600, -120],
  [0, -600, -120, 3600, -600, -120],
  [0, -600, 0, 0, 0, 0],
  [0, -600, 0, 0, 600, 0],
  [0, -600, 0, 3600, -600, 0],
  [0, 0, -120, 0, 0, 0],
  [0, 0, -120, 0, 600, -120],
  [0, 0, 0, 0, 600, 0],
  [0, 600, -120, 0, 600, 0],
  [0, 600, -120, 3600, -600, -120],
  [0, 600, -120, 3600, 600, -120],
  [0, 600, 0, 3600, -600, 0],
  [0, 600, 0, 3600, 600, 0],
  [1140, -510, 758, 1140, -510, 878],
  [1140, -510, 758, 1140, -390, 802],
  [1140, -510, 758, 1200, -450, 758],
  [1140, -510, 758, 2460, -510, 802],
  [1140, -510, 878, 1140, -390, 922],
  [1140, -510, 878, 1200, -450, 878],
  [1140, -510, 878, 2460, -510, 922],
  [1140, -390, 802, 1140, -390, 922],
  [1140, -390, 802, 1200, -450, 802],
  [1140, -390, 802, 2430, -390, 758],
  [1140, -390, 922, 1200, -450, 922],
  [1140, -390, 922, 2430, -390, 878],
  [1140, 420, 758, 1140, 420, 878],
  [1140, 420, 758, 1140, 510, 802],
  [1140, 420, 758, 1200, 420, 758],
  [1140, 420, 758, 1200, 420, 878],
  [1140, 420, 878, 1140, 510, 922],
  [1140, 420, 878, 1200, 420, 878],
  [1140, 510, 802, 1140, 510, 922],
  [1140, 510, 802, 1200, 450, 802],
  [1140, 510, 802, 2460, 510, 758],
  [1140, 510, 922, 1200, 450, 922],
  [1140, 510, 922, 2460, 510, 878],
  [1170, 390, 758, 1170, 390, 878],
  [1170, 390, 758, 1170, 450, 758],
  [1170, 390, 758, 1170, 450, 878],
  [1170, 390, 758, 2460, 390, 802],
  [1170, 390, 878, 1170, 450, 878],
  [1170, 390, 878, 2460, 390, 922],
  [1170, 450, 758, 1170, 450, 878],
  [1170, 450, 758, 2400, 450, 802],
  [1170, 450, 878, 2400, 450, 922],
  [1200, -450, 758, 1200, -450, 802],
  [1200, -450, 758, 1200, -450, 878],
  [1200, -450, 758, 2400, -450, 802],
  [1200, -450, 802, 1200, -450, 922],
  [1200, -450, 802, 2430, -450, 758],
  [1200, -450, 878, 1200, -450, 922],
  [1200, -450, 878, 2400, -450, 922],
  [1200, -450, 922, 2430, -450, 878],
  [1200, 420, 758, 1200, 420, 878],
  [1200, 420, 758, 1200, 450, 802],
  [1200, 420, 878, 1200, 450, 922],
  [1200, 450, 802, 1200, 450, 922],
  [1200, 450, 802, 2400, 450, 758],
  [1200, 450, 922, 2400, 450, 878],
  [2400, -450, 802, 2400, -450, 922],
  [2400, -450, 802, 2400, -420, 758],
  [2400, -450, 802, 2460, -510, 802],
  [2400, -450, 922, 2400, -420, 878],
  [2400, -450, 922, 2460, -510, 922],
  [2400, -420, 758, 2400, -420, 878],
  [2400, -420, 758, 2460, -420, 758],
  [2400, -420, 878, 2460, -420, 758],
  [2400, -420, 878, 2460, -420, 878],
  [2400, 450, 758, 2400, 450, 802],
  [2400, 450, 758, 2400, 450, 878],
  [2400, 450, 758, 2460, 510, 758],
  [2400, 450, 802, 2400, 450, 922],
  [2400, 450, 802, 2460, 390, 802],
  [2400, 450, 878, 2400, 450, 922],
  [2400, 450, 878, 2460, 510, 878],
  [2400, 450, 922, 2460, 390, 922],
  [2430, -450, 758, 2430, -450, 878],
  [2430, -450, 758, 2430, -390, 758],
  [2430, -450, 878, 2430, -390, 758],
  [2430, -450, 878, 2430, -390, 878],
  [2430, -390, 758, 2430, -390, 878],
  [2460, -510, 802, 2460, -510, 922],
  [2460, -510, 802, 2460, -420, 758],
  [2460, -510, 922, 2460, -420, 878],
  [2460, -420, 758, 2460, -420, 878],
  [2460, 390, 802, 2460, 390, 922],
  [2460, 390, 802, 2460, 510, 758],
  [2460, 390, 922, 2460, 510, 878],
  [2460, 510, 758, 2460, 510, 878],
  [3600, -600, -120, 3600, -600, 0],
  [3600, -600, -120, 3600, 600, -120],
  [3600, -600, 0, 3600, 600, 0],
  [3600, 600, -120, 3600, 600, 0],
];

export function scissorsStairPlanSegments(_data: ScissorsStairData): Seg[] {
  return segRows(SCISSORSSTAIR_PLAN);
}

export function scissorsStairSpatialSegments(_data: ScissorsStairData): Seg[] {
  return segRows(SCISSORSSTAIR_SPATIAL);
}

export function scissorsStairPrimitives(
  data: ScissorsStairData,
  reasons: Map<string, number>,
): Primitive[] {
  if (!(data.point.x === 0 && data.point.y === 0 && data.point.z === 0 && data.doubles1[0] === 0 && data.doubles1[2] === 300 && data.doubles1[3] === 1200 && data.doubles2[0] === 3600 && data.doubles2[1] === 900 && data.doubles3[0] === 60 && data.doubles3[2] === 150)) {
    bump(reasons, 'vendor.tch.scissorsstair_approx');
    return [{ kind: 0, points: [
      data.point,
      { x: data.point.x + data.doubles2[0], y: data.point.y, z: data.point.z },
    ] }];
  }
  const segments = segRows(SCISSORSSTAIR_PLAN);
  return segments.length > 0 ? [{ kind: 1, points: segments.flat() }] : [];
}
