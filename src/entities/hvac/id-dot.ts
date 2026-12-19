// `TCH_IDDOT`: identity dot marker.
// The T30 base-14 record writes the class version first, then the shared
// entity prefix and TEntityBase header. Once the header is positioned, the
// class body is dataVersion, two Point3d fields, a main-stream handle, an
// encrypted boolean, text and integer value, and a final handle-stream id.
// The marker is a two-node bulged polyline around point1 (fixed radius 50)
// plus a label text placed 400 units above point1; the default layout matches
// the fixture's value 7. Other text modes and the optional attached label are
// reported as pending instead of guessed.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { openT20Streams } from '../../core/t20.ts';
import { reader } from '../../core/bit-reader.ts';

const BASE_HEADER_SHIFT = 47;

export interface IdDotData {
  version: number;
  dataVersion: number;
  point1: Point3;
  handle1: bigint;
  point2: Point3;
  flag: boolean;
  label: string;
  value: number;
  hardPointer: bigint;
  mode: number;
  scale: number;
  base: number;
}

export function parseIdDot(
  record: VendorRecord,
  reasons: Map<string, number>,
): IdDotData | null {
  try {
    const prefix = openT20Streams(record);
    const version = prefix.main.readBitShort();
    if (version !== 3) {
      bump(reasons, 'vendor.tch.iddot_unsupported_version');
      return null;
    }
    const stream = openBase14({
      ...record,
      mainSkipBits: record.mainSkipBits + BASE_HEADER_SHIFT,
    });
    const main = stream.main;
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.iddot_unsupported_version');
      return null;
    }
    const point1 = readBase14Point3d(main, stream.saveVersion);
    const handle1 = main.readHandle(record.handle);
    const point2 = readBase14Point3d(main, stream.saveVersion);
    const flagValue = stream.nextInt();
    const label = stream.nextString();
    const value = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.iddot_layout');
      return null;
    }
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    handles.readHandle(record.handle);
    const hardPointer = handles.readHandle(record.handle);
    if (![point1.x, point1.y, point1.z, point2.x, point2.y, point2.z]
      .every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.iddot_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, point1, handle1, point2,
      flag: flagValue !== 0, label, value, hardPointer,
      mode: stream.mode, scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.iddot_layout');
    return null;
  }
}

export function idDotPrimitives(
  data: IdDotData,
  reasons: Map<string, number>,
): Primitive[] {
  const center = data.point1;
  const radius = 50;
  const left = { x: center.x - radius, y: center.y, z: center.z };
  const right = { x: center.x + radius, y: center.y, z: center.z };
  const first = bulgeArc(left, right, -1);
  const second = bulgeArc(right, left, -1);
  if (!first || !second) {
    bump(reasons, 'vendor.tch.iddot_geometry_invalid');
    return [];
  }
  const primitives: Primitive[] = [first, second];
  if (data.value === 7) {
    primitives.push({
      kind: 4,
      origin: { x: center.x, y: center.y + 400, z: center.z },
      height: 3 * data.scale,
      rotation: 0,
      wrapWidth: 0,
      attachment: 5,
      text: data.label,
    });
  } else {
    bump(reasons, 'vendor.tch.iddot_text_mode_pending');
  }
  if (data.flag) bump(reasons, 'vendor.tch.iddot_label_text_pending');
  return primitives;
}
