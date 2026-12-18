// `TCH_DUCTNODE`: duct node.
//
// The record carries the pipe-node interfaces (endpoint and outward direction
// per branch), a node type and per-interface makeup sizes. The plan primitives
// follow the native interface/elbow/tee outline and flange rules; the spatial
// representation emits the world-space duct and flange wireframe.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { T20Streams } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

const MAX_MAKEUPS = 64;
const DEFAULT_FLANGE_DISTANCE = 100;
const DEFAULT_FLANGE_THICKNESS = 50;
const FLANGE_THICKNESS = 4;
const CORNER_GAP = 50;
const FILLET_FACTOR = 0.8;
const EDGE_ROUND = 1e6;

export interface DuctNodeInterface {
  version: number;
  fields: number[];
  name: string;
  point: Point3;
  vector: Point3;
}

export interface DuctNodeMakeup {
  version: number;
  width: number;
  height: number;
  verticalAngle: number;
  type: number;
  section: number;
  elevation: number;
  flangeDistance: number;
  flangeThickness: number;
  extraA: number;
  extraB: number;
}

export interface DuctNodeData {
  point: Point3;
  width: number;
  height: number;
  version: number;
  scale: number;
  nodeType?: number;
  drawMod?: number;
  sysDrawMod?: number;
  align?: number;
  mainDuctNum?: number;
  drawParam?: number;
  drawParam2?: number;
  flangeDistance?: number;
  flangeThickness?: number;
  dlypType?: number;
  dlypNum?: number;
  xmwNum?: number;
  spareInt?: number;
  spare?: number;
  label?: string;
  interfaces?: DuctNodeInterface[];
  makeups?: DuctNodeMakeup[];
}

export interface DuctNodeSpatialResult {
  segments: Array<[Point3, Point3]>;
  pending: string[];
  replace: boolean;
}

interface Vec2 { x: number; y: number }

function readPipeNodeInterfaces(streams: T20Streams): DuctNodeInterface[] {
  const main = streams.main;
  const version = main.readByte();
  if (version >= 2) throw new Error('vendor.tch.ductnode_layout');
  main.readByte();
  const count = main.readByte();
  if (count > MAX_MAKEUPS) throw new Error('vendor.tch.ductnode_layout');
  const interfaces: DuctNodeInterface[] = [];
  for (let index = 0; index < count; index += 1) {
    const ifaceVersion = main.readByte();
    if (ifaceVersion > 2) throw new Error('vendor.tch.ductnode_layout');
    const fields: number[] = [];
    for (let field = 0; field < 4; field += 1) fields.push(main.readByte());
    const name = streams.text.next();
    const point = main.read3BitDouble();
    const vector = main.read3BitDouble();
    if (ifaceVersion >= 2) streams.text.next();
    interfaces.push({ version: ifaceVersion, fields, name, point, vector });
  }
  streams.text.next();
  return interfaces;
}

function finitePoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(Number.isFinite);
}

