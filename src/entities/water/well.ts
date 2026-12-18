// `TCH_WELL`: well (TDbWell, tch_pipewire ).
//
// TDbEquipment (TDbPipeNode + version<6 fields) + TLabelStyle + well
// version<4: a label string, point3d, three doubles, a boolean and a handle.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface WellData {
  point: Point3;
  radius: number;
  label: string;
  version: number;
  scale: number;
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
    // two hard-pointer handles in the handle stream
    streams.text.next();
    main.read3BitDouble(); main.read3BitDouble();
    main.read3BitDouble();
    main.readBitDouble();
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
    main.readBitDouble(); main.readBitDouble();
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
    const point = main.read3BitDouble();
    const radiusCandidate = main.readBitDouble();
    main.readBitDouble(); main.readBitDouble();
    main.readBit();
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.well_geometry_invalid');
      return null;
    }
    const radius = radiusCandidate > 0 && Number.isFinite(radiusCandidate) ? radiusCandidate : 100;
    return { point, radius, label, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.well_layout');
    return null;
  }
}

export function wellPrimitives(data: WellData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [{
    kind: 3, cx: data.point.x, cy: data.point.y, cz: data.point.z, radius: data.radius,
  }];
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { ...data.point },
    height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
  });
  return out;
}
