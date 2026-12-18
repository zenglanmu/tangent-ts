// `TCH_PIPELABEL`: pipe label (TDbPipeLabel, tch_pipewire ).
//
// TDbPipeAttachment + TLabelStyle + version<3 (three doubles, one byte) + label.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface PipeLabelData {
  point: Point3;
  direction: Point3;
  label: string;
  version: number;
  scale: number;
}

export function parsePipeLabel(record: VendorRecord, reasons: Map<string, number>): PipeLabelData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const attachmentVersion = main.readByte();
    if (attachmentVersion < 1 || attachmentVersion > 2) {
      bump(reasons, 'vendor.tch.pipelabel_unsupported_version');
      return null;
    }
    if (attachmentVersion === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipelabel_cipher_unsupported');
        return null;
      }
    }
    main.readByte();
    const point = main.read3BitDouble();
    const direction = main.read3BitDouble();
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.pipelabel_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipelabel_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pipelabel_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble();
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.pipelabel_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pipelabel_cipher_unsupported');
        return null;
      }
    }
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    main.readByte();
    const label = streams.text.next();
    if (![point.x, point.y, point.z, direction.x, direction.y, direction.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pipelabel_geometry_invalid');
      return null;
    }
    return { point, direction, label, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipelabel_layout');
    return null;
  }
}

export function pipeLabelPrimitives(data: PipeLabelData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { ...data.point },
    height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
  });
  const length = Math.hypot(data.direction.x, data.direction.y);
  if (length > 1e-9) out.push({
    kind: 0, points: [data.point, {
      x: data.point.x + data.direction.x, y: data.point.y + data.direction.y, z: data.point.z + data.direction.z,
    }],
  });
  if (out.length === 0) bump(reasons, 'vendor.tch.pipelabel_no_display');
  return out;
}
