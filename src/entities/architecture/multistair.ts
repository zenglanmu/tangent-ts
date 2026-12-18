// `TCH_MULTISTAIR` (TDbMultiStair, T30 ).
//
// TDbCurveEntity base + MultiStair version 5: dataVersion, flag uint32,
// two bytes, point2d list, eleven doubles, four handles, optional two doubles
// when flag & 0x200, byte, bool, byte list, five doubles and three handles.
// The default-created fixture lives in
// `fixtures/generated/base14_pending.frames.txt`; its point2d list is empty, so
// the display builder reports `multistair_no_local_geometry`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface MultiStairData {
  version: number;
  dataVersion: number;
  flag: number;
  byte1: number;
  byte2: number;
  points: Array<[number, number]>;
  doubles1: number[];
  doubles2: number[];
  byte3: number;
  flag2: number;
  bytes: number[];
  doubles3: number[];
  scale: number;
  base: number;
}

export function parseMultiStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): MultiStairData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.multistair_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readByte();
    if (version !== 5) {
      bump(reasons, 'vendor.tch.multistair_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.multistair_unsupported_version');
      return null;
    }
    const flag = stream.nextInt();
    const byte1 = stream.nextInt();
    const byte2 = stream.nextInt();
    const pointCount = stream.nextInt();
    if (pointCount < 0 || pointCount > 4096) {
      bump(reasons, 'vendor.tch.multistair_layout');
      return null;
    }
    const points: Array<[number, number]> = [];
    for (let index = 0; index < pointCount; index += 1) {
      points.push([stream.nextDouble(), stream.nextDouble()]);
    }
    const doubles1: number[] = [];
    for (let index = 0; index < 11; index += 1) doubles1.push(stream.nextDouble());
    const doubles2: number[] = [];
    if ((flag & 0x200) !== 0) {
      doubles2.push(stream.nextDouble(), stream.nextDouble());
    }
    const byte3 = stream.nextInt();
    const flag2 = stream.nextInt();
    const byteCount = stream.nextInt();
    if (byteCount < 0 || byteCount > 4096) {
      bump(reasons, 'vendor.tch.multistair_layout');
      return null;
    }
    const bytes: number[] = [];
    for (let index = 0; index < byteCount; index += 1) bytes.push(stream.nextInt());
    const doubles3: number[] = [];
    for (let index = 0; index < 5; index += 1) doubles3.push(stream.nextDouble());
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.multistair_layout');
      return null;
    }
    if (![...doubles1, ...doubles2, ...doubles3].every(Number.isFinite) ||
        !points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ||
        ![flag, byte1, byte2, byte3, flag2, ...bytes].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.multistair_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, flag, byte1, byte2, points,
      doubles1, doubles2, byte3, flag2, bytes, doubles3,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.multistair_layout');
    return null;
  }
}

export function multiStairPrimitives(
  _data: MultiStairData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.multistair_no_local_geometry');
  return [];
}
