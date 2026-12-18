// `TCH_WATERTANK`: water tank (TDbWaterTank).
//
// TDbEntity base + byte version <4. Version <3 stores seven point3d, two
// booleans, four bytes, twelve doubles, two hard pointers, optional version-2
// fields and a trailing string.

import { bump } from '../../core/diagnostics.ts';
import { openRecord } from '../../core/base6.ts';
import { readT20Base } from '../../core/t20.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { ArcPrimitive, Primitive, VendorRecord } from '../../abi/types.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { bulgeArc } from '../../core/geometry.ts';

export const WATER_TANK_VIEWS = ['plan', 'main-section', 'left-section'] as const;
export type WaterTankView = (typeof WATER_TANK_VIEWS)[number];

export function waterTankView(showType: number): WaterTankView | null {
  return WATER_TANK_VIEWS[showType] ?? null;
}

export interface WaterTankDimensions {
  highLine: number;
  lowLine: number;
  holeWidth: number;
  sleeperWidth: number;
  height: number;
  length: number;
  width: number;
  /** Rotation in radians (TDbRect angle). */
  rotation: number;
  overfallEle: number;
  rushEle: number;
  waterInEle: number;
  spare: number;
}

export const EMPTY_WATER_TANK_DIMENSIONS: WaterTankDimensions = {
  highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0,
  height: 0, length: 0, width: 0, rotation: 0,
  overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
};

export function waterTankDimensions(values: readonly number[]): WaterTankDimensions {
  return {
    highLine: values[0] ?? 0, lowLine: values[1] ?? 0,
    holeWidth: values[2] ?? 0, sleeperWidth: values[3] ?? 0,
    height: values[4] ?? 0, length: values[5] ?? 0,
    width: values[6] ?? 0, rotation: values[7] ?? 0,
    overfallEle: values[8] ?? 0, rushEle: values[9] ?? 0,
    waterInEle: values[10] ?? 0, spare: values[11] ?? 0,
  };
}

export interface WaterTankData {
  points: Point3[];
  version: number;
  scale: number;
  /** Serialized tank shape/type family. */
  shapeType: number;
  /** Serialized fixed view selector. */
  showType: number;
  /** Two serialized flags (top hole and sleeper row switches). */
  bools: [boolean, boolean];
  /** Serialized sleeper count and orientation bytes. */
  sleeperNum: number;
  sleeperOrientation: number;
  /** Version>=2 hole-rectangle flag. */
  holeRect: boolean;
  /** Twelve serialized dimensions. */
  dimensions: WaterTankDimensions;
  /** Text/dash layer handle (shared base handle excluded). */
  textLayerHandle?: bigint;
  /** Cover block handle used by the 3D tank view. */
  block3dHandle?: bigint;
  /** Optional serialized `SLEEPER_LEN` field override (drawing units before scale). */
  sleeperLen?: number;
}

