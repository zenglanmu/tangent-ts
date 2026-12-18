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

export function rectCornerStairPrimitives(
  data: RectCornerStairData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.rectcornerstair_approx');
  return [{
    kind: 0,
    points: [
      data.point,
      { x: data.point.x + data.doubles1[1], y: data.point.y, z: data.point.z },
    ],
  }];
}
