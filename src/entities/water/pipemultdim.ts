// `TCH_PIPEMULTDIM`: multi-pipe dimension (TDbPipeMultDim, tch_pipewire ).
//
// TDbSymbWithText base + version<4: handle list count, double, two point2d,
// optional BitShort and label string.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface PipeMultDimData {
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  label: string;
  version: number;
  scale: number;
}

export function parsePipeMultDim(record: VendorRecord, reasons: Map<string, number>): PipeMultDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipemultdim_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    main.readBitDouble();
    if (symbolVersion >= 2) main.readBitDouble();
    main.readBitShort();
    const version = main.readByte();
    if (version < 1 || version > 3) {
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    if (version === 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipemultdim_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pipemultdim_unsupported_version');
      return null;
    }
    const count = main.readByte();
    // one soft pointer per count in the handle stream
    main.readBitDouble();
    const x1 = main.readRawDouble(); const y1 = main.readRawDouble();
    const x2 = main.readRawDouble(); const y2 = main.readRawDouble();
    let label = '';
    if (version >= 2) {
      main.readBitShort();
      label = streams.text.next();
    }
    if (![x1, y1, x2, y2].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pipemultdim_geometry_invalid');
      return null;
    }
    return {
      p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, label, version, scale: base.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipemultdim_layout');
    return null;
  }
}

export function pipeMultDimPrimitives(data: PipeMultDimData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  if (Math.hypot(data.p2.x - data.p1.x, data.p2.y - data.p1.y) > 1e-9) out.push({
    kind: 0, points: [{ x: data.p1.x, y: data.p1.y, z: 0 }, { x: data.p2.x, y: data.p2.y, z: 0 }],
  });
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { x: data.p1.x, y: data.p1.y, z: 0 },
    height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
  });
  if (out.length === 0) bump(reasons, 'vendor.tch.pipemultdim_no_display');
  return out;
}