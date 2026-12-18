// `TCH_MVINSERT`: multi-view block insertion.
//
// Plain version 1: view kind(byte) → 2D block handle → 3D block handle
// → insertion point(3×BD) → four doubles (scale X/Y/Z and rotation).
//
// Plan display uses the 2D block; elevation/section/axonometric passes use the
// 3D block, which is exactly the behaviour the multi-view record encodes. A
// missing handle falls back to the other one instead of drawing nothing.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { reader } from '../../core/bit-reader.ts';

export interface MvInsertData {
  version: number;
  viewKind: number;
  block2d: bigint;
  block3d: bigint;
  origin: Point3;
  scale: Point3;
  rotation: number;
  scaleValue: number;
}

export function parseMvInsert(
  record: VendorRecord,
  reasons: Map<string, number>,
): MvInsertData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let base;
  try {
    base = readBase6(streams);
  } catch {
    bump(reasons, 'vendor.tch.mvinsert_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.mvinsert_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.mvinsert_unsupported_version');
    return null;
  }
  const viewKind = main.readByte();
  const origin = main.read3BitDouble();
  const sx = main.readBitDouble();
  const sy = main.readBitDouble();
  const sz = main.readBitDouble();
  const rotation = main.readBitDouble();
  if (![origin.x, origin.y, origin.z, sx, sy, sz, rotation].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.mvinsert_geometry_invalid');
    return null;
  }

  let handles;
  try {
    handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    for (let index = 0; index < base.handles; index += 1) handles.readHandle(record.handle);
  } catch {
    bump(reasons, 'vendor.tch.mvinsert_handles');
    return null;
  }
  let block2d = 0n;
  let block3d = 0n;
  try {
    block2d = handles.readHandle(record.handle);
    block3d = handles.readHandle(record.handle);
  } catch {
    bump(reasons, 'vendor.tch.mvinsert_handles');
  }
  if (block2d === 0n && block3d === 0n) {
    bump(reasons, 'vendor.tch.mvinsert_no_block');
    return null;
  }
  return {
    version, viewKind, block2d, block3d, origin,
    scale: { x: sx || 1, y: sy || 1, z: sz || 1 },
    rotation,
    scaleValue: sx,
  };
}

/** Plan primitive: the 2D block (or the 3D one when the 2D handle is empty). */
export function mvInsertPrimitives(data: MvInsertData): Primitive[] {
  const block = data.block2d !== 0n ? data.block2d : data.block3d;
  if (block === 0n) return [];
  return [{
    kind: 5,
    block,
    origin: { ...data.origin },
    scale: { ...data.scale },
    rotation: data.rotation,
  }];
}

/** View primitive: the 3D block (or the 2D one when the 3D handle is empty). */
export function mvInsertViewPrimitive(data: MvInsertData): Primitive | null {
  const block = data.block3d !== 0n ? data.block3d : data.block2d;
  if (block === 0n) return null;
  return {
    kind: 5,
    block,
    origin: { ...data.origin },
    scale: { ...data.scale },
    rotation: data.rotation,
  };
}