export function parseWaterTank(record: VendorRecord, reasons: Map<string, number>): WaterTankData | null {
  if (isBase14Record(record)) return parseWaterTankBase14(record, reasons);
  const streams = openRecord(record);
  const main = streams.main;
  try {
    let sleeperLen: number | undefined;
    const base = readT20Base(streams, {
      entry: entry => {
        if (entry.source === 'bag' && entry.name.toUpperCase() === 'SLEEPER_LEN'
            && typeof entry.value === 'number' && Number.isFinite(entry.value)) {
          sleeperLen = entry.value;
        }
      },
      handle: () => undefined,
    });
    if (!Number.isFinite(base.scale) || base.scale <= 0) throw new Error('vendor.tch.invalid_scale');
    const version = main.readByte();
    if (version < 1 || version >= 4) {
      bump(reasons, 'vendor.tch.watertank_unsupported_version');
      return null;
    }
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.watertank_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.watertank_unsupported_version');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < 7; index += 1) points.push(main.read3BitDouble());
    const bools: [boolean, boolean] = [main.readBit() === 1, main.readBit() === 1];
    const viewBytes: number[] = [];
    for (let index = 0; index < 4; index += 1) viewBytes.push(main.readByte());
    const values: number[] = [];
    for (let index = 0; index < 12; index += 1) values.push(main.readBitDouble());
    // two hard-pointer handles are in the handle stream
    let holeRect = false;
    if (version >= 2) {
      holeRect = main.readBit() !== 0;
      main.readByte();
      main.read3BitDouble();
      streams.text.next();
    }
    if (!points.every(point => [point.x, point.y, point.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.watertank_geometry_invalid');
      return null;
    }
    let textLayerHandle = 0n;
    let block3dHandle = 0n;
    try {
      const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
      for (let index = 0; index < base.handles; index += 1) handles.readHandle(record.handle);
      handles.readHandle(record.handle); // shared base handle
      textLayerHandle = handles.readHandle(record.handle);
      block3dHandle = handles.readHandle(record.handle);
    } catch {
      bump(reasons, 'vendor.tch.watertank_handle_stream');
    }
    return {
      points, version, scale: base.scale,
      shapeType: viewBytes[0], showType: viewBytes[1],
      sleeperNum: viewBytes[2], sleeperOrientation: viewBytes[3],
      holeRect, bools, dimensions: waterTankDimensions(values),
      textLayerHandle, block3dHandle,
      ...(sleeperLen !== undefined ? { sleeperLen } : {}),
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.watertank_layout');
    return null;
  }
}

/**
 * Base-14 (`save version 21`) WaterTank class body:
 * class version 3, save version byte, seven main-stream point3d fields,
 * two encrypted booleans, four encrypted bytes (shape type, view selector
 * and two more), twelve encrypted doubles, two handle-stream hard
 * pointers, version>=2 boolean + byte + point3d, and one plain trailing string.
 */
function parseWaterTankBase14(
  record: VendorRecord,
  reasons: Map<string, number>,
): WaterTankData | null {
  const stream = openBase14(record);
  const main = stream.main;
  const version = main.readByte();
  if (version !== 3) {
    bump(reasons, 'vendor.tch.watertank_unsupported_version');
    return null;
  }
  const saveVersion = main.readByte();
  if (saveVersion < 17) {
    bump(reasons, 'vendor.tch.watertank_unsupported_version');
    return null;
  }
  const points: Point3[] = [];
  for (let index = 0; index < 7; index += 1) points.push(readBase14Point3d(main, saveVersion));
  const bools: [boolean, boolean] = [stream.nextInt() !== 0, stream.nextInt() !== 0];
  const viewBytes: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const value = stream.nextInt();
    if (value < 0 || value > 255) {
      bump(reasons, 'vendor.tch.watertank_view_invalid');
      return null;
    }
    viewBytes.push(value);
  }
  const values: number[] = [];
  for (let index = 0; index < 12; index += 1) values.push(stream.nextDouble());
  // two hard-pointer ids live in the handle stream and are not consumed here
  const sleeperField = stream.fields.find(field => field.name.toUpperCase() === 'SLEEPER_LEN');
  const sleeperLen = typeof sleeperField?.value === 'number' && Number.isFinite(sleeperField.value)
    ? sleeperField.value : undefined;
  const holeRect = stream.nextInt() !== 0;
  stream.nextInt(); // version>=2 byte
  readBase14Point3d(main, saveVersion); // version>=2 trailing point
  stream.nextPlain(); // trailing TWCString
  if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
    bump(reasons, 'vendor.tch.watertank_layout');
    return null;
  }
  if (!points.every(point => [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.watertank_geometry_invalid');
    return null;
  }
  let textLayerHandle = 0n;
  let block3dHandle = 0n;
  try {
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    handles.readHandle(record.handle); // shared base handle
    textLayerHandle = handles.readHandle(record.handle);
    block3dHandle = handles.readHandle(record.handle);
  } catch {
    bump(reasons, 'vendor.tch.watertank_handle_stream');
  }
  return {
    points, version, scale: stream.scale,
    shapeType: viewBytes[0], showType: viewBytes[1],
    sleeperNum: viewBytes[2], sleeperOrientation: viewBytes[3],
    holeRect, bools, dimensions: waterTankDimensions(values),
    textLayerHandle, block3dHandle,
    ...(sleeperLen !== undefined ? { sleeperLen } : {}),
  };
}

// ---- 2D fixed-view geometry helpers ----

interface RectCorners { lowLeft: Point3; lowRight: Point3; upRight: Point3; upLeft: Point3 }

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;

function isNonzero(point: Point3): boolean {
  return point.x !== 0 || point.y !== 0 || point.z !== 0;
}

function polar(point: Point3, angle: number, distance: number): Point3 {
  return {
    x: point.x + Math.cos(angle) * distance,
    y: point.y + Math.sin(angle) * distance,
    z: point.z,
  };
}

function midpoint(a: Point3, b: Point3): Point3 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: a.z };
}

function pointDistance(a: Point3, b: Point3): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function lerpPoint(a: Point3, b: Point3, t: number): Point3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z };
}

function rectCorners(center: Point3, width: number, height: number, rotation: number): RectCorners {
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const halfX = width / 2;
  const halfY = height / 2;
  const corner = (sx: number, sy: number): Point3 => ({
    x: center.x + sx * halfX * cosine - sy * halfY * sine,
    y: center.y + sx * halfX * sine + sy * halfY * cosine,
    z: center.z,
  });
  return {
    lowLeft: corner(-1, -1),
    lowRight: corner(1, -1),
    upRight: corner(1, 1),
    upLeft: corner(-1, 1),
  };
}

function pushLine(primitives: Primitive[], start: Point3, end: Point3): void {
  primitives.push({ kind: 0, points: [start, end] });
}

function pushClosedRect(
  primitives: Primitive[],
  center: Point3,
  width: number,
  height: number,
  rotation: number,
): void {
  const corners = rectCorners(center, width, height, rotation);
  const points: Point3[] = [
    corners.lowLeft, corners.lowRight, corners.upRight, corners.upLeft,
  ];
  const first = points[0];
  const last = points[points.length - 1];
  if (first.x !== last.x || first.y !== last.y || first.z !== last.z) {
    points.push({ ...first });
  }
  primitives.push({
    kind: 0,
    points,
  });
}

