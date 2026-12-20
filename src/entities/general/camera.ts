// `TCH_CAMERA`: camera position and aim line.
//
// Plain version 1: position(3×BD) → target(3×BD) → byte → three doubles
// → byte. The camera is represented by the sight line from its position to the
// target; lens parameters persist.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CameraData {
  version: number;
  position: Point3;
  target: Point3;
  flag: number;
  values: [number, number, number];
  tail: number;
  scale: number;
}

export function parseCamera(record: VendorRecord, reasons: Map<string, number>): CameraData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.camera_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.camera_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.camera_unsupported_version');
    return null;
  }
  const position = main.read3BitDouble();
  const target = main.read3BitDouble();
  const flag = main.readByte();
  const values: number[] = [];
  for (let index = 0; index < 3; index += 1) values.push(main.readBitDouble());
  const tail = main.readByte();
  if (![position.x, position.y, position.z, target.x, target.y, target.z, ...values].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.camera_geometry_invalid');
    return null;
  }
  return {
    version, position, target, flag,
    values: [values[0], values[1], values[2]], tail, scale,
  };
}

export function cameraPrimitives(data: CameraData, reasons: Map<string, number>): Primitive[] {
  if (Math.hypot(
    data.target.x - data.position.x,
    data.target.y - data.position.y,
    data.target.z - data.position.z,
  ) < 1e-9) {
    bump(reasons, 'vendor.tch.camera_geometry_invalid');
    return [];
  }
  return [{
    kind: 1,
    points: [{ ...data.position }, { ...data.target }],
  }];
}
