// `TCH_FAN` (TDbFan) and `TCH_FANCOIL` (TDbFanCoil).
//
// THDbEquipment base then a class version (<3): version < 2 stores four
// doubles directly; version >= 2 reads a data-version byte and four encrypted
// doubles. The T30 generated fixture is class version 2 (data version 21).

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { equipmentBasePrimitives, parseEquipmentBase14 } from './equipment-base.ts';
import type { EquipmentBaseData } from './equipment-base.ts';

export interface FanData {
  base: EquipmentBaseData;
  values: number[];
  classVersion: number;
  dataVersion: number;
  base14: number;
}

export function parseFan(
  record: VendorRecord,
  reasons: Map<string, number>,
): FanData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.fan_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const base = parseEquipmentBase14(record, stream, reasons);
    if (!base) return null;
    const main = stream.main;
    const classVersion = main.readByte();
    if (classVersion < 1 || classVersion > 2) {
      bump(reasons, 'vendor.tch.fan_unsupported_version');
      return null;
    }
    let dataVersion = 0;
    const values: number[] = [];
    if (classVersion < 2) {
      for (let index = 0; index < 4; index += 1) values.push(main.readBitDouble());
    } else {
      dataVersion = main.readByte();
      if (dataVersion < 17) {
        bump(reasons, 'vendor.tch.fan_unsupported_version');
        return null;
      }
      for (let index = 0; index < 4; index += 1) values.push(stream.nextDouble());
    }
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.fan_layout');
      return null;
    }
    if (!values.every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.fan_geometry_invalid');
      return null;
    }
    return { base, values, classVersion, dataVersion, base14: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.fan_layout');
    return null;
  }
}

export function fanPrimitives(data: FanData, reasons: Map<string, number>): Primitive[] {
  return equipmentBasePrimitives(data.base, reasons);
}
