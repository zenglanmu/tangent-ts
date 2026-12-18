// Shared base for `TCH_FAN` / `TCH_FANCOIL` / `TCH_WATERALLOT`
// (THDbEquipment = TDbPipeNode + TLabelStyle + version-2 fields).
//
// Serialization layout (fixtures) T30:
//  - TDbPipeNode::dwgInFields (): version < 2, one byte field,
//    interface count, per-interface TPipeInterface::DwgInFields, then a
//    trailing string.
//  - TLabelStyle::dwgInFields (): version < 4; version >= 2 reads a
//    data-version byte, one handle and two doubles encrypted with explicit
//    mode 0 (`TDReadItem<TgDataEncrypt>(..., 0, ...)`).
//  - THDbEquipment::dwgInFields (): version < 3; version 2 reads
//    a data-version byte, three hard pointers, three point3d fields, a
//    direction, three sizes, a flag byte, a plain label string, the draw-label
//    bool, a double and a mode byte.
//
// `ExplodeOrDraw2d` inserts the 2D block referenced by block2d at `location`
// with the direction-derived rotation and `GetInsert2dScale` (sizes divided by
// the block's own extents; the plugin does not know those extents, so it uses
// the stored sizes directly and reports the assumption), draws one line per
// pipe interface (`point` → `point + vector`) and, when `drawLabel` is set,
// places the label text.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { reader } from '../../core/bit-reader.ts';
import { base14Encryption, openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { Base14Reader } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { text } from '../../core/geometry.ts';

export interface EquipmentInterface {
  version: number;
  fields: number[];
  name: string;
  point: Point3;
  vector: Point3;
  extraName: string;
}

export interface EquipmentBaseData {
  pipeNodeVersion: number;
  pipeNodeField: number;
  interfaces: EquipmentInterface[];
  pipeNodeName: string;
  labelVersion: number;
  labelDataVersion: number;
  labelTextHeight: number;
  labelSecond: number;
  equipmentVersion: number;
  dataVersion: number;
  block2d: bigint;
  block3d: bigint;
  auxHandle: bigint;
  location: Point3;
  point2: Point3;
  point3: Point3;
  direction: Point3;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  flags: number;
  label: string;
  drawLabel: boolean;
  angle: number;
  mode: number;
  scale: number;
}

const MAX_POINT = 1e12;

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(value =>
    Number.isFinite(value) && Math.abs(value) <= MAX_POINT);
}

/**
 * Consume the THDbEquipment base of a base-14 record, including the handles
 * (shared base, interface slots, label style, then block2d/block3d/aux).
 */
export function parseEquipmentBase14(
  record: VendorRecord,
  stream: Base14Reader,
  reasons: Map<string, number>,
): EquipmentBaseData | null {
  const main = stream.main;
  const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  try {
    // Shared TEntityBase handle slot (the same leading slot watertank/sumppit
    // consume before their class handles).
    handles.readHandle(record.handle);

    const pipeNodeVersion = main.readByte();
    if (pipeNodeVersion >= 2) {
      bump(reasons, 'vendor.tch.equipment_base_node_version');
      return null;
    }
    const pipeNodeField = main.readByte();
    const count = main.readByte();
    if (count > 64) {
      bump(reasons, 'vendor.tch.equipment_base_layout');
      return null;
    }
    const interfaces: EquipmentInterface[] = [];
    for (let index = 0; index < count; index += 1) {
      const version = main.readByte();
      if (version > 2) {
        bump(reasons, 'vendor.tch.equipment_base_interface_version');
        return null;
      }
      const fields: number[] = [];
      for (let field = 0; field < 4; field += 1) fields.push(main.readByte());
      const name = stream.nextPlain();
      handles.readHandle(record.handle);
      const point = main.read3BitDouble();
      const vector = main.read3BitDouble();
      const extraName = version >= 2 ? stream.nextPlain() : '';
      interfaces.push({ version, fields, name, point, vector, extraName });
    }
    const pipeNodeName = stream.nextPlain();

    // TLabelStyle
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.equipment_base_label_version');
      return null;
    }
    let labelDataVersion = 0;
    let labelTextHeight: number;
    let labelSecond: number;
    handles.readHandle(record.handle);
    if (labelVersion < 2) {
      labelTextHeight = main.readBitDouble();
      labelSecond = main.readBitDouble();
    } else {
      labelDataVersion = main.readByte();
      if (labelDataVersion < 17) {
        bump(reasons, 'vendor.tch.equipment_base_label_version');
        return null;
      }
      labelTextHeight = stream.nextDoubleForMode(0);
      labelSecond = stream.nextDoubleForMode(0);
    }

    // THDbEquipment
    const equipmentVersion = main.readByte();
    if (equipmentVersion !== 2) {
      bump(reasons, 'vendor.tch.equipment_base_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.equipment_base_unsupported_version');
      return null;
    }
    const block2d = handles.readHandle(record.handle);
    const block3d = handles.readHandle(record.handle);
    const auxHandle = handles.readHandle(record.handle);
    const location = readBase14Point3d(main, dataVersion);
    const point2 = readBase14Point3d(main, dataVersion);
    const point3 = readBase14Point3d(main, dataVersion);
    const direction = readBase14Point3d(main, dataVersion);
    const sizeX = stream.nextDouble();
    const sizeY = stream.nextDouble();
    const sizeZ = stream.nextDouble();
    const flags = stream.nextInt();
    const label = stream.nextPlain();
    const drawLabel = stream.nextInt() !== 0;
    const angle = stream.nextDouble();
    const mode = stream.nextInt();
    if (![labelTextHeight, labelSecond, sizeX, sizeY, sizeZ, angle].every(Number.isFinite) ||
        !Number.isInteger(flags) || !Number.isInteger(mode) ||
        ![location, point2, point3, direction].every(finitePoint)) {
      bump(reasons, 'vendor.tch.equipment_base_fields');
      return null;
    }
    return {
      pipeNodeVersion, pipeNodeField, interfaces, pipeNodeName,
      labelVersion, labelDataVersion, labelTextHeight, labelSecond,
      equipmentVersion, dataVersion,
      block2d, block3d, auxHandle,
      location, point2, point3, direction,
      sizeX, sizeY, sizeZ, flags, label, drawLabel, angle, mode,
      scale: stream.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equipment_base_layout');
    return null;
  }
}

