// `TCH_CABLETRY`: electrical cable tray (TDbECabletry).
//
// TDbPipeBase: interfaces version, pipe-base version, optional TDBXDATAMAP,
// extents-edge list (each edge: BitLong item count; each item: three point3d,
// BitShort, BitLong, BitDouble), handle count; then the cable-tray BitShort
// version (<2). The three points of every item form one tray outline segment.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { peekIsMapStart, readXDataMap } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface CableTrayData {
  version: number;
  items: Point3[][];
  /** Items grouped per stored edge record (empty groups are omitted). */
  edgeGroups?: Point3[][][];
  scale: number;
  start?: Point3;
  end?: Point3;
  width?: number;
  height?: number;
  elevation?: number;
  normal?: Point3;
  style?: number;
  cover?: number;
  segLen?: number;
  segShow?: number;
  showCenterLine?: number;
  edgeWidth?: number;
  edgeWeight?: number;
  tcable?: number;
  corner?: number;
  type?: string;
  segment?: { start: Point3; end: Point3; width: number };
}

function finitePoint(point: Point3 | undefined): Point3 | undefined {
  if (!point) return undefined;
  return [point.x, point.y, point.z].every(Number.isFinite) ? point : undefined;
}

export function parseCableTray(record: VendorRecord, reasons: Map<string, number>): CableTrayData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const interfaces = main.readBitShort();
    if (interfaces < 1 || interfaces > 3) {
      bump(reasons, 'vendor.tch.cabletray_layout');
      return null;
    }
    if (interfaces >= 2) {
      main.readByte();
      if (interfaces > 2) {
        main.readByte();
        main.readBitShort();
      }
    }
    const pipeVersion = main.readBitShort();
    if (pipeVersion < 1 || pipeVersion > 3) {
      bump(reasons, 'vendor.tch.cabletray_unsupported_version');
      return null;
    }
    let map = base.map;
    if (pipeVersion < 2 && peekIsMapStart(streams.text)) map = readXDataMap(main, streams.text).map;
    if (pipeVersion >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.cabletray_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.cabletray_unsupported_version');
      return null;
    }
    const edgeCount = main.readBitLong();
    if (edgeCount < 0 || edgeCount > 4096) {
      bump(reasons, 'vendor.tch.cabletray_edge_count');
      return null;
    }
    const items: Point3[][] = [];
    const edgeGroups: Point3[][][] = [];
    for (let edge = 0; edge < edgeCount; edge += 1) {
      const count = main.readBitLong();
      if (count < 0 || count > 4096) {
        bump(reasons, 'vendor.tch.cabletray_edge_count');
        return null;
      }
      const group: Point3[][] = [];
      for (let item = 0; item < count; item += 1) {
        const points: Point3[] = [];
        for (let point = 0; point < 3; point += 1) points.push(main.read3BitDouble());
        main.readBitShort();
        main.readBitLong();
        main.readBitDouble();
        items.push(points);
        group.push(points);
      }
      if (group.length > 0) edgeGroups.push(group);
    }
    const handleCount = main.readBitLong();
    if (handleCount < 0 || handleCount > 4096) {
      bump(reasons, 'vendor.tch.cabletray_layout');
      return null;
    }
    const version = main.readBitShort();
    if (version > 1) {
      bump(reasons, 'vendor.tch.cabletray_unsupported_version');
      return null;
    }
    if (!items.every(points => points.every(point =>
      [point.x, point.y, point.z].every(Number.isFinite)))) {
      bump(reasons, 'vendor.tch.cabletray_geometry_invalid');
      return null;
    }
    const start = finitePoint(map.point('Start'));
    const end = finitePoint(map.point('End'));
    const width = map.number('B') ?? map.number('H');
    const height = map.number('H');
    const normalRaw = map.point('Normal');
    const normal = finitePoint(normalRaw);
    const tcable = map.number('TCable');
    let segment: CableTrayData['segment'];
    if (start && end && width !== undefined && width > 0 && Number.isFinite(width) &&
        Math.hypot(end.x - start.x, end.y - start.y) > 1e-9) {
      segment = { start, end, width };
    }
    if (tcable === 2) bump(reasons, 'vendor.tch.cabletray_branch_pending');
    return {
      version, items, edgeGroups, scale: base.scale, start, end,
      width, height, elevation: map.number('El'),
      normal: normal && (normal.x !== 0 || normal.y !== 0 || normal.z !== 0) ? normal : undefined,
      style: map.number('Style'), cover: map.number('Cover'),
      segLen: map.number('SegLen'), segShow: map.number('SegShow'),
      showCenterLine: map.number('ShowCntLine'),
      edgeWidth: map.number('EdageWidth'), edgeWeight: map.number('EdageWeight'),
      tcable, corner: map.number('Corner'), type: map.text('Type') || undefined,
      segment,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.cabletray_layout');
    return null;
  }
}

