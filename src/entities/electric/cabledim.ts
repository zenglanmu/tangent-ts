// `TCH_CABLEDIM` (TDbCableDim, T30 ).
//
// TDbEntity base, class version read as a BitShort (T30 fixture writes 6).
// The version>=6 branch reads a data-version byte, two encrypted doubles,
// two handles, two point3d fields + direction, two doubles, five ushorts,
// three plain strings, two ushorts + one double, an optional encrypted double
// list and a trailing plain string. The native 2D draw builds the cable
// dimension geometry and labels; this decoder exposes all parsed fields and
// emits the closed base marker as its two semicircular arcs.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';

export interface CableDimData {
  version: number;
  dataVersion: number;
  double1: number;
  double2: number;
  start: Point3;
  end: Point3;
  direction: Point3;
  double3: number;
  double4: number;
  ushorts: number[];
  label1: string;
  label2: string;
  ushort1: number;
  ushort2: number;
  double5: number;
  label3: string;
  values: number[];
  label4: string;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseCableDim(
  record: VendorRecord,
  reasons: Map<string, number>,
): CableDimData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.cabledim_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readBitShort();
    if (version !== 6) {
      bump(reasons, 'vendor.tch.cabledim_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.cabledim_unsupported_version');
      return null;
    }
    const double1 = stream.nextDouble();
    const double2 = stream.nextDouble();
    const start = readBase14Point3d(main, dataVersion);
    const end = readBase14Point3d(main, dataVersion);
    const direction = readBase14Point3d(main, dataVersion);
    const double3 = stream.nextDouble();
    const double4 = stream.nextDouble();
    const ushorts: number[] = [];
    for (let index = 0; index < 5; index += 1) ushorts.push(stream.nextInt());
    const label1 = stream.nextPlain();
    const label2 = stream.nextPlain();
    let ushort1 = 0;
    let ushort2 = 0;
    let double5 = 0;
    let label3 = '';
    if (version > 2) {
      ushort1 = stream.nextInt();
      ushort2 = stream.nextInt();
      double5 = stream.nextDouble();
      label3 = stream.nextPlain();
    }
    const values: number[] = [];
    let label4 = '';
    if (version > 4) {
      const count = stream.nextInt();
      if (count < 0 || count > 4096) {
        bump(reasons, 'vendor.tch.cabledim_layout');
        return null;
      }
      for (let index = 0; index < count; index += 1) values.push(stream.nextDouble());
      label4 = stream.nextPlain();
    }
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.cabledim_layout');
      return null;
    }
    if (![double1, double2, double3, double4, double5, ...values].every(Number.isFinite) ||
        ![start, end, direction].every(point =>
          [point.x, point.y, point.z].every(value =>
            Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        !ushorts.every(Number.isInteger) || !Number.isInteger(ushort1) ||
        !Number.isInteger(ushort2)) {
      bump(reasons, 'vendor.tch.cabledim_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, double1, double2, start, end, direction,
      double3, double4, ushorts, label1, label2,
      ushort1, ushort2, double5, label3, values, label4,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.cabledim_layout');
    return null;
  }
}

export function cableDimPrimitives(
  data: CableDimData,
  reasons: Map<string, number>,
): Primitive[] {
  if (![data.start, data.end].every(point =>
    [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.cabledim_geometry_invalid');
    return [];
  }
  if (data.ushorts[3] === 0) {
    const half = 0.2 * data.scale;
    if (!Number.isFinite(half)) {
      bump(reasons, 'vendor.tch.cabledim_geometry_invalid');
      return [];
    }
    const firstPoint = { x: data.start.x + half, y: data.start.y, z: data.start.z };
    const secondPoint = { x: data.start.x - half, y: data.start.y, z: data.start.z };
    const first = bulgeArc(firstPoint, secondPoint, 1);
    const second = bulgeArc(secondPoint, firstPoint, 1);
    if (!first || !second) {
      bump(reasons, 'vendor.tch.cabledim_geometry_invalid');
      return [];
    }
    return [first, second];
  }
  if (data.label3.trim().length > 0 || data.label4.trim().length > 0 ||
      data.values.length > 0) {
    bump(reasons, 'vendor.tch.cabledim_leader_text_pending');
  }
  bump(reasons, 'vendor.tch.cabledim_start_line_pending');
  return [{ kind: 0, points: [data.start, data.end] }];
}
