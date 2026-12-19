// `TCH_CIRCLETEXT`: circular text annotation (TDbCircleText).
//
// TDbSymbWithText base (byte version <5) then circle-text version <3:
// two doubles, two 2D points and a label, or the version-2 keyed variant.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CircleTextData {
  cx: number;
  cy: number;
  radius: number;
  label: string;
  version: number;
  scale: number;
  textHeight: number;
}

export function parseCircleText(record: VendorRecord, reasons: Map<string, number>): CircleTextData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.circletext_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.circletext_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.circletext_unsupported_version');
      return null;
    }
    const textHeight = main.readBitDouble();
    if (symbolVersion >= 2) main.readBitDouble();
    main.readBitShort();
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.circletext_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.circletext_cipher_unsupported');
        return null;
      }
    }
    const first = main.readBitDouble();
    const second = main.readBitDouble();
    const centerX = main.readRawDouble();
    const centerY = main.readRawDouble();
    const secondX = main.readRawDouble();
    const secondY = main.readRawDouble();
    const label = streams.text.next();
    if (![first, second, centerX, centerY, secondX, secondY].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.circletext_geometry_invalid');
      return null;
    }
    let radius = first > 0 ? first : Math.hypot(secondX - centerX, secondY - centerY);
    if (!(radius > 0)) radius = 100;
    return {
      cx: centerX, cy: centerY, radius, label, version, scale: base.scale,
      textHeight: textHeight > 0 && Number.isFinite(textHeight) ? textHeight : 3.5,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.circletext_layout');
    return null;
  }
}

export function circleTextPrimitives(data: CircleTextData, reasons: Map<string, number>): Primitive[] {
  const scale = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
  const rawHeight = Number.isFinite(data.textHeight) && data.textHeight > 0 ? data.textHeight : 3.5;
  const out: Primitive[] = [{
    kind: 3, cx: data.cx, cy: data.cy, cz: 0, radius: data.radius * scale,
  }];
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { x: data.cx, y: data.cy, z: 0 },
    height: rawHeight * scale, rotation: 0, wrapWidth: 0, attachment: 5,
  });
  return out;
}