const EPS = 1e-9;

function sub(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(a: Point3, factor: number): Point3 {
  return { x: a.x * factor, y: a.y * factor, z: a.z * factor };
}

function cross(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(a: Point3): Point3 | null {
  const length = Math.hypot(a.x, a.y, a.z);
  if (!(length > EPS) || !Number.isFinite(length)) return null;
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}

/** Plan-frame basis: direction and the +90-degree rotated width vector. */
function trayBasis(data: CableTrayData): {
  start: Point3; end: Point3; dir: Point3; normal: Point3; widthDir: Point3; length: number;
} | null {
  const start = data.start ?? data.segment?.start;
  const end = data.end ?? data.segment?.end;
  if (!start || !end || !finitePoint(start) || !finitePoint(end)) return null;
  const rawDir = sub(end, start);
  const length = Math.hypot(rawDir.x, rawDir.y, rawDir.z);
  const dir = normalize(rawDir);
  if (!dir || !(length > EPS)) return null;
  const rawNormal = data.normal ?? { x: 0, y: 0, z: 1 };
  const normal = normalize(rawNormal) ?? { x: 0, y: 0, z: 1 };
  // A +90-degree rotation about the tray normal maps the axis to the width axis.
  const widthDir = normalize(cross(normal, dir));
  if (!widthDir) return null;
  return { start, end, dir, normal, widthDir, length };
}

function planSegment(from: Point3, to: Point3): Primitive {
  return { kind: 0, points: [
    { x: from.x, y: from.y, z: 0 },
    { x: to.x, y: to.y, z: 0 },
  ] };
}

function edgeItemLine(points: Point3[]): Primitive | null {
  if (points.length < 2) return null;
  const p0 = points[0];
  const p1 = points[1];
  if (![p0, p1].every(point => [point.x, point.y, point.z].every(Number.isFinite))) return null;
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) <= EPS) return null;
  return planSegment(p0, p1);
}

type Segment = [Point3, Point3];

/** Remove portions of `[a, b]` that overlap any emitted stored edge segment. */
function trimAgainstEdges(a: Point3, b: Point3, edges: readonly Segment[]): Segment[] {
  if (edges.length === 0) return [[a, b]];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > EPS)) return [];
  const ux = dx / length;
  const uy = dy / length;
  const intervals: Array<[number, number]> = [];
  const tolerance = 1e-3;
  for (const [c, d] of edges) {
    if (Math.abs((c.x - a.x) * uy - (c.y - a.y) * ux) > tolerance) continue;
    if (Math.abs((d.x - a.x) * uy - (d.y - a.y) * ux) > tolerance) continue;
    const tc = (c.x - a.x) * ux + (c.y - a.y) * uy;
    const td = (d.x - a.x) * ux + (d.y - a.y) * uy;
    const lo = Math.max(0, Math.min(tc, td));
    const hi = Math.min(length, Math.max(tc, td));
    if (hi > lo + tolerance) intervals.push([lo, hi]);
  }
  if (intervals.length === 0) return [[a, b]];
  intervals.sort((left, right) => left[0] - right[0]);
  const merged: Array<[number, number]> = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1] + tolerance) last[1] = Math.max(last[1], interval[1]);
    else merged.push([interval[0], interval[1]]);
  }
  const at = (distance: number): Point3 => ({ x: a.x + ux * distance, y: a.y + uy * distance, z: 0 });
  const pieces: Segment[] = [];
  let cursor = 0;
  for (const [lo, hi] of merged) {
    if (lo > cursor + tolerance) pieces.push([at(cursor), at(lo)]);
    cursor = Math.max(cursor, hi);
  }
  if (cursor < length - tolerance) pieces.push([at(cursor), at(length)]);
  return pieces;
}

