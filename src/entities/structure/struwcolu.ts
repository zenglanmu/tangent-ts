// `TCH_STRU_WCOLUSECT`: TDbStruWColuSect on TDbStruEntityBase.
// The version >=2 branch stores two doubles, a point3d, a double, two ushorts
// and three strings. Draw a bounded cross at the insertion point.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface StruWColuSectData { point: Point3; ratio: number; labels: string[]; scale: number }

export function parseStruWColuSect(record: VendorRecord, reasons: Map<string, number>): StruWColuSectData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version < 2) {
      bump(reasons, 'vendor.tch.struwcolu_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble();
    const point = main.read3BitDouble();
    const ratio = main.readBitDouble();
    main.readBitShort(); main.readBitShort();
    const labels = [streams.text.next(), streams.text.next(), streams.text.next()];
    if (![point.x, point.y, point.z].every(Number.isFinite) || !Number.isFinite(ratio)) {
      bump(reasons, 'vendor.tch.struwcolu_geometry_invalid');
      return null;
    }
    return { point, ratio, labels, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.struwcolu_layout');
    return null;
  }
}

export function struWColuSectPrimitives(data: StruWColuSectData, reasons: Map<string, number>): Primitive[] {
  const p = data.point; const s = 50;
  return [
    { kind: 0, points: [{ x: p.x - s, y: p.y, z: p.z }, { x: p.x + s, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - s, z: p.z }, { x: p.x, y: p.y + s, z: p.z }] },
  ];
}
