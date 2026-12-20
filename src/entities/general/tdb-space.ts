// Shared T30 space base for classes that embed the space entity payload.
// Version 9 layout: dataVersion, ushort, point3d, two plain strings, ten
// doubles, Poly2D outline, byte, three doubles, a handle-list count, five
// doubles, two plain strings, uint32, int8, plain string, ushort, two doubles,
// byte, plain string, two int32 list counts, a Poly2D list, two doubles and
// the version-9 byte/string/double tail. Non-empty handle lists are refused
// explicitly until their layout is implemented.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { Base14Reader } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';

export interface TdSpaceData {
  version: number;
  dataVersion: number;
  ushort1: number;
  point: Point3;
  strings1: string[];
  doubles1: number[];
  outline: Poly2D;
  byte1: number;
  doubles2: number[];
  doubles3: number[];
  strings2: string[];
  uint32: number;
  int8: number;
  string3: string;
  ushort2: number;
  doubles4: number[];
  byte2: number;
  string4: string;
  polygons: Poly2D[];
  double1: number;
  double2: number;
  tailByte: number;
  tailString: string;
  tailDouble: number;
  scale: number;
  base: number;
}

export function readTdSpaceBase14(
  stream: Base14Reader,
  reasons: Map<string, number>,
): TdSpaceData | null {
  const main = stream.main;
  const version = main.readByte();
  if (version !== 9) {
    bump(reasons, 'vendor.tch.tdbspace_unsupported_version');
    return null;
  }
  const dataVersion = main.readByte();
  if (dataVersion < 17) {
    bump(reasons, 'vendor.tch.tdbspace_unsupported_version');
    return null;
  }
  const ushort1 = stream.nextInt();
  const point = readBase14Point3d(main, dataVersion);
  const strings1 = [stream.nextPlain(), stream.nextPlain()];
  const doubles1: number[] = [];
  for (let index = 0; index < 10; index += 1) doubles1.push(stream.nextDouble());
  const outline = readPoly2D(main, reasons, 'vendor.tch.tdbspace', { allowEmpty: true });
  if (!outline) return null;
  const byte1 = stream.nextInt();
  const doubles2: number[] = [];
  for (let index = 0; index < 3; index += 1) doubles2.push(stream.nextDouble());
  const handleCount = stream.nextInt();
  if (handleCount < 0 || handleCount > 4096) {
    bump(reasons, 'vendor.tch.tdbspace_layout');
    return null;
  }
  if (handleCount > 0) {
    bump(reasons, 'vendor.tch.tdbspace_handles_pending');
    return null;
  }
  const doubles3: number[] = [];
  for (let index = 0; index < 5; index += 1) doubles3.push(stream.nextDouble());
  const strings2 = [stream.nextPlain(), stream.nextPlain()];
  const uint32 = stream.nextInt();
  const int8 = stream.nextInt();
  const string3 = stream.nextPlain();
  const ushort2 = stream.nextInt();
  const doubles4 = [stream.nextDouble(), stream.nextDouble()];
  const byte2 = stream.nextInt();
  const string4 = stream.nextPlain();
  const count1 = stream.nextInt();
  const count2 = stream.nextInt();
  if (count1 < 0 || count1 > 4096 || count2 < 0 || count2 > 4096) {
    bump(reasons, 'vendor.tch.tdbspace_layout');
    return null;
  }
  if (count1 > 0 || count2 > 0) {
    bump(reasons, 'vendor.tch.tdbspace_lists_pending');
    return null;
  }
  const polyCount = stream.nextInt();
  if (polyCount < 0 || polyCount > 4096) {
    bump(reasons, 'vendor.tch.tdbspace_layout');
    return null;
  }
  const polygons: Poly2D[] = [];
  for (let index = 0; index < polyCount; index += 1) {
    const polygon = readPoly2D(main, reasons, 'vendor.tch.tdbspace', { allowEmpty: true });
    if (!polygon) return null;
    polygons.push(polygon);
  }
  const double1 = stream.nextDouble();
  const double2 = stream.nextDouble();
  const tailByte = stream.nextInt();
  const tailString = stream.nextPlain();
  const tailDouble = stream.nextDouble();
  if (![ushort1, byte1, uint32, int8, ushort2, byte2, tailByte].every(Number.isInteger)) {
    bump(reasons, 'vendor.tch.tdbspace_layout');
    return null;
  }
  if (![...doubles1, ...doubles2, ...doubles3, ...doubles4, double1, double2, tailDouble]
    .every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.tdbspace_geometry_invalid');
    return null;
  }
  return {
    version, dataVersion, ushort1, point, strings1, doubles1, outline,
    byte1, doubles2, doubles3, strings2, uint32, int8, string3, ushort2,
    doubles4, byte2, string4, polygons, double1, double2, tailByte,
    tailString, tailDouble, scale: stream.scale, base: 14,
  };
}

export function parseTdSpaceRecord(
  record: VendorRecord,
  reasons: Map<string, number>,
): { data: TdSpaceData; stream: Base14Reader } | null {
  try {
    const stream = openBase14(record);
    const data = readTdSpaceBase14(stream, reasons);
    return data ? { data, stream } : null;
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.tdbspace_layout');
    return null;
  }
}
