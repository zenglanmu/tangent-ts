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
import { readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import {
  compactConsecutive,
  polygonCapDiagonals,
  sweepAngleArc,
  tessellateOutlineOpen,
} from './slab.ts';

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
  for (const curve of data.curves) {
    if (Math.abs(curve.bulge) < 1e-6) {
      if (Math.hypot(curve.end.x - curve.start.x, curve.end.y - curve.start.y) > 1e-12) {
        primitives.push({ kind: 0, points: [curve.start, curve.end] });
      }
      continue;
    }
    const arc = sweepAngleArc(curve.start, curve.end, curve.bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.wallpatch_arc_invalid');
      continue;
    }
    primitives.push(arc);
  }
  const vertices = data.outline.vertices;
  const segments = Math.max(0, vertices.length - 1);
  for (let index = 0; index < segments; index += 1) {
    const from = vertices[index];
    const to = vertices[index + 1];
    const start = { x: from.x, y: from.y, z: 0 };
    const end = { x: to.x, y: to.y, z: 0 };
    if (Math.abs(from.bulge) >= 1e-6) {
      const arc = sweepAngleArc(start, end, from.bulge);
      if (arc) {
        primitives.push(arc);
        continue;
      }
      bump(reasons, 'vendor.tch.wallpatch_arc_invalid');
    }
    if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-12) continue;
    primitives.push({ kind: 0, points: [start, end] });
  }
  return primitives;
}

function samePoint(a: Point3, b: Point3): boolean {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9;
}

/**
 * 3D edge drawing for the patch prism.
 *
 * The stored first scalar is the base elevation and the second is the wall
 * height; the outline is extruded from the elevation along +Z. A zero height
 * and a usage type of three draw nothing.
 */
export function wallPatchSpatialSegments(data: WallPatchData): Array<[Point3, Point3]> {
  const height = data.second;
  if (!Number.isFinite(height) || height <= 0.001 || data.type === 3) return [];
  const elevation = Number.isFinite(data.value) ? data.value : 0;
  const points = compactConsecutive(tessellateOutlineOpen(data.outline, elevation));
  if (points.length < 2) return [];
  const top = points.map(point => ({ x: point.x, y: point.y, z: point.z + height }));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < points.length; index += 1) {
    segments.push([points[index], points[index + 1]]);
    segments.push([top[index], top[index + 1]]);
  }
  let uniqueCount = points.length;
  if (uniqueCount > 1 && samePoint(points[0], points[uniqueCount - 1])) uniqueCount -= 1;
  for (let index = 0; index < uniqueCount; index += 1) {
    segments.push([points[index], top[index]]);
  }
  const curved = data.outline.vertices.some(vertex => Math.abs(vertex.bulge) >= 1e-6);
  if (data.outline.closed && !curved) {
    const diagonals = polygonCapDiagonals(data.outline.vertices);
    for (const [a, b] of diagonals) {
      segments.push([{ x: a.x, y: a.y, z: elevation }, { x: b.x, y: b.y, z: elevation }]);
      segments.push([
        { x: a.x, y: a.y, z: elevation + height },
        { x: b.x, y: b.y, z: elevation + height },
      ]);
    }
  }
  return segments;
}
