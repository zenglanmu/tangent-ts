// `TCH_WELL`: well symbol and vertical shaft.
//
// Plan display: the equipment symbol block plus the stored label. Spatial
// display: an octagonal shaft between the two stored elevation values; the
// block scale and label height come from the shared equipment/label fields.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface WellData {
  /** Equipment insertion point; the plan symbol is drawn here. */
  point: Point3;
  /** Stored label point; older semantic rows may omit it and reuse `point`. */
  labelPoint?: Point3;
  /** Half-width of the vertical shaft; the plan block scale is twice this. */
  radius: number;
  label: string;
  /** Stored label text height. */
  labelHeight?: number;
  /** Plan symbol block handle (0 when the record carries no handle stream). */
  block2d?: bigint;
  /** Plan symbol rotation in radians. */
  rotation?: number;
  /** Raw lower and upper elevation fields. */
  bottom?: number;
  top?: number;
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
    // A truncated or absent handle stream leaves the block reference at 0.
  }
  return out;
}

export function parseWell(record: VendorRecord, reasons: Map<string, number>): WellData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const equipmentVersion = main.readByte();
    if (equipmentVersion < 1 || equipmentVersion > 3) {
      bump(reasons, 'vendor.tch.well_unsupported_version');
      return null;
    }
    // Equipment symbol name, insertion point, second point, direction, scale,
    // flag, mirror byte, two doubles and optional version tail.
    streams.text.next();
    const at = main.read3BitDouble();
    main.read3BitDouble();
    const direction = main.read3BitDouble();
    const equipmentScale = main.readBitDouble();
    main.readBit();
    main.readByte();
    main.readBitDouble(); main.readBitDouble();
    if (equipmentVersion >= 2) {
      for (let index = 0; index < 4; index += 1) main.readBitDouble();
      if (equipmentVersion > 2) main.readBit();
    }
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.well_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.well_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.well_unsupported_version');
      return null;
    }
    const labelHeight = main.readBitDouble();
    main.readBitDouble();
    const version = main.readByte();
    if (version < 1 || version > 3) {
      bump(reasons, 'vendor.tch.well_unsupported_version');
      return null;
    }
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.well_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.well_unsupported_version');
      return null;
    }
    const label = streams.text.next();
    const labelPoint = main.read3BitDouble();
    const bottom = main.readBitDouble();
    const top = main.readBitDouble();
    main.readBitDouble();
    main.readBit();
    if (![at.x, at.y, at.z, direction.x, direction.y, direction.z,
      labelPoint.x, labelPoint.y, labelPoint.z, equipmentScale, bottom, top]
      .every(Number.isFinite) || !(base.scale > 0) || !(equipmentScale > 0)) {
      bump(reasons, 'vendor.tch.well_geometry_invalid');
      return null;
    }
    const radius = base.scale * equipmentScale * 0.5;
    const handleSlots = readHandleSlots(record);
    const block2d = handleSlots.length >= 4 ? handleSlots[handleSlots.length - 4] : 0n;
    let rotation = Math.atan2(direction.y, direction.x);
    if (!Number.isFinite(rotation)) rotation = 0;
    if (rotation < 0) rotation += Math.PI * 2;
    return {
      point: at, labelPoint, radius, label,
      labelHeight: labelHeight > 0 && Number.isFinite(labelHeight) ? labelHeight : 2.5,
      block2d, rotation, bottom, top,
      version, scale: base.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.well_layout');
    return null;
  }
}

export function wellPrimitives(data: WellData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  const blockScale = data.radius * 2;
  out.push({
    kind: 5,
    block: data.block2d ?? 0n,
    origin: { x: data.point.x, y: data.point.y, z: 0 },
    scale: { x: blockScale, y: blockScale, z: blockScale },
    rotation: data.rotation ?? 0,
  });
  if (data.label) {
    const labelPoint = data.labelPoint ?? data.point;
    out.push({
      kind: 4, text: data.label, origin: { x: labelPoint.x, y: labelPoint.y, z: 0 },
      height: data.labelHeight ?? 2.5, rotation: 0, wrapWidth: 0, attachment: 5,
    });
  }
  return out;
}
