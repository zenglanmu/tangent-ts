// `TCH_PIPEPROTOTYPE` (TDbPipePrototype, T30 ).
//
// TDbCurveEntity base handled by the shared header. The base-14 version-2
// branch reads a data-version byte, three encrypted bytes, two point3d fields
// (main), a bulge double, a plain string, a soft-pointer handle, two bytes,
// a soft-pointer handle, a byte, a count + handle list, one byte, a list
// count, two hard-pointer handles, a double, a point3d (main) and a bool.
// The class has no 2D/3D draw implementation of its own (it is the pipe prototype base), so
// the display builder is empty.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { Base14Reader } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface PipePrototypeData {
  version: number;
  dataVersion: number;
  bytes: number[];
  start: Point3;
  end: Point3;
  bulge: number;
  name: string;
  byte4: number;
  byte5: number;
  count: number;
  byte6: number;
  listCount: number;
  double1: number;
  point: Point3;
  flag: boolean;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parsePipePrototype(
  record: VendorRecord,
  reasons: Map<string, number>,
): PipePrototypeData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.pipeprototype_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const data = readPipePrototypeBase14(stream, reasons);
    if (!data) return null;
    if (stream.main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipeprototype_layout');
      return null;
    }
    return data;
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipeprototype_layout');
    return null;
  }
}

/**
 * Consume the TDbPipePrototype base from an already-opened base-14 stream.
 * Leaves main/text positioned for the next class in the chain (TDbPipe).
 */
export function readPipePrototypeBase14(
  stream: Base14Reader,
  reasons: Map<string, number>,
): PipePrototypeData | null {
  const main = stream.main;
  try {
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.pipeprototype_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.pipeprototype_unsupported_version');
      return null;
    }
    const bytes = [stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const start = readBase14Point3d(main, dataVersion);
    const end = readBase14Point3d(main, dataVersion);
    const bulge = stream.nextDouble();
    const name = stream.nextPlain();
    const byte4 = stream.nextInt();
    const byte5 = stream.nextInt();
    const count = stream.nextInt();
    if (count < 0 || count > 4096) {
      bump(reasons, 'vendor.tch.pipeprototype_layout');
      return null;
    }
    if (count > 0) {
      bump(reasons, 'vendor.tch.pipeprototype_list_pending');
      return null;
    }
    const byte6 = stream.nextInt();
    const listCount = stream.nextInt();
    if (listCount < 0 || listCount > 4096) {
      bump(reasons, 'vendor.tch.pipeprototype_layout');
      return null;
    }
    if (listCount > 0) {
      bump(reasons, 'vendor.tch.pipeprototype_list_pending');
      return null;
    }
    const double1 = stream.nextDouble();
    const point = readBase14Point3d(main, dataVersion);
    const flag = stream.nextInt() !== 0;
    if (![bulge, double1].every(Number.isFinite) ||
        ![start, end, point].every(item =>
          [item.x, item.y, item.z].every(value =>
            Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        ![...bytes, byte4, byte5, byte6].every(value =>
          Number.isInteger(value) && value >= -128 && value <= 255)) {
      bump(reasons, 'vendor.tch.pipeprototype_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, bytes, start, end, bulge, name,
      byte4, byte5, count, byte6, listCount, double1, point, flag,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipeprototype_layout');
    return null;
  }
}

export function pipePrototypePrimitives(
  _data: PipePrototypeData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.pipeprototype_base_no_display');
  return [];
}
