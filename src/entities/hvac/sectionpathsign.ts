// `TCH_SECTIONPATHSIGN`: section path sign (TDbSectionPathSign).
// TDbCurveEntity base, int32 class version, then the version-1 plain branch.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface SectionPathSignData {
  start: Point3; end: Point3; direction: Point3; value: number;
  label: string; points: Point3[]; scale: number;
}

export function parseSectionPathSign(record: VendorRecord, reasons: Map<string, number>): SectionPathSignData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readBitLong();
    if (version < 0 || version > 2) {
      bump(reasons, 'vendor.tch.sectionpathsign_unsupported_version');
      return null;
    }
    if (version !== 1) {
      bump(reasons, 'vendor.tch.sectionpathsign_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const direction = main.read3BitDouble();
    const value = main.readBitDouble();
    main.readBit();
    const points = [main.read3BitDouble(), main.read3BitDouble()];
    const label = streams.text.next();
    const handleCount = main.readBitLong();
    if (handleCount < 0 || handleCount > 256) {
      bump(reasons, 'vendor.tch.sectionpathsign_layout');
      return null;
    }
    if (![start, end, direction, ...points].every(p => [p.x, p.y, p.z].every(Number.isFinite)) ||
        !Number.isFinite(value)) {
      bump(reasons, 'vendor.tch.sectionpathsign_geometry_invalid');
      return null;
    }
    return { start, end, direction, value, label, points, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.sectionpathsign_layout');
    return null;
  }
}

export function sectionPathSignPrimitives(data: SectionPathSignData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}
