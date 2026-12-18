// `TCH_HEQUIPMENT` (THDbEquipment, T30 ).
//
// The base-14 fixture is the shared THDbEquipment object already used by
// TCH_FAN / TCH_FANCOIL / TCH_WATERALLOT: TDbPipeNode + TLabelStyle +
// version-2 equipment fields. The native 2D draw inserts block2d and draws
// pipe-interface lines/labels; the fixture has block2d=0 and no interfaces.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { parseEquipmentBase14, equipmentBasePrimitives } from './equipment-base.ts';
import type { EquipmentBaseData } from './equipment-base.ts';

export interface HEquipmentData {
  base: EquipmentBaseData;
  classVersion: number;
  base14: number;
}

export function parseHEquipment(
  record: VendorRecord,
  reasons: Map<string, number>,
): HEquipmentData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.hequipment_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const base = parseEquipmentBase14(record, stream, reasons);
    if (!base) return null;
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.hequipment_layout');
      return null;
    }
    return { base, classVersion: base.equipmentVersion, base14: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.hequipment_layout');
    return null;
  }
}

export function hEquipmentPrimitives(
  data: HEquipmentData,
  reasons: Map<string, number>,
): Primitive[] {
  return equipmentBasePrimitives(data.base, reasons);
}
