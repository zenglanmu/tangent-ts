// `TCH_DOUBLELINEPIPEREDUCER` (TDbDoubleLinePipeReducer,
// T30 ).
//
// TDbEquipment base-14 base then class version 2:
//   dataVersion, point3d, nine encrypted doubles, two encrypted shorts,
//   one double, one short, one double and one plain trailing string.
// The native 2D draw renders a tapered double-line reducer; the exact pipe/arc
// construction is not reconstructed here. All parsed fields are exposed and a
// base connector segment between the anchor and the reducer point is emitted
// with `vendor.tch.doublelinepipereducer_approx`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { openTdbEquipmentBase14 } from './tdb-equipment-base14.ts';
import type { TdbEquipmentBase14 } from './tdb-equipment-base14.ts';

export interface DoubleLinePipeReducerData {
  base: TdbEquipmentBase14;
  classVersion: number;
  dataVersion: number;
  point: Point3;
  doubles: number[];
  short1: number;
  short2: number;
  doubleA: number;
  short3: number;
  doubleB: number;
  name: string;
  base14: number;
}

export function parseDoubleLinePipeReducer(
  record: VendorRecord,
  reasons: Map<string, number>,
): DoubleLinePipeReducerData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.doublelinepipereducer_unsupported_base');
    return null;
  }
  const opened = openTdbEquipmentBase14(record, reasons);
  if (!opened) return null;
  const { stream, base } = opened;
  const main = stream.main;
  try {
    const classVersion = main.readByte();
    if (classVersion !== 2) {
      bump(reasons, 'vendor.tch.doublelinepipereducer_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.doublelinepipereducer_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const doubles: number[] = [];
    for (let index = 0; index < 9; index += 1) doubles.push(stream.nextDouble());
    const short1 = stream.nextInt();
    const short2 = stream.nextInt();
    const doubleA = stream.nextDouble();
    const short3 = stream.nextInt();
    const doubleB = stream.nextDouble();
    const name = stream.nextPlain();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.doublelinepipereducer_layout');
      return null;
    }
    if (![point.x, point.y, point.z, ...doubles, doubleA, doubleB].every(Number.isFinite) ||
        !Number.isInteger(short1) || !Number.isInteger(short2) || !Number.isInteger(short3)) {
      bump(reasons, 'vendor.tch.doublelinepipereducer_geometry_invalid');
      return null;
    }
    return {
      base, classVersion, dataVersion, point, doubles,
      short1, short2, doubleA, short3, doubleB, name, base14: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.doublelinepipereducer_layout');
    return null;
  }
}

export function doubleLinePipeReducerPrimitives(
  data: DoubleLinePipeReducerData,
  reasons: Map<string, number>,
): Primitive[] {
  const anchor = data.point;
  if (![anchor.x, anchor.y, anchor.z, data.doubleA, data.doubles[0],
    data.doubles[1], data.doubles[2]].every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.doublelinepipereducer_geometry_invalid');
    return [];
  }
  const angle = data.doubleA;
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const sideX = -dirY;
  const sideY = dirX;
  const length = data.doubles[0];
  const startRadius = Math.abs(data.doubles[1]) * 0.5;
  const endRadius = Math.abs(data.doubles[2]) * 0.5;
  const startMinus = {
    x: anchor.x - sideX * startRadius,
    y: anchor.y - sideY * startRadius,
    z: anchor.z,
  };
  const startPlus = {
    x: anchor.x + sideX * startRadius,
    y: anchor.y + sideY * startRadius,
    z: anchor.z,
  };
  const endMinus = {
    x: anchor.x + dirX * length - sideX * endRadius,
    y: anchor.y + dirY * length - sideY * endRadius,
    z: anchor.z,
  };
  const endPlus = {
    x: anchor.x + dirX * length + sideX * endRadius,
    y: anchor.y + dirY * length + sideY * endRadius,
    z: anchor.z,
  };
  const corners = [startMinus, endMinus, startPlus, endPlus];
  if (!corners.every(point => [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.doublelinepipereducer_geometry_invalid');
    return [];
  }
  if (data.short2 === 4 || data.short1 !== 0) {
    bump(reasons, 'vendor.tch.doublelinepipereducer_flange_pending');
  }
  if (data.short2 === 4) {
    bump(reasons, 'vendor.tch.doublelinepipereducer_spatial_pending');
  }
  return [
    { kind: 0, points: [startMinus, endMinus] },
    { kind: 0, points: [startPlus, endPlus] },
    { kind: 0, points: [startMinus, startPlus] },
    { kind: 0, points: [endMinus, endPlus] },
  ];
}
