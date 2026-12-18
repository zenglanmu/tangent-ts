// `TCH_PROMPTMARK`: free text marker (prompt mark).
//
// Plain versions 1…3:
//   v1: two 3×BD points → string → text anchored at their midpoint.
//   v2/3: type(BL) → byte → string → style handle → point2d position
//         → three doubles (height, rotation, width factor) → (v>2) int16.
//
// The marker is drawn as a single text primitive; the position/height/rotation
// persist through semantics.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface PromptMarkData {
  version: number;
  text: string;
  position: Point3;
  height: number;
  rotation: number;
  widthFactor: number;
  type: number;
  scale: number;
}

export function parsePromptMark(
  record: VendorRecord,
  reasons: Map<string, number>,
): PromptMarkData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.promptmark_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 4) {
    bump(reasons, 'vendor.tch.promptmark_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.promptmark_unsupported_version');
    return null;
  }
  let text = '';
  let position: Point3;
  let height = scale * 3;
  let rotation = 0;
  let widthFactor = 1;
  let type = 0;

  if (version === 1) {
    const first = main.read3BitDouble();
    const second = main.read3BitDouble();
    try {
      if (streams.text.reader.remaining >= 8) text = streams.text.next();
    } catch {
      bump(reasons, 'vendor.tch.promptmark_text');
    }
    position = {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
      z: (first.z + second.z) / 2,
    };
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    if (Math.hypot(dx, dy) > 1e-9) rotation = Math.atan2(dy, dx);
  } else {
    type = main.readBitLong();
    main.readByte();
    try {
      if (streams.text.reader.remaining >= 8) text = streams.text.next();
    } catch {
      bump(reasons, 'vendor.tch.promptmark_text');
    }
    position = { x: main.readBitDouble(), y: main.readBitDouble(), z: 0 };
    height = main.readBitDouble();
    rotation = main.readBitDouble();
    widthFactor = main.readBitDouble();
    if (version > 2) main.readBitShort();
  }
  if (![position.x, position.y, position.z, height, rotation, widthFactor].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(height > 0)) {
    bump(reasons, 'vendor.tch.promptmark_geometry_invalid');
    return null;
  }
  return { version, text, position, height, rotation, widthFactor, type, scale };
}

export function promptMarkPrimitives(data: PromptMarkData): Primitive[] {
  const label = data.text.trim();
  if (label.length === 0) return [];
  return [{
    kind: 4,
    origin: { ...data.position },
    height: data.height,
    rotation: data.rotation,
    wrapWidth: 0,
    attachment: 7,
    text: label,
  }];
}

// `TCH_ERRORMSG` prompt marker. Version 3 stores
// the message plus a 2D center point (raw doubles), rectangle size and flags;
// shape 0 draws the native crossed rectangle.
export interface ErrorMsgData {
  version: number;
  type: number;
  shape: number;
  text: string;
  center: { x: number; y: number };
  width: number;
  height: number;
  tail: number;
  scale: number;
}

export function parseErrorMsg(
  record: VendorRecord,
  reasons: Map<string, number>,
): ErrorMsgData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.errormsg_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version !== 3) {
    bump(reasons, 'vendor.tch.errormsg_unsupported_version');
    return null;
  }
  const type = main.readBitLong();
  const shape = main.readByte();
  let text = '';
  try {
    if (streams.text.reader.remaining >= 8) text = streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.errormsg_text');
  }
  const center = { x: main.readRawDouble(), y: main.readRawDouble() };
  const width = main.readBitDouble();
  const height = main.readBitDouble();
  const extra = main.readBitDouble();
  const tail = main.readBitShort();
  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.errormsg_layout');
    return null;
  }
  if (![center.x, center.y, width, height, extra].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  ) || !(width > 0) || !(height > 0)) {
    bump(reasons, 'vendor.tch.errormsg_geometry_invalid');
    return null;
  }
  return { version, type, shape, text, center, width, height, tail, scale };
}

export function errorMsgPrimitives(data: ErrorMsgData, reasons: Map<string, number>): Primitive[] {
  if (data.shape !== 0) {
    bump(reasons, 'vendor.tch.errormsg_shape_pending');
    return [];
  }
  const cx = data.center.x;
  const cy = data.center.y;
  const hw = data.width / 2;
  const hh = data.height / 2;
  const bl = { x: cx - hw, y: cy - hh, z: 0 };
  const br = { x: cx + hw, y: cy - hh, z: 0 };
  const tr = { x: cx + hw, y: cy + hh, z: 0 };
  const tl = { x: cx - hw, y: cy + hh, z: 0 };
  return [
    { kind: 0, points: [bl, br, tr, tl, bl] },
    { kind: 1, points: [bl, tr] },
    { kind: 1, points: [tl, br] },
  ];
}
