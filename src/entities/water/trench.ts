// `TCH_TRENCH`: cable trench (TDbCableTrench).
//
// Plain version-1 chain: pipe prototype -> pipe -> canal -> cable trench.
// The canal width/depth and trench bracket parameters drive both the plan
// drawing and the four-face spatial trench body.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface TrenchData {
  start: Point3;
  end: Point3;
  width: number;
  version: number;
  scale: number;
  depth?: number;
  canalType?: number;
  lineWidth?: number;
  bracketMode?: number;
  bracketLength?: number;
  bracketSpacing?: number;
  bracketLineWidth?: number;
}

export function parseTrench(record: VendorRecord, reasons: Map<string, number>): TrenchData | null {
  const streams = openRecord(record);
  const main = streams.main;
  const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  const readHandle = (): bigint => {
    if (handles.remaining < 8) return 0n;
    try {
      return handles.readHandle(record.handle);
    } catch {
      return 0n;
    }
  };
  try {
    const base = readBase6(streams);
    const prototypeVersion = main.readByte();
    if (prototypeVersion < 1 || prototypeVersion > 2) {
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
    readHandle();
    main.readByte();
    readHandle();
    main.readByte();
    const list1 = main.readByte();
    if (list1 > 128) {
      bump(reasons, 'vendor.tch.trench_layout');
      return null;
    }
    for (let index = 0; index < list1; index += 1) readHandle();
    main.readByte();
    const list2 = main.readByte();
    if (list2 > 128) {
      bump(reasons, 'vendor.tch.trench_layout');
      return null;
    }
    for (let index = 0; index < list2; index += 1) readHandle();
    readHandle(); readHandle();
    main.readBitDouble();
    main.read3BitDouble();
    main.readBit();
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
    if (pipeVersion >= 3) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    main.readBitShort();
    streams.text.next();
    main.readBitDouble(); main.readBitDouble();
    if (pipeVersion > 1) {
      main.readBitDouble();
      streams.text.next();
    }
    const canalVersion = main.readByte();
    if (canalVersion < 1 || canalVersion > 2) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    if (canalVersion >= 2) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    const width = main.readBitDouble();
    const depth = main.readBitDouble();
    main.readBitDouble();
    readHandle();
    main.readBitDouble();
    const canalType = main.readBitShort();
    main.readBitShort();
    streams.text.next();
    const trenchVersion = main.readByte();
    if (trenchVersion < 1 || trenchVersion > 2) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    if (trenchVersion >= 2) {
      bump(reasons, 'vendor.tch.trench_unsupported_version');
      return null;
    }
    const lineWidth = main.readBitDouble();
    const bracketMode = main.readBitShort();
    const bracketLength = main.readBitDouble();
    const bracketSpacing = main.readBitDouble();
    const bracketLineWidth = main.readBitDouble();
    main.readBitShort();
    main.readBitDouble();
    streams.text.next(); streams.text.next();
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.trench_layout');
      return null;
    }
    if (![start.x, start.y, start.z, end.x, end.y, end.z,
      width, depth, lineWidth, bracketLength, bracketSpacing, bracketLineWidth].every(Number.isFinite) ||
        !Number.isInteger(canalType) || !Number.isInteger(bracketMode)) {
      bump(reasons, 'vendor.tch.trench_geometry_invalid');
      return null;
    }
    if (!(width > 0)) {
      bump(reasons, 'vendor.tch.trench_geometry_invalid');
      return null;
    }
    return {
      start, end, width, version: trenchVersion, scale: base.scale,
      depth, canalType, lineWidth, bracketMode, bracketLength,
      bracketSpacing, bracketLineWidth,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.trench_layout');
    return null;
  }
}

export function trenchPrimitives(data: TrenchData, reasons: Map<string, number>): Primitive[] {
  const { start, end } = data;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) {
    bump(reasons, 'vendor.tch.trench_geometry_invalid');
    return [];
  }
  if (data.canalType !== undefined && data.canalType !== 0) {
    bump(reasons, 'vendor.tch.trench_canal_type_pending');
    return [];
  }
  const dir = { x: dx / length, y: dy / length };
  const right = { x: dir.y, y: -dir.x };
  const half = data.width / 2;
  const offset = (at: Point3, side: number): Point3 => ({
    x: at.x + right.x * half * side,
    y: at.y + right.y * half * side,
    z: at.z,
  });
  const startRight = offset(start, 1);
  const startLeft = offset(start, -1);
  const endRight = offset(end, 1);
  const endLeft = offset(end, -1);
  const out: Primitive[] = [
    { kind: 0, points: [{ x: 0, y: 0, z: 0 }, endRight] },
    { kind: 0, points: [{ x: 0, y: 0, z: 0 }, endLeft] },
    { kind: 0, points: [startRight, startLeft] },
    { kind: 0, points: [endRight, endLeft] },
  ];
  const mode = data.bracketMode ?? 0;
  const spacing = data.bracketSpacing ?? 0;
  const bracketLen = data.bracketLength ?? half;
  if (mode === 2) {
    if (spacing > 1e-9) {
      for (let along = 0; along < length - 1e-9; along += spacing) {
        const base = {
          x: start.x + dir.x * along,
          y: start.y + dir.y * along,
          z: start.z,
        };
        const tip = {
          x: base.x - right.x * bracketLen,
          y: base.y - right.y * bracketLen,
          z: base.z,
        };
        out.push({ kind: 0, points: [tip, base] });
      }
    }
  } else if (mode !== 0) {
    bump(reasons, 'vendor.tch.trench_bracket_mode_pending');
  }
  return out;
}

/** Spatial body: two side walls plus the split bottom (four native faces). */
export function trenchSpatialPrimitives(data: TrenchData): Primitive[] {
  const depth = data.depth ?? 0;
  if (!(depth > 0) || !(data.width > 0)) return [];
  const { start, end } = data;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) return [];
  const right = { x: dy / length, y: -dx / length };
  const half = data.width / 2;
  const top = (at: Point3, side: number): Point3 => ({
    x: at.x + right.x * half * side,
    y: at.y + right.y * half * side,
    z: at.z,
  });
  const down = (at: Point3): Point3 => ({ x: at.x, y: at.y, z: at.z - depth });
  const srT = top(start, 1); const slT = top(start, -1);
  const erT = top(end, 1); const elT = top(end, -1);
  const srB = down(srT); const slB = down(slT);
  const erB = down(erT); const elB = down(elT);
  const csB = down(start); const ceB = down(end);
  const face = (a: Point3, b: Point3, c: Point3, d: Point3): Primitive => ({
    kind: 0, points: [a, b, c, d, a],
  });
  return [
    face(srT, erT, erB, srB),
    face(srB, erB, ceB, csB),
    face(csB, ceB, elB, slB),
    face(slB, elB, elT, slT),
  ];
}