function pushRectWires(
  primitives: Primitive[],
  center: Point3,
  width: number,
  height: number,
  rotation: number,
): void {
  const corners = rectCorners(center, width, height, rotation);
  pushLine(primitives, corners.lowLeft, corners.upLeft);
  pushLine(primitives, corners.lowRight, corners.upRight);
  pushLine(primitives, corners.lowLeft, corners.upRight);
  pushLine(primitives, corners.upLeft, corners.lowRight);
}

function pushCircle(primitives: Primitive[], center: Point3, radius: number): void {
  primitives.push({ kind: 3, cx: center.x, cy: center.y, cz: center.z, radius });
}

function projectToLine(point: Point3, start: Point3, end: Point3): Point3 {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 1e-24) return { x: start.x, y: start.y, z: point.z };
  const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  return { x: start.x + t * dx, y: start.y + t * dy, z: point.z };
}

function segmentsIntersect(a1: Point3, a2: Point3, b1: Point3, b2: Point3): boolean {
  const r1x = a2.x - a1.x, r1y = a2.y - a1.y;
  const r2x = b2.x - b1.x, r2y = b2.y - b1.y;
  const denominator = r1x * r2y - r1y * r2x;
  if (Math.abs(denominator) < 1e-12) return false;
  const qx = b1.x - a1.x, qy = b1.y - a1.y;
  const t = (qx * r2y - qy * r2x) / denominator;
  const u = (qx * r1y - qy * r1x) / denominator;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9;
}

function lineVector(start: Point3, end: Point3): { angle: number; length: number } {
  return {
    angle: Math.atan2(end.y - start.y, end.x - start.x),
    length: pointDistance(start, end),
  };
}

function normalizeArc(arc: ArcPrimitive): ArcPrimitive {
  let startAngle = arc.startAngle;
  let sweep = arc.sweep;
  if (sweep < 0) {
    startAngle += sweep;
    sweep = -sweep;
  }
  startAngle = ((startAngle % TWO_PI) + TWO_PI) % TWO_PI;
  return { ...arc, startAngle, sweep };
}

function pushBulgeArc(
  primitives: Primitive[],
  from: Point3,
  to: Point3,
  bulge: number,
): void {
  const arc = bulgeArc(from, to, bulge);
  if (arc) primitives.push(normalizeArc(arc));
}

function sleeperLength(data: WaterTankData): number {
  if (typeof data.sleeperLen === 'number' && Number.isFinite(data.sleeperLen)) {
    return data.sleeperLen;
  }
  return (data.sleeperOrientation === 0 ? data.dimensions.length : data.dimensions.width) + 0.1;
}

function pushPlanInletShape(
  primitives: Primitive[],
  start: Point3,
  end: Point3,
  angle: number,
): void {
  pushLine(primitives, polar(start, angle, 50), polar(end, angle, -300));
  pushLine(primitives, polar(end, angle, -100), end);
  pushRectWires(primitives, polar(end, angle, -200), 200, 100, angle);
}

function pushPlanInlets(primitives: Primitive[], data: WaterTankData): void {
  const p = data.points;
  if (isNonzero(p[4]) && isNonzero(p[5]) && isNonzero(p[6])) {
    pushCircle(primitives, p[4], 50);
    pushCircle(primitives, p[5], 50);
    const line = lineVector(p[4], p[6]);
    const shiftedEnd = polar(p[5], line.angle, line.length);
    pushPlanInletShape(primitives, p[4], p[6], line.angle);
    pushPlanInletShape(primitives, p[5], shiftedEnd, line.angle);
  }
  if (isNonzero(p[2]) && isNonzero(p[3])) {
    pushCircle(primitives, p[2], 50);
    pushCircle(primitives, p[3], 50);
    const line = lineVector(p[2], p[3]);
    pushPlanInletShape(primitives, p[2], p[3], line.angle);
  }
}

function pushPlanHole(primitives: Primitive[], data: WaterTankData): void {
  if (!data.bools[0]) return;
  const hole = data.points[1];
  const dim = data.dimensions;
  if (data.holeRect) {
    pushCircle(primitives, hole, dim.holeWidth * 500);
    return;
  }
  const width = dim.holeWidth * 1000;
  pushClosedRect(primitives, hole, width, width, dim.rotation);
  const corners = rectCorners(hole, width, width, dim.rotation);
  const mid = midpoint(hole, corners.upLeft);
  pushLine(primitives, corners.lowLeft, mid);
  pushLine(primitives, corners.upRight, mid);
}

