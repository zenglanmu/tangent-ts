// `TCH_WATERALLOT` (TDbWaterAllot, tch_pipewire ).
//
// THDbEquipment base then class version 2. The T30 version>=2 branch reads
// the class field byte, the class-version selector byte, the global
// save-version byte (21), then encrypted byte + four doubles + byte. The
// latter three values live in the text stream.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { equipmentBasePrimitives, parseEquipmentBase14 } from '../hvac/equipment-base.ts';
import type { EquipmentBaseData } from '../hvac/equipment-base.ts';

export interface WaterAllotData {
  base: EquipmentBaseData;
  byte1: number;
  values: number[];
  byte2: number;
  classVersion: number;
  selector: number;
  saveVersion: number;
  base14: number;
}

export function parseWaterAllot(
  record: VendorRecord,
  reasons: Map<string, number>,
): WaterAllotData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.waterallot_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const base = parseEquipmentBase14(record, stream, reasons);
    if (!base) return null;
    const main = stream.main;
    const classVersion = main.readByte();
    if (classVersion !== 2) {
      bump(reasons, 'vendor.tch.waterallot_unsupported_version');
      return null;
    }
    const selector = main.readByte();
    const saveVersion = main.readByte();
    if (saveVersion < 17) {
      bump(reasons, 'vendor.tch.waterallot_unsupported_version');
      return null;
    }
    const byte1 = stream.nextInt();
    const values = [
      stream.nextDouble(), stream.nextDouble(),
      stream.nextDouble(), stream.nextDouble(),
    ];
    const byte2 = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.waterallot_layout');
      return null;
    }
    if (!values.every(Number.isFinite) || !Number.isInteger(byte1) ||
        !Number.isInteger(byte2) || byte1 < 0 || byte1 > 255 || byte2 < 0 || byte2 > 255) {
      bump(reasons, 'vendor.tch.waterallot_geometry_invalid');
      return null;
    }
    return {
      base, byte1, values, byte2,
      classVersion, selector, saveVersion, base14: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.waterallot_layout');
    return null;
  }
}

export function waterAllotPrimitives(
  data: WaterAllotData,
  reasons: Map<string, number>,
): Primitive[] {
  return equipmentBasePrimitives(data.base, reasons);
}
