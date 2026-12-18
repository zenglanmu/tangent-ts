// `TCH_EFITTING`: electrical fitting (TDbEFitting).
//
// Base-5 records carry a class-level TDBXDATAMAP with Mid/L/H and direction
// vectors. The fitting is drawn as the rectangle centred at Mid, L long and H
// wide along MajBr (or MinBr / X axis when absent).

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { peekIsMapStart, readXDataMap } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface EFittingData {
  mid: Point3;
  length: number;
  width: number;
  direction: { x: number; y: number };
  scale: number;
}

export function parseEFitting(record: VendorRecord, reasons: Map<string, number>): EFittingData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let map;
  let scale: number;
  try {
    const base = readBase6(streams);
    scale = base.scale;
    map = base.map;
    if (base.version === 5) {
      const interfaces = main.readBitShort();
      if (interfaces < 1 || interfaces > 3) {
        bump(reasons, 'vendor.tch.efitting_layout');
        return null;
      }
      if (interfaces >= 2) {
        main.readByte();
        if (interfaces > 2) {
          main.readByte();
          main.readBitShort();
        }
      }
      const version = main.readBitShort();
      if (version < 1 || version > 2) {
        bump(reasons, 'vendor.tch.efitting_layout');
        return null;
      }
      if (peekIsMapStart(streams.text)) map = readXDataMap(main, streams.text).map;
    }
  } catch {
    bump(reasons, 'vendor.tch.efitting_layout');
    return null;
  }
  const start = map.point('Start');
  const end = map.point('End');
  const mid = map.point('Mid') ?? (start && end
    ? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: (start.z + end.z) / 2 }
    : null);
  const segment = start && end ? Math.hypot(end.x - start.x, end.y - start.y) : undefined;
  const length = map.number('L') ?? map.number('L1') ?? map.number('L2') ?? segment;
  const width = map.number('H') ?? map.number('H1') ?? map.number('H2') ?? map.number('L2');
  if (!mid || length === undefined || !Number.isFinite(length) || length <= 0 ||
      !Number.isFinite(mid.x) || !Number.isFinite(mid.y)) {
    bump(reasons, 'vendor.tch.efitting_geometry');
    return null;
  }
  const vector = map.point('MajBr') ?? map.point('MinBr') ?? map.point('Brdir') ?? map.point('Mndir');
  let dx = vector ? vector.x : start && end ? end.x - start.x : 1;
  let dy = vector ? vector.y : start && end ? end.y - start.y : 0;
  const norm = Math.hypot(dx, dy);
  if (!(norm > 1e-9)) { dx = 1; dy = 0; } else { dx /= norm; dy /= norm; }
  return {
    mid, length,
    width: width !== undefined && Number.isFinite(width) && width > 0 ? width : length,
    direction: { x: dx, y: dy }, scale,
  };
}

export function eFittingPrimitives(data: EFittingData, reasons: Map<string, number>): Primitive[] {
  const halfLength = data.length / 2;
  const halfWidth = data.width / 2;
  const ux = data.direction.x;
  const uy = data.direction.y;
  const nx = -uy;
  const ny = ux;
  const at = (along: number, side: number): Point3 => ({
    x: data.mid.x + ux * along + nx * side,
    y: data.mid.y + uy * along + ny * side,
    z: data.mid.z,
  });
  const points = [at(-halfLength, -halfWidth), at(halfLength, -halfWidth),
    at(halfLength, halfWidth), at(-halfLength, halfWidth), at(-halfLength, -halfWidth)];
  if (points.length < 3) {
    bump(reasons, 'vendor.tch.efitting_geometry');
    return [];
  }
  return [{ kind: 0, points }];
}