function pushPlanSleepers(primitives: Primitive[], data: WaterTankData): void {
  if (!data.bools[1]) return;
  const count = data.sleeperNum;
  if (count < 2) return;
  const dim = data.dimensions;
  const center = data.points[0];
  const rotation = dim.rotation;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const alongX = { x: cosine, y: sine };
  const alongY = { x: -sine, y: cosine };
  const length = sleeperLength(data) * 1000;
  const width = dim.spare * 1000;
  const orientation = data.sleeperOrientation;
  const sleeperRotation = rotation + (orientation !== 0 ? HALF_PI : 0);
  for (let index = 0; index < count; index += 1) {
    const t = index / (count - 1);
    let position: Point3;
    if (orientation === 0) {
      const offset = dim.width * 500 * (1 - 2 * t);
      position = {
        x: center.x + alongY.x * offset,
        y: center.y + alongY.y * offset,
        z: center.z,
      };
    } else {
      const offset = dim.length * 500 * (2 * t - 1);
      position = {
        x: center.x + alongX.x * offset,
        y: center.y + alongX.y * offset,
        z: center.z,
      };
    }
    pushClosedRect(primitives, position, length, width, sleeperRotation);
  }
}

function pushWaterLevel(primitives: Primitive[], start: Point3, end: Point3, width: number): void {
  pushLine(primitives, start, end);
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  let base = midpoint(start, end);
  for (let index = 1; index <= 3; index += 1) {
    base = polar(base, angle - HALF_PI, width * 0.5);
    const halfLength = (width * 2) / Math.pow(2, index - 1);
    pushLine(primitives, polar(base, angle, halfLength), polar(base, angle, -halfLength));
  }
}

function pushSectionWaterLevels(primitives: Primitive[], data: WaterTankData, rect: RectCorners): void {
  const dim = data.dimensions;
  for (const level of [dim.highLine, dim.lowLine]) {
    if (!(level > 0.001)) continue;
    const start = polar(rect.lowLeft, dim.rotation + HALF_PI, level * 1000);
    const end = polar(rect.lowRight, dim.rotation + HALF_PI, level * 1000);
    pushWaterLevel(primitives, start, end, 100);
  }
}

function pushValveSymbol(
  primitives: Primitive[],
  start: Point3,
  angle: number,
  length: number,
  rotation: number,
  flip: number,
): void {
  const direction = rotation + flip;
  const end = polar(start, direction, length);
  pushLine(primitives, start, polar(end, direction, -300));
  pushLine(primitives, polar(end, direction, -100), end);
  pushRectWires(primitives, polar(end, direction, -200), 200, 100, direction);
  const base = polar(start, direction, -50);
  pushClosedRect(primitives, base, 100, 100, rotation);
  const first = polar(base, rotation + HALF_PI, 50);
  const second = polar(first, rotation + HALF_PI, 50);
  pushLine(primitives, second, first);
  const third = polar(second, direction, -150);
  pushLine(primitives, second, third);
  const fourth = polar(third, rotation - HALF_PI, 100);
  pushLine(primitives, fourth, third);
  const valveAngle = rotation + flip * 0.5 + (5 * Math.PI) / 4;
  const fifth = polar(fourth, valveAngle, 200);
  pushLine(primitives, fourth, fifth);
  pushCircle(primitives, polar(fifth, valveAngle, 25), 25);
}

function pushCup(primitives: Primitive[], center: Point3, rotation: number): Point3 {
  const leftBase = polar(center, rotation, -25);
  const rightBase = polar(center, rotation, 25);
  pushLine(primitives, leftBase, rightBase);
  const up = polar(center, rotation + HALF_PI, 50);
  const leftTop = polar(up, rotation, -50);
  const rightTop = polar(up, rotation, 50);
  pushLine(primitives, leftTop, rightTop);
  pushLine(primitives, leftBase, leftTop);
  pushLine(primitives, rightBase, rightTop);
  return up;
}

function pushMainSectionWaterIn(primitives: Primitive[], data: WaterTankData): void {
  const p = data.points;
  const dim = data.dimensions;
  if (!(isNonzero(p[4]) && isNonzero(p[5]) && dim.waterInEle > 0)) return;
  const rotation = dim.rotation;
  const plan = rectCorners(data.points[0], dim.length * 1000, dim.width * 1000, rotation);
  const top = segmentsIntersect(p[4], p[6], plan.upLeft, plan.upRight);
  const bottom = segmentsIntersect(p[4], p[6], plan.lowLeft, plan.lowRight);
  const left = segmentsIntersect(p[4], p[6], plan.upLeft, plan.lowLeft);
  const right = segmentsIntersect(p[4], p[6], plan.upRight, plan.lowRight);
  const lift = dim.waterInEle * 1000;
  if (left || right) {
    const flip = left ? Math.PI : 0;
    const projection = projectToLine(p[4], plan.lowLeft, plan.lowRight);
    const start = polar(projection, rotation + HALF_PI, lift);
    pushValveSymbol(primitives, start, lineVector(p[4], p[6]).angle, pointDistance(p[4], p[6]), rotation, flip);
    return;
  }
  if (top || bottom) {
    for (const point of [p[4], p[5]]) {
      const projection = projectToLine(point, plan.lowLeft, plan.lowRight);
      pushCircle(primitives, polar(projection, rotation + HALF_PI, lift), 50);
    }
  }
}

