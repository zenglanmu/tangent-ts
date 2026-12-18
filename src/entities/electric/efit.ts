// `TCH_EFITTING`: electrical cable-tray fitting.
//
// Base-5 records carry a class-level TDBXDATAMAP with the fitting centre,
// local branch axes, run lengths and widths. Elbow 2D outlines follow the
// stored L/B/corner fields; the 3D wireframe branch is explicitly pending.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { peekIsMapStart, readXDataMap } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface EFittingData {
  mid: Point3;
  length: number;
  width: number;
  direction: { x: number; y: number };
  scale: number;
  /** True when the record carries the native fitting map. */
  native?: boolean;
  runtime?: number;
  elbow?: number;
  tee?: number;
  style?: number;
  corner?: number;
  cover?: number;
  bodyWidth?: number;
  height?: number;
  height1?: number;
  height2?: number;
  length1?: number;
  length2?: number;
  majBr?: Point3;
  minBr?: Point3;
  majNor?: Point3;
  minNor?: Point3;
  normal?: Point3;
  edgeWidth?: number;
  centerLineWidth?: number;
  showCenterLine?: number;
  hasCenterLine?: number;
  single?: number;
  transFit?: number;
  fitType?: string;
  service?: string;
}

function finitePoint(point: Point3 | undefined): point is Point3 {
  return point !== undefined && Number.isFinite(point.x) &&
    Number.isFinite(point.y) && Number.isFinite(point.z);
}

export function parseEFitting(record: VendorRecord, reasons: Map<string, number>): EFittingData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let map;
  let scale: number;
  try {
    const base = readBase6(streams);
    scale = base.scale;
    map = base.map;
    if (base.version === 5) {
      const interfaces = main.readBitShort();
      if (interfaces < 1 || interfaces > 3) {
        bump(reasons, 'vendor.tch.efitting_layout');
        return null;
      }
      if (interfaces >= 2) {
        main.readByte();
        if (interfaces > 2) {
          main.readByte();
          main.readBitShort();
        }
      }
      const version = main.readBitShort();
      if (version < 1 || version > 2) {
        bump(reasons, 'vendor.tch.efitting_layout');
        return null;
      }
      if (peekIsMapStart(streams.text)) map = readXDataMap(main, streams.text).map;
    }
  } catch {
    bump(reasons, 'vendor.tch.efitting_layout');
    return null;
  }
  const start = map.point('Start');
  const end = map.point('End');
  const mid = map.point('Mid') ?? (start && end
    ? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: (start.z + end.z) / 2 }
    : null);
  const segment = start && end ? Math.hypot(end.x - start.x, end.y - start.y) : undefined;
  const numberOr = (key: string): number | undefined => {
    const value = map.number(key);
    return value !== undefined && Number.isFinite(value) ? value : undefined;
  };
  const length = numberOr('L') ?? numberOr('L1') ?? numberOr('L2') ?? segment;
  const width = numberOr('H') ?? numberOr('H1') ?? numberOr('H2') ?? numberOr('L2');
  if (!mid || length === undefined || !Number.isFinite(length) || length <= 0 ||
      !Number.isFinite(mid.x) || !Number.isFinite(mid.y)) {
    bump(reasons, 'vendor.tch.efitting_geometry');
    return null;
  }
  const vector = map.point('MajBr') ?? map.point('MinBr') ?? map.point('Brdir') ?? map.point('Mndir');
  let dx = vector ? vector.x : start && end ? end.x - start.x : 1;
  let dy = vector ? vector.y : start && end ? end.y - start.y : 0;
  const norm = Math.hypot(dx, dy);
  if (!(norm > 1e-9)) { dx = 1; dy = 0; } else { dx /= norm; dy /= norm; }
  const native = map.has('FitSrv') || map.has('Runtime') || map.has('Elbow') ||
    map.has('Tee') || map.has('Corner');
  return {
    mid, length,
    width: width !== undefined && Number.isFinite(width) && width > 0 ? width : length,
    direction: { x: dx, y: dy }, scale,
    native,
    runtime: numberOr('Runtime'),
    elbow: numberOr('Elbow'),
    tee: numberOr('Tee'),
    style: numberOr('Style'),
    corner: numberOr('Corner'),
    cover: numberOr('Cover'),
    bodyWidth: numberOr('B'),
    height: numberOr('H'),
    height1: numberOr('H1'),
    height2: numberOr('H2'),
    length1: numberOr('L1'),
    length2: numberOr('L2'),
    majBr: map.point('MajBr'),
    minBr: map.point('MinBr'),
    majNor: map.point('MajNor'),
    minNor: map.point('MinNor'),
    normal: map.point('Normal'),
    edgeWidth: numberOr('EdageWidth'),
    centerLineWidth: numberOr('CenLineWidth'),
    showCenterLine: numberOr('ShowCntLine'),
    hasCenterLine: numberOr('HasCenLine'),
    single: numberOr('Single'),
    transFit: numberOr('bTransFit'),
    fitType: map.text('Type'),
    service: map.text('FitSrv'),
  };
}

