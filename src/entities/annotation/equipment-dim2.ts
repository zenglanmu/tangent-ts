// `TCH_EQUIPDIM2` (TDbEquipDimNew, tch_pipewire ).
//
// TDbSymbWithText base, class version 2/3. Version >= 2 stores two point3d
// fields, a boolean, two int16 values, seven label strings and (version > 2)
// one trailing encrypted integer. The generated `base14_missing` fixture is
// the T30 save-version-21 save of the class-version-3 branch.
//
// `ExplodeOrDraw2d` sets a line between the two stored points and additionally
// builds dimension text/leaders from the label fields. This decoder emits the
// exact base line and reports the text/leader part with
// `vendor.tch.equipdim2_dimension_line_only`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import {
  isBase14Record, openBase14, readBase14Point3d, readBase14SymbolBase,
} from '../../core/base14.ts';
import type { Base14SymbolBase } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface EquipDim2Data {
  start: Point3;
  end: Point3;
  flag: boolean;
  value1: number;
  value2: number;
  labels: string[];
  tail: number;
  symbol: Base14SymbolBase;
  scale: number;
  classVersion: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseEquipDim2(
  record: VendorRecord,
  reasons: Map<string, number>,
): EquipDim2Data | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.equipdim2_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const symbol = readBase14SymbolBase(stream);
    const classVersion = stream.main.readByte();
    if (classVersion !== 2 && classVersion !== 3) {
      bump(reasons, 'vendor.tch.equipdim2_unsupported_version');
      return null;
    }
    const dataVersion = stream.main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.equipdim2_unsupported_version');
      return null;
    }
    const start = readBase14Point3d(stream.main, dataVersion);
    const end = readBase14Point3d(stream.main, dataVersion);
    const flag = stream.nextInt() !== 0;
    const value1 = stream.nextInt();
    const value2 = stream.nextInt();
    const labels: string[] = [];
    for (let index = 0; index < 7; index += 1) labels.push(stream.nextPlain());
    const tail = classVersion > 2 ? stream.nextInt() : 0;
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.equipdim2_layout');
      return null;
    }
    if (![start, end].every(point => [point.x, point.y, point.z].every(value =>
      Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        !Number.isInteger(value1) || !Number.isInteger(value2) || !Number.isInteger(tail)) {
      bump(reasons, 'vendor.tch.equipdim2_geometry_invalid');
      return null;
    }
    return {
      start, end, flag, value1, value2, labels, tail,
      symbol, scale: stream.scale, classVersion, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.equipdim2_layout');
    return null;
  }
}

export function equipDim2Primitives(
  data: EquipDim2Data,
  reasons: Map<string, number>,
): Primitive[] {
  if (![data.start, data.end].every(point =>
    [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.equipdim2_geometry_invalid');
    return [];
  }
  bump(reasons, 'vendor.tch.equipdim2_dimension_line_only');
  return [{ kind: 0, points: [data.start, data.end] }];
}
