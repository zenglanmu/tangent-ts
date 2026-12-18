// `TCH_PUMP`: pump (TDbPump, tch_pipewire ).
//
// TDbPump = TDbEquipment (TDbPipeNode + version <6 fields) + pump version <3
// (four strings followed by six doubles). Base-4 legacy records are supported.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface PumpData {
  start: Point3;
  end: Point3;
  width: number;
  version: number;
  scale: number;
}

export function parsePump(record: VendorRecord, reasons: Map<string, number>): PumpData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const equipmentVersion = main.readByte();
    if (equipmentVersion < 1 || equipmentVersion > 5) {
      bump(reasons, 'vendor.tch.pump_unsupported_version');
      return null;
    }
    if (equipmentVersion >= 4) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pump_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pump_unsupported_version');
      return null;
    }
    // two hard-pointer handles live in the handle stream
    streams.text.next();
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    main.read3BitDouble(); // direction
    const widthCandidate = main.readBitDouble();
    main.readBit(); // boolean
    main.readByte();
    main.readBitDouble();
    main.readBitDouble();
    if (equipmentVersion >= 2) {
      for (let index = 0; index < 4; index += 1) main.readBitDouble();
      if (equipmentVersion > 2) main.readBit();
    }
    const version = main.readByte();
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.pump_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.pump_unsupported_version');
      return null;
    }
    for (let index = 0; index < 4; index += 1) streams.text.next();
    for (let index = 0; index < 6; index += 1) main.readBitDouble();
    if (![start.x, start.y, start.z, end.x, end.y, end.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pump_geometry_invalid');
      return null;
    }
    const width = Number.isFinite(widthCandidate) && widthCandidate > 0 ? widthCandidate : 300;
    return { start, end, width, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pump_layout');
    return null;
  }
}

export function pumpPrimitives(data: PumpData, reasons: Map<string, number>): Primitive[] {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) {
    const half = Math.max(data.width, 100) / 2;
    const p = data.start;
    return [
      { kind: 0, points: [{ x: p.x - half, y: p.y, z: p.z }, { x: p.x + half, y: p.y, z: p.z }] },
      { kind: 0, points: [{ x: p.x, y: p.y - half, z: p.z }, { x: p.x, y: p.y + half, z: p.z }] },
    ];
  }
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * data.width / 2;
  const ny = ux * data.width / 2;
  const p = (along: number, side: number): Point3 => ({
    x: data.start.x + ux * along + nx * side,
    y: data.start.y + uy * along + ny * side,
    z: data.start.z,
  });
  return [{ kind: 0, points: [p(0, 1), p(length, 1), p(length, -1), p(0, -1), p(0, 1)] }];
}