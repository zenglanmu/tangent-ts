// `TCH_AIRLETS`: air vent/airlet (TDbAirLets, tch_pipewire ).
//
// THDbEquipment (TDbPipeNode + TLabelStyle + version<3 fields) then the
// airlets version<3 and its five doubles.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from '../water/pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface AirLetsData {
  point: Point3;
  radius: number;
  label: string;
  version: number;
  scale: number;
}

export function parseAirLets(record: VendorRecord, reasons: Map<string, number>): AirLetsData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.airlets_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.airlets_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.airlets_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble();
    const equipmentVersion = main.readByte();
    if (equipmentVersion < 1 || equipmentVersion > 2) {
      bump(reasons, 'vendor.tch.airlets_unsupported_version');
      return null;
    }
    if (equipmentVersion === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.airlets_cipher_unsupported');
        return null;
      }
    }
    // three hard-pointer handles in the handle stream
    const p1 = main.read3BitDouble();
    main.read3BitDouble(); main.read3BitDouble();
    main.read3BitDouble(); // direction
    const d1 = main.readBitDouble();
    main.readBitDouble(); main.readBitDouble();
    main.readByte();
    const label = streams.text.next();
    main.readBit();
    main.readBitDouble();
    main.readByte();
    const version = main.readByte();
    if (version < 1 || version > 3) {
      bump(reasons, 'vendor.tch.airlets_unsupported_version');
      return null;
    }
    if (version >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.airlets_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.airlets_unsupported_version');
      return null;
    }
    main.readByte(); // airlets type
    for (let index = 0; index < 5; index += 1) main.readBitDouble();
    if (![p1.x, p1.y, p1.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.airlets_geometry_invalid');
      return null;
    }
    const radius = d1 > 0 && Number.isFinite(d1) ? d1 : 100;
    return { point: p1, radius, label, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.airlets_layout');
    return null;
  }
}

export function airLetsPrimitives(data: AirLetsData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [{
    kind: 3, cx: data.point.x, cy: data.point.y, cz: data.point.z, radius: data.radius,
  }];
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { ...data.point },
    height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
  });
  return out;
}