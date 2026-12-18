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