function pushMainSectionOverfall(primitives: Primitive[], data: WaterTankData): void {
  const p = data.points;
  const dim = data.dimensions;
  if (!(isNonzero(p[2]) && isNonzero(p[3]) && dim.highLine > 0)) return;
  const rotation = dim.rotation;
  const plan = rectCorners(data.points[0], dim.length * 1000, dim.width * 1000, rotation);
  const top = segmentsIntersect(p[2], p[3], plan.upLeft, plan.upRight);
  const bottom = segmentsIntersect(p[2], p[3], plan.lowLeft, plan.lowRight);
  const left = segmentsIntersect(p[2], p[3], plan.upLeft, plan.lowLeft);
  const right = segmentsIntersect(p[2], p[3], plan.upRight, plan.lowRight);
  if (!(top || bottom || left || right)) return;
  const outer = rectCorners(data.points[0], dim.length * 1000, dim.height * 1000, rotation);
  const vectorX = { x: outer.upRight.x - outer.upLeft.x, y: outer.upRight.y - outer.upLeft.y };
  const leftHigh = polar(outer.lowLeft, rotation + HALF_PI, dim.highLine * 1000);
  const rightHigh = { x: leftHigh.x + vectorX.x, y: leftHigh.y + vectorX.y, z: leftHigh.z };
  const projection = projectToLine(p[2], leftHigh, rightHigh);
  const up = pushCup(primitives, projection, rotation);
  const line = lineVector(p[2], p[3]);
  if (top || bottom) {
    const axis = { x: outer.upLeft.x - outer.lowLeft.x, y: outer.upLeft.y - outer.lowLeft.y };
    const axisEnd = { x: projection.x + axis.x, y: projection.y + axis.y, z: projection.z };
    const leftOverfall = polar(outer.lowLeft, rotation + HALF_PI, dim.overfallEle * 1000);
    const overfall = projectToLine(leftOverfall, projection, axisEnd);
    const overfallUp = polar(overfall, rotation + HALF_PI, 50);
    pushLine(primitives, projection, overfallUp);
    pushCircle(primitives, overfall, 50);
    const leftRush = polar(outer.lowLeft, rotation + HALF_PI, dim.rushEle * 1000);
    const rush = projectToLine(leftRush, projection, axisEnd);
    pushCircle(primitives, rush, 50);
    pushLine(primitives, overfall, rush);
    return;
  }
  if (left || right) {
    const leftOverfall = polar(outer.lowLeft, rotation + HALF_PI, dim.overfallEle * 1000);
    const rightOverfall = { x: leftOverfall.x + vectorX.x, y: leftOverfall.y + vectorX.y, z: leftOverfall.z };
    const first = projectToLine(up, leftOverfall, rightOverfall);
    pushLine(primitives, first, projection);
    const second = polar(first, line.angle, line.length);
    pushLine(primitives, first, second);
    const leftRush = polar(outer.lowLeft, rotation + HALF_PI, dim.rushEle * 1000);
    const rightRush = { x: leftRush.x + vectorX.x, y: leftRush.y + vectorX.y, z: leftRush.z };
    const third = projectToLine(second, leftRush, rightRush);
    pushLine(primitives, third, second);
    const fourth = polar(third, line.angle + Math.PI, 100);
    pushLine(primitives, third, fourth);
    const fifth = polar(third, line.angle, line.length);
    pushLine(primitives, third, fifth);
    const sixth = polar(third, line.angle + Math.PI, 200);
    pushRectWires(primitives, sixth, 200, 100, rotation);
    const eighth = polar(sixth, line.angle + Math.PI, 100);
    const ninth = polar(eighth, line.angle + Math.PI, line.length - 300);
    pushLine(primitives, eighth, ninth);
  }
}

function pushLeftSectionWaterIn(primitives: Primitive[], data: WaterTankData): void {
  const p = data.points;
  const dim = data.dimensions;
  if (!(isNonzero(p[4]) && isNonzero(p[5]) && dim.waterInEle > 0)) return;
  const rotation = dim.rotation;
  const plan = rectCorners(data.points[0], dim.length * 1000, dim.width * 1000, rotation);
  const top = segmentsIntersect(p[4], p[6], plan.upLeft, plan.upRight);
  const bottom = segmentsIntersect(p[4], p[6], plan.lowLeft, plan.lowRight);
  const left = segmentsIntersect(p[4], p[6], plan.upLeft, plan.lowLeft);
  const right = segmentsIntersect(p[4], p[6], plan.upRight, plan.lowRight);
  const outer = rectCorners(data.points[0], dim.width * 1000, dim.height * 1000, rotation);
  const lift = dim.waterInEle * 1000;
  const fromPlan = (point: Point3): { point: Point3; distance: number } => {
    const projection = projectToLine(point, plan.upRight, plan.lowRight);
    return { point: projection, distance: pointDistance(plan.upRight, projection) };
  };
  if (left || right) {
    for (const point of [p[4], p[5]]) {
      const mapped = fromPlan(point);
      const base = polar(outer.upLeft, rotation, mapped.distance);
      pushCircle(primitives, polar(base, rotation + HALF_PI, lift), 50);
    }
    return;
  }
  if (top || bottom) {
    const flip = top ? Math.PI : 0;
    const mapped = fromPlan(p[4]);
    const base = polar(outer.upLeft, rotation, mapped.distance);
    const start = polar(base, rotation + HALF_PI, lift);
    pushValveSymbol(primitives, start, lineVector(p[4], p[6]).angle, pointDistance(p[4], p[6]), rotation, flip);
  }
}

