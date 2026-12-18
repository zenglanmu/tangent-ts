// `TCH_EVACPATH`: evacuation route outline.
//
// Plain version 1: version(byte) → style handle → width(BD) → arrow handle
// → subtype(BS) → label(string) → start/end(3×BD) → three booleans → outline
// (`ReadPoly2D`) → two doubles. Handles live in the handle stream, so skipping
// them does not move the main cursor.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface EvacPathData {
  version: number;
  width: number;
  subtype: number;
  label: string;
  start: Point3;
  end: Point3;
  flags: [boolean, boolean, boolean];
  path: Poly2D;
  extras: [number, number];
  scale: number;
}

export function parseEvacPath(
  record: VendorRecord,
  reasons: Map<string, number>,
): EvacPathData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.evacpath_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.evacpath_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.evacpath_unsupported_version');
    return null;
  }
  const width = main.readBitDouble();
  const subtype = main.readBitShort();
  let label = '';
  try {
    if (streams.text.reader.remaining >= 8) label = streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.evacpath_text');
  }
  const start = main.read3BitDouble();
  const end = main.read3BitDouble();
  const flags: [boolean, boolean, boolean] = [
    main.readBit() !== 0,
    main.readBit() !== 0,
    main.readBit() !== 0,
  ];
  const path = readPoly2D(main, reasons, 'vendor.tch.evacpath');
  if (!path) return null;
  const a = main.readBitDouble();
  const b = main.readBitDouble();
  if (![width, a, b, start.x, start.y, end.x, end.y].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.evacpath_geometry_invalid');
    return null;
  }
  return { version, width, subtype, label, start, end, flags, path, extras: [a, b], scale };
}

export function evacPathPrimitives(
  data: EvacPathData,
  reasons: Map<string, number>,
): Primitive[] {
  return poly2dPrimitives(data.path, 0, reasons, 'vendor.tch.evacpath');
}
