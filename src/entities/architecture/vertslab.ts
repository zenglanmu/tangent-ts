// `TCH_VERTSLAB`: vertical slab / wall panel between two points.
//
// Plain version 1: base point(3×BD) → centre point(3×BD)
// → width(BD) → height(BD) → end height(BD) → flags(byte).
//
// The base→centre segment is the panel axis; width is the panel thickness
// offset symmetrically on both sides. Height applies at the base end and the
// second height at the centre end. The flag byte selects the 2D footprint; the
// 3D drawing always emits the panel faces/edges. Holes live in the entity field
// table when present and are read from the shared field bag.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { openRecord } from '../../core/base6.ts';
import { readT20Base } from '../../core/t20.ts';
import type { TchAttributeEntry } from '../../core/t20.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface VertSlabHoleVertex {
  x: number;
  y: number;
  z: number;
  bulge: number;
}

export interface VertSlabHole {
  closed: boolean;
  vertices: VertSlabHoleVertex[];
}

export interface VertSlabData {
  version: number;
  base: Point3;
  center: Point3;
  width: number;
  height: number;
  floorHeight: number;
  flags: number;
  scale: number;
  holes?: VertSlabHole[];
}

export interface VertSlabWireResult {
  primitives: Primitive[];
  /** Stable pending codes for unresolved branches or data. */
  pending: string[];
}

const GEOMETRY_EPSILON = 1e-9;

function finiteCoordinate(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS;
}

function leafName(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1) : name;
}

function pointValue(value: unknown): Point3 | null {
  if (Array.isArray(value) && value.length >= 3) {
    const [x, y, z] = value;
    if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number' &&
        [x, y, z].every(Number.isFinite)) {
      return { x, y, z };
    }
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as { x?: unknown; y?: unknown; z?: unknown };
  if (typeof record.x !== 'number' || typeof record.y !== 'number' ||
      typeof record.z !== 'number') return null;
  if (![record.x, record.y, record.z].every(Number.isFinite)) return null;
  return { x: record.x, y: record.y, z: record.z };
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function booleanValue(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return false;
}

function readHoles(entries: readonly TchAttributeEntry[]): VertSlabHole[] {
  const holes: VertSlabHole[] = [];
  for (const entry of entries) {
    if (entry.source !== 'bag' || entry.type !== 100 || !Array.isArray(entry.value)) continue;
    const children = entry.value as TchAttributeEntry[];
    const vertices: VertSlabHoleVertex[] = [];
    let closed = true;
    for (const child of children) {
      if (child.type === 100 && Array.isArray(child.value)) {
        const fields = child.value as TchAttributeEntry[];
        let point: Point3 | null = null;
        let bulge = 0;
        for (const field of fields) {
          const name = leafName(field.name);
          if (name === '点') {
            point = pointValue(field.value);
          } else if (name === '凸度') {
            bulge = numberValue(field.value) ?? 0;
          }
        }
        if (point) {
          vertices.push({ x: point.x, y: point.y, z: point.z, bulge });
        }
      } else if (leafName(child.name) === '洞口线闭合') {
        closed = booleanValue(child.value);
      }
    }
    if (vertices.length >= 2) holes.push({ closed, vertices });
  }
  return holes;
}

export function parseVertSlab(
  record: VendorRecord,
  reasons: Map<string, number>,
): VertSlabData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  let bagEntries: TchAttributeEntry[] = [];
  try {
    const base = readT20Base(streams, {
      entry: entry => {
        if (entry.source === 'bag') bagEntries.push(entry);
      },
      handle: () => undefined,
    });
    if (!Number.isFinite(base.scale) || base.scale <= 0) throw new Error('vendor.tch.invalid_scale');
    scale = base.scale;
  } catch {
    bump(reasons, 'vendor.tch.vertslab_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.vertslab_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.vertslab_unsupported_version');
    return null;
  }
  const base = main.read3BitDouble();
  const center = main.read3BitDouble();
  const width = main.readBitDouble();
  const height = main.readBitDouble();
  const floorHeight = main.readBitDouble();
  const flags = main.readByte();
  if (![width, height, floorHeight].every(finiteCoordinate) ||
      ![base.x, base.y, base.z, center.x, center.y, center.z].every(finiteCoordinate) ||
      !(width > 0) || !(height > 0)) {
    bump(reasons, 'vendor.tch.vertslab_geometry_invalid');
    return null;
  }
  const holes = readHoles(bagEntries);
  return { version, base, center, width, height, floorHeight, flags, scale, holes };
}