function pushLeftSectionOverfall(primitives: Primitive[], data: WaterTankData): void {
  const p = data.points;
  const dim = data.dimensions;
  if (!(isNonzero(p[2]) && isNonzero(p[3]) && dim.highLine > 0)) return;
  const rotation = dim.rotation;
  const plan = rectCorners(data.points[0], dim.length * 1000, dim.width * 1000, rotation);
  const top = segmentsIntersect(p[2], p[3], plan.upLeft, plan.upRight);
  const bottom = segmentsIntersect(p[2], p[3], plan.lowLeft, plan.lowRight);
  const left = segmentsIntersect(p[2], p[3], plan.upLeft, plan.lowLeft);
  const right = segmentsIntersect(p[2], p[3], plan.upRight, plan.lowRight);
  if (!(top || bottom || left || right)) return;
  const outer = rectCorners(data.points[0], dim.width * 1000, dim.height * 1000, rotation);
  const anchor = outer.upLeft;
  const up = pushCup(primitives, anchor, rotation);
  const vectorW = { x: outer.upLeft.x - outer.upRight.x, y: outer.upLeft.y - outer.upRight.y };
  const line = lineVector(p[2], p[3]);
  if (top || bottom) {
    const flip = top ? Math.PI : 0;
    const leftOverfall = polar(outer.lowLeft, rotation + HALF_PI, dim.overfallEle * 1000);
    const overfallEnd = { x: leftOverfall.x + vectorW.x, y: leftOverfall.y + vectorW.y, z: leftOverfall.z };
    const first = projectToLine(up, leftOverfall, overfallEnd);
    pushLine(primitives, first, anchor);
    const second = polar(first, rotation + flip, line.length);
    pushLine(primitives, first, second);
    const leftRush = polar(outer.lowLeft, rotation + HALF_PI, dim.rushEle * 1000);
    const rushEnd = { x: leftRush.x + vectorW.x, y: leftRush.y + vectorW.y, z: leftRush.z };
    const third = projectToLine(second, leftRush, rushEnd);
    pushLine(primitives, third, second);
    const fourth = polar(third, rotation + flip + Math.PI, 100);
    pushLine(primitives, third, fourth);
    const fifth = polar(third, rotation + flip, line.length);
    pushLine(primitives, third, fifth);
    const sixth = polar(third, rotation + flip + Math.PI, 200);
    pushRectWires(primitives, sixth, 200, 100, rotation);
    const eighth = polar(sixth, rotation + flip + Math.PI, 100);
    const ninth = polar(eighth, rotation + flip + Math.PI, line.length - 300);
    pushLine(primitives, eighth, ninth);
    return;
  }
  if (left || right) {
    const leftOverfall = polar(outer.lowLeft, rotation + HALF_PI, dim.overfallEle * 1000);
    const overfallEnd = { x: anchor.x + vectorW.x, y: anchor.y + vectorW.y, z: anchor.z };
    const overfall = projectToLine(leftOverfall, anchor, overfallEnd);
    const overfallUp = polar(overfall, rotation + HALF_PI, 50);
    pushLine(primitives, anchor, overfallUp);
    pushCircle(primitives, overfall, 50);
    const leftRush = polar(outer.lowLeft, rotation + HALF_PI, dim.rushEle * 1000);
    const rush = projectToLine(leftRush, anchor, overfallEnd);
    pushCircle(primitives, rush, 50);
    pushLine(primitives, overfall, rush);
  }
}

function pushMainSectionHole(primitives: Primitive[], data: WaterTankData, outer: RectCorners): void {
  if (!data.bools[0]) return;
  const dim = data.dimensions;
  const projection = projectToLine(data.points[1], outer.upLeft, outer.upRight);
  const center = polar(projection, dim.rotation + HALF_PI, 50);
  pushClosedRect(primitives, center, dim.holeWidth * 1000, 100, dim.rotation);
}

function pushLeftSectionHole(primitives: Primitive[], data: WaterTankData, outer: RectCorners): void {
  if (!data.bools[0]) return;
  const dim = data.dimensions;
  const plan = rectCorners(data.points[0], dim.length * 1000, dim.width * 1000, dim.rotation);
  const projection = projectToLine(data.points[1], plan.upRight, plan.lowRight);
  const distance = pointDistance(plan.upRight, projection);
  const base = polar(outer.upLeft, dim.rotation, distance);
  const center = polar(base, dim.rotation + HALF_PI, 50);
  pushClosedRect(primitives, center, dim.holeWidth * 1000, 100, dim.rotation);
}

