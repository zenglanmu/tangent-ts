// `TCH_FLANGE`: flange fitting (TDbFlangeFitting).
//
// The record carries a fitting point, a list of interface directions and the
// adjacent double-line pipe handle references, followed by the flange version
// (<4; version 2 stores a layer handle, version 3 a key + hard pointer). The
// 2D/3D branches read the adjacent double-line pipes through those references,
// so geometry that depends on them requires the shared pipe context.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import { readPipeInterfaceNodes } from './pipe.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface FlangeInterface {
  handle: bigint;
  point: Point3;
  /** Direction vector from the fitting point to the other end of the adjacent pipe. */
  direction: Point3;
}

export interface FlangeData {
  point: Point3;
  version: number;
  scale: number;
  interfaces?: FlangeInterface[];
}

export interface FlangePipeInfo {
  /** Double-line pipe drawn width (the pipe's half size is width / 2). */
  width: number;
  /** Flange outer diameter stored on the double-line pipe. */
  outerDiameter: number;
  /** One flange disc thickness stored on the double-line pipe. */
  thickness: number;
}

export interface FlangeViewContext {
  pipes?: ReadonlyMap<bigint, FlangePipeInfo>;
}

function finiteNumber(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= 1e12;
}

function flangeHandleReferences(record: VendorRecord, count: number): bigint[] {
  if (count <= 0) return [];
  const handles: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8) {
      const before = stream.position;
      try {
        handles.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    return new Array<bigint>(count).fill(0n);
  }
  const out = new Array<bigint>(count).fill(0n);
  // Real flange records end with the shared tail reference; the interface pipe
  // references sit immediately before it in interface order.
  const end = handles.length >= count + 1 ? handles.length - 1 : handles.length;
  const start = Math.max(0, end - count);
  for (let index = 0; index < Math.min(count, end - start); index += 1) {
    out[index] = handles[start + index];
  }
  return out;
}

export function parseFlange(record: VendorRecord, reasons: Map<string, number>): FlangeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const nodes = readPipeInterfaceNodes(streams);
    const fittingVersion = main.readByte();
    if (fittingVersion >= 3) {
      bump(reasons, 'vendor.tch.flange_unsupported_version');
      return null;
    }
    const point = main.read3BitDouble();
    const version = main.readByte();
    if (version >= 4) {
      bump(reasons, 'vendor.tch.flange_unsupported_version');
      return null;
    }
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.flange_cipher_unsupported');
        return null;
      }
    }
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.flange_geometry_invalid');
      return null;
    }
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.flange_layout');
      return null;
    }
    const handles = flangeHandleReferences(record, nodes.length);
    const interfaces = nodes.map((node, index) => ({
      handle: handles[index] ?? 0n,
      point: node.point,
      direction: node.direction,
    }));
    return { point, version, scale: base.scale, interfaces };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.flange_layout');
    return null;
  }
}

function legacyCrossPrimitives(point: Point3): Primitive[] {
  const size = 60;
  return [
    { kind: 0, points: [{ x: point.x - size, y: point.y, z: point.z }, { x: point.x + size, y: point.y, z: point.z }] },
    { kind: 0, points: [{ x: point.x, y: point.y - size, z: point.z }, { x: point.x, y: point.y + size, z: point.z }] },
  ];
}

function legacyCrossSegments(point: Point3): Array<[Point3, Point3]> {
  const size = 60;
  return [
    [{ x: point.x - size, y: point.y, z: point.z }, { x: point.x + size, y: point.y, z: point.z }],
    [{ x: point.x, y: point.y - size, z: point.z }, { x: point.x, y: point.y + size, z: point.z }],
    [{ x: point.x, y: point.y, z: point.z - size }, { x: point.x, y: point.y, z: point.z + size }],
  ];
}

interface ResolvedInterface {
  interface: FlangeInterface;
  pipe: FlangePipeInfo;
  u2: { x: number; y: number };
  angle: number;
}

function unit2(value: Point3): { x: number; y: number } | null {
  const length = Math.hypot(value.x, value.y);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  return { x: value.x / length, y: value.y / length };
}

function rotate90(v: { x: number; y: number }): { x: number; y: number } {
  return { x: -v.y, y: v.x };
}

