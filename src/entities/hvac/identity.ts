// `TCH_IDENTITY` (TDbIDEntity, T30 ).
//
// TDbEntity base + BitShort version (fixture 4): dataVersion, point3d,
// one double, eight ushorts, four doubles, six booleans, handle, plain label
// and (version > 3) a trailing double scale factor.
//
// The native 2D draw renders a frame (24000 x 24250 model units, scaled by the
// trailing factor), optional RH100/HR/D/RH/E/HW lines and the title text. This
// decoder exposes all persisted fields and emits the scaled frame rectangle;
// the remaining per-line/title builders stay flagged as approximation.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface IdentityData {
  version: number;
  dataVersion: number;
  position: Point3;
  double1: number;
  ushorts: number[];
  doubles: number[];
  flags: boolean[];
  label: string;
  scaleFactor: number;
  scale: number;
  base: number;
}

const FRAME_WIDTH = 24000;
const FRAME_HEIGHT = 24250;
const MAX_POINT = 1e12;

export function parseIdentity(
  record: VendorRecord,
  reasons: Map<string, number>,
): IdentityData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.identity_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readBitShort();
    if (version !== 4) {
      bump(reasons, 'vendor.tch.identity_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.identity_unsupported_version');
      return null;
    }
    const position = readBase14Point3d(main, dataVersion);
    const double1 = stream.nextDouble();
    const ushorts: number[] = [];
    for (let index = 0; index < 8; index += 1) ushorts.push(stream.nextInt());
    const doubles: number[] = [];
    for (let index = 0; index < 4; index += 1) doubles.push(stream.nextDouble());
    const flags: boolean[] = [];
    for (let index = 0; index < 6; index += 1) flags.push(stream.nextInt() !== 0);
    const label = stream.nextPlain();
    const scaleFactor = version > 3 ? stream.nextDouble() : 1;
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.identity_layout');
      return null;
    }
    if (![double1, scaleFactor, ...doubles].every(Number.isFinite) ||
        ![position.x, position.y, position.z].every(value =>
          Number.isFinite(value) && Math.abs(value) <= MAX_POINT) ||
        !ushorts.every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.identity_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, position, double1, ushorts, doubles,
      flags, label, scaleFactor, scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.identity_layout');
    return null;
  }
}

export function identityPrimitives(
  data: IdentityData,
  reasons: Map<string, number>,
): Primitive[] {
  if (!data.flags[0]) {
    bump(reasons, 'vendor.tch.identity_no_frame');
    return [];
  }
  const factor = Number.isFinite(data.scaleFactor) ? data.scaleFactor : 1;
  const width = FRAME_WIDTH * factor;
  const height = FRAME_HEIGHT * factor;
  const x = data.position.x;
  const y = data.position.y;
  const z = data.position.z;
  bump(reasons, 'vendor.tch.identity_frame_approx');
  return [{
    kind: 1,
    points: [
      { x, y, z },
      { x: x + width, y, z },
      { x: x + width, y: y + height, z },
      { x, y: y + height, z },
      { x, y, z },
    ],
  }];
}
