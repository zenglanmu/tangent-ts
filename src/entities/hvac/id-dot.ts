// `TCH_IDDOT`: identity dot marker.
// The T30 base-14 record writes the class version first, then the shared
// entity prefix and TEntityBase header. Once the header is positioned, the
// class body is dataVersion, two Point3d fields, a main-stream handle, an
// encrypted boolean, text and integer value, and a final handle-stream id.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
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
  const marker = data.point1.x !== 0 || data.point1.y !== 0 || data.point1.z !== 0
    ? data.point1 : data.point2;
  if (marker.x === 0 && marker.y === 0 && marker.z === 0) {
    bump(reasons, 'vendor.tch.iddot_no_geometry');
    return [];
  }
  const radius = 50;
  bump(reasons, 'vendor.tch.iddot_marker_approx');
  return [
    {
      kind: 0,
      points: [
        { x: marker.x - radius, y: marker.y, z: marker.z },
        { x: marker.x + radius, y: marker.y, z: marker.z },
      ],
    },
    {
      kind: 0,
      points: [
        { x: marker.x, y: marker.y - radius, z: marker.z },
        { x: marker.x, y: marker.y + radius, z: marker.z },
      ],
    },
  ];
}