function resolveInterfaces(
  data: FlangeData,
  context: FlangeViewContext | undefined,
  reasons?: Map<string, number>,
): ResolvedInterface[] | null {
  const interfaces = data.interfaces ?? [];
  if (interfaces.length === 0) return null;
  const pipes = context?.pipes;
  const out: ResolvedInterface[] = [];
  for (const item of interfaces) {
    const pipe = item.handle !== 0n ? pipes?.get(item.handle) : undefined;
    if (!pipe || !(pipe.width > 0) || !(pipe.outerDiameter > 0) || !(pipe.thickness > 0) ||
        ![pipe.width, pipe.outerDiameter, pipe.thickness].every(finiteNumber)) {
      if (reasons) bump(reasons, 'vendor.tch.flange_pipe_unresolved');
      return null;
    }
    const u2 = unit2(item.direction);
    if (!u2) {
      if (reasons) bump(reasons, 'vendor.tch.flange_direction_invalid');
      return null;
    }
    out.push({ interface: item, pipe, u2, angle: Math.atan2(u2.y, u2.x) });
  }
  return out;
}

function addLine(out: Primitive[], from: Point3, to: Point3): void {
  out.push({ kind: 0, points: [from, to] });
}

function pointAt(point: Point3, dx: number, dy: number, z: number): Point3 {
  return { x: point.x + dx, y: point.y + dy, z };
}

/** Two adjacent flange discs of the native 2D symbol (two 8-line rectangles). */
function flangeRectanglePrimitives(
  out: Primitive[],
  base: Point3,
  u: { x: number; y: number },
  outerDiameter: number,
  thickness: number,
  z: number,
): void {
  const perp = rotate90(u);
  const half = outerDiameter / 2;
  const a0 = { x: base.x + perp.x * half, y: base.y + perp.y * half, z };
  const b0 = { x: base.x - perp.x * half, y: base.y - perp.y * half, z };
  const a1 = { x: a0.x + u.x * thickness, y: a0.y + u.y * thickness, z };
  const b1 = { x: b0.x + u.x * thickness, y: b0.y + u.y * thickness, z };
  const a2 = { x: a1.x + u.x * thickness, y: a1.y + u.y * thickness, z };
  const b2 = { x: b1.x + u.x * thickness, y: b1.y + u.y * thickness, z };
  addLine(out, a0, b0);
  addLine(out, a0, a1);
  addLine(out, b0, b1);
  addLine(out, a1, b1);
  addLine(out, a2, a1);
  addLine(out, b2, b1);
  addLine(out, a2, b2);
  addLine(out, a1, b1);
}

function normalizeAngle(angle: number): number {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value <= -Math.PI) value += Math.PI * 2;
  return value;
}

function positiveAngle(angle: number): number {
  let value = angle % (Math.PI * 2);
  if (value < 0) value += Math.PI * 2;
  return value;
}

function arcPrimitiveFromChord(start: Point3, end: Point3, sweep: number): Primitive | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  if (!(chord > 1e-9) || !Number.isFinite(chord) || !Number.isFinite(sweep) ||
      Math.abs(Math.sin(sweep / 2)) < 1e-9) {
    return null;
  }
  const radius = chord / (2 * Math.abs(Math.sin(sweep / 2)));
  const offset = chord / (2 * Math.tan(sweep / 2));
  const normal = { x: -dy / chord, y: dx / chord };
  const cx = (start.x + end.x) / 2 + normal.x * offset;
  const cy = (start.y + end.y) / 2 + normal.y * offset;
  const startAngle = positiveAngle(Math.atan2(start.y - cy, start.x - cx));
  return { kind: 2, cx, cy, cz: start.z, radius, startAngle, sweep };
}

function terminalPrimitives(data: FlangeData, resolved: ResolvedInterface[]): Primitive[] {
  const out: Primitive[] = [];
  const item = resolved[0];
  const u = item.u2;
  const perp = rotate90(u);
  const half = item.pipe.outerDiameter / 2;
  const th = item.pipe.thickness;
  const z = data.point.z;
  const pPlus = pointAt(data.point, perp.x * half, perp.y * half, z);
  const pMinus = pointAt(data.point, -perp.x * half, -perp.y * half, z);
  const farPlus = pointAt(pPlus, -u.x * th, -u.y * th, z);
  const farMinus = pointAt(pMinus, -u.x * th, -u.y * th, z);
  addLine(out, pPlus, pMinus);
  addLine(out, pPlus, farPlus);
  addLine(out, pMinus, farMinus);
  addLine(out, farPlus, farMinus);
  return out;
}

