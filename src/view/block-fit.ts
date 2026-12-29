// Shared fit-scaled block placement helpers for vendor views (kind 7).

import type { BlockFitPrimitive } from '../abi/types.ts';
import {
  BLOCK_FIT_ANCHOR_BOTTOM_CENTER,
  BLOCK_FIT_ANCHOR_CENTER_XY,
  BLOCK_FIT_ANCHOR_ORIGIN,
  BLOCK_FIT_FLAG_MIRROR_X,
  BLOCK_FIT_FLAG_MIRROR_Y,
  BLOCK_FIT_FLAG_Y_FOLLOW_X,
  BLOCK_FIT_KNOWN_FLAGS,
} from '../abi/types.ts';
import type { Point3 } from '../core/bit-reader.ts';

export {
  BLOCK_FIT_ANCHOR_BOTTOM_CENTER,
  BLOCK_FIT_ANCHOR_CENTER_XY,
  BLOCK_FIT_ANCHOR_ORIGIN,
  BLOCK_FIT_FLAG_MIRROR_X,
  BLOCK_FIT_FLAG_MIRROR_Y,
  BLOCK_FIT_FLAG_Y_FOLLOW_X,
};

/** Upper bound of one kind-7 target dimension or rotation (matches the host). */
const MAX_BLOCK_FIT_VALUE = 1e12;

export interface BlockFitSpec {
  block: bigint;
  /** Anchor target point in world coordinates. */
  origin: Point3;
  /**
   * Positive component: desired world extent on that local axis (host divides
   * by the block's measured extent, leaving unit scale when the extent is
   * degenerate). Non-positive component: explicit absolute scale (`-1` keeps
   * unit scale, `0` collapses the axis).
   */
  targetSize: Point3;
  /** Rotation about Z in radians (default 0). */
  rotation?: number;
  /** `BLOCK_FIT_ANCHOR_*` mode (default insertion origin). */
  anchor?: number;
  /** `BLOCK_FIT_FLAG_*` bits (default 0). */
  flags?: number;
}

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_BLOCK_FIT_VALUE,
  );
}

/** Build one valid kind-7 fit-scaled block primitive, or null when invalid. */
export function blockFitPrimitive(spec: BlockFitSpec): BlockFitPrimitive | null {
  const anchor = spec.anchor ?? BLOCK_FIT_ANCHOR_ORIGIN;
  const flags = spec.flags ?? 0;
  const rotation = spec.rotation ?? 0;
  if (spec.block === 0n) return null;
  if (!Number.isInteger(anchor) || anchor < 0 || anchor > BLOCK_FIT_ANCHOR_BOTTOM_CENTER) {
    return null;
  }
  if (!Number.isInteger(flags) || flags < 0 || (flags & ~BLOCK_FIT_KNOWN_FLAGS) !== 0) {
    return null;
  }
  if (!Number.isFinite(rotation) || Math.abs(rotation) > MAX_BLOCK_FIT_VALUE) return null;
  if (!finitePoint(spec.origin) || !finitePoint(spec.targetSize)) return null;
  return {
    kind: 7,
    block: spec.block,
    origin: { ...spec.origin },
    targetSize: { ...spec.targetSize },
    rotation,
    anchor,
    flags,
  };
}

export interface DoorWinBlockFitSpec {
  block: bigint;
  /** Reference-line midpoint where the block insertion origin lands. */
  origin: Point3;
  /** Reference-line length fitted to the block local X extent. */
  lineLength: number;
  /**
   * Desired Z dimension: the mode-0 top offset or the mode-1 / two-door
   * height, depending on the caller's mode selection.
   */
  thickness: number;
  /** Opening rotation in radians (about Z). */
  rotation: number;
}

/**
 * Fit-scaled 3D door/window block placement.
 *
 * X fits `lineLength`, Z fits `thickness`, and Y follows the fitted X scale
 * only when the block's local Y extent is larger than half its X extent;
 * otherwise Y stays at unit scale. The insertion origin lands on `origin` and
 * the block rotates by `rotation` about Z.
 */
export function doorWinBlockFit(spec: DoorWinBlockFitSpec): BlockFitPrimitive | null {
  return blockFitPrimitive({
    block: spec.block,
    origin: spec.origin,
    targetSize: { x: spec.lineLength, y: 0, z: spec.thickness },
    rotation: spec.rotation,
    anchor: BLOCK_FIT_ANCHOR_ORIGIN,
    flags: BLOCK_FIT_FLAG_Y_FOLLOW_X,
  });
}