export function parseDuctNode(record: VendorRecord, reasons: Map<string, number>): DuctNodeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const interfaces = readPipeNodeInterfaces(streams);
    const version = main.readByte();
    if (version > 3) {
      bump(reasons, 'vendor.tch.ductnode_unsupported_version');
      return null;
    }
    if (version === 3) {
      main.readByte();
      bump(reasons, 'vendor.tch.ductnode_cipher_unsupported');
      return null;
    }
    const nodeType = main.readByte();
    const point = main.read3BitDouble();
    const mainDuctNum = main.readByte();
    const sysDrawMod = main.readByte();
    const align = main.readByte();
    const drawMod = main.readByte();
    const drawParam = main.readBitDouble();
    const drawParam2 = main.readBitDouble();
    main.readByte();
    const flangeDistance = main.readBitDouble();
    const flangeThickness = main.readBitDouble();
    main.readBit();
    main.readByte();
    main.readBit();
    const dlypNum = main.readByte();
    let makeupCount = main.readBitShort();
    if (makeupCount < 0 || makeupCount > MAX_MAKEUPS) {
      makeupCount = 0;
      bump(reasons, 'vendor.tch.ductnode_makeup_count');
    }
    const makeups: DuctNodeMakeup[] = [];
    for (let index = 0; index < makeupCount; index += 1) {
      const save = main.position;
      const makeupVersion = main.readByte();
      if (makeupVersion > 2) {
        main.position = save;
        bump(reasons, 'vendor.tch.ductnode_makeup_skipped');
        break;
      }
      const width = main.readBitDouble();
      const height = main.readBitDouble();
      const verticalAngle = main.readBitDouble();
      if (makeupVersion >= 2) {
        const type = main.readByte();
        main.readByte();
        const section = main.readByte();
        const elevation = main.readBitDouble();
        const makeupFlangeDistance = main.readBitDouble();
        const makeupFlangeThickness = main.readBitDouble();
        const extraA = main.readByte();
        const extraB = main.readByte();
        makeups.push({
          version: makeupVersion, width, height, verticalAngle, type, section, elevation,
          flangeDistance: makeupFlangeDistance, flangeThickness: makeupFlangeThickness,
          extraA, extraB,
        });
      } else {
        makeups.push({
          version: makeupVersion, width, height, verticalAngle, type: 0,
          section: Math.abs(height) < 0.001 ? 1 : 0, elevation: 0,
          flangeDistance: DEFAULT_FLANGE_DISTANCE,
          flangeThickness: DEFAULT_FLANGE_THICKNESS, extraA: 4, extraB: 0,
        });
      }
    }
    let dlypType = 0;
    let xmwNum = 0;
    let spareInt = 0;
    let spare = 0;
    let label = '';
    if (version >= 2) {
      dlypType = main.readByte();
      xmwNum = main.readByte();
      main.readBit();
      spareInt = main.readByte();
      spare = main.readBitDouble();
      try { label = streams.text.next(); } catch { bump(reasons, 'vendor.tch.ductnode_label_missing'); }
    }
    if (!finitePoint(point) ||
        !interfaces.every(item => finitePoint(item.point) && finitePoint(item.vector))) {
      bump(reasons, 'vendor.tch.ductnode_geometry_invalid');
      return null;
    }
    const first = makeups[0];
    return {
      point,
      width: first?.width ?? 0,
      height: first?.height ?? 0,
      version,
      scale: base.scale,
      nodeType,
      drawMod,
      sysDrawMod,
      align,
      mainDuctNum,
      drawParam,
      drawParam2,
      flangeDistance,
      flangeThickness,
      dlypType,
      dlypNum,
      xmwNum,
      spareInt,
      spare,
      label,
      interfaces,
      makeups,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.ductnode_layout');
    return null;
  }
}

function vec2(point: Point3): Vec2 {
  return { x: point.x, y: point.y };
}

function point3(x: number, y: number, z: number): Point3 {
  return { x, y, z };
}

function add2(a: Vec2, b: Vec2): Vec2 { return { x: a.x + b.x, y: a.y + b.y }; }
function sub2(a: Vec2, b: Vec2): Vec2 { return { x: a.x - b.x, y: a.y - b.y }; }
function mul2(a: Vec2, scalar: number): Vec2 { return { x: a.x * scalar, y: a.y * scalar }; }
function dot2(a: Vec2, b: Vec2): number { return a.x * b.x + a.y * b.y; }
function cross2(a: Vec2, b: Vec2): number { return a.x * b.y - a.y * b.x; }
function len2(a: Vec2): number { return Math.hypot(a.x, a.y); }
function unit2(a: Vec2): Vec2 | null {
  const length = len2(a);
  if (!(length > 1e-9) || !Number.isFinite(length)) return null;
  return { x: a.x / length, y: a.y / length };
}
function perp2(a: Vec2): Vec2 { return { x: -a.y, y: a.x }; }
function dist2(a: Vec2, b: Vec2): number { return Math.hypot(a.x - b.x, a.y - b.y); }

