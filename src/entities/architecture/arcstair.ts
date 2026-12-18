// `TCH_ARCSTAIR`: arc stair (TDbStair base + arc parameters + two outlines).
//
// `TDbStair` plain versions 1…3:
//   type(BS) → run width(BD) → byte → (v>1) two doubles
//   → (v>2) int32 + three doubles.
// `TDbArcStair` then adds:
//   version(byte, <3) → centre(3×BD) → four doubles
//   → two \`ReadPoly2D\` outlines (inner/outer flight edges).
//
// The two outlines are the visible flight; the stair/arc scalars persist.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StairBase {
  version: number;
  type: number;
  width: number;
  byteA: number;
  values: number[];
  tail: number[];
}

export interface ArcStairData {
  stair: StairBase;
  version: number;
  center: Point3;
  values: [number, number, number, number];
  outlines: [Poly2D, Poly2D];
  scale: number;
}

export function readStairBase(main: import('../../core/bit-reader.ts').BitReader, reasons: Map<string, number>): StairBase | null {
  const version = main.readByte();
  if (version >= 4) {
    bump(reasons, 'vendor.tch.stair_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.stair_unsupported_version');
    return null;
  }
  const type = main.readBitShort();
  const width = main.readBitDouble();
  const byteA = main.readByte();
  const values: number[] = [];
  if (version > 1) {
    values.push(main.readBitDouble(), main.readBitDouble());
  }
  const tail: number[] = [];
  if (version > 2) {
    tail.push(main.readBitLong());
    for (let index = 0; index < 3; index += 1) tail.push(main.readBitDouble());
  }
  if (!Number.isFinite(width) || values.some(value => !Number.isFinite(value)) ||
      tail.some(value => !Number.isFinite(value))) {
    bump(reasons, 'vendor.tch.stair_geometry_invalid');
    return null;
  }
  return { version, type, width, byteA, values, tail };
}

export function parseArcStair(
  record: VendorRecord,
  reasons: Map<string, number>,
): ArcStairData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.arcstair_header_mismatch');
    return null;
  }
  const stair = readStairBase(main, reasons);
  if (!stair) return null;
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.arcstair_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.arcstair_unsupported_version');
    return null;
  }
  const center = main.read3BitDouble();
  const values: number[] = [];
  for (let index = 0; index < 4; index += 1) values.push(main.readBitDouble());
  const outer = readPoly2D(main, reasons, 'vendor.tch.arcstair');
  if (!outer) return null;
  const inner = readPoly2D(main, reasons, 'vendor.tch.arcstair_inner');
  if (!inner) return null;
  if (![center.x, center.y, center.z, ...values].every(
    value => Number.isFinite(value) && Math.abs(value) <= 1e12,
  )) {
    bump(reasons, 'vendor.tch.arcstair_geometry_invalid');
    return null;
  }
  return {
    stair,
    version,
    center,
    values: [values[0], values[1], values[2], values[3]],
    outlines: [outer, inner],
    scale,
  };
}

export function arcStairPrimitives(
  data: ArcStairData,
  reasons: Map<string, number>,
): Primitive[] {
  return [
    ...poly2dPrimitives(data.outlines[0], data.center.z, reasons, 'vendor.tch.arcstair'),
    ...poly2dPrimitives(data.outlines[1], data.center.z, reasons, 'vendor.tch.arcstair_inner'),
  ];
}