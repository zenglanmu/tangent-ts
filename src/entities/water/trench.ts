// `TCH_TRENCH`: cable trench (TDbCableTrench, tch_pipewire ).
//
// TDbPipePrototype (version 1) + TDbPipe version<5 + TDbPipeCanal version<3 +
// TDbCableTrench version<3. The prototype start/end form the trench run; the
// first canal/trench double is used as the plan width (fallback 100).

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface TrenchData { start: Point3; end: Point3; width: number; version: number; scale: number }

export function parseTrench(record: VendorRecord, reasons: Map<string, number>): TrenchData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const prototypeVersion = main.readByte();
    if (prototypeVersion < 1 || prototypeVersion > 3) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    if (prototypeVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.trench_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    main.readByte(); main.readByte(); main.readByte();
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    main.readBitDouble();
    streams.text.next();
    main.readByte(); main.readByte();
    const list1 = main.readByte();
    if (list1 > 128) {
      bump(reasons, 'vendor.tch.trench_layout');
      return null;
    }
    main.readByte();
    const list2 = main.readByte();
    if (list2 > 128) {
      bump(reasons, 'vendor.tch.trench_layout');
      return null;
    }
    main.readBitDouble(); main.read3BitDouble(); main.readBit();
    const pipeVersion = main.readByte();
    if (pipeVersion < 1 || pipeVersion > 4) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    if (pipeVersion >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.trench_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    main.readBitShort();
    streams.text.next();
    const widthCandidate = main.readBitDouble();
    main.readBitDouble();
    if (pipeVersion > 1) {
      main.readBitDouble();
      streams.text.next();
    }
    const canalVersion = main.readByte();
    if (canalVersion < 1 || canalVersion > 2) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    main.readBitDouble(); main.readBitShort(); main.readBitShort();
    streams.text.next();
    const trenchVersion = main.readByte();
    if (trenchVersion < 1 || trenchVersion > 2) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    const width = main.readBitDouble();
    main.readBitShort(); main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    main.readBitShort(); main.readBitDouble();
    streams.text.next(); streams.text.next();
    if (![start.x, start.y, start.z, end.x, end.y, end.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.trench_geometry_invalid');
      return null;
    }
    const finalWidth = Number.isFinite(width) && width > 0 ? width : (Number.isFinite(widthCandidate) && widthCandidate > 0 ? widthCandidate : 100);
    return { start, end, width: finalWidth, version: trenchVersion, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.trench_layout');
    return null;
  }
}

export function trenchPrimitives(data: TrenchData, reasons: Map<string, number>): Primitive[] {
  const dx = data.end.x - data.start.x; const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) {
    const half = data.width / 2; const p = data.start;
    return [
      { kind: 0, points: [{ x: p.x - half, y: p.y, z: p.z }, { x: p.x + half, y: p.y, z: p.z }] },
      { kind: 0, points: [{ x: p.x, y: p.y - half, z: p.z }, { x: p.x, y: p.y + half, z: p.z }] },
    ];
  }
  const ux = dx / length; const uy = dy / length;
  const nx = -uy * data.width / 2; const ny = ux * data.width / 2;
  const p = (along: number, side: number): Point3 => ({
    x: data.start.x + ux * along + nx * side,
    y: data.start.y + uy * along + ny * side,
    z: data.start.z,
  });
  return [{ kind: 0, points: [p(0, 1), p(length, 1), p(length, -1), p(0, -1), p(0, 1)] }];
}
