// `TCH_WALLPATCH`: wall finish patch (multi-segment curve list + outline).
//
// Plain version 1…4 after the shared base:
//   version(byte) → curve count(BS) × (start 3×BD, end 3×BD, bulge BD)
//   → one double → outline(`ReadPoly2D`) → one double
//   → handle count(byte, handles skipped) → type(byte)
//   → (v>2) handle count + type → (v>3) int32 + double + handle.
//
// The curve list and outline are the visible patch; the remaining scalars are
// parameters. Handles live in the handle stream, so skipping them keeps the
// main cursor aligned.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface PatchCurve {
  start: Point3;
  end: Point3;
  bulge: number;
}

export interface WallPatchData {
  version: number;
  curves: PatchCurve[];
  value: number;
  outline: Poly2D;
  second: number;
  type: number;
  tail: number;
  scale: number;
}

export function parseWallPatch(
  record: VendorRecord,
  reasons: Map<string, number>,
): WallPatchData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.wallpatch_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 5) {
    bump(reasons, 'vendor.tch.wallpatch_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.wallpatch_unsupported_version');
    return null;
  }
  const count = main.readBitShort();
  if (count < 0 || count > 8192) {
    bump(reasons, 'vendor.tch.wallpatch_curve_count');
    return null;
  }
  const curves: PatchCurve[] = [];
  for (let index = 0; index < count; index += 1) {
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const bulge = main.readBitDouble();
    if (![start.x, start.y, start.z, end.x, end.y, end.z, bulge].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    ) || Math.abs(bulge) > MAX_BULGE) {
      bump(reasons, 'vendor.tch.wallpatch_geometry_invalid');
      return null;
    }
    curves.push({ start, end, bulge });
  }
  const value = main.readBitDouble();
  const outline = readPoly2D(main, reasons, 'vendor.tch.wallpatch');
  if (!outline) return null;
  const second = main.readBitDouble();
  main.readByte(); // handle count; the handles live in the handle stream
  const type = main.readByte();
  let tail = 0;
  if (version > 2) {
    main.readByte();
    tail = main.readByte();
  }
  if (version > 3) {
    main.readBitLong();
    main.readBitDouble();
  }
  if (![value, second].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.wallpatch_geometry_invalid');
    return null;
  }
  return { version, curves, value, outline, second, type, tail, scale };
}

export function wallPatchPrimitives(
  data: WallPatchData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  const points: Point3[] = [];
  for (const curve of data.curves) {
    if (curve.bulge === 0) {
      points.push(curve.start, curve.end);
      continue;
    }
    if (points.length >= 2) {
      primitives.push({ kind: 0, points: [...points] });
      points.length = 0;
    }
    const arc = bulgeArc(curve.start, curve.end, curve.bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.wallpatch_arc_invalid');
      continue;
    }
    primitives.push(arc);
  }
  if (points.length >= 2) primitives.push({ kind: 0, points });
  primitives.push(...poly2dPrimitives(data.outline, 0, reasons, 'vendor.tch.wallpatch'));
  return primitives;
}