// `TCH_PIPENODE` (TDbPipeNode, T30 ).
//
// Shared base-14 layout: TDbEntity base, version < 2, one byte field, one
// interface count and per-interface TPipeInterface records, then a trailing
// plain string. The class has no ExplodeOrDraw2d/3d implementation of its own
// (it is the pipe-node base), so the display builder is empty.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface PipeNodeInterface {
  version: number;
  fields: number[];
  name: string;
  point: Point3;
  vector: Point3;
}

export interface PipeNodeData {
  version: number;
  field: number;
  interfaces: PipeNodeInterface[];
  name: string;
  scale: number;
  base: number;
}

export function parsePipeNode(
  record: VendorRecord,
  reasons: Map<string, number>,
): PipeNodeData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.pipenode_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readByte();
    if (version >= 2) {
      bump(reasons, 'vendor.tch.pipenode_unsupported_version');
      return null;
    }
    const field = main.readByte();
    const count = main.readByte();
    if (count > 64) {
      bump(reasons, 'vendor.tch.pipenode_layout');
      return null;
    }
    const interfaces: PipeNodeInterface[] = [];
    for (let index = 0; index < count; index += 1) {
      const ifaceVersion = main.readByte();
      if (ifaceVersion > 2) {
        bump(reasons, 'vendor.tch.pipenode_interface_version');
        return null;
      }
      const fields: number[] = [];
      for (let item = 0; item < 4; item += 1) fields.push(main.readByte());
      const name = stream.nextPlain();
      const point = main.read3BitDouble();
      const vector = main.read3BitDouble();
      interfaces.push({ version: ifaceVersion, fields, name, point, vector });
    }
    const name = stream.nextPlain();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipenode_layout');
      return null;
    }
    if (!interfaces.every(item =>
      [item.point, item.vector].every(point =>
        [point.x, point.y, point.z].every(Number.isFinite)))) {
      bump(reasons, 'vendor.tch.pipenode_geometry_invalid');
      return null;
    }
    return { version, field, interfaces, name, scale: stream.scale, base: 14 };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipenode_layout');
    return null;
  }
}

export function pipeNodePrimitives(
  _data: PipeNodeData,
  reasons: Map<string, number>,
): Primitive[] {
  bump(reasons, 'vendor.tch.pipenode_base_no_display');
  return [];
}