/** Build the shared THDbEquipment display primitives. */
export function equipmentBasePrimitives(
  base: EquipmentBaseData,
  reasons: Map<string, number>,
): Primitive[] {
  const out: Primitive[] = [];
  if (base.block2d !== 0n) {
    if (!(base.sizeX > 0) || !(base.sizeY > 0)) {
      bump(reasons, 'vendor.tch.equipment_base_block_missing');
    } else {
      const rotation = Math.hypot(base.direction.x, base.direction.y) > 1e-9
        ? Math.atan2(base.direction.y, base.direction.x)
        : 0;
      // GetInsert2dScale divides the size by the referenced block's extents.
      // The primitive protocol carries no extents lookup, so use the stored
      // sizes as unit-extents scale factors and flag the assumption.
      const scaleX = (base.flags & 2) !== 0 ? -base.sizeX : base.sizeX;
      const scaleY = (base.flags & 1) !== 0 ? -base.sizeY : base.sizeY;
      if (![rotation, scaleX, scaleY].every(Number.isFinite)) {
        bump(reasons, 'vendor.tch.equipment_base_geometry_invalid');
        return out;
      }
      out.push({
        kind: 5,
        block: base.block2d,
        origin: { ...base.location },
        scale: { x: scaleX, y: scaleY, z: 1 },
        rotation,
      });
      bump(reasons, 'vendor.tch.equipment_base_block_scale_assumed_unit');
    }
  } else {
    bump(reasons, 'vendor.tch.equipment_base_block_missing');
  }
  for (const item of base.interfaces) {
    const end = {
      x: item.point.x + item.vector.x,
      y: item.point.y + item.vector.y,
      z: item.point.z + item.vector.z,
    };
    if (!finitePoint(item.point) || !finitePoint(end)) {
      bump(reasons, 'vendor.tch.equipment_base_geometry_invalid');
      continue;
    }
    out.push({ kind: 0, points: [item.point, end] });
  }
  if (base.drawLabel && base.label.trim().length > 0) {
    const same = Math.hypot(
      base.point2.x - base.point3.x,
      base.point2.y - base.point3.y,
      base.point2.z - base.point3.z,
    ) <= 1e-9;
    const at = same ? base.location : base.point2;
    const height = base.labelTextHeight > 0 ? base.labelTextHeight : 3.5;
    if (finitePoint(at) && Number.isFinite(height) && Number.isFinite(base.angle)) {
      out.push(text(at.x, at.y, at.z, height, base.angle, base.label, 7, 0));
      bump(reasons, 'vendor.tch.equipment_base_label_approx');
    }
  }
  return out;
}

/** Encryption selector exported for tests (mode 0 nested label style). */
export const EQUIPMENT_LABEL_ENCRYPTION = base14Encryption(0);