function elbowPrimitives(data: FlangeData, resolved: ResolvedInterface[], reasons?: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  if (resolved.length !== 2) return out;
  const [first, second] = resolved;
  const z = data.point.z;
  const width0 = first.pipe.width;
  const width1 = second.pipe.width;
  if (Math.abs(width0 - width1) > 1e-6 && reasons) {
    bump(reasons, 'vendor.tch.flange_elbow_reducing_pending');
  }
  const width = Math.max(width0, width1);
  const length = width;
  const base0 = pointAt(data.point, first.u2.x * length, first.u2.y * length, z);
  const base1 = pointAt(data.point, second.u2.x * length, second.u2.y * length, z);
  const dot = first.u2.x * second.u2.x + first.u2.y * second.u2.y;
  if (Math.abs(dot) > 1e-6) {
    if (reasons) bump(reasons, 'vendor.tch.flange_elbow_nonorthogonal_pending');
    return out;
  }
  const center = pointAt(
    data.point,
    first.u2.x * length + second.u2.x * length,
    first.u2.y * length + second.u2.y * length,
    z,
  );
  const startAngle = positiveAngle(Math.atan2(base1.y - center.y, base1.x - center.x));
  let sweep = normalizeAngle(
    Math.atan2(base0.y - center.y, base0.x - center.x) -
    Math.atan2(base1.y - center.y, base1.x - center.x),
  );
  if (Math.abs(Math.abs(sweep) - Math.PI / 2) > 1e-6 && reasons) {
    bump(reasons, 'vendor.tch.flange_elbow_sweep_pending');
  }
  if (sweep < 0) sweep += Math.PI * 2;
  out.push({ kind: 2, cx: center.x, cy: center.y, cz: z, radius: length, startAngle, sweep });
  flangeRectanglePrimitives(out, base0, first.u2, first.pipe.outerDiameter, first.pipe.thickness, z);
  flangeRectanglePrimitives(out, base1, second.u2, second.pipe.outerDiameter, second.pipe.thickness, z);
  const inner = length - width / 2;
  const outer = length + width / 2;
  if (!(inner > 0)) {
    if (reasons) bump(reasons, 'vendor.tch.flange_elbow_radius_pending');
    return out;
  }
  const fractions = [0, 1 / 6, 1 / 2, 5 / 6, 1];
  const startBase = Math.atan2(base1.y - center.y, base1.x - center.x);
  const innerPoints: Point3[] = [];
  const outerPoints: Point3[] = [];
  for (const fraction of fractions) {
    const angle = startBase + sweep * fraction;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    innerPoints.push(pointAt(center, cosine * inner, sine * inner, z));
    outerPoints.push(pointAt(center, cosine * outer, sine * outer, z));
  }
  for (let index = 0; index + 1 < innerPoints.length; index += 1) {
    addLine(out, innerPoints[index], innerPoints[index + 1]);
  }
  for (let index = 0; index + 1 < outerPoints.length; index += 1) {
    addLine(out, outerPoints[index], outerPoints[index + 1]);
  }
  for (let index = 1; index + 1 < innerPoints.length; index += 1) {
    addLine(out, innerPoints[index], outerPoints[index]);
  }
  return out;
}