function pushMainSectionSleepers(primitives: Primitive[], data: WaterTankData, outer: RectCorners): void {
  if (!data.bools[1]) return;
  const dim = data.dimensions;
  const rotation = dim.rotation;
  const height = dim.sleeperWidth * 1000;
  const offset = polar(midpoint(outer.lowLeft, outer.lowRight), rotation - HALF_PI, height / 2);
  if (data.sleeperOrientation === 0) {
    pushClosedRect(primitives, offset, sleeperLength(data) * 1000, height, rotation);
    return;
  }
  if (data.sleeperOrientation !== 1 || data.sleeperNum < 2) return;
  const width = dim.spare * 1000;
  for (let index = 0; index < data.sleeperNum; index += 1) {
    const t = index / (data.sleeperNum - 1);
    const edge = lerpPoint(outer.lowLeft, outer.lowRight, t);
    const center = polar(edge, rotation - HALF_PI, height / 2);
    pushClosedRect(primitives, center, width, height, rotation);
  }
}

function pushLeftSectionSleepers(primitives: Primitive[], data: WaterTankData, outer: RectCorners): void {
  if (!data.bools[1]) return;
  const dim = data.dimensions;
  const rotation = dim.rotation;
  const height = dim.sleeperWidth * 1000;
  if (data.sleeperOrientation === 1) {
    const bottom = midpoint(outer.lowLeft, outer.lowRight);
    const center = polar(bottom, HALF_PI, -height / 2);
    pushClosedRect(primitives, center, sleeperLength(data) * 1000, height, rotation);
    return;
  }
  if (data.sleeperOrientation !== 0 || data.sleeperNum < 2) return;
  const width = dim.spare * 1000;
  for (let index = 0; index < data.sleeperNum; index += 1) {
    const t = index / (data.sleeperNum - 1);
    const edge = lerpPoint(outer.lowLeft, outer.lowRight, t);
    const center = polar(edge, rotation + HALF_PI, -height / 2);
    pushClosedRect(primitives, center, width, height, rotation);
  }
}

function pushCircleSect0(primitives: Primitive[], data: WaterTankData): void {
  const dim = data.dimensions;
  const center = data.points[0];
  const rotation = dim.rotation;
  const width = dim.length * 1000;
  const height = dim.height * 1000;
  const outer = rectCorners(center, width, height, rotation);
  pushLine(primitives, outer.upLeft, outer.lowLeft);
  pushLine(primitives, outer.upRight, outer.lowRight);
  const bulge = 600 / width;
  pushBulgeArc(primitives, outer.upLeft, outer.upRight, -bulge);
  pushBulgeArc(primitives, outer.lowLeft, outer.lowRight, bulge);
  const supportWidth = dim.sleeperWidth * 1000;
  const supportHeight = dim.width * 1000;
  const bottomMid = midpoint(outer.lowLeft, outer.lowRight);
  const centerSupport = polar(bottomMid, rotation - HALF_PI, 300 + supportHeight / 2);
  pushClosedRect(primitives, centerSupport, supportWidth, supportHeight, rotation);
  const sideHalf = (supportHeight + 300) / 2;
  const leftBase = polar(outer.lowLeft, rotation - HALF_PI, sideHalf);
  const leftSupport = polar(leftBase, rotation, supportWidth / 2);
  pushClosedRect(primitives, leftSupport, supportWidth, supportHeight + 300, rotation);
  const rightBase = polar(outer.lowRight, rotation - HALF_PI, sideHalf);
  const rightSupport = polar(rightBase, rotation + Math.PI, supportWidth / 2);
  pushClosedRect(primitives, rightSupport, supportWidth, supportHeight + 300, rotation);
}

function pushCirclePlan2(primitives: Primitive[], data: WaterTankData): void {
  const dim = data.dimensions;
  const center = data.points[0];
  const rotation = dim.rotation;
  const outer = rectCorners(center, dim.height * 1000, dim.length * 1000, rotation);
  primitives.push({
    kind: 0,
    points: [
      outer.lowLeft, outer.lowRight, outer.upRight, outer.upLeft, { ...outer.lowLeft },
    ],
  });
  if (data.bools[0]) {
    pushCircle(primitives, data.points[1], dim.holeWidth * 500);
  }
  const leftMid = midpoint(outer.upLeft, outer.lowLeft);
  const rightMid = midpoint(outer.upRight, outer.lowRight);
  const innerWidth = dim.holeWidth * 500;
  const innerHeight = dim.length * 800;
  for (const t of [0.25, 0.75]) {
    pushClosedRect(primitives, lerpPoint(leftMid, rightMid, t), innerWidth, innerHeight, rotation);
  }
}

