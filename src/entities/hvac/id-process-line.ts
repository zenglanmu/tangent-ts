// `TCH_IDPROCESSLINE`: process-line identity entity.
// Base-14 body (version <= 2): version BitShort, then for version 2 a
// dataVersion byte, three main-stream handles, an encrypted boolean text value
// (mode chosen by the record), and two Point3d fields. The display polyline has
// four nodes: the first endpoint, a point 60% of the way to the second, the
// same direction extended by 60 units, and the second endpoint. The stored
// boolean swaps which point is first.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { base14Encryption, decodeBase14String, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { openT20Streams } from '../../core/t20.ts';

export interface IdProcessLineData {
  version: number;
  dataVersion: number;
  handles: [bigint, bigint, bigint];
  flag: boolean;
  mode: number;
  points: [Point3, Point3];
  scale: number;
  base: number;
}

function decodeBooleanText(raw: string): { value: boolean; mode: number } | null {
  let found: { value: boolean; mode: number } | null = null;
  for (let mode = 0; mode < 256; mode += 1) {
    const encryption = base14Encryption(mode);
    let text: string;
    try {
      text = decodeBase14String(raw, encryption.base, encryption.key);
    } catch {
      continue;
    }
    if (text !== '0' && text !== '1') continue;
    if (found !== null) return null;
    found = { value: text === '1', mode };
  }
  return found;
}

export function parseIdProcessLine(
  record: VendorRecord,
  reasons: Map<string, number>,
): IdProcessLineData | null {
  try {
    const streams = openT20Streams(record);
    const main = streams.main;
    const version = main.readBitShort();
    if (version < 0 || version > 2) {
      bump(reasons, 'vendor.tch.idprocessline_unsupported_version');
      return null;
    }
    if (version < 2) {
      bump(reasons, 'vendor.tch.idprocessline_legacy_layout');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.idprocessline_unsupported_version');
      return null;
    }
    const handles: [bigint, bigint, bigint] = [
      main.readHandle(record.handle),
      main.readHandle(record.handle),
      main.readHandle(record.handle),
    ];
    const raw = streams.text.next();
    const decoded = decodeBooleanText(raw);
    if (!decoded) {
      bump(reasons, 'vendor.tch.idprocessline_boolean_mode');
      return null;
    }
    const point1 = readBase14Point3d(main, dataVersion);
    const point2 = readBase14Point3d(main, dataVersion);
    if (main.remaining !== 0 || streams.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.idprocessline_layout');
      return null;
    }
    if (![point1.x, point1.y, point1.z, point2.x, point2.y, point2.z]
      .every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.idprocessline_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, handles, flag: decoded.value, mode: decoded.mode,
      points: [point1, point2], scale: 1, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.idprocessline_layout');
    return null;
  }
}

export function idProcessLinePrimitives(
  data: IdProcessLineData,
  reasons: Map<string, number>,
): Primitive[] {
  const [pointA, pointB] = data.points;
  const start = data.flag ? pointA : pointB;
  const end = data.flag ? pointB : pointA;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const angle = length > 0 ? Math.atan2(dy, dx) : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const reach = length * 0.6;
  const reachPoint = {
    x: start.x + cos * reach,
    y: start.y + sin * reach,
    z: start.z,
  };
  const tipPoint = {
    x: reachPoint.x + cos * 60,
    y: reachPoint.y + sin * 60,
    z: start.z,
  };
  if (length > 0) bump(reasons, 'vendor.tch.idprocessline_endpoint_geometry_pending');
  return [{
    kind: 0,
    points: [{ ...start }, reachPoint, tipPoint, { ...end }],
  }];
}
