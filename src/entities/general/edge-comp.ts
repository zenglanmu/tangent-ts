// `TCH_EDGECOMP`: edge component (TDbEdgeComp).
//
// Base-14 version 2: dataVersion, point3d, Poly2D outline, double, byte,
// optional second Poly2D, two point3d fields, double, plain label, byte,
// uint32, four bytes, two doubles, byte, two doubles and a trailing byte.
// The generated fixture has empty outlines and reports `edgecomp_no_outline`;
// before drawing its (empty) outline loop the display builder still emits one
// empty polyline, which is kept so an empty record stays visible to the host.
// Non-empty outlines are emitted at the stored point.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { readPoly2D, poly2dPrimitives } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';

export interface EdgeCompData {
  version: number;
  dataVersion: number;
  point: Point3;
  outline: Poly2D;
  double1: number;
  byte1: number;
  secondOutline: Poly2D | null;
  point2: Point3;
  point3: Point3;
  double2: number;
  label: string;
  byte2: number;
  uint32: number;
  bytes: number[];
  doubles1: number[];
  byte3: number;
  doubles2: number[];
  tail: number;
  scale: number;
  base: number;
}

const MAX_POINT = 1e12;

export function parseEdgeComp(
  record: VendorRecord,
  reasons: Map<string, number>,
): EdgeCompData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.edgecomp_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.edgecomp_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.edgecomp_unsupported_version');
      return null;
    }
    const point = readBase14Point3d(main, dataVersion);
    const outline = readPoly2D(main, reasons, 'vendor.tch.edgecomp', { allowEmpty: true });
    if (!outline) return null;
    const double1 = stream.nextDouble();
    const byte1 = stream.nextInt();
    let secondOutline: Poly2D | null = null;
    if (byte1 === 1) {
      secondOutline = readPoly2D(main, reasons, 'vendor.tch.edgecomp', { allowEmpty: true });
      if (!secondOutline) return null;
    }
    const point2 = readBase14Point3d(main, dataVersion);
    const point3 = readBase14Point3d(main, dataVersion);
    const double2 = stream.nextDouble();
    const label = stream.nextPlain();
    const byte2 = stream.nextInt();
    const uint32 = stream.nextInt();
    const bytes = [stream.nextInt(), stream.nextInt(), stream.nextInt(), stream.nextInt()];
    const doubles1 = [stream.nextDouble(), stream.nextDouble()];
    const byte3 = stream.nextInt();
    const doubles2 = [stream.nextDouble(), stream.nextDouble()];
    const tail = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.edgecomp_layout');
      return null;
    }
    if (![double1, double2, ...doubles1, ...doubles2].every(Number.isFinite) ||
        ![point, point2, point3].every(item =>
          [item.x, item.y, item.z].every(value =>
            Number.isFinite(value) && Math.abs(value) <= MAX_POINT)) ||
        ![byte1, byte2, byte3, uint32, tail, ...bytes].every(Number.isInteger)) {
      bump(reasons, 'vendor.tch.edgecomp_geometry_invalid');
      return null;
    }
    return {
      version, dataVersion, point, outline, double1, byte1, secondOutline,
      point2, point3, double2, label, byte2, uint32, bytes, doubles1,
      byte3, doubles2, tail,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.edgecomp_layout');
    return null;
  }
}

export function edgeCompPrimitives(
  data: EdgeCompData,
  reasons: Map<string, number>,
): Primitive[] {
  const outlines = [data.outline, data.secondOutline]
    .filter((item): item is Poly2D => !!item && item.vertices.length >= 2);
  if (outlines.length === 0) {
    bump(reasons, 'vendor.tch.edgecomp_no_outline');
    return [{ kind: 0, points: [] }];
  }
  const primitives: Primitive[] = [];
  for (const outline of outlines) {
    primitives.push(...poly2dPrimitives(outline, data.point.z, reasons, 'vendor.tch.edgecomp'));
  }
  bump(reasons, 'vendor.tch.edgecomp_outline_only');
  return primitives;
}