function planHelperSegments(data: CableTrayData, reasons: Map<string, number>): Segment[] | null {
  const basis = trayBasis(data);
  const width = data.width ?? data.segment?.width;
  if (!basis || width === undefined || !(width > 0) || !Number.isFinite(width)) return null;
  const out: Segment[] = [];
  if (Math.abs(basis.normal.z) < 1 - 1e-6) {
    bump(reasons, 'vendor.tch.cabletray_plan_normal_pending');
  }
  const half = width / 2;
  const aStart = add(basis.start, scale(basis.widthDir, half));
  const bStart = add(basis.start, scale(basis.widthDir, -half));
  const aEnd = add(basis.end, scale(basis.widthDir, half));
  const bEnd = add(basis.end, scale(basis.widthDir, -half));
  // Helper outline follows the four closed-rectangle sides in native order.
  out.push([aEnd, bEnd], [bEnd, bStart], [bStart, aStart], [aStart, aEnd]);
  const segLen = data.segLen;
  if (segLen !== undefined && segLen > 0 && Number.isFinite(segLen) && (data.segShow ?? 0) !== 0) {
    const segments: Segment[] = [];
    for (let k = 1; k * segLen <= basis.length + 1e-6; k += 1) {
      const at = add(basis.start, scale(basis.dir, k * segLen));
      segments.push([
        add(at, scale(basis.widthDir, half)),
        add(at, scale(basis.widthDir, -half)),
      ]);
    }
    // The plan pass draws transverse segment curves in both curve passes.
    for (const item of segments) out.push(item);
    for (const item of segments) out.push(item);
  }
  return out;
}

export function cableTrayPrimitives(data: CableTrayData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  const storedEdges: Segment[] = [];
  const groups = data.edgeGroups && data.edgeGroups.length > 0
    ? data.edgeGroups
    : (data.items.length > 0 ? [data.items] : []);
  const hasEdges = groups.some(group => group.length > 0);
  const style = data.style ?? 1;
  if (hasEdges) {
    // The stored edge list is the persisted plan outline. Style 2 trays carry
    // both rails' edges; the tray/plate styles store one primary edge list.
    const emitted = style === 2 ? groups : [groups[0]];
    for (const group of emitted) {
      for (const points of group) {
        const line = edgeItemLine(points);
        if (line) {
          out.push(line);
          storedEdges.push([points[0], points[1]]);
        }
      }
    }
  }
  const helper = planHelperSegments(data, reasons);
  if (helper) {
    for (const [from, to] of helper) {
      for (const [a, b] of trimAgainstEdges(from, to, storedEdges)) out.push(planSegment(a, b));
    }
  }
  if (out.length === 0 && data.segment) {
    const { start, end, width } = data.segment;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const nx = -dy / length * width / 2;
    const ny = dx / length * width / 2;
    out.push({ kind: 0, points: [
      { x: start.x + nx, y: start.y + ny, z: 0 },
      { x: end.x + nx, y: end.y + ny, z: 0 },
      { x: end.x - nx, y: end.y - ny, z: 0 },
      { x: start.x - nx, y: start.y - ny, z: 0 },
      { x: start.x + nx, y: start.y + ny, z: 0 },
    ] });
  }
  if (out.length === 0) bump(reasons, 'vendor.tch.cabletray_no_edges');
  return out;
}

