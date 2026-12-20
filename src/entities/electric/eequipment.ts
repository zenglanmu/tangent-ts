// `TCH_EEQUIPMENT`: electrical equipment support.
//
// Base-5 records place a class-level TDBXDATAMAP after the interfaces and
// equipment-base versions. The map holds the support start/end run, the
// pedestal block reference, the two drop arms and the support heights. Draw
// output follows the stored map: a 2D block reference plus two arm polylines,
// and a 3D pedestal base, pillar and one box per support height.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { peekIsMapStart, readXDataMap } from '../../core/t20.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface EEquipmentData {
  start: Point3;
  end: Point3;
  width: number;
  height: number;
  scale: number;
  /** True when the record carries the support map (not the legacy box pair). */
  native?: boolean;
  block?: bigint;
  rotation?: number;
  type?: number;
  style?: number;
  runtime?: number;
  normal?: Point3;
  b1?: number;
  b2?: number;
  l1?: number;
  l2?: number;
  h1?: number;
  mapLength?: number;
  edgeWidth?: number;
  benchLength?: number;
  benchStarts?: Point3[];
  supports?: Point3[];
  supportHeights?: number[];
  pillarStart?: Point3;
  pillarEnd?: Point3;
}

function finitePoint(point: Point3 | undefined): point is Point3 {
  return point !== undefined && Number.isFinite(point.x) &&
    Number.isFinite(point.y) && Number.isFinite(point.z);
}

function pointsEqual(a: Point3, b: Point3, eps = 1e-6): boolean {
  return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps &&
    Math.abs(a.z - b.z) <= eps;
}

export function parseEEquipment(
  record: VendorRecord,
  reasons: Map<string, number>,
): EEquipmentData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  let map;
  let mapHandles = 0;
  try {
    const base = readBase6(streams);
    scale = base.scale;
    map = base.map;
    if (base.version === 5) {
      const interfaces = main.readBitShort();
      if (interfaces < 1 || interfaces > 3) {
        bump(reasons, 'vendor.tch.eequipment_layout');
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
        bump(reasons, 'vendor.tch.eequipment_layout');
        return null;
      }
      if (peekIsMapStart(streams.text)) {
        const parsed = readXDataMap(main, streams.text);
        map = parsed.map;
        mapHandles = parsed.handles;
      }
    }
  } catch {
    bump(reasons, 'vendor.tch.eequipment_layout');
    return null;
  }
  const start = map.point('Start');
  const end = map.point('End');
  const width = map.number('W');
  const height = map.number('H');
  if (!start || !end || width === undefined || !Number.isFinite(width) ||
      !Number.isFinite(start.x) || !Number.isFinite(end.x) || !(width > 0)) {
    bump(reasons, 'vendor.tch.eequipment_geometry');
    return null;
  }
  const native = map.has('FitSrv') || map.has('Runtime') || map.has('Type') ||
    map.has('DRow_Start1') || map.has('DRow_Length') || map.has('Block_2d');

  let block = 0n;
  if (native && mapHandles > 0) {
    try {
      const keys = map.handleKeys();
      const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
      const all: bigint[] = [];
      while (handles.remaining >= 8) {
        const before = handles.position;
        try {
          all.push(handles.readHandle(record.handle));
        } catch {
          break;
        }
        if (handles.position <= before) break;
      }
      // The class map's handle slots are the trailing slots of the stream.
      const start = Math.max(0, all.length - keys.length);
      const values = new Map<string, bigint>();
      for (let index = 0; index < keys.length; index += 1) {
        if (!values.has(keys[index])) values.set(keys[index], all[start + index] ?? 0n);
      }
      block = values.get('Block_2d') ?? 0n;
    } catch {
      // Missing handle stream: keep the procedural geometry only.
    }
  }
  const normal = map.point('Normal') ?? { x: 0, y: 0, z: 1 };
  const benchStarts: Point3[] = [];
  for (const key of ['DRow_Start1', 'DRow_Start2']) {
    const point = map.point(key);
    if (finitePoint(point) && !(point.x === 0 && point.y === 0 && point.z === 0)) {
      benchStarts.push(point);
    }
  }
  const supports: Point3[] = [];
  const supportHeights: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const point = map.point(`Support_ptlist${index}`);
    if (finitePoint(point)) supports.push(point);
    const height = map.number(`DRow_height${index}`);
    if (height !== undefined && Number.isFinite(height)) supportHeights.push(height);
  }
  const numberOr = (key: string): number | undefined => {
    const value = map.number(key);
    return value !== undefined && Number.isFinite(value) ? value : undefined;
  };
  const rotation = numberOr('Block_Roateangle');
  const type = numberOr('Type');
  const style = numberOr('Style');
  const runtime = numberOr('Runtime');
  const pillarStart = map.point('Pillar_Start');
  const pillarEnd = map.point('Pillar_End');
  return {
    start, end, width,
    height: height !== undefined && Number.isFinite(height) ? height : width,
    scale,
    native,
    block,
    rotation: rotation ?? 0,
    type,
    style,
    runtime,
    normal,
    b1: numberOr('B1'),
    b2: numberOr('B2'),
    l1: numberOr('L1'),
    l2: numberOr('L2'),
    h1: numberOr('H1'),
    mapLength: numberOr('L'),
    edgeWidth: numberOr('EdageWidth'),
    benchLength: numberOr('DRow_Length'),
    benchStarts,
    supports,
    supportHeights,
    pillarStart: finitePoint(pillarStart) ? pillarStart : undefined,
    pillarEnd: finitePoint(pillarEnd) ? pillarEnd : undefined,
  };
}