function cornerPrimitives(data: FlangeData, resolved: ResolvedInterface[], reasons?: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  if (resolved.length !== 3) {
    if (reasons) bump(reasons, 'vendor.tch.flange_corner_interface_pending');
    return out;
  }
  const maxWidth = Math.max(...resolved.map(item => item.pipe.width));
  const length = maxWidth * 1.2;
  const first = resolved[0];
  const m = first.u2;
  const r = rotate90(m);
  for (const item of resolved) {
    const base = pointAt(data.point, item.u2.x * length, item.u2.y * length, 0);
    flangeRectanglePrimitives(out, base, item.u2, item.pipe.outerDiameter, item.pipe.thickness, 0);
    addLine(out, { x: data.point.x, y: data.point.y, z: data.point.z }, base);
  }
  const widths = resolved.map(item => item.pipe.width);
  const uniform = widths.every(width => Math.abs(width - widths[0]) <= 0.01);
  if (uniform) {
    if (reasons) bump(reasons, 'vendor.tch.flange_corner_uniform_pending');
    return out;
  }
  const sides = resolved.slice(1).map(item => ({
    item,
    dot: item.u2.x * r.x + item.u2.y * r.y,
    along: item.u2.x * m.x + item.u2.y * m.y,
  }));
  const plus = sides.find(item => item.dot > 0.99 && Math.abs(item.along) < 0.02);
  const minus = sides.find(item => item.dot < -0.99 && Math.abs(item.along) < 0.02);
  if (!plus || !minus || Math.abs(m.x * 0 + 1) < 0) {
    if (reasons) bump(reasons, 'vendor.tch.flange_corner_layout_pending');
    return out;
  }
  // Verify both side arms are perpendicular to the first arm.
  if (sides.some(item => Math.abs(item.along) >= 0.02)) {
    if (reasons) bump(reasons, 'vendor.tch.flange_corner_layout_pending');
    return out;
  }
  const rMain = first.pipe.width / 2;
  const rPlus = plus.item.pipe.width / 2;
  const rMinus = minus.item.pipe.width / 2;
  // Native corner order: right (-r) arm wall, main right wall, main left wall,
  // left (+r) arm wall, lower connecting line, then the upper corner arc.
  const line1From = pointAt(data.point, -r.x * length + m.x * rMinus, -r.y * length + m.y * rMinus, 0);
  const line1To = pointAt(data.point, -r.x * rMain + m.x * rMinus, -r.y * rMain + m.y * rMinus, 0);
  const line2From = pointAt(data.point, m.x * length - r.x * rMain, m.y * length - r.y * rMain, 0);
  const line2To = pointAt(data.point, m.x * rMinus - r.x * rMain, m.y * rMinus - r.y * rMain, 0);
  const line3From = pointAt(data.point, m.x * length + r.x * rMain, m.y * length + r.y * rMain, 0);
  const line3To = pointAt(data.point, m.x * rPlus + r.x * rMain, m.y * rPlus + r.y * rMain, 0);
  const line4From = pointAt(data.point, r.x * length + m.x * rPlus, r.y * length + m.y * rPlus, 0);
  const line4To = pointAt(data.point, r.x * rMain + m.x * rPlus, r.y * rMain + m.y * rPlus, 0);
  const line5From = pointAt(data.point, r.x * length - m.x * rPlus, r.y * length - m.y * rPlus, 0);
  const line5To = pointAt(data.point, -r.x * length - m.x * rMinus, -r.y * length - m.y * rMinus, 0);
  addLine(out, line1From, line1To);
  addLine(out, line2From, line2To);
  addLine(out, line3From, line3To);
  addLine(out, line4From, line4To);
  addLine(out, line5From, line5To);
  const arcStart = line3To;
  const arcEnd = line2To;
  const angleStart = Math.atan2(arcStart.y - data.point.y, arcStart.x - data.point.x);
  const angleEnd = Math.atan2(arcEnd.y - data.point.y, arcEnd.x - data.point.x);
  const sweep = normalizeAngle(angleStart - angleEnd);
  const arc = arcPrimitiveFromChord(arcStart, arcEnd, sweep);
  if (arc) out.push(arc);
  return out;
}

/** Build the native 2D plan primitives for one flange fitting. */
export function flangePlanPrimitives(
  data: FlangeData,
  reasons?: Map<string, number>,
  context?: FlangeViewContext,
): Primitive[] {
  const interfaces = data.interfaces ?? [];
  if (interfaces.length === 0) return legacyCrossPrimitives(data.point);
  const resolved = resolveInterfaces(data, context, reasons);
  if (!resolved) return legacyCrossPrimitives(data.point);
  if (resolved.length === 1) return terminalPrimitives(data, resolved);
  if (resolved.length === 2) return elbowPrimitives(data, resolved, reasons);
  if (resolved.length === 3) return cornerPrimitives(data, resolved, reasons);
  if (reasons) bump(reasons, 'vendor.tch.flange_multi_interface_pending');
  return legacyCrossPrimitives(data.point);
}

