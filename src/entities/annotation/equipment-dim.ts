// `TCH_EQUIPMENTDIM` (TDbEquipmentDim).
//
// TDbSymbWithText base, class version < 3. The version-2 branch used by the
// T30 save-version-21 fixture encrypts the scalar fields and stores the two
// label strings as plain text-stream strings:
//
//   point1, point2, label1, double1, label2, double2, double3, double4,
//   byte1, byte2, double5, double6, flag
//
// The 2D draw dispatches the leader-circle (byte `mode == 0`) or leader-line
// (`mode == 1`) branch. Both build a leader from point1 through point2 with an
// extension `double1 * PScale` along the rotated X axis and place the label
// text at the end of the leader. The leader-circle branch draws the closed
// marker as two semicircular arcs; the leader-line branch keeps its pending
// diagnostic.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import {
  isBase14Record, openBase14, readBase14Point3d, readBase14SymbolBase,
} from '../../core/base14.ts';
import type { Base14SymbolBase } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc, text } from '../../core/geometry.ts';

export interface EquipmentDimData {
  point1: Point3;
  point2: Point3;
  label1: string;
  label2: string;
  double1: number;
  double2: number;
  double3: number;
  double4: number;
  byte1: number;
  byte2: number;
  double5: number;
  double6: number;
  flag: boolean;
  symbol: Base14SymbolBase;
  scale: number;
  classVersion: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseEquipmentDim(
  record: VendorRecord,
  reasons: Map<string, number>,
): EquipmentDimData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.equipmentdim_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const symbol = readBase14SymbolBase(stream);
    const classVersion = stream.main.readByte();
    if (classVersion !== 2) {
      bump(reasons, 'vendor.tch.equipmentdim_unsupported_version');
      return null;
    }
    const dataVersion = stream.main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.equipmentdim_unsupported_version');
      return null;
    }
    const point1 = readBase14Point3d(stream.main, dataVersion);
    const point2 = readBase14Point3d(stream.main, dataVersion);
    const label1 = stream.nextPlain();
    const double1 = stream.nextDouble();
    const label2 = stream.nextPlain();
    const double2 = stream.nextDouble();
    const double3 = stream.nextDouble();
    const double4 = stream.nextDouble();
    const byte1 = stream.nextInt();
    const byte2 = stream.nextInt();
    const double5 = stream.nextDouble();
    const double6 = stream.nextDouble();
    const flag = stream.nextInt() !== 0;
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.equipmentdim_layout');
      return null;
    }
    const scalars = [double1, double2, double3, double4, double5, double6];
    const points = [point1, point2];
    if (!scalars.every(Number.isFinite) ||
        !points.every(point => [point.x, point.y, point.z].every(Number.isFinite)) ||
        byte1 < 0 || byte1 > 255 || byte2 < 0 || byte2 > 255) {
      bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
      return null;
    }
    return {
      point1, point2, label1, label2,
      double1, double2, double3, double4, byte1, byte2, double5, double6, flag,
      symbol, scale: stream.scale, classVersion, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equipmentdim_layout');
    return null;
  }
}

export function equipmentDimPrimitives(
  data: EquipmentDimData,
  reasons: Map<string, number>,
): Primitive[] {
  const points = [data.point1, data.point2];
  if (!points.every(point => [point.x, point.y, point.z].every(value =>
    Number.isFinite(value) && Math.abs(value) <= MAX_POINT))) {
    bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
    return [];
  }
  const angle = Number.isFinite(data.symbol.angle) ? data.symbol.angle : 0;
  const height = data.symbol.textHeight;
  if (!Number.isFinite(height) || height <= 0) {
    bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
    return [];
  }
  if (data.byte2 === 0) {
    const radius = data.double2 * data.scale;
    if (!Number.isFinite(radius)) {
      bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
      return [];
    }
    const dx = Math.cos(angle) * radius;
    const dy = Math.sin(angle) * radius;
    const plus = { x: data.point2.x + dx, y: data.point2.y + dy, z: data.point2.z };
    const minus = { x: data.point2.x - dx, y: data.point2.y - dy, z: data.point2.z };
    if (![plus, minus].every(point =>
      [point.x, point.y, point.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
      return [];
    }
    const first = bulgeArc(plus, minus, 1);
    const second = bulgeArc(minus, plus, 1);
    if (!first || !second) {
      bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
      return [];
    }
    return [
      first,
      second,
      text(data.point2.x, data.point2.y, data.point2.z, height, angle,
        data.label1, 5, 0),
    ];
  }
  if (data.byte2 === 1) {
    const extension = Number.isFinite(data.double1) ? data.double1 * data.scale : 0;
    const out: Primitive[] = [{ kind: 0, points: [data.point1, data.point2] }];
    if (extension !== 0) {
      const end = {
        x: data.point2.x + Math.cos(angle) * extension,
        y: data.point2.y + Math.sin(angle) * extension,
        z: data.point2.z,
      };
      if (![end.x, end.y, end.z].every(Number.isFinite)) {
        bump(reasons, 'vendor.tch.equipmentdim_geometry_invalid');
        return [];
      }
      out.push({ kind: 0, points: [data.point2, end] });
    }
    out.push(text(data.point2.x, data.point2.y, data.point2.z, height, angle,
      data.label1, 5, 0));
    bump(reasons, 'vendor.tch.equipmentdim_leader_line_pending');
    return out;
  }
  bump(reasons, 'vendor.tch.equipmentdim_leader_pending');
  return [];
}
