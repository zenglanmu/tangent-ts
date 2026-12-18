// `TCH_VPIPEDIM`: vertical pipe dimension (TDbVPipeDim).
//
// Official order: TDbSymbWithText (base header + byte version + style handle,
// scale/height + optional second handle + colour index) then TDbVPipeDim's
// byte version. Version <2 stores two BitShorts, two points, a direction,
// two doubles, a handle and the label string.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface VPipeDimData {
  version: number;
  dimType: number;
  subType: number;
  start: Point3;
  turn: Point3;
  direction: Point3;
  first: number;
  second: number;
  label: string;
  scale: number;
}

export function parseVPipeDim(record: VendorRecord, reasons: Map<string, number>): VPipeDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.vpipedim_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      bump(reasons, 'vendor.tch.vpipedim_cipher_unsupported');
      return null;
    }
    // TDbSymbWithText: style handle (handle stream) + text height.
    main.readBitDouble();
    if (symbolVersion >= 2) {
      main.readBitDouble();
      // second hard-pointer handle, handle stream only
    }
    main.readBitShort(); // colour index
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.vpipedim_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.vpipedim_cipher_unsupported');
        return null;
      }
    }
    const dimType = main.readBitShort();
    const subType = main.readBitShort();
    const start = main.read3BitDouble();
    const turn = main.read3BitDouble();
    const direction = main.read3BitDouble();
    const first = main.readBitDouble();
    const second = main.readBitDouble();
    // soft-pointer handle is in the handle stream
    const label = streams.text.next();
    if (![start.x, start.y, start.z, turn.x, turn.y, turn.z,
      direction.x, direction.y, direction.z, first, second].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.vpipedim_geometry_invalid');
      return null;
    }
    return { version, dimType, subType, start, turn, direction, first, second, label, scale };
  } catch {
    bump(reasons, 'vendor.tch.vpipedim_layout');
    return null;
  }
}

export function vPipeDimPrimitives(data: VPipeDimData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  const span = Math.hypot(data.turn.x - data.start.x, data.turn.y - data.start.y);
  if (span > 1e-9) out.push({ kind: 0, points: [data.start, data.turn] });
  if (data.label) {
    out.push({
      kind: 4, text: data.label, origin: { ...data.start },
      height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
    });
  }
  if (out.length === 0) bump(reasons, 'vendor.tch.vpipedim_no_display');
  return out;
}