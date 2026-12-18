// `TCH_PIPEATTACHMENT` (TDbPipeAttachment, T30 ).
//
// TDbEntity base, version < 3. The version-2 branch reads a data-version byte,
// encrypted byte, point3d (main), direction/vector (main) and one soft-pointer
// handle. The class is the attachment base shared by pipe labels/text; it has
// no own 2D/3D draw method, so the display builder is empty.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { reader } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface PipeAttachmentData {
  version: number;
  dataVersion: number;
  kind: number;
  point: Point3;
  direction: Point3;
  handle: bigint;
  scale: number;
  base: number;
}

export function parsePipeAttachment(
  record: VendorRecord,
  reasons: Map<string, number>,
): PipeAttachmentData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.pipeattachment_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.pipeattachment_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.pipeattachment_unsupported_version');
      return null;
    }
    const kind = stream.nextInt();
    const point = readBase14Point3d(main, dataVersion);
    const direction = readBase14Point3d(main, dataVersion);
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    handles.readHandle(record.handle);
    const handle = handles.readHandle(record.handle);
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipeattachment_layout');
      return null;
    }
    if (!Number.isInteger(kind) ||
        ![point, direction].every(item =>
          [item.x, item.y, item.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.pipeattachment_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, kind, point, direction, handle,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipeattachment_layout');
    return null;
  }
}

export function pipeAttachmentPrimitives(
  _data: PipeAttachmentData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.pipeattachment_base_no_display');
  return [];
}
