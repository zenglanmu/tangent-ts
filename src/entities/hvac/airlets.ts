// `TCH_AIRLETS`: air vent/airlet (TDbAirLets).
//
// THDbEquipment (TDbPipeNode + TLabelStyle + version<3 fields) then the
// airlets version<3 and its five doubles.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from '../water/pipe.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface AirLetsData {
  point: Point3;
  radius: number;
  label: string;
  version: number;
  scale: number;
  /** Insert block handle for plan display (`$风口$...` 2D symbol). */
  block2d?: bigint;
  /** Insert block handle for 3D display (`$风口$...` 3D symbol). */
  block3d?: bigint;
  /** Insert scale derived from the stored airlet size. */
  blockScale?: number;
}

function trailingBlockHandles(record: VendorRecord): { block2d: bigint; block3d: bigint } {
  let block2d = 0n;
  let block3d = 0n;
  try {
    if (record.handleBits <= 0) return { block2d, block3d };
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    const values: bigint[] = [];
    while (handles.remaining >= 8) {
      try {
        values.push(handles.readHandle(record.handle));
      } catch {
        break;
      }
    }
    // The equipment base stores the plan and 3D block handles immediately
    // before the trailing auxiliary handle slot.
    if (values.length >= 3) {
      block2d = values[values.length - 3];
      block3d = values[values.length - 2];
    }
  } catch {
    // Missing block handles fall back to the circle display below.
  }
  return { block2d, block3d };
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
    const extra: number[] = [];
    for (let index = 0; index < 5; index += 1) extra.push(main.readBitDouble());
    if (![p1.x, p1.y, p1.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.airlets_geometry_invalid');
      return null;
    }
    const radius = d1 > 0 && Number.isFinite(d1) ? d1 : 100;
    const blockScale = extra[1] > 0 && Number.isFinite(extra[1])
      ? extra[1] / 400
      : radius / 600;
    const { block2d, block3d } = trailingBlockHandles(record);
    return { point: p1, radius, label, version, scale: base.scale, block2d, block3d, blockScale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.airlets_layout');
    return null;
  }
}

export function airLetsPrimitives(data: AirLetsData, reasons: Map<string, number>): Primitive[] {
  const block = data.block2d && data.block2d !== 0n;
  const scale = data.blockScale !== undefined && Number.isFinite(data.blockScale) && data.blockScale > 0
    ? data.blockScale
    : 1;
  const out: Primitive[] = [block ? {
    kind: 5,
    block: data.block2d ?? 0n,
    origin: { x: data.point.x, y: data.point.y, z: 0 },
    scale: { x: scale, y: scale, z: 1 },
    rotation: 0,
  } : {
    kind: 3, cx: data.point.x, cy: data.point.y, cz: data.point.z, radius: data.radius,
  }];
  if (data.label) out.push({
    kind: 4, text: data.label, origin: { ...data.point },
    height: 2.5, rotation: 0, wrapWidth: 0, attachment: 7,
  });
  return out;
}

/** Native 3D airlet symbol block reference; `null` when no block handle is stored. */
export function airLetsSpatialPrimitive(data: AirLetsData): Primitive | null {
  if (!data.block3d || data.block3d === 0n) return null;
  const scale = data.blockScale !== undefined && Number.isFinite(data.blockScale) && data.blockScale > 0
    ? data.blockScale
    : 1;
  const heightScale = Math.round(scale * 100) / 100;
  return {
    kind: 5,
    block: data.block3d,
    origin: { ...data.point },
    scale: { x: scale, y: scale, z: heightScale },
    rotation: 0,
  };
}
