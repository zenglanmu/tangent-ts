// Frame-facing value types shared by the decoders.
import type { Point3 } from '../core/bit-reader.ts';

/** Kind 0 = connected lines, 1 = segment pairs; both carry `point_count` points. */
export interface LinesPrimitive { kind: 0 | 1; points: Point3[] }
export interface ArcPrimitive { kind: 2; cx: number; cy: number; cz: number; radius: number; startAngle: number; sweep: number }
export interface CirclePrimitive { kind: 3; cx: number; cy: number; cz: number; radius: number }
export interface TextPrimitive {
  kind: 4;
  origin: Point3;
  height: number;
  rotation: number;
  wrapWidth: number;
  attachment: number;
  text: string;
}
export interface BlockPrimitive {
  kind: 5;
  block: bigint;
  origin: Point3;
  scale: Point3;
  rotation: number;
}
/**
 * Kind 6 = general affine block reference.
 *
 * A block-local point `p` maps to `origin + xAxis * p.x + yAxis * p.y + zAxis * p.z`
 * (before subtracting the block insertion base point, matching kind 5).
 * `xAxis`/`yAxis`/`zAxis` are the columns of the linear 3x3 basis, so rotation
 * about horizontal axes and shear are representable without changing kind 5.
 */
export interface BlockAffinePrimitive {
  kind: 6;
  block: bigint;
  origin: Point3;
  xAxis: Point3;
  yAxis: Point3;
  zAxis: Point3;
}
/** Kind-7 anchor modes for fit-scaled block placement. */
export const BLOCK_FIT_ANCHOR_ORIGIN = 0;
export const BLOCK_FIT_ANCHOR_CENTER_XY = 1;
export const BLOCK_FIT_ANCHOR_BOTTOM_CENTER = 2;
/** Kind-7 fit flags: Y follows the fitted X scale for tall blocks. */
export const BLOCK_FIT_FLAG_Y_FOLLOW_X = 1;
/** Kind-7 fit flag: mirror the block about its local YZ (X sign flips). */
export const BLOCK_FIT_FLAG_MIRROR_X = 2;
/** Kind-7 fit flag: mirror the block about its local XZ (Y sign flips). */
export const BLOCK_FIT_FLAG_MIRROR_Y = 4;
/** Every kind-7 fit flag this host understands. */
export const BLOCK_FIT_KNOWN_FLAGS =
  BLOCK_FIT_FLAG_Y_FOLLOW_X | BLOCK_FIT_FLAG_MIRROR_X | BLOCK_FIT_FLAG_MIRROR_Y;
/** Largest kind-7 anchor mode value. */
export const MAX_BLOCK_FIT_ANCHOR = BLOCK_FIT_ANCHOR_BOTTOM_CENTER;
/**
 * Kind 7 = fit-scaled block reference.
 *
 * The host measures the referenced block's local geometry extents and derives
 * a per-axis scale from `targetSize`: a positive component fits that world
 * dimension, while a non-positive component is an explicit absolute scale
 * (`-1` leaves the axis at unit scale, `0` collapses it). `rotation` is about Z;
 * `anchor` chooses insertion origin, X/Y bounding-box centre, or X/Y
 * bottom-centre. `flags` may set `BLOCK_FIT_FLAG_Y_FOLLOW_X`.
 */
export interface BlockFitPrimitive {
  kind: 7;
  block: bigint;
  origin: Point3;
  targetSize: Point3;
  rotation: number;
  anchor: number;
  flags: number;
}
export type Primitive = LinesPrimitive | ArcPrimitive | CirclePrimitive | TextPrimitive | BlockPrimitive | BlockAffinePrimitive | BlockFitPrimitive;
export interface DecodedEntity { handle: bigint; primitives: Primitive[] }
/**
 * Decoded AutoCAD XDATA for one registered application: the group-1000
 * strings in stored order. The host extracts it from the source entity;
 * records without XDATA omit the field.
 */
export interface VendorXData {
  application: string;
  strings: string[];
}
export interface VendorRecord {
  className: string; handle: bigint; dwgVersion: number;
  /** 0 = UnknownEntity, 1 = ProxyEntity (wire value). */
  source?: number;
  /** Number of reference handles in the record (values are not retained). */
  referenceCount?: number;
  main: Uint8Array; mainBits: number; text: Uint8Array; textBits: number;
  handleStream: Uint8Array; handleBits: number;
  mainSkipBits: number; textSkipBits: number; handleSkipBits: number;
  /** Decoded entity XDATA supplied by the host, when present. */
  xdata?: VendorXData[];
}
