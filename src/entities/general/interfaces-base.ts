// Shared base-14 `TDbInterfacesObj` and its equipment/fitting/part wrappers.
//
// Serialization layout (fixtures) T30:
//  - `TDbInterfacesObj::dwgInFields` (): TDbCurveEntity base,
//    BitShort version < 4; version >= 2 reads a data-version byte, two hard
//    pointers (+0x150/+0x158) and, for version 3, an encrypted int8 + int16.
//  - `TDbEquipmentBase` / `TDbPartBase` (): the
//    interfaces base, a BitShort version < 4, a data-version byte and one
//    soft-pointer handle (+0x150 object reference).
//  - `TDbFittingBase` (): same, plus a mode-0 encrypted trailing
//    value after its extra version byte.
//
// `ExplodeOrDraw2d` delegates to the referenced entity (+0x150), which is not
// resolved by the vendor plugin (it only receives the vendor record stream), so
// the display builder is empty and reports `interface_reference_only`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { reader } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export type InterfacesBaseKind = 'interfaces' | 'equipment' | 'fitting' | 'part';

export interface InterfacesBaseData {
  kind: InterfacesBaseKind;
  version: number;
  dataVersion: number;
  handleA: bigint;
  handleB: bigint;
  fieldByte: number;
  fieldShort: number;
  subVersion: number;
  subDataVersion: number;
  subHandle: bigint;
  extraVersion: number;
  extraValue: number;
  extraValue2: number;
  scale: number;
  base: number;
}

export function parseInterfacesBase(
  record: VendorRecord,
  reasons: Map<string, number>,
  kind: InterfacesBaseKind,
): InterfacesBaseData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.interfaces_base_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readBitShort();
    if (version !== 3) {
      bump(reasons, 'vendor.tch.interfaces_base_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.interfaces_base_unsupported_version');
      return null;
    }
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    handles.readHandle(record.handle); // shared base handle slot
    const handleA = handles.readHandle(record.handle);
    const handleB = handles.readHandle(record.handle);
    const fieldByte = stream.nextInt();
    const fieldShort = stream.nextInt();
    let subVersion = 0;
    let subDataVersion = 0;
    let subHandle = 0n;
    let extraVersion = 0;
    let extraValue = 0;
    let extraValue2 = 0;
    if (kind !== 'interfaces') {
      subVersion = main.readBitShort();
      if (subVersion !== 3) {
        bump(reasons, 'vendor.tch.interfaces_base_sub_version');
        return null;
      }
      subDataVersion = main.readByte();
      if (subDataVersion < 17) {
        bump(reasons, 'vendor.tch.interfaces_base_sub_version');
        return null;
      }
      subHandle = handles.readHandle(record.handle);
      if (kind === 'fitting') {
        extraVersion = main.readByte();
        if (extraVersion < 17) {
          bump(reasons, 'vendor.tch.interfaces_base_sub_version');
          return null;
        }
        extraValue = stream.nextIntForMode(0);
        extraValue2 = stream.nextIntForMode(0);
      }
    }
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.interfaces_base_layout');
      return null;
    }
    if (!Number.isInteger(fieldByte) || !Number.isInteger(fieldShort) ||
        !Number.isInteger(extraVersion) || !Number.isInteger(extraValue) ||
        !Number.isInteger(extraValue2)) {
      bump(reasons, 'vendor.tch.interfaces_base_fields');
      return null;
    }
    return {
      kind, version, dataVersion, handleA, handleB, fieldByte, fieldShort,
      subVersion, subDataVersion, subHandle, extraVersion, extraValue,
      extraValue2,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.interfaces_base_layout');
    return null;
  }
}

export function interfacesBasePrimitives(
  data: InterfacesBaseData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, data.handleA !== 0n
    ? 'vendor.tch.interface_reference_only'
    : 'vendor.tch.interfaces_base_no_display');
  return [];
}
