// Shared affine block-placement helpers for vendor views (kind 6).

import type { BlockAffinePrimitive } from '../abi/types.ts';
import type { Point3 } from '../core/bit-reader.ts';
import type { WaterTankData } from '../entities/water/watertank.ts';

const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const norm = (value: Point3): Point3 | null => {
  const length = Math.hypot(value.x, value.y, value.z);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  return { x: value.x / length, y: value.y / length, z: value.z / length };
};
const rotate = (value: Point3, axis: Point3, cosine: number, sine: number): Point3 => {
  const dot = axis.x * value.x + axis.y * value.y + axis.z * value.z;
  const crossed = cross(axis, value);
  return {
    x: value.x * cosine + crossed.x * sine + axis.x * dot * (1 - cosine),
    y: value.y * cosine + crossed.y * sine + axis.y * dot * (1 - cosine),
    z: value.z * cosine + crossed.z * sine + axis.z * dot * (1 - cosine),
  };
};

/**
 * Place a block with a uniform scale so its local +Z axis points along
 * `direction`; the remaining axes follow the shortest rotation from +Z.
 * Returns null for a degenerate/zero direction or scale.
 */
export function alignedBlockAffine(
  block: bigint,
  origin: Point3,
  direction: Point3,
  scale: number,
): BlockAffinePrimitive | null {
  if (block === 0n || !Number.isFinite(scale) || scale === 0 ||
      ![origin.x, origin.y, origin.z, direction.x, direction.y, direction.z].every(Number.isFinite)) {
    return null;
  }
  const z = norm(direction);
  if (!z) return null;
  const axisLength = Math.hypot(z.x, z.y);
  let cosine: number;
  let sine: number;
  let axis: Point3;
  if (axisLength < 1e-9) {
    if (z.z > 0) {
      axis = { x: 0, y: 0, z: 1 };
      cosine = 1;
      sine = 0;
    } else {
      // Opposite +Z mirrors about the anchor plane, matching the native cover
      // orientation (a reflection, not a 180-degree rotation).
      return {
        kind: 6,
        block,
        origin: { ...origin },
        xAxis: { x: scale, y: 0, z: 0 },
        yAxis: { x: 0, y: scale, z: 0 },
        zAxis: { x: 0, y: 0, z: -scale },
      };
    }
  } else {
    axis = { x: -z.y / axisLength, y: z.x / axisLength, z: 0 };
    cosine = z.z;
    sine = axisLength;
  }
  const unitX = rotate({ x: 1, y: 0, z: 0 }, axis, cosine, sine);
  const unitY = rotate({ x: 0, y: 1, z: 0 }, axis, cosine, sine);
  const scaled = (point: Point3): Point3 => ({
    x: point.x * scale, y: point.y * scale, z: point.z * scale,
  });
  return {
    kind: 6,
    block,
    origin: { ...origin },
    xAxis: scaled(unitX),
    yAxis: scaled(unitY),
    zAxis: scaled(rotate({ x: 0, y: 0, z: 1 }, axis, cosine, sine)),
  };
}

/**
 * Horizontal round tank covers: two axial covers whose local +Z points along
 * +rotation and -rotation respectively, scaled by Length/2*1000.
 */
export function waterTankShape2CoverBlocks(data: WaterTankData): BlockAffinePrimitive[] {
  const block = data.block3dHandle ?? 0n;
  const dim = data.dimensions;
  const center = data.points[0];
  if (block === 0n || !center || !(dim.length > 0) || !(dim.height > 0) ||
      ![center.x, center.y, center.z, dim.width, dim.rotation].every(Number.isFinite)) {
    return [];
  }
  const scale = dim.length * 500;
  const halfAxis = dim.height * 500;
  const axisZ = center.z + dim.length * 500 + dim.width * 1000;
  const cosine = Math.cos(dim.rotation);
  const sine = Math.sin(dim.rotation);
  const positive = alignedBlockAffine(block, {
    x: center.x + cosine * halfAxis,
    y: center.y + sine * halfAxis,
    z: axisZ,
  }, { x: cosine, y: sine, z: 0 }, scale);
  const negative = alignedBlockAffine(block, {
    x: center.x - cosine * halfAxis,
    y: center.y - sine * halfAxis,
    z: axisZ,
  }, { x: -cosine, y: -sine, z: 0 }, scale);
  return positive && negative ? [positive, negative] : [];
}