function pushCircleMainSect2(primitives: Primitive[], data: WaterTankData): void {
  const dim = data.dimensions;
  const center = data.points[0];
  const rotation = dim.rotation;
  const outer = rectCorners(center, dim.height * 1000, dim.length * 1000, rotation);
  pushLine(primitives, outer.upLeft, outer.upRight);
  pushLine(primitives, outer.lowLeft, outer.lowRight);
  const bulge = 600 / (dim.length * 1000);
  pushBulgeArc(primitives, outer.upLeft, outer.lowLeft, bulge);
  pushBulgeArc(primitives, outer.upRight, outer.lowRight, -bulge);
  if (data.bools[0]) {
    const projection = projectToLine(data.points[1], outer.upLeft, outer.upRight);
    const plateCenter = polar(projection, rotation + HALF_PI, 50);
    pushClosedRect(primitives, plateCenter, dim.holeWidth * 1000, 100, rotation);
  }
  const innerWidth = dim.holeWidth * 500;
  const innerHeight = dim.width * 1000;
  for (const t of [0.25, 0.75]) {
    const position = lerpPoint(outer.lowLeft, outer.lowRight, t);
    pushClosedRect(primitives, position, innerWidth, innerHeight, rotation);
  }
}

function pushCircleLeftSect2(primitives: Primitive[], data: WaterTankData): void {
  const dim = data.dimensions;
  const center = data.points[0];
  const rotation = dim.rotation;
  const radius = dim.length * 500;
  pushCircle(primitives, center, radius);
  if (data.bools[0]) {
    const plateCenter = polar(center, rotation + HALF_PI, radius + 50);
    pushClosedRect(primitives, plateCenter, dim.holeWidth * 1000, 100, rotation);
  }
  const lowerLeft = polar(center, rotation + Math.PI + Math.PI / 4, radius);
  const lowerRight = polar(center, rotation + (7 * Math.PI) / 4, radius);
  const drop = dim.width * 1000;
  const lowerLeftDown = polar(lowerLeft, rotation + HALF_PI, -drop);
  const lowerRightDown = polar(lowerRight, rotation + HALF_PI, -drop);
  pushLine(primitives, lowerLeft, lowerLeftDown);
  pushLine(primitives, lowerRight, lowerRightDown);
  pushLine(primitives, lowerRightDown, lowerLeftDown);
}

export function waterTankPrimitives(data: WaterTankData, reasons: Map<string, number>): Primitive[] {
  const view = waterTankView(data.showType);
  const dim = data.dimensions;
  const center = data.points[0];
  const values = [
    center.x, center.y, center.z,
    dim.highLine, dim.lowLine, dim.holeWidth, dim.sleeperWidth, dim.height,
    dim.length, dim.width, dim.rotation, dim.overfallEle, dim.rushEle,
    dim.waterInEle, dim.spare,
  ];
  if (!values.every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.watertank_geometry_invalid');
    return [];
  }
  if (data.shapeType === 1) {
    if (view === null) {
      bump(reasons, 'vendor.tch.watertank_view_unsupported');
      return [];
    }
    const primitives: Primitive[] = [];
    if (view === 'plan') {
      pushClosedRect(primitives, center, dim.length * 1000, dim.width * 1000, dim.rotation);
      pushPlanInlets(primitives, data);
      pushPlanHole(primitives, data);
      pushPlanSleepers(primitives, data);
      return primitives;
    }
    const height = dim.height;
    const width = view === 'main-section' ? dim.length : dim.width;
    const outer = rectCorners(center, width * 1000, height * 1000, dim.rotation);
    pushClosedRect(primitives, center, width * 1000, height * 1000, dim.rotation);
    if (view === 'main-section') {
      pushMainSectionWaterIn(primitives, data);
      pushMainSectionOverfall(primitives, data);
    } else {
      pushLeftSectionWaterIn(primitives, data);
      pushLeftSectionOverfall(primitives, data);
    }
    pushSectionWaterLevels(primitives, data, outer);
    if (view === 'main-section') {
      pushMainSectionHole(primitives, data, outer);
      pushMainSectionSleepers(primitives, data, outer);
    } else {
      pushLeftSectionHole(primitives, data, outer);
      pushLeftSectionSleepers(primitives, data, outer);
    }
    return primitives;
  }
  if (data.shapeType === 0) {
    const primitives: Primitive[] = [];
    if (view === 'plan') {
      pushCircle(primitives, center, dim.length * 500);
      if (data.bools[0]) pushCircle(primitives, data.points[1], dim.holeWidth * 500);
      return primitives;
    }
    if (view === null) {
      bump(reasons, 'vendor.tch.watertank_view_unsupported');
      return [];
    }
    pushCircleSect0(primitives, data);
    return primitives;
  }
  if (data.shapeType === 2) {
    if (view === null) {
      bump(reasons, 'vendor.tch.watertank_view_unsupported');
      return [];
    }
    const primitives: Primitive[] = [];
    if (view === 'plan') {
      pushCirclePlan2(primitives, data);
    } else if (view === 'main-section') {
      pushCircleMainSect2(primitives, data);
    } else {
      pushCircleLeftSect2(primitives, data);
    }
    return primitives;
  }
  bump(reasons, 'vendor.tch.watertank_view_unsupported');
  return [];
}