function sub(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scalePoint(a: Point3, k: number): Point3 {
  return { x: a.x * k, y: a.y * k, z: a.z * k };
}

function normalize(v: Point3): Point3 | null {
  const length = Math.hypot(v.x, v.y, v.z);
  if (!(length >= 1e-9)) return null;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

function cross(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Rotate `v` by 90° about unit `axis` (Rodrigues). */
function rotateQuarter(v: Point3, axis: Point3): Point3 {
  const dot = v.x * axis.x + v.y * axis.y + v.z * axis.z;
  const c = cross(axis, v);
  return {
    x: c.x + axis.x * dot,
    y: c.y + axis.y * dot,
    z: c.z + axis.z * dot,
  };
}

function closedQuad(a: Point3, b: Point3, c: Point3, d: Point3): Primitive {
  return { kind: 0, points: [a, b, c, d, a] };
}

/** Six faces of a prism extruded from a four-corner ring. */
function prismFaces(ringLow: Point3[], extrude: Point3): Primitive[] {
  const ringHigh = ringLow.map(point => add(point, extrude));
  const faces: Primitive[] = [];
  for (let index = 0; index < ringLow.length; index += 1) {
    const next = (index + 1) % ringLow.length;
    faces.push(closedQuad(ringLow[index], ringHigh[index], ringHigh[next], ringLow[next]));
  }
  faces.push(closedQuad(ringLow[0], ringLow[1], ringLow[2], ringLow[3]));
  faces.push(closedQuad(ringHigh[0], ringHigh[1], ringHigh[2], ringHigh[3]));
  return faces;
}

export function eEquipmentPrimitives(
  data: EEquipmentData,
  reasons: Map<string, number>,
): Primitive[] {
  if (data.native) {
    const primitives: Primitive[] = [];
    if ((data.block ?? 0n) !== 0n) {
      primitives.push({
        kind: 5,
        block: data.block as bigint,
        origin: { ...data.start },
        scale: { x: 1, y: 1, z: 1 },
        rotation: data.rotation ?? 0,
      });
    }
    const arms = data.benchStarts ?? [];
    const benchLength = data.benchLength ?? 0;
    let armCount = 0;
    if (benchLength > 0) {
      for (const armStart of arms) {
        const direction = normalize(sub(armStart, data.start));
        if (!direction) continue;
        const armEnd = add(armStart, scalePoint(direction, benchLength));
        primitives.push({ kind: 0, points: [armStart, armEnd] });
        armCount += 1;
      }
    }
    if (armCount === 0 && (data.type ?? 0) !== 3) {
      const direction = normalize(sub(data.end, data.start));
      if (direction) {
        primitives.push({ kind: 0, points: [data.start, data.end] });
      }
    }
    if (primitives.length > 0) return primitives;
  }
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length >= 1e-9)) {
    bump(reasons, 'vendor.tch.eequipment_geometry');
    return [];
  }
  const nx = -dy / length * data.width / 2;
  const ny = dx / length * data.width / 2;
  const corners: Point3[] = [
    { x: data.start.x + nx, y: data.start.y + ny, z: data.start.z },
    { x: data.end.x + nx, y: data.end.y + ny, z: data.end.z },
    { x: data.end.x - nx, y: data.end.y - ny, z: data.end.z },
    { x: data.start.x - nx, y: data.start.y - ny, z: data.start.z },
    { x: data.start.x + nx, y: data.start.y + ny, z: data.start.z },
  ];
  return [{ kind: 0, points: corners }];
}

/**
 * World-space wireframe faces for the native support branch. Returns an empty
 * list for legacy records so the caller can keep the simple box fallback.
 */
export function eEquipment3dPrimitives(
  data: EEquipmentData,
  reasons: Map<string, number>,
): Primitive[] {
  if (!data.native || (data.type ?? 0) !== 3) return [];
  const run = sub(data.end, data.start);
  const u = normalize(run);
  const n = normalize(data.normal ?? { x: 0, y: 0, z: 1 });
  if (!u || !n) {
    bump(reasons, 'vendor.tch.eequipment_spatial_geometry');
    return [];
  }
  const side = normalize(rotateQuarter(u, n));
  if (!side) {
    bump(reasons, 'vendor.tch.eequipment_spatial_geometry');
    return [];
  }
  const faces: Primitive[] = [];
  const b1 = data.b1 ?? 0;
  const l1 = data.l1 ?? 0;
  const h1 = data.h1 ?? 0;
  if (b1 > 0 && l1 > 0 && h1 > 0) {
    const origin = add(add(data.start, scalePoint(u, -l1 / 2)), scalePoint(side, -b1 / 2));
    const ring = [
      origin,
      add(origin, scalePoint(u, l1)),
      add(add(origin, scalePoint(u, l1)), scalePoint(n, -h1)),
      add(origin, scalePoint(n, -h1)),
    ];
    faces.push(...prismFaces(ring, scalePoint(side, b1)));
  } else {
    bump(reasons, 'vendor.tch.eequipment_spatial_base');
  }
  const b2 = data.b2 ?? 0;
  const l2 = data.l2 ?? 0;
  const pillarStart = data.pillarStart ?? data.start;
  const pillarEnd = data.pillarEnd ?? data.start;
  if (b2 > 0 && l2 > 0) {
    const corner = (center: Point3, du: number, ds: number): Point3 => add(
      add(center, scalePoint(u, du * l2 / 2)),
      scalePoint(side, ds * b2 / 2),
    );
    const low = [
      corner(pillarStart, -1, -1),
      corner(pillarStart, 1, -1),
      corner(pillarStart, 1, 1),
      corner(pillarStart, -1, 1),
    ];
    const high = [
      corner(pillarEnd, -1, -1),
      corner(pillarEnd, 1, -1),
      corner(pillarEnd, 1, 1),
      corner(pillarEnd, -1, 1),
    ];
    for (let index = 0; index < 4; index += 1) {
      const next = (index + 1) % 4;
      faces.push(closedQuad(low[index], low[next], high[next], high[index]));
    }
    faces.push(closedQuad(low[0], low[1], low[2], low[3]));
    faces.push(closedQuad(high[0], high[1], high[2], high[3]));
  } else {
    bump(reasons, 'vendor.tch.eequipment_spatial_pillar');
  }
  const supportPoints = (data.supports ?? []).slice();
  if (supportPoints.length === 0 && (data.supportHeights ?? []).length > 0) {
    for (const height of data.supportHeights ?? []) {
      supportPoints.push({ x: data.start.x, y: data.start.y, z: height });
    }
    bump(reasons, 'vendor.tch.eequipment_spatial_height_fallback');
  }
  const armWidth = data.width;
  const armHeight = data.height;
  const armLength = Math.max(data.mapLength ?? 0, data.benchLength ?? 0);
  if (supportPoints.length > 0 && armWidth > 0 && armHeight > 0 && armLength > 0) {
    const plus = add(data.start, scalePoint(u, b2 / 2));
    const minus = add(data.start, scalePoint(u, -b2 / 2));
    for (const support of supportPoints) {
      const usePlus = pointsEqual(support, plus);
      const direction = usePlus ? u : scalePoint(u, -1);
      const base = usePlus
        ? { x: support.x, y: support.y, z: support.z }
        : { x: minus.x, y: minus.y, z: support.z };
      const across = normalize(rotateQuarter(direction, n));
      if (!across) continue;
      const corner = add(base, scalePoint(across, armWidth / 2));
      const ring = [
        corner,
        add(corner, scalePoint(across, -armWidth)),
        add(add(corner, scalePoint(across, -armWidth)), scalePoint(n, -armHeight)),
        add(corner, scalePoint(n, -armHeight)),
      ];
      faces.push(...prismFaces(ring, scalePoint(direction, armLength)));
    }
  } else {
    bump(reasons, 'vendor.tch.eequipment_spatial_arms');
  }
  return faces;
}
