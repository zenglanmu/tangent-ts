// Shared base-14 `TDbPipeNode` + `TDbEquipment` reader.
//
// Serialization layout (fixtures) T30:
//  - `TDbPipeNode::dwgInFields` (): version < 2, one byte field,
//    interface count and per-interface `TPipeInterface::DwgInFields`, then one
//    plain string.
//  - `TDbEquipment::dwgInFields` (): version < 6. The T30
//    save-version-21 fixture uses the version-5 branch: data version, two hard
//    pointers, class name string, two point3d fields, direction, a double, a
//    boolean, a byte, two doubles, then four doubles + boolean for versions
//    > 1 / > 2, and two bytes + one hard pointer + one byte for version > 4.
//
// Handle stream order: shared base handle slot, per-interface soft pointer,
// then the equipment hard pointers in field order (+0x1a0, +0x1b0, and
// +0x1a8 for version > 4).

import type { Point3 } from '../../core/bit-reader.ts';
import { reader } from '../../core/bit-reader.ts';
import { openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { Base14Reader } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import type { VendorRecord } from '../../abi/types.ts';

export interface EquipmentBaseInterface {
  version: number;
  fields: number[];
  name: string;
  point: Point3;
  vector: Point3;
}

export interface TdbEquipmentBase14 {
  nodeVersion: number;
  nodeField: number;
  interfaces: EquipmentBaseInterface[];
  nodeName: string;
  version: number;
  dataVersion: number;
  handleA: bigint;
  handleB: bigint;
  handleC: bigint;
  name: string;
  at: Point3;
  point2: Point3;
  direction: Point3;
  scale: number;
  flag: boolean;
  mirror: number;
  double1: number;
  double2: number;
  extra: number[];
  flag2: boolean;
  byte254: number;
  byte255: number;
  byte256: number;
  scaleFactor: number;
}

const MAX_POINT = 1e12;

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(value =>
    Number.isFinite(value) && Math.abs(value) <= MAX_POINT);
}

export function parseTdbEquipmentBase14(
  record: VendorRecord,
  stream: Base14Reader,
  reasons: Map<string, number>,
): TdbEquipmentBase14 | null {
  const main = stream.main;
  const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  try {
    handles.readHandle(record.handle); // shared base handle slot
    const nodeVersion = main.readByte();
    if (nodeVersion >= 2) {
      bump(reasons, 'vendor.tch.equipment_base14_node_version');
      return null;
    }
    const nodeField = main.readByte();
    const count = main.readByte();
    if (count > 64) {
      bump(reasons, 'vendor.tch.equipment_base14_layout');
      return null;
    }
    const interfaces: EquipmentBaseInterface[] = [];
    for (let index = 0; index < count; index += 1) {
      const version = main.readByte();
      if (version > 2) {
        bump(reasons, 'vendor.tch.equipment_base14_interface_version');
        return null;
      }
      const fields: number[] = [];
      for (let field = 0; field < 4; field += 1) fields.push(main.readByte());
      const name = stream.nextPlain();
      handles.readHandle(record.handle);
      const point = main.read3BitDouble();
      const vector = main.read3BitDouble();
      interfaces.push({ version, fields, name, point, vector });
    }
    const nodeName = stream.nextPlain();
    const version = main.readByte();
    if (version !== 5) {
      bump(reasons, 'vendor.tch.equipment_base14_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.equipment_base14_unsupported_version');
      return null;
    }
    const handleA = handles.readHandle(record.handle);
    const handleB = handles.readHandle(record.handle);
    const name = stream.nextPlain();
    const at = readBase14Point3d(main, dataVersion);
    const point2 = readBase14Point3d(main, dataVersion);
    const direction = readBase14Point3d(main, dataVersion);
    const scale = stream.nextDouble();
    const flag = stream.nextInt() !== 0;
    const mirror = stream.nextInt();
    const double1 = stream.nextDouble();
    const double2 = stream.nextDouble();
    const extra: number[] = [];
    let flag2 = false;
    for (let index = 0; index < 4; index += 1) extra.push(stream.nextDouble());
    if (version > 2) flag2 = stream.nextInt() !== 0;
    let byte254 = 0;
    let byte255 = 0;
    let byte256 = 0;
    let handleC = 0n;
    if (version > 4) {
      byte254 = stream.nextInt();
      byte255 = stream.nextInt();
      handleC = handles.readHandle(record.handle);
      byte256 = stream.nextInt();
    }
    if (![scale, double1, double2, ...extra].every(Number.isFinite) ||
        !Number.isInteger(mirror) || mirror < 0 || mirror > 255 ||
        ![byte254, byte255, byte256].every(value =>
          Number.isInteger(value) && value >= -128 && value <= 255) ||
        ![at, point2, direction].every(finitePoint) ||
        !interfaces.every(item => finitePoint(item.point) && finitePoint(item.vector))) {
      bump(reasons, 'vendor.tch.equipment_base14_fields');
      return null;
    }
    return {
      nodeVersion, nodeField, interfaces, nodeName,
      version, dataVersion, handleA, handleB, handleC, name,
      at, point2, direction, scale, flag, mirror, double1, double2,
      extra, flag2, byte254, byte255, byte256,
      scaleFactor: stream.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equipment_base14_layout');
    return null;
  }
}

/** Open a base-14 record and consume the shared TDbEquipment base. */
export function openTdbEquipmentBase14(
  record: VendorRecord,
  reasons: Map<string, number>,
): { stream: Base14Reader; base: TdbEquipmentBase14 } | null {
  try {
    const stream = openBase14(record);
    const base = parseTdbEquipmentBase14(record, stream, reasons);
    return base ? { stream, base } : null;
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equipment_base14_layout');
    return null;
  }
}
