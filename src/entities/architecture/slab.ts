// `TCH_SLAB`: floor slab outline, holes, elevation and material.
//
// Plain versions 1…2 follow the official field order after the shared base:
//
//   version(byte) → thickness(BD) → material(BL) → elevation(BD)
//   → boundary(`ReadPoly2D`) → hole count(BS) → holes(`ReadPoly2D`…)
//   → normal(3×BD)
//
// Version 3+ stores the same fields through the T30 protected reader and is
// refused by name until that path is ported. A slab is drawn as its outline and
// hole outlines at the stored elevation; the slab thickness is a parameter and
// is not extruded in plan.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface SlabData {
  version: number;
  thickness: number;
  material: number;
  elevation: number;
  boundary: Poly2D;
  holes: Poly2D[];
  normal: Point3;
  scale: number;
}

export interface SlabOcsBasis {
  xAxis: Point3;
  yAxis: Point3;
  zAxis: Point3;
}

function normalizeVector(vector: Point3): Point3 | null {
  const magnitude = Math.hypot(vector.x, vector.y, vector.z);
  if (!(magnitude > 1e-9) || !Number.isFinite(magnitude)) return null;
  return { x: vector.x / magnitude, y: vector.y / magnitude, z: vector.z / magnitude };
}

function crossVector(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function slabOcsBasis(normal: Point3): SlabOcsBasis | null {
  const zAxis = normalizeVector(normal);
  if (!zAxis) return null;
  const reference = Math.abs(zAxis.x) < 1 / 64 && Math.abs(zAxis.y) < 1 / 64
    ? { x: 0, y: 1, z: 0 }
    : { x: 0, y: 0, z: 1 };
  const xAxis = normalizeVector(crossVector(reference, zAxis));
  if (!xAxis) return null;
  const yAxis = normalizeVector(crossVector(zAxis, xAxis));
  if (!yAxis) return null;
  return { xAxis, yAxis, zAxis };
}

export function slabOcsPoint(point: Point3, basis: SlabOcsBasis): Point3 {
  return {
    x: point.x * basis.xAxis.x + point.y * basis.yAxis.x + point.z * basis.zAxis.x,
    y: point.x * basis.xAxis.y + point.y * basis.yAxis.y + point.z * basis.zAxis.y,
    z: point.x * basis.xAxis.z + point.y * basis.yAxis.z + point.z * basis.zAxis.z,
  };
}

export function parseSlab(record: VendorRecord, reasons: Map<string, number>): SlabData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.slab_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.slab_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.slab_unsupported_version');
    return null;
  }
  const thickness = main.readBitDouble();
  const material = main.readBitLong();
  const elevation = main.readBitDouble();
  if (!Number.isFinite(thickness) || !Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.slab_geometry_invalid');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.slab');
  if (!boundary) return null;
  const holeCount = main.readBitShort();
  if (holeCount < 0 || holeCount > 1024) {
    bump(reasons, 'vendor.tch.slab_hole_count');
    return null;
  }
  const holes: Poly2D[] = [];
  for (let index = 0; index < holeCount; index += 1) {
    const hole = readPoly2D(main, reasons, 'vendor.tch.slab_hole');
    if (!hole) return null;
    holes.push(hole);
  }
  const normal = main.read3BitDouble();
  if (!finitePoint(normal)) {
    bump(reasons, 'vendor.tch.slab_geometry_invalid');
    return null;
  }
  return { version, thickness, material, elevation, boundary, holes, normal, scale };
}

export function slabPrimitives(data: SlabData, reasons: Map<string, number>): Primitive[] {
  const primitives = poly2dPrimitives(data.boundary, data.elevation, reasons, 'vendor.tch.slab');
  for (const hole of data.holes) {
    primitives.push(...poly2dPrimitives(hole, data.elevation, reasons, 'vendor.tch.slab_hole'));
  }
  return primitives;
}

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  );
}
