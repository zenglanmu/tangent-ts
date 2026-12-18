// `TCH_AUTOSTAIR` (TDbAutoStair, T30 ).
//
// TDbPolyPathEnt base (version 3 + dataVersion), then TDbAutoStair version 1:
// dataVersion, point3d (main), seven encrypted doubles, one byte, nine
// encrypted doubles, tail byte/int64/double/byte. The default-created fixture
// lives in `fixtures/generated/base14_pending.frames.txt`.
// The native 2D draw constructs the stair treads from the poly-path reference;
// this decoder exposes the persisted fields and emits a base marker segment
// with `vendor.tch.autostair_approx`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface AutoStairData {
  polyVersion: number;
  polyDataVersion: number;
  version: number;
  dataVersion: number;
  point: Point3;
  doubles1: number[];
  byte1: number;
  doubles2: number[];
  tailByte: number;
  tailLong: number;
  tailDouble: number;
  tailByte2: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseAutoStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): AutoStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.autostair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const polyVersion = main.readByte();
    if (polyVersion !== 3) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const polyDataVersion = main.readByte();
    if (polyDataVersion < 17) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const version = main.readByte();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.autostair_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const doubles1: number[] = [];
    for (let index = 0; index < 7; index += 1) doubles1.push(stream.nextDouble());
    const byte1 = stream.nextInt();
    const doubles2: number[] = [];
    for (let index = 0; index < 9; index += 1) doubles2.push(stream.nextDouble());
    const tailByte = stream.nextInt();
    const tailLong = stream.nextInt();
    const tailDouble = stream.nextDouble();
    const tailByte2 = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.autostair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, tailDouble].every(Number.isFinite) ||
        ![point.x, point.y, point.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        ![byte1, tailByte, tailLong, tailByte2].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.autostair_geometry_invalid');
      return null;
    }
    return {
      polyVersion, polyDataVersion, version, dataVersion, point,
      doubles1, byte1, doubles2, tailByte, tailLong, tailDouble, tailByte2,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.autostair_layout');
    return null;
  }
}

export function autoStairPrimitives(
  data: AutoStairData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.autostair_approx');
  return [{
    kind: 0,
    points: [
      data.point,
      { x: data.point.x + data.doubles2[0], y: data.point.y, z: data.point.z },
    ],
  }];
}
