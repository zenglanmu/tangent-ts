// `TCH_VENTPIPE`: vent pipe (TDbDuct on TDbPipePrototype).
//
// The base-4 records use TDbPipePrototype version 1 followed by TDbDuct
// version <4. This port handles the plain prototype/duct branches; the start
// and end points form the vent run and the first duct double is used as the
// plan width (fallback 100).

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface VentPipeData {
  start: Point3;
  end: Point3;
  width: number;
  version: number;
  scale: number;
}

export function parseVentPipe(record: VendorRecord, reasons: Map<string, number>): VentPipeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const prototypeVersion = main.readByte();
    if (prototypeVersion < 1 || prototypeVersion > 3) {
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    if (prototypeVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.ventpipe_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    main.readByte(); main.readByte(); main.readByte();
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    main.readBitDouble(); // bulge
    streams.text.next();
    main.readByte(); main.readByte();
    const list1 = main.readByte();
    if (list1 > 128) {
      bump(reasons, 'vendor.tch.ventpipe_layout');
      return null;
    }
    main.readByte(); // +0xa0 field
    const list2 = main.readByte();
    if (list2 > 128) {
      bump(reasons, 'vendor.tch.ventpipe_layout');
      return null;
    }
    main.readBitDouble();
    main.read3BitDouble();
    main.readBit();
    const ductVersion = main.readByte();
    if (ductVersion < 1 || ductVersion > 3) {
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    if (ductVersion === 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.ventpipe_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.ventpipe_unsupported_version');
      return null;
    }
    main.readByte();
    const widthCandidate = main.readBitDouble();
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    main.readBitShort();
    streams.text.next();
    main.readBitDouble(); main.readBitDouble();
    const list3 = main.readByte();
    if (list3 > 128) {
      bump(reasons, 'vendor.tch.ventpipe_layout');
      return null;
    }
    if (ductVersion >= 2) {
      main.readByte();
      main.readBitDouble(); main.readBitDouble();
      main.readByte(); main.readByte();
      main.readBitDouble(); main.readByte();
      main.readBitDouble();
      streams.text.next();
    }
    if (![start.x, start.y, start.z, end.x, end.y, end.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.ventpipe_geometry_invalid');
      return null;
    }
    const width = Number.isFinite(widthCandidate) && widthCandidate > 0 ? widthCandidate : 100;
    return { start, end, width, version: ductVersion, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.ventpipe_layout');
    return null;
  }
}

export function ventPipePrimitives(data: VentPipeData, reasons: Map<string, number>): Primitive[] {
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
  const ux = dx / length; const uy = dy / length;
  const nx = -uy * data.width / 2; const ny = ux * data.width / 2;
  const p = (along: number, side: number): Point3 => ({
    x: data.start.x + ux * along + nx * side,
    y: data.start.y + uy * along + ny * side,
    z: data.start.z,
  });
  return [{ kind: 0, points: [p(0, 1), p(length, 1), p(length, -1), p(0, -1), p(0, 1)] }];
}