function leftNormal(base: Point3, center: Point3): { length: number; nx: number; ny: number } {
  const dx = center.x - base.x;
  const dy = center.y - base.y;
  const length = Math.hypot(dx, dy);
  if (!(length > GEOMETRY_EPSILON)) return { length, nx: 0, ny: 0 };
  return { length, nx: -dy / length, ny: dx / length };
}

function appendOutline(points: Point3[], out: Point3[], closed: boolean): void {
  if (points.length < 2) return;
  const segments = closed && points.length >= 3 ? points.length : points.length - 1;
  for (let index = 0; index < segments; index += 1) {
    out.push(points[index], points[(index + 1) % points.length]);
  }
}

export function vertSlabWireframe(
  data: VertSlabData,
  reasons?: Map<string, number>,
): VertSlabWireResult {
  const pending: string[] = [];
  const { length, nx, ny } = leftNormal(data.base, data.center);
  if (!(length > GEOMETRY_EPSILON)) {
    pending.push('geometry_degenerate');
    return { primitives: [], pending };
  }
  const half = data.width / 2;
  const left = (point: Point3): Point3 => ({
    x: point.x + nx * half, y: point.y + ny * half, z: point.z,
  });
  const right = (point: Point3): Point3 => ({
    x: point.x - nx * half, y: point.y - ny * half, z: point.z,
  });
  const holes = data.holes ?? [];
  const points: Point3[] = [];
  if (holes.length === 0) {
    const leftBase = left(data.base);
    const leftEnd = left(data.center);
    const rightBase = right(data.base);
    const rightEnd = right(data.center);
    const leftTopBase = { x: leftBase.x, y: leftBase.y, z: leftBase.z + data.height };
    const leftTopEnd = { x: leftEnd.x, y: leftEnd.y, z: leftEnd.z + data.floorHeight };
    const rightTopBase = { x: rightBase.x, y: rightBase.y, z: rightBase.z + data.height };
    const rightTopEnd = { x: rightEnd.x, y: rightEnd.y, z: rightEnd.z + data.floorHeight };
    appendOutline([leftBase, leftEnd, leftTopEnd, leftTopBase], points, true);
    appendOutline([rightBase, rightEnd, rightTopEnd, rightTopBase], points, true);
    points.push(
      leftBase, rightBase,
      leftEnd, rightEnd,
      leftTopEnd, rightTopEnd,
      leftTopBase, rightTopBase,
    );
    return { primitives: [{ kind: 1, points }], pending };
  }
  // Plane normal from the base/centre axis and the first end height.
  const crossX = (data.base.y - data.center.y) * data.height;
  const crossY = -(data.base.x - data.center.x) * data.height;
  const normalLength = Math.hypot(crossX, crossY);
  if (!(normalLength > GEOMETRY_EPSILON)) {
    pending.push('geometry_degenerate');
    return { primitives: [], pending };
  }
  const planeNormal = { x: crossX / normalLength, y: crossY / normalLength, z: 0 };
  const offset = { x: -planeNormal.x * half, y: -planeNormal.y * half, z: 0 };
  const thickness = {
    x: planeNormal.x * data.width,
    y: planeNormal.y * data.width,
    z: 0,
  };
  const baseQuad = [
    { x: data.base.x + offset.x, y: data.base.y + offset.y, z: data.base.z },
    { x: data.center.x + offset.x, y: data.center.y + offset.y, z: data.center.z },
    {
      x: data.center.x + offset.x,
      y: data.center.y + offset.y,
      z: data.center.z + data.floorHeight,
    },
    {
      x: data.base.x + offset.x,
      y: data.base.y + offset.y,
      z: data.base.z + data.height,
    },
  ];
  const topQuad = baseQuad.map(point => ({
    x: point.x + thickness.x,
    y: point.y + thickness.y,
    z: point.z + thickness.z,
  }));
  appendOutline(baseQuad, points, true);
  appendOutline(topQuad, points, true);
  for (let index = 0; index < baseQuad.length; index += 1) {
    points.push(baseQuad[index], topQuad[index]);
  }
  let bulgePending = false;
  for (const hole of holes) {
    const basePoints: Point3[] = [];
    const topPoints: Point3[] = [];
    for (const vertex of hole.vertices) {
      if (vertex.bulge !== 0) bulgePending = true;
      const basePoint = {
        x: vertex.x + offset.x,
        y: vertex.y + offset.y,
        z: vertex.z + offset.z,
      };
      basePoints.push(basePoint);
      topPoints.push({
        x: basePoint.x + thickness.x,
        y: basePoint.y + thickness.y,
        z: basePoint.z + thickness.z,
      });
    }
    appendOutline(basePoints, points, hole.closed);
    appendOutline(topPoints, points, hole.closed);
    for (let index = 0; index < basePoints.length; index += 1) {
      points.push(basePoints[index], topPoints[index]);
    }
  }
  if (bulgePending) pending.push('hole_bulge_pending');
  return { primitives: points.length >= 2 ? [{ kind: 1, points }] : [], pending };
}