function pushBoxEdges(points: Point3[], box: Point3[]): void {
  // box order: bottom 0..3 (start-u0, end-u0, end-u1, start-u1), top 4..7.
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (const [a, b] of edges) points.push(box[a], box[b]);
}

function trayBox(
  startA: Point3, endA: Point3, u0: number, u1: number,
  widthDir: Point3, normal: Point3, z0: number, z1: number,
): Point3[] {
  const s0 = add(add(startA, scale(widthDir, u0)), scale(normal, z0));
  const e0 = add(add(endA, scale(widthDir, u0)), scale(normal, z0));
  const s1 = add(add(startA, scale(widthDir, u1)), scale(normal, z0));
  const e1 = add(add(endA, scale(widthDir, u1)), scale(normal, z0));
  return [
    s0, e0, e1, s1,
    add(s0, scale(normal, z1 - z0)), add(e0, scale(normal, z1 - z0)),
    add(e1, scale(normal, z1 - z0)), add(s1, scale(normal, z1 - z0)),
  ];
}

export function cableTraySpatialPrimitives(
  data: CableTrayData,
  reasons: Map<string, number>,
): Primitive[] {
  const basis = trayBasis(data);
  const width = data.width ?? data.segment?.width;
  const height = data.height;
  if (!basis || width === undefined || !(width > 0) || height === undefined ||
      !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
    bump(reasons, 'vendor.tch.cabletray_geometry_invalid');
    return [];
  }
  const style = data.style ?? 1;
  if (data.tcable === 2) bump(reasons, 'vendor.tch.cabletray_branch_pending');
  if (Math.abs(basis.normal.z) < 1 - 1e-6) {
    bump(reasons, 'vendor.tch.cabletray_spatial_normal_pending');
  }
  const points: Point3[] = [];
  if (style === 2) {
    const rail = 30;
    const half = width / 2;
    // Two side rails sit just outside the clear width, full height.
    pushBoxEdges(points, trayBox(basis.start, basis.end, half, half + rail,
      basis.widthDir, basis.normal, 0, height));
    pushBoxEdges(points, trayBox(basis.start, basis.end, -half - rail, -half,
      basis.widthDir, basis.normal, 0, height));
    const spacing = 400;
    const thickness = 50;
    const rungHeight = 10;
    for (let k = 1; k * spacing <= basis.length + 1e-6; k += 1) {
      const near = add(basis.start, scale(basis.dir, k * spacing - thickness));
      const far = add(basis.start, scale(basis.dir, k * spacing));
      pushBoxEdges(points, trayBox(near, far, -half, half,
        basis.widthDir, basis.normal, 0, rungHeight));
    }
  } else if (style === 0 || style === 1) {
    const half = width / 2;
    const sideA0 = add(basis.start, scale(basis.widthDir, half));
    const sideA1 = add(basis.end, scale(basis.widthDir, half));
    const sideB0 = add(basis.start, scale(basis.widthDir, -half));
    const sideB1 = add(basis.end, scale(basis.widthDir, -half));
    const up = scale(basis.normal, height);
    const rows: Array<[Point3, Point3]> = [
      [add(sideA0, up), add(sideA1, up)],
      [sideA0, sideA1],
      [sideB0, sideB1],
      [add(sideB0, up), add(sideB1, up)],
    ];
    if ((data.cover ?? 0) !== 0) rows.push([rows[0][0], rows[0][1]]);
    for (let index = 0; index + 1 < rows.length; index += 1) {
      const [s0, e0] = rows[index];
      const [s1, e1] = rows[index + 1];
      // Face edge cycle follows the quad winding.
      const face: Point3[] = [s0, e0, e1, s1];
      for (let vertex = 0; vertex < 4; vertex += 1) {
        points.push(face[vertex], face[(vertex + 1) % 4]);
      }
    }
  } else {
    bump(reasons, 'vendor.tch.cabletray_style_pending');
    return [];
  }
  if (points.length === 0) {
    bump(reasons, 'vendor.tch.cabletray_no_edges');
    return [];
  }
  return [{ kind: 1, points }];
}
