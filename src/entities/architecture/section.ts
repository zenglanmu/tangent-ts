// `TCH_Section` (TDbSection, T30 ).
//
// Base-14 TDbCurveEntity base, then BitLong class version (fixture 2):
// dataVersion, plain section name, two encrypted doubles, point3d (main),
// TObjSectionRecord count (encrypted int32; non-empty lists are refused),
// nested fill list count (main), two encrypted bools, plain style string,
// one encrypted bool and two encrypted point3d fields (main).
// The native 2D draw renders the section line/symbol and labels; this decoder
// exposes the fields and emits the base line between the two stored points.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';

export interface SectionData {
  version: number;
  dataVersion: number;
  name: string;
  double1: number;
  double2: number;
  origin: Point3;
  recordCount: number;
  fillCount: number;
  toggle1: number;
  toggle2: number;
  style: string;
  toggle3: number;
  start: Point3;
  end: Point3;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseSection(
  record: VendorRecord,
  reasons: Map<string, number>,
): SectionData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.section_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readBitLong();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.section_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.section_unsupported_version');
      return null;
    }
    const name = stream.nextPlain();
    const double1 = stream.nextDouble();
    const double2 = stream.nextDouble();
    const origin = readBase14Point3d(main, dataVersion);
    const recordCount = stream.nextInt();
    if (recordCount < 0 || recordCount > 4096) {
      bump(reasons, 'vendor.tch.section_layout');
      return null;
    }
    if (recordCount > 0) {
      bump(reasons, 'vendor.tch.section_records_pending');
      return null;
    }
    const fillCount = main.readBitLong();
    if (fillCount < 0 || fillCount > 4096) {
      bump(reasons, 'vendor.tch.section_layout');
      return null;
    }
    if (fillCount > 0) {
      bump(reasons, 'vendor.tch.section_fills_pending');
      return null;
    }
    const toggle1 = stream.nextInt();
    const toggle2 = stream.nextInt();
    const style = stream.nextPlain();
    const toggle3 = stream.nextInt();
    const start = readBase14Point3d(main, dataVersion);
    const end = readBase14Point3d(main, dataVersion);
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.section_layout');
      return null;
    }
    if (![double1, double2].every(Number.isFinite) ||
        ![origin, start, end].every(point =>
          [point.x, point.y, point.z].every(value =>
            Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        ![toggle1, toggle2, toggle3, fillCount].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.section_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, name, double1, double2, origin, recordCount,
      fillCount, toggle1, toggle2, style, toggle3, start, end,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.section_layout');
    return null;
  }
}

const SECTION_TEXT_HEIGHT = 3.5;
const SECTION_CAP_HEIGHT_FACTOR = 0.85;
const SECTION_LABEL_GAP_FACTOR = 0.7;
const SECTION_ADVANCE: Readonly<Record<string, number>> = {
  S: 0.6, E: 0.5, C: 0.6, T: 0.55, I: 0.25, O: 0.65, N: 0.65,
};

function sectionTextWidth(value: string, height: number): number {
  let advance = 0;
  for (const character of value) {
    advance += SECTION_ADVANCE[character.toUpperCase()] ?? 0.6;
  }
  return advance * height;
}

export function sectionPrimitives(
  data: SectionData,
  reasons: Map<string, number>,
): Primitive[] {
  if (![data.start, data.end].every(point =>
    [point.x, point.y, point.z].every(Number.isFinite)) ||
    !Number.isFinite(data.scale)) {
    bump(reasons, 'vendor.tch.section_geometry_invalid');
    return [];
  }
  const heightScaled = SECTION_TEXT_HEIGHT * data.scale;
  const width = sectionTextWidth(data.name, heightScaled);
  const extentHeight = SECTION_CAP_HEIGHT_FACTOR * heightScaled;
  const centerX = (data.start.x - data.end.x) * 0.5 + data.end.x;
  const textY = data.end.y - extentHeight;
  const lineY = textY - extentHeight * SECTION_LABEL_GAP_FACTOR;
  const out: Primitive[] = [
    {
      kind: 4,
      origin: { x: centerX, y: textY, z: 0 },
      height: SECTION_TEXT_HEIGHT,
      rotation: 0,
      wrapWidth: 0,
      attachment: 5,
      text: data.name,
    },
    {
      kind: 0,
      points: [
        { x: centerX - width * 0.5, y: lineY, z: 0 },
        { x: centerX + width * 0.5, y: lineY, z: 0 },
      ],
    },
  ];
  if (data.toggle3 !== 0) {
    out.push({
      kind: 0,
      points: [
        { x: data.start.x, y: data.start.y, z: 0 },
        { x: data.end.x, y: data.start.y, z: 0 },
        { x: data.end.x, y: data.end.y, z: 0 },
        { x: data.start.x, y: data.end.y, z: 0 },
        { x: data.start.x, y: data.start.y, z: 0 },
      ],
    });
  }
  return out;
}