export function flangePrimitives(
  data: FlangeData,
  reasons: Map<string, number>,
  context?: FlangeViewContext,
): Primitive[] {
  return flangePlanPrimitives(data, reasons, context);
}

// ---------------------------------------------------------------------------
// 3D geometry (wireframe of the native face mesh)
// ---------------------------------------------------------------------------

function addVec(point: Point3, vec: Point3, scale: number): Point3 {
  return {
    x: point.x + vec.x * scale,
    y: point.y + vec.y * scale,
    z: point.z + vec.z * scale,
  };
}

function normalize3(v: Point3): Point3 | null {
  const length = Math.hypot(v.x, v.y, v.z);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

function cross3(a: Point3, b: Point3): Point3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function ringBasis(direction: Point3): { side: Point3; top: Point3 } | null {
  const up = Math.abs(direction.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const side = normalize3(cross3(direction, up));
  if (!side) return null;
  const top = normalize3(cross3(direction, side));
  if (!top) return null;
  return { side, top };
}

function ringPoints(center: Point3, side: Point3, top: Point3, radius: number): Point3[] {
  const ring: Point3[] = [];
  for (let index = 0; index < 8; index += 1) {
    const angle = index * (Math.PI / 4);
    const cosine = Math.cos(angle) * radius;
    const sine = Math.sin(angle) * radius;
    ring.push({
      x: center.x + side.x * cosine + top.x * sine,
      y: center.y + side.y * cosine + top.y * sine,
      z: center.z + side.z * cosine + top.z * sine,
    });
  }
  return ring;
}

function pushRing(ring: Point3[], out: Array<[Point3, Point3]>): void {
  for (let index = 0; index < ring.length; index += 1) {
    out.push([ring[index], ring[(index + 1) % ring.length]]);
  }
}

function pushTube(a: Point3[], b: Point3[], out: Array<[Point3, Point3]>): void {
  pushRing(a, out);
  pushRing(b, out);
  for (let index = 0; index < a.length; index += 1) out.push([a[index], b[index]]);
}

function pushAnnulus(center: Point3, axis: Point3, outer: number, inner: number, out: Array<[Point3, Point3]>): void {
  const basis = ringBasis(axis);
  if (!basis) return;
  const outerRing = ringPoints(center, basis.side, basis.top, outer);
  const innerRing = ringPoints(center, basis.side, basis.top, inner);
  pushRing(outerRing, out);
  pushRing(innerRing, out);
  for (let index = 0; index < 8; index += 1) out.push([outerRing[index], innerRing[index]]);
}

function elbowTubeSegments(
  anchor: Point3,
  u: Point3,
  v: Point3,
  offset: number,
  radius: number,
  out: Array<[Point3, Point3]>,
  reasons?: Map<string, number>,
): void {
  const n = normalize3(cross3(u, v));
  if (!n) {
    if (reasons) bump(reasons, 'vendor.tch.flange_elbow_axis_pending');
    return;
  }
  const bendCenter = {
    x: anchor.x + (u.x + v.x) * offset,
    y: anchor.y + (u.y + v.y) * offset,
    z: anchor.z + (u.z + v.z) * offset,
  };
  const stations = 4;
  const rings: Point3[][] = [];
  for (let station = 0; station < stations; station += 1) {
    const theta = (station / (stations - 1)) * (Math.PI / 2);
    const cosine = Math.cos(theta);
    const sine = Math.sin(theta);
    const center = {
      x: bendCenter.x - (v.x * cosine + u.x * sine) * offset,
      y: bendCenter.y - (v.y * cosine + u.y * sine) * offset,
      z: bendCenter.z - (v.z * cosine + u.z * sine) * offset,
    };
    const tangent = normalize3({
      x: v.x * sine - u.x * cosine,
      y: v.y * sine - u.y * cosine,
      z: v.z * sine - u.z * cosine,
    });
    if (!tangent) return;
    const radial = normalize3(cross3(tangent, n));
    if (!radial) return;
    rings.push(ringPoints(center, n, radial, radius));
  }
  for (let index = 0; index + 1 < rings.length; index += 1) {
    pushTube(rings[index], rings[index + 1], out);
  }
}

export function flangeSpatialSegments(
  data: FlangeData,
  context?: FlangeViewContext,
  reasons?: Map<string, number>,
): Array<[Point3, Point3]> {
  const interfaces = data.interfaces ?? [];
  if (interfaces.length === 0) return legacyCrossSegments(data.point);
  const resolved = resolveInterfaces(data, context, reasons);
  if (!resolved) return legacyCrossSegments(data.point);
  const out: Array<[Point3, Point3]> = [];
  if (resolved.length > 3) {
    if (reasons) bump(reasons, 'vendor.tch.flange_multi_interface_pending');
    return legacyCrossSegments(data.point);
  }
  if (resolved.length === 1) {
    const item = resolved[0];
    const axis = normalize3({
      x: -item.interface.direction.x,
      y: -item.interface.direction.y,
      z: -item.interface.direction.z,
    });
    if (!axis) return legacyCrossSegments(data.point);
    const outer = item.pipe.outerDiameter / 2;
    const inner = item.pipe.width / 2;
    const th = item.pipe.thickness;
    const basis = ringBasis(axis);
    if (!basis) return legacyCrossSegments(data.point);
    const start = data.point;
    const end = addVec(start, axis, th);
    const ringA = ringPoints(start, basis.side, basis.top, outer);
    const ringB = ringPoints(end, basis.side, basis.top, outer);
    pushTube(ringA, ringB, out);
    // Both end faces are annular.
    const innerA = ringPoints(start, basis.side, basis.top, inner);
    const innerB = ringPoints(end, basis.side, basis.top, inner);
    pushRing(innerA, out);
    pushRing(innerB, out);
    for (let index = 0; index < 8; index += 1) {
      out.push([ringA[index], innerA[index]], [ringB[index], innerB[index]]);
    }
    return out;
  }
  const maxWidth = Math.max(...resolved.map(item => item.pipe.width));
  const length = resolved.length === 2 ? maxWidth : maxWidth * 1.2;
  for (const item of resolved) {
    const direction = item.interface.direction;
    const unit = normalize3(direction);
    if (!unit) continue;
    const outer = item.pipe.outerDiameter / 2;
    const inner = item.pipe.width / 2;
    const th = item.pipe.thickness;
    const base = addVec(data.point, unit, length);
    const mid = addVec(base, unit, th);
    const far = addVec(base, unit, th * 2);
    const basis = ringBasis(unit);
    if (!basis) continue;
    // Disc 1 and disc 2 sides (outer cylindrical faces).
    pushTube(
      ringPoints(base, basis.side, basis.top, outer),
      ringPoints(mid, basis.side, basis.top, outer),
      out,
    );
    pushTube(
      ringPoints(mid, basis.side, basis.top, outer),
      ringPoints(far, basis.side, basis.top, outer),
      out,
    );
    pushAnnulus(base, unit, outer, inner, out);
    pushAnnulus(far, unit, outer, inner, out);
  }
  if (resolved.length === 2) {
    const [first, second] = resolved;
    const u = normalize3(first.interface.direction);
    const v = normalize3(second.interface.direction);
    if (u && v) {
      const dot = u.x * v.x + u.y * v.y + u.z * v.z;
      if (Math.abs(dot) <= 0.05) {
        if (Math.abs(first.pipe.width - second.pipe.width) > 1e-6 && reasons) {
          bump(reasons, 'vendor.tch.flange_elbow_reducing_pending');
        }
        const thickness = Math.max(first.pipe.thickness, second.pipe.thickness);
        const offset = length + thickness * 2;
        elbowTubeSegments(data.point, u, v, offset, maxWidth / 2, out, reasons);
      } else if (reasons) {
        bump(reasons, 'vendor.tch.flange_elbow_nonorthogonal_pending');
      }
    }
  } else {
    for (const item of resolved) {
      const unit = normalize3(item.interface.direction);
      if (!unit) continue;
      const basis = ringBasis(unit);
      if (!basis) continue;
      const base = addVec(data.point, unit, length);
      pushTube(
        ringPoints(data.point, basis.side, basis.top, item.pipe.width / 2),
        ringPoints(base, basis.side, basis.top, item.pipe.width / 2),
        out,
      );
    }
  }
  return out;
}

export function flangeViewSegments(
  data: FlangeData,
  context?: FlangeViewContext,
  reasons?: Map<string, number>,
): Array<[Point3, Point3]> {
  return flangeSpatialSegments(data, context, reasons);
}
