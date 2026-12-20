// `TCH_SMOKECONTROLZONE`: space-derived smoke control zone.
// After the shared T30 space payload it stores a BitShort version (<3) and a
// dataVersion byte; no additional geometry fields. The fixture has no outline,
// so the display builder reports `smokecontrolzone_no_geometry`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { bump } from '../../core/diagnostics.ts';
import { parseTdSpaceRecord } from '../general/tdb-space.ts';
import type { TdSpaceData } from '../general/tdb-space.ts';
import { poly2dPrimitives } from '../../core/poly2d.ts';

export interface SmokeControlZoneData {
  space: TdSpaceData;
  version: number;
  dataVersion: number;
  scale: number;
  base: number;
}

export function parseSmokeControlZone(
  record: VendorRecord,
  reasons: Map<string, number>,
): SmokeControlZoneData | null {
  const parsed = parseTdSpaceRecord(record, reasons);
  if (!parsed) return null;
  const { data: space, stream } = parsed;
  try {
    const main = stream.main;
    const version = main.readBitShort();
    if (version > 2) {
      bump(reasons, 'vendor.tch.smokecontrolzone_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.smokecontrolzone_unsupported_version');
      return null;
    }
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.smokecontrolzone_layout');
      return null;
    }
    if (!Number.isInteger(version)) {
      bump(reasons, 'vendor.tch.smokecontrolzone_layout');
      return null;
    }
    return {
      space, version, dataVersion, scale: space.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.smokecontrolzone_layout');
    return null;
  }
}

export function smokeControlZonePrimitives(
  data: SmokeControlZoneData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  for (const polygon of [data.space.outline, ...data.space.polygons]) {
    if (polygon.vertices.length >= 2) {
      primitives.push(...poly2dPrimitives(
        polygon, data.space.point.z, reasons, 'vendor.tch.smokecontrolzone',
      ));
    }
  }
  if (primitives.length === 0) {
    bump(reasons, 'vendor.tch.smokecontrolzone_no_geometry');
    return [];
  }
  bump(reasons, 'vendor.tch.smokecontrolzone_outline_only');
  return primitives;
}
