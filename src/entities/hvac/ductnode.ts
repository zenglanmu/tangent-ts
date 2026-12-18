// `TCH_DUCTNODE`: duct node (TDbDuctNode, tch_pipewire ).
//
// TDbPipeNode + version<3 fields (point, box sizes, booleans) and a
// TDuctIFaceMakeup list. This port handles the empty-list variant.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { readPipeNode } from '../water/pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface DuctNodeData {
  point: Point3;
  width: number;
  height: number;
  version: number;
  scale: number;
}

export function parseDuctNode(record: VendorRecord, reasons: Map<string, number>): DuctNodeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    readPipeNode(streams);
    const version = main.readByte();
    if (version < 1 || version > 3) {
      bump(reasons, 'vendor.tch.ductnode_unsupported_version');
      return null;
    }
    if (version === 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.ductnode_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.ductnode_unsupported_version');
      return null;
    }
    if (version >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.ductnode_cipher_unsupported');
        return null;
      }
    }
    main.readByte();
    const point = main.read3BitDouble();
    for (let index = 0; index < 4; index += 1) main.readByte();
    const widthCandidate = main.readBitDouble();
    const heightCandidate = main.readBitDouble();
    main.readByte();
    main.readBitDouble(); main.readBitDouble();
    main.readBit(); main.readByte(); main.readBit(); main.readByte();
    let makeupCount = main.readBitShort();
    if (makeupCount < 0 || makeupCount > 64) {
      makeupCount = 0;
      bump(reasons, 'vendor.tch.ductnode_makeup_count');
    }
    for (let index = 0; index < makeupCount; index += 1) {
      const save = main.position;
      const makeupVersion = main.readByte();
      if (makeupVersion > 2) {
        // Some records carry a non-makeup byte after the first item; keep the
        // already decoded node geometry and stop the optional list here.
        main.position = save;
        bump(reasons, 'vendor.tch.ductnode_makeup_skipped');
        break;
      }
      main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
      if (makeupVersion >= 2) {
        main.readByte(); main.readByte(); main.readByte();
        main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
        main.readByte(); main.readByte();
      }
    }
    if (version >= 2) {
      main.readByte(); main.readByte(); main.readBit();
      main.readByte(); main.readBitDouble();
      try { streams.text.next(); } catch { bump(reasons, 'vendor.tch.ductnode_label_missing'); }
    }
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.ductnode_geometry_invalid');
      return null;
    }
    return {
      point,
      width: widthCandidate > 0 ? widthCandidate : 200,
      height: heightCandidate > 0 ? heightCandidate : 200,
      version, scale: base.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.ductnode_layout');
    return null;
  }
}

export function ductNodePrimitives(data: DuctNodeData, reasons: Map<string, number>): Primitive[] {
  const halfWidth = data.width / 2;
  const halfHeight = data.height / 2;
  const { point } = data;
  return [{ kind: 0, points: [
    { x: point.x - halfWidth, y: point.y - halfHeight, z: point.z },
    { x: point.x + halfWidth, y: point.y - halfHeight, z: point.z },
    { x: point.x + halfWidth, y: point.y + halfHeight, z: point.z },
    { x: point.x - halfWidth, y: point.y + halfHeight, z: point.z },
    { x: point.x - halfWidth, y: point.y - halfHeight, z: point.z },
  ] }];
}