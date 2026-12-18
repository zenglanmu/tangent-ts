// `TCH_FLOORPIPE` (TDbFloorPipe, tch_pipewire ).
//
// TDbEntity base, class version < 6. The T30 save-version-21 fixture uses the
// version-5 branch: data version, two point3d fields, one double, two uint16
// values, four doubles, then (version > 2) two doubles, a bool, a double, a
// uint16, two doubles and a bool. The batch of TEntityFields values
// (`AlterDrawEntryPt`, `DrawEntryPt`, `ReturnLayer`, …) is part of the shared
// base-14 header and exposed through the attribute table.
//
// `ExplodeOrDraw2d` builds the floor-heating coil from the stored routing
// fields. The coil path itself is not reconstructed here; this decoder exposes
// all parsed fields and emits the base segment between the two stored points
// with `vendor.tch.floorpipe_coil_approx`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface FloorPipeData {
  version: number;
  dataVersion: number;
  start: Point3;
  end: Point3;
  double1: number;
  ushort1: number;
  ushort2: number;
  doubles1: number[];
  doubles2: number[];
  bool1: boolean;
  double2: number;
  ushort3: number;
  doubles3: number[];
  bool2: boolean;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseFloorPipe(
  record: VendorRecord,
  reasons: Map<string, number>,
): FloorPipeData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.floorpipe_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readByte();
    if (version < 1 || version > 5) {
      bump(reasons, 'vendor.tch.floorpipe_unsupported_version');
      return null;
    }
    const legacy = version < 5;
    const dataVersion = legacy ? 0 : main.readByte();
    if (!legacy && dataVersion < 17) {
      bump(reasons, 'vendor.tch.floorpipe_unsupported_version');
      return null;
    }
    const readPoint = (): Point3 =>
      readBase14Point3d(main, legacy ? stream.saveVersion : dataVersion);
    const readDouble = (): number => legacy ? main.readBitDouble() : stream.nextDouble();
    const readUint = (): number => legacy ? main.readBitShort() : stream.nextInt();
    const readBool = (): boolean => legacy ? main.readBit() !== 0 : stream.nextInt() !== 0;
    const start = readPoint();
    const end = readPoint();
    const double1 = readDouble();
    const ushort1 = readUint();
    const ushort2 = readUint();
    const doubles1 = [readDouble(), readDouble(), readDouble(), readDouble()];
    const doubles2: number[] = [];
    let bool1 = false;
    let double2 = 0;
    let ushort3 = 0;
    const doubles3: number[] = [];
    let bool2 = false;
    if (version > 2) {
      doubles2.push(readDouble(), readDouble());
      bool1 = readBool();
      double2 = readDouble();
      ushort3 = readUint();
      doubles3.push(readDouble(), readDouble());
      bool2 = readBool();
    }
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.floorpipe_layout');
      return null;
    }
    const scalars = [double1, ...doubles1, ...doubles2, double2, ...doubles3];
    if (!scalars.every(Number.isFinite) ||
        ![start, end].every(point => [point.x, point.y, point.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        !Number.isInteger(ushort1) || !Number.isInteger(ushort2) ||
        !Number.isInteger(ushort3)) {
      bump(reasons, 'vendor.tch.floorpipe_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, start, end,
      double1, ushort1, ushort2, doubles1,
      doubles2, bool1, double2, ushort3, doubles3, bool2,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.floorpipe_layout');
    return null;
  }
}

export function floorPipePrimitives(
  data: FloorPipeData,
  reasons: Map<string, number>,
): Primitive[] {
  if (![data.start, data.end].every(point =>
    [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.floorpipe_geometry_invalid');
    return [];
  }
  bump(reasons, 'vendor.tch.floorpipe_coil_approx');
  return [{ kind: 0, points: [data.start, data.end] }];
}
