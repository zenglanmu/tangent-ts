// `TCH_VERTICALSECTION`: vertical profile section (TDbVerticalSection).
// TDbEntity + TLabelStyle, then class version<5. The version<4 branch used by
// the sample stores a base point, three ushorts, four doubles, a label string,
// a TWellData list and a point3d profile list.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface VerticalSectionData {
  point: Point3;
  label: string;
  wellCount: number;
  points: Point3[];
  version: number;
  scale: number;
}

export function parseVerticalSection(
  record: VendorRecord,
  reasons: Map<string, number>,
): VerticalSectionData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const labelVersion = main.readByte();
    if (labelVersion < 1 || labelVersion > 3) {
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    if (labelVersion >= 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.verticalsection_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    main.readBitDouble(); main.readBitDouble();
    const version = main.readByte();
    if (version < 1 || version > 4) {
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    if (version === 4) {
      bump(reasons, 'vendor.tch.verticalsection_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    main.readBitShort(); main.readBitShort(); main.readBitShort();
    main.readBitDouble(); main.readBitDouble(); main.readBitDouble(); main.readBitDouble();
    const label = streams.text.next();
    const wellCount = main.readBitShort();
    if (wellCount < 0 || wellCount > 256) {
      bump(reasons, 'vendor.tch.verticalsection_layout');
      return null;
    }
    for (let index = 0; index < wellCount; index += 1) {
      streams.text.next(); // well name
      main.readBitShort();
      for (let i = 0; i < 9; i += 1) main.readBitDouble();
      main.readBit(); main.readBit();
      // handle slot is in the handle stream
      if (version > 2) {
        main.readBitDouble();
        if (version < 3) main.readBitShort();
        else main.readBitDouble();
        streams.text.next();
      }
    }
    const pointCount = main.readBitShort();
    if (pointCount < 0 || pointCount > 4096) {
      bump(reasons, 'vendor.tch.verticalsection_layout');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < pointCount; index += 1) points.push(main.read3BitDouble());
    if (version > 1) streams.text.next();
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.verticalsection_layout');
      return null;
    }
    if (![point.x, point.y, point.z].every(Number.isFinite) ||
        points.some(p => ![p.x, p.y, p.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.verticalsection_geometry_invalid');
      return null;
    }
    return { point, label, wellCount, points, version, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.verticalsection_layout');
    return null;
  }
}

export function verticalSectionPrimitives(data: VerticalSectionData, reasons: Map<string, number>): Primitive[] {
  if (data.points.length >= 2) {
    return [{ kind: 0, points: data.points.map(p => ({ x: p.x, y: p.y, z: p.z })) }];
  }
  const p = data.points[0] ?? data.point;
  const size = 50;
  return [
    { kind: 0, points: [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }] },
    { kind: 0, points: [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }] },
  ];
}