function normalize(v: Point3): Point3 | null {
  const length = Math.hypot(v.x, v.y, v.z);
  if (!(length >= 1e-9)) return null;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

/**
 * Plan endpoints of a straight elbow, relative to the stored Mid and the
 * MajBr/MinBr branch axes. The returned points are the 2D vertices the native
 * edge curve exposes (in order), with z = 0.
 */
export function eFittingElbow2dPoints(
  data: EFittingData,
  reasons: Map<string, number>,
): Point3[] | null {
  const u = normalize(data.majBr ?? { x: 0, y: 0, z: 0 });
  const v = normalize(data.minBr ?? { x: 0, y: 0, z: 0 });
  if (!u || !v) {
    bump(reasons, 'vendor.tch.efitting_2d_axes');
    return null;
  }
  if (Math.abs(u.z) > 1e-6 || Math.abs(v.z) > 1e-6) {
    bump(reasons, 'vendor.tch.efitting_2d_plane_pending');
    return null;
  }
  const corner = data.corner ?? 0;
  const length = data.length;
  const body = data.bodyWidth ?? data.width;
  if (!(length > 0) || !(body > 0)) {
    bump(reasons, 'vendor.tch.efitting_2d_geometry');
    return null;
  }
  const negV = { x: -v.x, y: -v.y, z: -v.z };
  const dot = u.x * negV.x + u.y * negV.y + u.z * negV.z;
  const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
  if (angle < 1) {
    bump(reasons, 'vendor.tch.efitting_2d_angle_pending');
    return null;
  }
  if ((data.transFit ?? 0) !== 0) {
    bump(reasons, 'vendor.tch.efitting_2d_transfit_pending');
    return null;
  }
  if (corner !== 0 && corner !== 2) {
    bump(reasons, 'vendor.tch.efitting_2d_corner_pending');
    return null;
  }
  const mid = data.mid;
  const at = (along: number, side: number): Point3 => ({
    x: mid.x + u.x * along + v.x * side,
    y: mid.y + u.y * along + v.y * side,
    z: 0,
  });
  const half = body / 2;
  const reach = length - half;
  const slot0 = at(-reach, -half);
  if (corner === 0) {
    return [
      at(half, -half),
      at(half, reach),
      at(-half, reach),
      at(-half, length / 2),
      at(-length / 2, half),
      at(-reach, half),
      slot0,
    ];
  }
  const cut = (length - body) / 2 + body * Math.tan(Math.PI / 8);
  return [
    at(-reach + cut, -half),
    at(half, reach - cut),
    at(half, reach),
    at(-half, reach),
    at(-half, length / 2),
    at(-length / 2, half),
    at(-reach, half),
    slot0,
  ];
}

/**
 * Plan endpoints of a straight tee, relative to the stored Mid and the
 * MajBr/MinBr branch axes (native order, with the two beveled branch corners).
 */
export function eFittingTee2dPoints(
  data: EFittingData,
  reasons: Map<string, number>,
): Point3[] | null {
  const u = normalize(data.majBr ?? { x: 0, y: 0, z: 0 });
  const v = normalize(data.minBr ?? { x: 0, y: 0, z: 0 });
  if (!u || !v) {
    bump(reasons, 'vendor.tch.efitting_2d_axes');
    return null;
  }
  if (Math.abs(u.z) > 1e-6 || Math.abs(v.z) > 1e-6) {
    bump(reasons, 'vendor.tch.efitting_2d_plane_pending');
    return null;
  }
  const length1 = data.length1 ?? data.length;
  const length2 = data.length2 ?? data.length;
  const body = data.bodyWidth ?? data.width;
  if (!(length1 > 0) || !(length2 > 0) || !(body > 0)) {
    bump(reasons, 'vendor.tch.efitting_2d_geometry');
    return null;
  }
  const halfMain = length1 / 2;
  const halfBody = body / 2;
  const tip = length2 - halfBody;
  const inset = (length2 - body) / 2;
  if (!(tip > 0) || !(inset >= 0)) {
    bump(reasons, 'vendor.tch.efitting_2d_geometry');
    return null;
  }
  const at = (along: number, side: number): Point3 => ({
    x: data.mid.x + u.x * along + v.x * side,
    y: data.mid.y + u.y * along + v.y * side,
    z: 0,
  });
  const p0 = at(halfMain, -halfBody);
  const p1 = at(halfMain, halfBody);
  const p2 = at(halfMain - inset, halfBody);
  const p3 = at(halfBody, halfBody + inset);
  const p4 = at(halfBody, tip);
  const p5 = at(-halfBody, tip);
  const p6 = at(-halfBody, halfBody + inset);
  const p7 = at(-(halfBody + inset), halfBody);
  const p8 = at(-halfMain, halfBody);
  const p9 = at(-halfMain, -halfBody);
  if ((data.style ?? 0) === 2) {
    if ((data.corner ?? 0) !== 2) {
      bump(reasons, 'vendor.tch.efitting_2d_tee_pending');
      return null;
    }
    const cut = inset + body * Math.tan(Math.PI / 8);
    const bevel = at(halfMain - cut, -halfBody);
    return [p5, p1, p0, p1, p2, p3, p4, p5, p6, bevel, p7, p8, p9];
  }
  return [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9];
}

export function eFittingPrimitives(data: EFittingData, reasons: Map<string, number>): Primitive[] {
  if (data.native) {
    if (data.runtime === 2 && data.elbow === 1) {
      const points = eFittingElbow2dPoints(data, reasons);
      if (points) {
        const origin: Point3 = { x: 0, y: 0, z: 0 };
        return points.map(point => ({ kind: 0, points: [origin, point] }) as Primitive);
      }
      return [];
    }
    if (data.tee === 1 || data.runtime === 5) {
      const points = eFittingTee2dPoints(data, reasons);
      if (points) {
        const origin: Point3 = { x: 0, y: 0, z: 0 };
        return points.map(point => ({ kind: 0, points: [origin, point] }) as Primitive);
      }
      return [];
    }
    bump(reasons, 'vendor.tch.efitting_2d_runtime_pending');
    return [];
  }
  const halfLength = data.length / 2;
  const halfWidth = data.width / 2;
  const ux = data.direction.x;
  const uy = data.direction.y;
  const nx = -uy;
  const ny = ux;
  const at = (along: number, side: number): Point3 => ({
    x: data.mid.x + ux * along + nx * side,
    y: data.mid.y + uy * along + ny * side,
    z: data.mid.z,
  });
  const points = [at(-halfLength, -halfWidth), at(halfLength, -halfWidth),
    at(halfLength, halfWidth), at(-halfLength, halfWidth), at(-halfLength, -halfWidth)];
  if (points.length < 3) {
    bump(reasons, 'vendor.tch.efitting_geometry');
    return [];
  }
  return [{ kind: 0, points }];
}

function closedFace(points: Point3[]): Primitive {
  return { kind: 0, points: [...points, points[0]] };
}

function planFaces(
  plan: Point3[],
  baseZ: number,
  height: number,
  triangles: ReadonlyArray<readonly [number, number, number]>,
  sideEdges: ReadonlyArray<readonly [number, number]>,
): Primitive[] {
  const base = plan.map(point => ({ x: point.x, y: point.y, z: baseZ }));
  const top = base.map(point => ({ x: point.x, y: point.y, z: baseZ + height }));
  const faces: Primitive[] = [];
  for (const [a, b, c] of triangles) {
    faces.push(closedFace([base[a], base[b], base[c]]));
  }
  for (const [a, b] of sideEdges) {
    faces.push(closedFace([base[a], base[b], top[b], top[a]]));
  }
  return faces;
}

function elbowStyle01Faces(data: EFittingData, reasons: Map<string, number>): Primitive[] {
  const plan = eFittingElbow2dPoints(data, reasons);
  if (!plan || plan.length < 7) return [];
  const height = data.height ?? data.width;
  if (!(height > 0)) {
    bump(reasons, 'vendor.tch.efitting_spatial_geometry');
    return [];
  }
  return planFaces(
    plan,
    data.mid.z,
    height,
    [[0, 1, 2], [4, 5, 6], [6, 3, 4], [0, 2, 3], [3, 6, 0]],
    [[6, 0], [0, 1], [2, 3], [3, 4], [4, 5]],
  );
}

function teeStyle01Faces(data: EFittingData, reasons: Map<string, number>): Primitive[] {
  const plan = eFittingTee2dPoints(data, reasons);
  if (!plan || plan.length !== 10) return [];
  const height = data.height ?? data.width;
  if (!(height > 0)) {
    bump(reasons, 'vendor.tch.efitting_spatial_geometry');
    return [];
  }
  const u = normalize(data.majBr ?? { x: 0, y: 0, z: 0 });
  const v = normalize(data.minBr ?? { x: 0, y: 0, z: 0 });
  const winding = u && v ? u.x * v.y - u.y * v.x : 1;
  const triangles = winding >= 0
    ? [[4, 5, 6], [7, 8, 9], [9, 6, 7], [9, 0, 1], [3, 4, 6], [6, 2, 3], [9, 1, 2], [2, 6, 9]] as const
    : [[9, 0, 1], [3, 4, 5], [5, 2, 3], [7, 8, 9], [9, 6, 7], [9, 1, 2], [2, 5, 6], [6, 9, 2]] as const;
  return planFaces(
    plan,
    data.mid.z,
    height,
    triangles,
    [[9, 0], [8, 7], [2, 1], [2, 3], [7, 6], [6, 5], [3, 4]],
  );
}

/** Native 3D fitting faces; unported style/corner branches keep explicit pending codes. */
export function eFitting3dPrimitives(data: EFittingData, reasons: Map<string, number>): Primitive[] {
  if (!data.native) return [];
  if (data.runtime === 2 && data.elbow === 1) {
    const style = data.style ?? 0;
    const corner = data.corner ?? 0;
    if (style <= 1 && corner === 0) {
      const faces = elbowStyle01Faces(data, reasons);
      if (faces.length > 0) return faces;
    }
    bump(reasons, 'vendor.tch.efitting_spatial_elbow_pending');
    return [];
  }
  if (data.tee === 1 || data.runtime === 5) {
    const style = data.style ?? 0;
    if (style <= 1) {
      const faces = teeStyle01Faces(data, reasons);
      if (faces.length > 0) return faces;
    }
    bump(reasons, 'vendor.tch.efitting_spatial_tee_pending');
    return [];
  }
  bump(reasons, 'vendor.tch.efitting_spatial_runtime_pending');
  return [];
}
