// `TCH_UNDERLYINGSURFACE`: space-derived underlying surface entity.
// After the shared T30 space payload it stores class version, dataVersion,
// byte, ushort, double, handle, byte, double, six plain strings and a final
// ushort. The generated fixture has an empty outline; a non-empty outline is
// emitted at the stored point and otherwise `underlyingsurface_no_geometry`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Base14Reader } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives } from '../../core/poly2d.ts';
import { parseTdSpaceRecord } from '../general/tdb-space.ts';
import type { TdSpaceData } from '../general/tdb-space.ts';

export interface UnderlyingSurfaceData {
  space: TdSpaceData;
  version: number;
  dataVersion: number;
  byte1: number;
  ushort: number;
  double1: number;
  byte2: number;
  double2: number;
  strings: string[];
  tailUshort: number;
  scale: number;
  base: number;
}

export function parseUnderlyingSurface(
  record: VendorRecord,
  reasons: Map<string, number>,
): UnderlyingSurfaceData | null {
  const parsed = parseTdSpaceRecord(record, reasons);
  if (!parsed) return null;
  const { data: space, stream } = parsed;
  try {
    const main = stream.main;
    const version = main.readBitShort();
    if (version > 1) {
      bump(reasons, 'vendor.tch.underlyingsurface_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.underlyingsurface_unsupported_version');
      return null;
    }
    const byte1 = stream.nextInt();
    const ushort = stream.nextInt();
    const double1 = stream.nextDouble();
    // A handle lies in the handle stream; it does not affect main/text.
    const byte2 = stream.nextInt();
    const double2 = stream.nextDouble();
    const strings: string[] = [];
    for (let index = 0; index < 6; index += 1) strings.push(stream.nextPlain());
    const tailUshort = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.underlyingsurface_layout');
      return null;
    }
    if (![double1, double2].every(Number.isFinite) ||
        ![byte1, ushort, byte2, tailUshort].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.underlyingsurface_layout');
      return null;
    }
    return {
      space, version, dataVersion, byte1, ushort, double1, byte2, double2,
      strings, tailUshort, scale: space.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.underlyingsurface_layout');
    return null;
  }
}

export function underlyingSurfacePrimitives(
  data: UnderlyingSurfaceData,
  reasons: Map<string, number>,
): Primitive[] {
  const out: Primitive[] = [];
  for (const polygon of [data.space.outline, ...data.space.polygons]) {
    if (polygon.vertices.length >= 2) {
      out.push(...poly2dPrimitives(
        polygon, data.space.point.z, reasons, 'vendor.tch.underlyingsurface',
      ));
    }
  }
  if (out.length === 0) {
    bump(reasons, 'vendor.tch.underlyingsurface_no_geometry');
    return [];
  }
  bump(reasons, 'vendor.tch.underlyingsurface_outline_only');
  return out;
}
