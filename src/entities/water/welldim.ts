// `TCH_WELLDIM`: well dimension (elevation pair).
//
// Plan display: a span between two stored points, a signed base line driven
// by the stored angle/length, and the two attached-well elevation texts. The
// dimension is plan-only; spatial views hide it.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { WellData } from './well.ts';

export interface WellDimData {
  dimType: number;
  /** Signed base-line length in drawing units; negative flips the base line. */
  value: number;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  /** Stored text height for the elevation pair. */
  textHeight?: number;
  /** Stored base-line angle in radians. */
  baseAngle?: number;
  /** Soft pointer to the well whose two elevation fields are printed. */
  attachedWell?: bigint;
  /** Optional document-level text-to-base ratio override. */
  text2BaseRatio?: number;
  version: number;
  scale: number;
}

function readHandleSlots(record: VendorRecord): bigint[] {
  const out: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8 && out.length < 64) {
      const before = stream.position;
      try {
        out.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    // A truncated or absent handle stream leaves the attached well unresolved.
  }
  return out;
}

export function parseWellDim(record: VendorRecord, reasons: Map<string, number>): WellDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.welldim_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.welldim_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.welldim_unsupported_version');
      return null;
    }
    const textHeight = main.readBitDouble();
    const baseAngle = symbolVersion >= 2 ? main.readBitDouble() : 0;
    main.readBitShort();
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.welldim_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.welldim_cipher_unsupported');
        return null;
      }
    }
    const dimType = main.readBitShort();
    const value = main.readBitDouble();
    const x1 = main.readRawDouble(); const y1 = main.readRawDouble();
    const x2 = main.readRawDouble(); const y2 = main.readRawDouble();
    if (![value, x1, y1, x2, y2, textHeight, baseAngle].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.welldim_geometry_invalid');
      return null;
    }
    const handles = readHandleSlots(record);
    const attachedWell = handles.length > 0 ? handles[handles.length - 1] : undefined;
    return {
      dimType, value,
      p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 },
      textHeight, baseAngle, attachedWell,
      version, scale: base.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.welldim_layout');
    return null;
  }
}

function polar(point: { x: number; y: number }, angle: number, distance: number): { x: number; y: number } {
  return {
    x: point.x + Math.cos(angle) * distance,
    y: point.y + Math.sin(angle) * distance,
  };
}

function formatElevation(value: number, precision: number): string {
  return value.toFixed(precision);
}

export function wellDimPrimitives(
  data: WellDimData,
  reasons: Map<string, number>,
  well?: WellData,
): Primitive[] {
  const out: Primitive[] = [];
  const p1 = { x: data.p1.x, y: data.p1.y, z: 0 };
  const p2 = { x: data.p2.x, y: data.p2.y, z: 0 };
  if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 1e-9) {
    out.push({ kind: 0, points: [p1, p2] });
  }
  const angle = data.baseAngle ?? 0;
  const baseLength = data.scale * data.value;
  const end = polar(data.p2, angle, baseLength);
  if (Math.hypot(end.x - data.p2.x, end.y - data.p2.y) > 1e-9) {
    out.push({ kind: 0, points: [p2, { x: end.x, y: end.y, z: 0 }] });
  }
  if (data.dimType !== 0) {
    bump(reasons, 'vendor.tch.welldim_type_pending');
  } else if (!well) {
    bump(reasons, 'vendor.tch.welldim_well_unresolved');
  } else {
    const textHeight = data.textHeight ?? 0;
    const top = well.top;
    const bottom = well.bottom;
    if (textHeight > 0 && Number.isFinite(textHeight) && data.scale > 0 &&
        top !== undefined && bottom !== undefined &&
        Number.isFinite(top) && Number.isFinite(bottom)) {
      // Document-level text-to-base ratio is not serialized in frames.
      // Meter-unit drawings use 0.5, drawing-unit drawings 1.0.
      const meterUnit = data.scale < 10;
      const ratio = data.text2BaseRatio ?? (meterUnit ? 0.5 : 1.0);
      // Elevation precision is a drawing setting; meter-unit drawings use two
      // decimals here, drawing-unit drawings use three.
      const precision = meterUnit ? 2 : 3;
      const align = data.value < 0 ? 7 : 9;
      const shift = data.scale * ratio * 0.5;
      const shiftAlign = (point: { x: number; y: number }): { x: number; y: number } =>
        polar(point, align === 7 ? angle : angle + Math.PI, shift);
      if (Math.abs(top) > 0.001) {
        const point = shiftAlign(polar({ x: end.x, y: end.y }, angle + Math.PI / 2, data.scale * ratio));
        out.push({
          kind: 4, text: formatElevation(top, precision),
          origin: { x: point.x, y: point.y, z: 0 },
          height: textHeight, rotation: 0, wrapWidth: 0, attachment: align,
        });
      }
      if (Math.abs(bottom) > 0.001) {
        let point = polar({ x: end.x, y: end.y }, angle - Math.PI / 2, data.scale * ratio);
        // The second line sits one standard text extent below the first.
        point = polar(point, angle + Math.PI / 2, -0.85 * textHeight * data.scale);
        point = shiftAlign(point);
        out.push({
          kind: 4, text: formatElevation(bottom, precision),
          origin: { x: point.x, y: point.y, z: 0 },
          height: textHeight, rotation: 0, wrapWidth: 0, attachment: align,
        });
      }
    }
  }
  if (out.length === 0) bump(reasons, 'vendor.tch.welldim_no_display');
  return out;
}