/** 2D footprint: thickness-parallel edges plus one dashed span per hole. */
export function vertSlabPrimitives(
  data: VertSlabData,
  reasons: Map<string, number>,
): Primitive[] {
  if ((data.flags & 0xff) === 0) return [];
  const { length, nx, ny } = leftNormal(data.base, data.center);
  if (!(length > GEOMETRY_EPSILON)) {
    bump(reasons, 'vendor.tch.vertslab_geometry_invalid');
    return [];
  }
  const half = data.width / 2;
  const left = (point: Point3): Point3 => ({
    x: point.x + nx * half, y: point.y + ny * half, z: point.z,
  });
  const right = (point: Point3): Point3 => ({
    x: point.x - nx * half, y: point.y - ny * half, z: point.z,
  });
  const leftBase = left(data.base);
  const leftEnd = left(data.center);
  const rightBase = right(data.base);
  const rightEnd = right(data.center);
  const points: Point3[] = [
    leftBase, leftEnd,
    rightBase, rightEnd,
    rightBase, leftBase,
    rightEnd, leftEnd,
  ];
  const direction = {
    x: data.center.x - data.base.x,
    y: data.center.y - data.base.y,
    z: data.center.z - data.base.z,
  };
  for (const hole of data.holes ?? []) {
    if (hole.vertices.length === 0) continue;
    let near = hole.vertices[0];
    let far = hole.vertices[0];
    let nearProjection = Number.POSITIVE_INFINITY;
    let farProjection = Number.NEGATIVE_INFINITY;
    for (const vertex of hole.vertices) {
      const projection =
        (vertex.x - data.base.x) * direction.x +
        (vertex.y - data.base.y) * direction.y +
        (vertex.z - data.base.z) * direction.z;
      if (projection <= nearProjection) {
        nearProjection = projection;
        near = vertex;
      }
      if (projection >= farProjection) {
        farProjection = projection;
        far = vertex;
      }
    }
    const nearPoint = { x: near.x, y: near.y, z: near.z };
    const farPoint = { x: far.x, y: far.y, z: far.z };
    const nearLeft = left(nearPoint);
    const nearRight = right(nearPoint);
    const farLeft = left(farPoint);
    const farRight = right(farPoint);
    points.push(nearRight, nearLeft, farRight, farLeft);
  }
  return [{ kind: 1, points }];
}