function lineIntersection(p: Vec2, d: Vec2, q: Vec2, e: Vec2): Vec2 | null {
  const denominator = cross2(d, e);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = cross2(sub2(q, p), e) / denominator;
  return add2(p, mul2(d, t));
}

function linePrimitive(from: Point3, to: Point3): Primitive {
  return { kind: 0, points: [from, to] };
}

function arcPrimitive(center: Vec2, radius: number, from: Vec2, to: Vec2, z = 0): Primitive {
  const start = Math.atan2(from.y - center.y, from.x - center.x);
  const end = Math.atan2(to.y - center.y, to.x - center.x);
  let sweep = end - start;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;
  return {
    kind: 2, cx: center.x, cy: center.y, cz: z, radius, startAngle: start, sweep,
  };
}

function normalizeLength(a: Point3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function unit3(point: Point3): Point3 | null {
  const length = normalizeLength(point);
  if (!(length > 1e-9) || !Number.isFinite(length)) return null;
  return { x: point.x / length, y: point.y / length, z: point.z / length };
}

function add3(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale3(a: Point3, scalar: number): Point3 {
  return { x: a.x * scalar, y: a.y * scalar, z: a.z * scalar };
}

function cross3(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function edgeKey(a: Point3, b: Point3): string {
  const key = (point: Point3): string =>
    `${Math.round(point.x * EDGE_ROUND)},${Math.round(point.y * EDGE_ROUND)},${Math.round(point.z * EDGE_ROUND)}`;
  const ka = key(a);
  const kb = key(b);
  return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function pushSegment(map: Map<string, [Point3, Point3]>, a: Point3, b: Point3): void {
  if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-7) return;
  const key = edgeKey(a, b);
  if (!map.has(key)) map.set(key, [a, b]);
}

function pushPolygonEdges(map: Map<string, [Point3, Point3]>, points: readonly Point3[]): void {
  for (let index = 0; index < points.length; index += 1) {
    pushSegment(map, points[index], points[(index + 1) % points.length]);
  }
}

function planElbow(data: DuctNodeData, interfaces: DuctNodeInterface[], makeups: DuctNodeMakeup[]): Primitive[] | null {
  if (interfaces.length !== 2 || makeups.length !== 2) return null;
  const q0 = vec2(interfaces[0].point);
  const q1 = vec2(interfaces[1].point);
  const v0 = unit2(vec2(interfaces[0].vector));
  const v1 = unit2(vec2(interfaces[1].vector));
  if (!v0 || !v1) return null;
  if (Math.abs(dot2(v0, v1)) > 1e-4) return null;
  const w0 = makeups[0].width;
  const w1 = makeups[1].width;
  if (!(w0 > 0) || !(w1 > 0) || Math.abs(w0 - w1) > 1e-4) return null;
  const s0 = add2(q0, mul2(v0, -CORNER_GAP));
  const s1 = add2(q1, mul2(v1, -CORNER_GAP));
  const p0 = perp2(v0);
  const p1 = perp2(v1);
  const center = lineIntersection(s0, p0, s1, p1);
  if (!center) return null;
  const r0 = dist2(center, s0);
  const r1 = dist2(center, s1);
  if (!(r0 > 1e-6) || !(r1 > 1e-6) || Math.abs(r0 - r1) > 1e-4) return null;
  const radius = r0;
  const u0 = unit2(sub2(s0, center));
  const u1 = unit2(sub2(s1, center));
  if (!u0 || !u1) return null;
  const half = w0 * 0.5;
  const out: Primitive[] = [];
  out.push(linePrimitive(point3(q0.x, q0.y, 0), point3(s0.x, s0.y, 0)));
  out.push(linePrimitive(point3(q1.x, q1.y, 0), point3(s1.x, s1.y, 0)));
  for (const [q, u] of [[q0, u0], [q1, u1]] as const) {
    for (const sign of [-1, 1]) {
      const from = add2(q, mul2(u, sign * half));
      const to = add2(center, mul2(u, radius + sign * half));
      out.push(linePrimitive(point3(from.x, from.y, 0), point3(to.x, to.y, 0)));
    }
  }
  for (const sign of [-1, 0, 1]) {
    const arcRadius = radius + sign * half;
    if (!(arcRadius > 1e-6)) continue;
    const from = add2(center, mul2(u0, arcRadius));
    const to = add2(center, mul2(u1, arcRadius));
    out.push(arcPrimitive(center, arcRadius, from, to, 0));
  }
  void data;
  return out;
}

function planTee(data: DuctNodeData, interfaces: DuctNodeInterface[], makeups: DuctNodeMakeup[]): Primitive[] | null {
  if (interfaces.length !== 3 || makeups.length !== 3) return null;
  const main = data.mainDuctNum ?? 0;
  if (main < 0 || main >= 3) return null;
  const q = interfaces.map(item => vec2(item.point));
  const dirs = interfaces.map(item => unit2(vec2(item.vector)));
  if (dirs.some(item => item === null)) return null;
  const v = dirs as Vec2[];
  if (interfaces.some(item => Math.abs(item.vector.z) > 1e-6)) return null;
  const vm = v[main];
  const cw = perp2(vm);
  const others = [0, 1, 2].filter(index => index !== main);
  for (const index of others) {
    if (Math.abs(cross2(vm, v[index])) < 1e-4) return null;
  }
  let selected = others[0];
  let otherIndex = others[1];
  if (dot2(v[others[1]], mul2(cw, -1)) > dot2(v[others[0]], mul2(cw, -1))) {
    selected = others[1];
    otherIndex = others[0];
  }
  const wMain = makeups[main].width;
  const wSel = makeups[selected].width;
  const wOther = makeups[otherIndex].width;
  if (!(wMain > 0) || !(wSel > 0) || !(wOther > 0)) return null;
  const ratio = wSel / (wSel + wOther);
  const mainSide = add2(q[main], mul2(cw, -wMain * 0.5));
  const tPoint = add2(mainSide, mul2(cw, ratio * wMain));
  const shifted: Vec2[] = [];
  for (const index of others) {
    const intersection = lineIntersection(tPoint, vm, q[index], v[index]);
    if (!intersection) return null;
    shifted.push(add2(intersection, mul2(vm, -0.25 * makeups[index].width)));
  }
  const junction = dist2(shifted[0], tPoint) <= dist2(shifted[1], tPoint) ? shifted[0] : shifted[1];
  const nodePoint = vec2(data.point);
  const out: Primitive[] = [];
  for (let index = 0; index < 3; index += 1) {
    out.push(linePrimitive(point3(nodePoint.x, nodePoint.y, 0), point3(q[index].x, q[index].y, 0)));
  }
  for (const index of others) {
    const half = makeups[index].width * 0.5;
    const cwOther = perp2(v[index]);
    const nearNormal = dot2(cwOther, vm) > 0 ? cwOther : mul2(cwOther, -1);
    const near = add2(q[index], mul2(nearNormal, half));
    const away = add2(q[index], mul2(nearNormal, -half));
    const mainNormal = dot2(cw, v[index]) > 0 ? cw : mul2(cw, -1);
    const mainPoint = add2(q[main], mul2(mainNormal, wMain * 0.5));
    const corner = lineIntersection(mainPoint, vm, near, v[index]);
    if (!corner) return null;
    const lm = dist2(mainPoint, corner);
    const lo = dist2(near, corner);
    if (!(lm > 1e-6) || !(lo > 1e-6)) return null;
    const radius = FILLET_FACTOR * Math.min(lm, lo);
    if (!(radius > 1e-6)) return null;
    const um = unit2(sub2(mainPoint, corner));
    const uo = unit2(sub2(near, corner));
    if (!um || !uo) return null;
    const tm = add2(corner, mul2(um, radius));
    const to = add2(corner, mul2(uo, radius));
    const filletCenter = add2(add2(corner, mul2(um, radius)), mul2(uo, radius));
    out.push(linePrimitive(point3(mainPoint.x, mainPoint.y, 0), point3(tm.x, tm.y, 0)));
    out.push(linePrimitive(point3(near.x, near.y, 0), point3(to.x, to.y, 0)));
    out.push(arcPrimitive(filletCenter, radius, tm, to, 0));
    const chord = sub2(away, junction);
    if (!(len2(chord) > 1e-6)) return null;
    const middle = mul2(add2(away, junction), 0.5);
    const bisector = perp2(chord);
    const arcCenter = lineIntersection(middle, bisector, q[index], perp2(v[index]));
    if (!arcCenter) return null;
    const largeRadius = dist2(arcCenter, away);
    if (!(largeRadius > 1e-6)) return null;
    out.push(arcPrimitive(arcCenter, largeRadius, away, junction, 0));
  }
  return out;
}

function flangeLines(interfaces: DuctNodeInterface[], makeups: DuctNodeMakeup[]): Primitive[] {
  const out: Primitive[] = [];
  for (let index = 0; index < interfaces.length; index += 1) {
    const makeup = makeups[index];
    const dir = unit2(vec2(interfaces[index].vector));
    if (!makeup || !dir || !(makeup.width > 0)) continue;
    const side = perp2(dir);
    const half = makeup.width * 0.5 + makeup.flangeDistance;
    const center = vec2(interfaces[index].point);
    const from = add2(center, mul2(side, half));
    const to = add2(center, mul2(side, -half));
    out.push(linePrimitive(point3(from.x, from.y, 0), point3(to.x, to.y, 0)));
  }
  return out;
}

function straightNodeLines(
  data: DuctNodeData,
  interfaces: DuctNodeInterface[],
  makeups: DuctNodeMakeup[],
): Primitive[] {
  const out: Primitive[] = [];
  const center = vec2(data.point);
  for (let index = 0; index < interfaces.length; index += 1) {
    const makeup = makeups[index];
    const dir = unit2(vec2(interfaces[index].vector));
    if (!makeup || !dir || !(makeup.width > 0)) continue;
    const side = perp2(dir);
    const half = makeup.width * 0.5;
    const from = add2(center, mul2(side, half));
    const to = add2(center, mul2(side, -half));
    out.push(linePrimitive(point3(from.x, from.y, 0), point3(to.x, to.y, 0)));
  }
  return out;
}

function flangeEnabled(data: DuctNodeData): boolean {
  if (data.sysDrawMod === 1 || data.sysDrawMod === 4) return false;
  if (data.drawMod === 13 && data.nodeType === 11) return false;
  return true;
}

export function ductNodePrimitives(data: DuctNodeData, reasons: Map<string, number>): Primitive[] {
  const interfaces = data.interfaces;
  const makeups = data.makeups;
  if (!interfaces || !makeups || interfaces.length === 0 || interfaces.length !== makeups.length) {
    bump(reasons, 'vendor.tch.ductnode_view_pending');
    return [];
  }
  const nodeType = data.nodeType ?? 0;
  let body: Primitive[] | null;
  let addFlanges = true;
  if (nodeType === 0) {
    body = flangeEnabled(data) ? straightNodeLines(data, interfaces, makeups) : [];
    addFlanges = false;
  } else if (nodeType === 1) {
    body = planElbow(data, interfaces, makeups);
  } else if (nodeType === 6 && data.drawMod === 4) {
    body = planTee(data, interfaces, makeups);
  } else {
    bump(reasons, 'vendor.tch.ductnode_view_pending');
    return [];
  }
  if (body === null) {
    bump(reasons, 'vendor.tch.ductnode_view_pending');
    return [];
  }
  const out = [...body];
  if (addFlanges && flangeEnabled(data)) out.push(...flangeLines(interfaces, makeups));
  return out;
}

function flangeThicknessFor(makeup: DuctNodeMakeup): number {
  if (Math.abs(makeup.flangeThickness) > 1e-6 && Number.isFinite(makeup.flangeThickness)) {
    return Math.abs(makeup.flangeThickness);
  }
  return FLANGE_THICKNESS;
}

function addFlangeBoxes(
  data: DuctNodeData,
  interfaces: DuctNodeInterface[],
  makeups: DuctNodeMakeup[],
  map: Map<string, [Point3, Point3]>,
  pending: string[],
): void {
  for (let index = 0; index < interfaces.length; index += 1) {
    const makeup = makeups[index];
    const dir = unit3(interfaces[index].vector);
    if (!makeup || !dir || Math.abs(dir.z) > 1e-6) {
      pending.push('flange_orientation');
      continue;
    }
    if (!(makeup.width > 0) || !(makeup.height > 0)) {
      pending.push('flange_size');
      continue;
    }
    const side = { x: -dir.y, y: dir.x, z: 0 };
    const up = { x: 0, y: 0, z: 1 };
    const halfAxis = flangeThicknessFor(makeup) * 0.5;
    const halfSide = makeup.width * 0.5 + makeup.flangeDistance;
    const halfHeight = makeup.height * 0.5 + makeup.flangeDistance;
    const center = interfaces[index].point;
    const corners: Point3[] = [];
    for (const axisSign of [-1, 1]) {
      for (const sideSign of [-1, 1]) {
        for (const zSign of [-1, 1]) {
          corners.push(add3(add3(add3(center,
            scale3(dir, axisSign * halfAxis)),
            scale3(side, sideSign * halfSide)),
            scale3(up, zSign * halfHeight)));
        }
      }
    }
    const addEdge = (a: number, b: number): void => pushSegment(map, corners[a], corners[b]);
    for (let a = 0; a < 8; a += 1) {
      for (let bit = 1; bit < 8; bit <<= 1) {
        if ((a & bit) === 0) addEdge(a, a | bit);
      }
    }
    void data;
  }
}

function elbow3D(
  data: DuctNodeData,
  interfaces: DuctNodeInterface[],
  makeups: DuctNodeMakeup[],
  map: Map<string, [Point3, Point3]>,
  pending: string[],
): boolean {
  if (interfaces.length !== 2 || makeups.length !== 2) return false;
  const q0 = vec2(interfaces[0].point);
  const q1 = vec2(interfaces[1].point);
  const v0 = unit2(vec2(interfaces[0].vector));
  const v1 = unit2(vec2(interfaces[1].vector));
  if (!v0 || !v1 || Math.abs(dot2(v0, v1)) > 1e-4) return false;
  const w0 = makeups[0].width;
  const w1 = makeups[1].width;
  const h0 = makeups[0].height;
  const h1 = makeups[1].height;
  if (!(w0 > 0) || Math.abs(w0 - w1) > 1e-4 || !(h0 > 0) || Math.abs(h0 - h1) > 1e-4) return false;
  const s0 = add2(q0, mul2(v0, -CORNER_GAP));
  const s1 = add2(q1, mul2(v1, -CORNER_GAP));
  const center = lineIntersection(s0, perp2(v0), s1, perp2(v1));
  if (!center) return false;
  const radius = dist2(center, s0);
  if (!(radius > 1e-6) || Math.abs(radius - dist2(center, s1)) > 1e-4) return false;
  const u0 = unit2(sub2(s0, center));
  const u1 = unit2(sub2(s1, center));
  if (!u0 || !u1) return false;
  const thickness = flangeThicknessFor(makeups[0]);
  const trim = thickness * 0.5;
  const inward0 = mul2(v0, -1);
  const inward1 = mul2(v1, -1);
  const center3 = add2(center, add2(mul2(inward0, trim), mul2(inward1, trim)));
  const radius3 = radius - trim;
  if (!(radius3 > 1e-6)) return false;
  const startCenter = add2(q0, mul2(v0, -trim));
  const endCenter = add2(q1, mul2(v1, -trim));
  const angle0 = Math.atan2(u0.y, u0.x);
  const angle1 = Math.atan2(u1.y, u1.x);
  let delta = angle1 - angle0;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const arcSegments = 39;
  const stations: Array<{ center: Vec2; radial: Vec2 }> = [];
  stations.push({ center: startCenter, radial: u0 });
  for (let index = 0; index <= arcSegments; index += 1) {
    const angle = angle0 + delta * (index / arcSegments);
    const radial = { x: Math.cos(angle), y: Math.sin(angle) };
    stations.push({ center: add2(center3, mul2(radial, radius3)), radial });
  }
  stations.push({ center: endCenter, radial: u1 });
  const halfWidth = w0 * 0.5;
  const zCenter = data.point.z;
  const zLow = zCenter - h0 * 0.5;
  const zHigh = zCenter + h0 * 0.5;
  for (let index = 0; index + 1 < stations.length; index += 1) {
    const current = stations[index];
    const next = stations[index + 1];
    const innerCurrent = add2(current.center, mul2(current.radial, -halfWidth));
    const outerCurrent = add2(current.center, mul2(current.radial, halfWidth));
    const innerNext = add2(next.center, mul2(next.radial, -halfWidth));
    const outerNext = add2(next.center, mul2(next.radial, halfWidth));
    for (const z of [zLow, zHigh]) {
      const i0 = point3(innerCurrent.x, innerCurrent.y, z);
      const o0 = point3(outerCurrent.x, outerCurrent.y, z);
      const i1 = point3(innerNext.x, innerNext.y, z);
      const o1 = point3(outerNext.x, outerNext.y, z);
      pushPolygonEdges(map, [i0, o0, o1, i1]);
      pushSegment(map, i0, o1);
    }
    for (const side of [-1, 1]) {
      const a = side < 0 ? innerCurrent : outerCurrent;
      const b = side < 0 ? innerNext : outerNext;
      const p0Low = point3(a.x, a.y, zLow);
      const p0High = point3(a.x, a.y, zHigh);
      const p1Low = point3(b.x, b.y, zLow);
      const p1High = point3(b.x, b.y, zHigh);
      pushPolygonEdges(map, [p0Low, p0High, p1High, p1Low]);
    }
  }
  addFlangeBoxes(data, interfaces, makeups, map, pending);
  return true;
}

function tee3D(
  data: DuctNodeData,
  interfaces: DuctNodeInterface[],
  makeups: DuctNodeMakeup[],
  map: Map<string, [Point3, Point3]>,
  pending: string[],
): boolean {
  if (interfaces.length !== 3 || makeups.length !== 3) return false;
  const main = data.mainDuctNum ?? 0;
  if (main < 0 || main >= 3) return false;
  const dirs = interfaces.map(item => unit2(vec2(item.vector)));
  if (dirs.some(item => item === null)) return false;
  const v = dirs as Vec2[];
  for (const interfaceItem of interfaces) {
    if (Math.abs(interfaceItem.vector.z) > 1e-6) return false;
  }
  const vm = v[main];
  const tm = perp2(vm);
  const others = [0, 1, 2].filter(index => index !== main);
  for (const index of others) {
    if (Math.abs(dot2(vm, v[index])) > 1e-4) return false;
  }
  const dotA = dot2(v[others[0]], tm);
  const dotB = dot2(v[others[1]], tm);
  if (Math.abs(Math.abs(dotA) - 1) > 1e-4 || Math.abs(Math.abs(dotB) - 1) > 1e-4 || dotA * dotB >= 0) {
    return false;
  }
  const plus = dotA > 0 ? others[0] : others[1];
  const minus = dotA > 0 ? others[1] : others[0];
  const wMain = makeups[main].width;
  const wPlus = makeups[plus].width;
  const wMinus = makeups[minus].width;
  if (!(wMain > 0) || !(wPlus > 0) || !(wMinus > 0)) return false;
  if (Math.abs(wPlus - wMinus) > 1e-4) return false;
  const hMain = makeups[main].height;
  if (!(hMain > 0) ||
      Math.abs(hMain - makeups[plus].height) > 1e-4 ||
      Math.abs(hMain - makeups[minus].height) > 1e-4) return false;
  const node = vec2(data.point);
  const hwm = wMain * 0.5;
  const hwo = wPlus * 0.5;
  const center = add2(node, mul2(vm, hwo));
  const aPlus = add2(center, mul2(tm, hwm));
  const aMinus = add2(center, mul2(tm, -hwm));
  const bPoint = add2(node, mul2(vm, -hwo));
  const thickness = flangeThicknessFor(makeups[main]);
  const trim = thickness * 0.5;
  const em = add2(vec2(interfaces[main].point), mul2(vm, -trim));
  const ePlus = add2(vec2(interfaces[plus].point), mul2(v[plus], -trim));
  const eMinus = add2(vec2(interfaces[minus].point), mul2(v[minus], -trim));
  const emPlus = add2(em, mul2(tm, hwm));
  const emMinus = add2(em, mul2(tm, -hwm));
  const ePlusLeft = add2(ePlus, mul2(vm, -hwo));
  const ePlusRight = add2(ePlus, mul2(vm, hwo));
  const eMinusLeft = add2(eMinus, mul2(vm, -hwo));
  const eMinusRight = add2(eMinus, mul2(vm, hwo));
  const zTop = data.point.z + hMain * 0.5;
  const zBottom = data.point.z - hMain * 0.5;
  const at = (point: Vec2, z: number): Point3 => point3(point.x, point.y, z);
  const polygons: Vec2[][] = [
    [aPlus, aMinus, emMinus, emPlus],
    [bPoint, aPlus, ePlusRight, ePlusLeft],
    [aMinus, bPoint, eMinusLeft, eMinusRight],
    [bPoint, aPlus, aMinus],
  ];
  for (const polygon of polygons) {
    for (const z of [zTop, zBottom]) {
      pushPolygonEdges(map, polygon.map(point => at(point, z)));
    }
  }
  const vertices: Vec2[] = [
    aPlus, aMinus, bPoint, emPlus, emMinus, ePlusLeft, ePlusRight, eMinusLeft, eMinusRight,
  ];
  for (const vertex of vertices) {
    pushSegment(map, at(vertex, zTop), at(vertex, zBottom));
  }
  addFlangeBoxes(data, interfaces, makeups, map, pending);
  return true;
}

export function ductNodeSpatialSegments(data: DuctNodeData): DuctNodeSpatialResult {
  const interfaces = data.interfaces;
  const makeups = data.makeups;
  if (!interfaces || !makeups || interfaces.length === 0 || interfaces.length !== makeups.length) {
    return { segments: [], pending: ['missing_geometry'], replace: true };
  }
  const nodeType = data.nodeType ?? 0;
  const map = new Map<string, [Point3, Point3]>();
  const pending: string[] = [];
  let ok = false;
  if (nodeType === 0) {
    if (interfaces.length === 1) return { segments: [], pending: [], replace: true };
    return { segments: [], pending: ['nodeType=0/interfaces'], replace: true };
  }
  if (nodeType === 1) {
    ok = elbow3D(data, interfaces, makeups, map, pending);
    if (!ok) return { segments: [], pending: ['elbow_geometry'], replace: true };
  } else if (nodeType === 6 && data.drawMod === 4) {
    ok = tee3D(data, interfaces, makeups, map, pending);
    if (!ok) return { segments: [], pending: ['tee_geometry'], replace: true };
  } else {
    return { segments: [], pending: [`nodeType=${nodeType}/drawMod=${data.drawMod ?? 0}`], replace: true };
  }
  if (!ok) return { segments: [], pending: ['unresolved'], replace: true };
  return { segments: [...map.values()], pending, replace: true };
}
