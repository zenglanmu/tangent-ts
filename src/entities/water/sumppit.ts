// `TCH_SUMPPIT` (TDbSumpPit, tch_pipewire): only the persisted fixed-view
// selector and its anchor are read for now. The class is still a pending
// geometry decoder; `ExplodeOrDraw2d` dispatches its fixed views by
// `GetViewTyp()` (0 plan / 1 main facade / 2 side elevation).
//
// Base 6 (class version 0): point3d in main then one raw view byte.
// Base 14 (class version 1): save-version byte, main point3d, then the
// encrypted view byte.

import { reader } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Primitive } from '../../abi/types.ts';
import { openRecord, readBase6 } from '../../core/base6.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { SUMP_PUMP_BUILTIN_POINTS } from '../../blocks/sumppit-pump.ts';
import { text } from '../../core/geometry.ts';
import type { VendorRecord } from '../../abi/types.ts';

export const SUMP_PIT_VIEWS = ['plan', 'main-facade', 'side-elevation'] as const;
export type SumpPitView = (typeof SUMP_PIT_VIEWS)[number];

export function sumpPitView(viewType: number): SumpPitView | null {
  return SUMP_PIT_VIEWS[viewType] ?? null;
}

export interface SumpPitViewData {
  position: Point3;
  viewType: number;
  length: number;
  width: number;
  height: number;
  angle: number;
  coverType: number;
  coverOffset: number;
  coverFactor: number;
  coverGap: number;
  holeSize: number;
  holeHeight: number;
  holeCount: number;
  showHole: boolean;
  holeShape: number;
  holePositions: Point3[];
  pumpVisible: boolean;
  stopPumpWaterLevel: number;
  pumpWaterLevel: number;
  alarmWaterLevel: number;
  pitBottom: number;
  pumpLength: number;
  pumpWidth: number;
  pumpHeight: number;
  pumpCount: number;
  pumpPositions: Point3[];
  pumpDisplayAlone: boolean;
  pumpPlanLength: number;
  pumpPlanWidth: number;
  pumpPlanHandle: bigint;
  pumpMainHandle: bigint;
  pumpSideHandle: bigint;
  pump3dHandle: bigint;
  pumpType: string;
  pumpPower: string;
  pumpVoltage: string;
  textHeight: number;
  elePrefix: string;
  waterLevelDimVisible: number;
  waterLevelEleDimVisible: number;
  waterLevelDimDist: number;
  waterLevelEleDimDist: number;
  textColor: number;
  version: number;
  scale: number;
  base: number;
  classVersion: number;
}

export function parseSumpPitView(
  record: VendorRecord,
  reasons: Map<string, number>,
): SumpPitViewData | null {
  try {
    if (isBase14Record(record)) {
      const stream = openBase14(record);
      const main = stream.main;
      const version = main.readByte();
      if (version !== 1) {
        bump(reasons, 'vendor.tch.sumppit_unsupported_version');
        return null;
      }
      const saveVersion = main.readByte();
      if (saveVersion < 17) {
        bump(reasons, 'vendor.tch.sumppit_unsupported_version');
        return null;
      }
      const position = readBase14Point3d(main, saveVersion);
      const viewType = stream.nextInt();
      if (viewType < 0 || viewType > 255) {
        bump(reasons, 'vendor.tch.sumppit_view_invalid');
        return null;
      }
      const length = stream.nextDouble();
      const width = stream.nextDouble();
      const height = stream.nextDouble();
      const angle = stream.nextDouble();
      const coverType = stream.nextInt();
      const coverOffset = stream.nextDouble();
      const coverFactor = stream.nextDouble();
      const coverGap = stream.nextDouble();
      const holeSize = stream.nextDouble();
      const holeHeight = stream.nextDouble();
      const holeCount = stream.nextInt();
      const showHole = stream.nextInt() !== 0;
      const holeShape = stream.nextInt();
      const holePositionCount = stream.nextInt();
      if (holePositionCount < 0 || holePositionCount > 4096) {
        bump(reasons, 'vendor.tch.sumppit_layout');
        return null;
      }
      const holePositions: Point3[] = [];
      for (let index = 0; index < holePositionCount; index += 1) {
        holePositions.push(readBase14Point3d(main, saveVersion));
      }
      const pumpVisible = stream.nextInt() !== 0;
      const stopPumpWaterLevel = stream.nextDouble();
      const pumpWaterLevel = stream.nextDouble();
      const alarmWaterLevel = stream.nextDouble();
      const pitBottom = stream.nextDouble();
      const pumpLength = stream.nextDouble();
      const pumpWidth = stream.nextDouble();
      const pumpHeight = stream.nextDouble();
      const pumpCount = stream.nextInt();
      const pumpPositionCount = stream.nextInt();
      if (pumpPositionCount < 0 || pumpPositionCount > 4096) {
        bump(reasons, 'vendor.tch.sumppit_layout');
        return null;
      }
      const pumpPositions: Point3[] = [];
      for (let index = 0; index < pumpPositionCount; index += 1) {
        pumpPositions.push(readBase14Point3d(main, saveVersion));
      }
      const pumpDisplayAlone = stream.nextInt() !== 0;
      const pumpPlanLength = stream.nextDouble();
      const pumpPlanWidth = stream.nextDouble();
      let pumpType = '', pumpPower = '', pumpVoltage = '';
      let textHeight = 0, elePrefix = '';
      let waterLevelDimVisible = 0, waterLevelEleDimVisible = 0;
      let waterLevelDimDist = 0, waterLevelEleDimDist = 0, textColor = 0;
      try {
        pumpType = stream.nextString();
        pumpPower = stream.nextString();
        pumpVoltage = stream.nextString();
        textHeight = stream.nextDouble();
        elePrefix = stream.nextPlain();
        waterLevelDimVisible = stream.nextInt();
        waterLevelEleDimVisible = stream.nextInt();
        waterLevelDimDist = stream.nextDouble();
        waterLevelEleDimDist = stream.nextDouble();
        textColor = stream.nextInt();
      } catch {
        bump(reasons, 'vendor.tch.sumppit_tail_layout');
      }
      // The four class handle slots follow the shared base handle.
      let pumpPlanHandle = 0n, pumpMainHandle = 0n, pumpSideHandle = 0n, pump3dHandle = 0n;
      try {
        const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
        handles.readHandle(record.handle); // shared base handle
        pumpPlanHandle = handles.readHandle(record.handle);
        pumpMainHandle = handles.readHandle(record.handle);
        pumpSideHandle = handles.readHandle(record.handle);
        pump3dHandle = handles.readHandle(record.handle);
      } catch {
        bump(reasons, 'vendor.tch.sumppit_handle_stream');
      }
      if (![length, width, height, angle, coverOffset, coverFactor, coverGap, holeSize, holeHeight,
        stopPumpWaterLevel, pumpWaterLevel, pumpPlanLength, pumpPlanWidth,
        pumpLength, pumpWidth, pumpHeight].every(Number.isFinite) ||
          !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z) ||
          holePositions.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) ||
          pumpPositions.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z))) {
        bump(reasons, 'vendor.tch.sumppit_geometry_invalid');
        return null;
      }
      return {
        position, viewType, length, width, height, angle, coverType, coverOffset,
        coverFactor, coverGap,
        holeSize, holeHeight, holeCount, showHole, holeShape, holePositions,
        pumpVisible, stopPumpWaterLevel, pumpWaterLevel, alarmWaterLevel, pitBottom,
        pumpLength, pumpWidth, pumpHeight, pumpCount, pumpPositions,
        pumpDisplayAlone, pumpPlanLength, pumpPlanWidth,
        pumpPlanHandle, pumpMainHandle, pumpSideHandle, pump3dHandle,
        pumpType, pumpPower, pumpVoltage, textHeight, elePrefix,
        waterLevelDimVisible, waterLevelEleDimVisible,
        waterLevelDimDist, waterLevelEleDimDist, textColor,
        version, scale: stream.scale, base: 14, classVersion: version,
      };
    }
    const streams = openRecord(record);
    const base = readBase6(streams);
    const main = streams.main;
    const version = main.readByte();
    if (version !== 0 && version !== 1) {
      bump(reasons, 'vendor.tch.sumppit_unsupported_version');
      return null;
    }
    const position = main.read3BitDouble();
    const viewType = main.readByte();
    const length = main.readBitDouble();
    const width = main.readBitDouble();
    const height = main.readBitDouble();
    const angle = main.readBitDouble();
    const coverType = main.readByte();
    const coverOffset = main.readBitDouble();
    const coverFactor = main.readBitDouble();
    const coverGap = main.readBitDouble();
    const holeSize = main.readBitDouble();
    const holeHeight = main.readBitDouble();
    const holeCount = main.readByte();
    const showHole = version === 1 ? main.readBit() !== 0 : main.readBitLong() !== 0;
    const holeShape = main.readByte();
    const holePositionCount = main.readByte();
    const holePositions: Point3[] = [];
    for (let index = 0; index < holePositionCount; index += 1) {
      holePositions.push(main.read3BitDouble());
    }
    const pumpVisible = version === 1 ? main.readBit() !== 0 : main.readBitLong() !== 0;
    const stopPumpWaterLevel = main.readBitDouble();
    const pumpWaterLevel = main.readBitDouble();
    const alarmWaterLevel = main.readBitDouble();
    const pitBottom = main.readBitDouble();
    const pumpLength = main.readBitDouble();
    const pumpWidth = main.readBitDouble();
    const pumpHeight = main.readBitDouble();
    const pumpCount = main.readByte();
    const pumpPositionCount = main.readByte();
    const pumpPositions: Point3[] = [];
    for (let index = 0; index < pumpPositionCount; index += 1) {
      pumpPositions.push(main.read3BitDouble());
    }
    const pumpDisplayAlone = version === 1 ? main.readBit() !== 0 : main.readBitLong() !== 0;
    const pumpPlanLength = main.readBitDouble();
    const pumpPlanWidth = main.readBitDouble();
    let pumpType = '', pumpPower = '', pumpVoltage = '';
    let textHeight = 0, elePrefix = '';
    let waterLevelDimVisible = 0, waterLevelEleDimVisible = 0;
    let waterLevelDimDist = 0, waterLevelEleDimDist = 0, textColor = 0;
    try {
      pumpType = streams.text.next();
      pumpPower = streams.text.next();
      pumpVoltage = streams.text.next();
      textHeight = main.readBitDouble();
      elePrefix = streams.text.next();
      waterLevelDimVisible = version === 1 ? main.readBit() : main.readBitLong();
      waterLevelEleDimVisible = version === 1 ? main.readBit() : main.readBitLong();
      waterLevelDimDist = main.readBitDouble();
      waterLevelEleDimDist = main.readBitDouble();
      textColor = main.readBitShort();
    } catch {
      bump(reasons, 'vendor.tch.sumppit_tail_layout');
    }
    let pumpPlanHandle = 0n, pumpMainHandle = 0n, pumpSideHandle = 0n, pump3dHandle = 0n;
    try {
      const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
      for (let index = 0; index < base.handles; index += 1) handles.readHandle(record.handle);
      handles.readHandle(record.handle); // shared base handle
      pumpPlanHandle = handles.readHandle(record.handle);
      pumpMainHandle = handles.readHandle(record.handle);
      pumpSideHandle = handles.readHandle(record.handle);
      pump3dHandle = handles.readHandle(record.handle);
    } catch {
      bump(reasons, 'vendor.tch.sumppit_handle_stream');
    }
    if (![length, width, height, angle, coverOffset, coverFactor, coverGap, holeSize, holeHeight,
      stopPumpWaterLevel, pumpWaterLevel, pumpPlanLength, pumpPlanWidth,
      pumpLength, pumpWidth, pumpHeight].every(Number.isFinite) ||
        !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z) ||
        holePositions.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) ||
        pumpPositions.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z))) {
      bump(reasons, 'vendor.tch.sumppit_geometry_invalid');
      return null;
    }
    return {
      position, viewType, length, width, height, angle, coverType, coverOffset,
      coverFactor, coverGap,
      holeSize, holeHeight, holeCount, showHole, holeShape, holePositions,
      pumpVisible, stopPumpWaterLevel, pumpWaterLevel, alarmWaterLevel, pitBottom,
      pumpLength, pumpWidth, pumpHeight, pumpCount, pumpPositions,
      pumpDisplayAlone, pumpPlanLength, pumpPlanWidth,
      pumpPlanHandle, pumpMainHandle, pumpSideHandle, pump3dHandle,
      pumpType, pumpPower, pumpVoltage, textHeight, elePrefix,
      waterLevelDimVisible, waterLevelEleDimVisible,
      waterLevelDimDist, waterLevelEleDimDist, textColor,
      version, scale: base.scale, base: 6, classVersion: version,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.sumppit_layout');
    return null;
  }
}

/** Plan-view pump blocks. DrawPumpBlock scales the referenced block to the
 * pump/plan dimensions, so the natural block extents need to be known. The
 * primitive protocol has no extents lookup; this uses the recorded dimensions
 * as scale factors and flags the assumption. When the source handle is 0 the
 * built-in unit-pump symbol is emitted inline instead. */
function sumpPitPumpPrimitives(data: SumpPitViewData, reasons: Map<string, number>): Primitive[] {
  if (!data.pumpVisible || data.pumpCount <= 0) return [];
  const scaleX = data.pumpDisplayAlone ? data.pumpPlanLength : data.pumpLength;
  const scaleY = data.pumpDisplayAlone ? data.pumpPlanWidth : data.pumpWidth;
  if (!(scaleX > 0) || !(scaleY > 0) || !Number.isFinite(data.angle)) return [];
  const count = Math.min(data.pumpCount, data.pumpPositions.length);
  const primitives: Primitive[] = [];
  if (data.pumpPlanHandle === 0n) {
    const cosine = Math.cos(data.angle);
    const sine = Math.sin(data.angle);
    for (let index = 0; index < count; index += 1) {
      const origin = data.pumpPositions[index];
      const points: Point3[] = SUMP_PUMP_BUILTIN_POINTS.map(([localX, localY]) => ({
        x: origin.x + localX * scaleX * cosine - localY * scaleY * sine,
        y: origin.y + localX * scaleX * sine + localY * scaleY * cosine,
        z: origin.z,
      }));
      points.push({ ...points[0] });
      primitives.push({ kind: 0, points });
    }
    if (primitives.length > 0) bump(reasons, 'vendor.tch.sumppit_pump_builtin_fallback');
    return primitives;
  }
  for (let index = 0; index < count; index += 1) {
    primitives.push({
      kind: 5, block: data.pumpPlanHandle,
      origin: data.pumpPositions[index],
      scale: { x: scaleX, y: scaleY, z: 1 },
      rotation: data.angle,
    });
  }
  if (primitives.length > 0) bump(reasons, 'vendor.tch.sumppit_pump_scale_assumed_unit');
  return primitives;
}

/** Main-facade / side-elevation pump projections. The real draw code projects
 * pump positions onto a facade edge and sorts them; this keeps that projection
 * but uses the built-in symbol when the view handle is missing and assumes
 * unit extents for a source block. */
function sumpPitProjectedPumpPrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
  view: 1 | 2,
): Primitive[] {
  if (!data.pumpVisible || data.pumpCount <= 0) return [];
  const handle = view === 1 ? data.pumpMainHandle : data.pumpSideHandle;
  const scaleX = view === 1 ? data.pumpLength : data.pumpWidth;
  const scaleY = data.pumpHeight;
  if (!(scaleX > 0) || !(scaleY > 0)) return [];
  const cos = Math.cos(data.angle), sin = Math.sin(data.angle);
  const xdir = { x: cos, y: sin };
  const perp = { x: -sin, y: cos };
  const origin = view === 1
    ? { x: data.position.x - data.length * 0.5 * xdir.x - (data.width + data.coverOffset) * perp.x,
        y: data.position.y - data.length * 0.5 * xdir.y - (data.width + data.coverOffset) * perp.y }
    : { x: data.position.x + data.length * 0.5 * xdir.x - (data.width + data.coverOffset) * perp.x,
        y: data.position.y + data.length * 0.5 * xdir.y - (data.width + data.coverOffset) * perp.y };
  const direction = view === 1 ? xdir : perp;
  const span = view === 1 ? data.length : data.width;
  const count = Math.min(data.pumpCount, data.pumpPositions.length);
  const primitives: Primitive[] = [];
  const seen: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const pump = data.pumpPositions[index];
    let distance = (pump.x - origin.x) * direction.x + (pump.y - origin.y) * direction.y;
    distance = Math.max(0, Math.min(span, distance));
    if (seen.some(value => Math.abs(value - distance) < 1e-8)) continue;
    seen.push(distance);
    const point = {
      x: origin.x + direction.x * distance,
      y: origin.y + direction.y * distance,
      z: pump.z,
    };
    if (handle === 0n) {
      const points: Point3[] = SUMP_PUMP_BUILTIN_POINTS.map(([lx, ly]) => ({
        x: point.x + lx * scaleX * cos - ly * scaleY * sin,
        y: point.y + lx * scaleX * sin + ly * scaleY * cos,
        z: point.z,
      }));
      points.push({ ...points[0] });
      primitives.push({ kind: 0, points });
    } else {
      primitives.push({
        kind: 5, block: handle, origin: point,
        scale: { x: scaleX, y: scaleY, z: 1 }, rotation: data.angle,
      });
    }
  }
  if (primitives.length > 0) {
    bump(reasons, handle === 0n ? 'vendor.tch.sumppit_pump_builtin_fallback'
      : 'vendor.tch.sumppit_pump_scale_assumed_unit');
    bump(reasons, 'vendor.tch.sumppit_pump_projection_assumed');
  }
  return primitives;
}

/** Simplified water-level dimension lines for main/side views. The real
 * DrawWaterLevelDim also computes text-metric extents and leader offsets; this
 * keeps the four labels, level ticks and the vertical dimension line. */
function sumpPitWaterLevelPrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
  view: 1 | 2,
): Primitive[] {
  if (!data.waterLevelDimVisible) return [];
  const cos = Math.cos(data.angle), sin = Math.sin(data.angle);
  const xdir = { x: cos, y: sin };
  const perp = { x: -sin, y: cos };
  const halfX = view === 1 ? data.length * 0.5 : data.width * 0.5;
  const center = data.position;
  const base = {
    x: center.x + halfX * xdir.x - data.height * perp.x,
    y: center.y + halfX * xdir.y - data.height * perp.y,
    z: center.z,
  };
  const origin = {
    x: base.x + data.waterLevelDimDist * xdir.x,
    y: base.y + data.waterLevelDimDist * xdir.y,
    z: base.z,
  };
  const levels = [data.pitBottom, data.stopPumpWaterLevel, data.pumpWaterLevel, data.alarmWaterLevel];
  const labels = ['集水坑底', '停泵水位', '启泵水位', '报警水位'];
  if (!levels.every(Number.isFinite)) return [];
  const height = data.textHeight > 0 && Number.isFinite(data.textHeight) ? data.textHeight : 3.5;
  const points = levels.map(level => {
    const delta = level - data.pitBottom;
    return { x: origin.x + perp.x * delta, y: origin.y + perp.y * delta, z: origin.z };
  });
  const primitives: Primitive[] = [{ kind: 0, points: [points[0], points[3]] }];
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    primitives.push({ kind: 0, points: [
      { x: point.x - xdir.x * 50, y: point.y - xdir.y * 50, z: point.z },
      { x: point.x + xdir.x * 50, y: point.y + xdir.y * 50, z: point.z },
    ] });
    primitives.push(text(
      point.x + xdir.x * 100, point.y + xdir.y * 100, point.z,
      height, data.angle, labels[index], 7, 0,
    ));
  }
  bump(reasons, 'vendor.tch.sumppit_water_level_dim_approx');
  return primitives;
}

/** Simplified elevation dimension for main/side views. Uses the elevation
 * dimension offset and prefixes each level label with elePrefix; the real
 * DrawWaterLevelEleDim also aligns text metrics/leader lines. */
function sumpPitElevationDimPrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
  view: 1 | 2,
): Primitive[] {
  if (!data.waterLevelEleDimVisible) return [];
  const cos = Math.cos(data.angle), sin = Math.sin(data.angle);
  const xdir = { x: cos, y: sin };
  const perp = { x: -sin, y: cos };
  const halfX = view === 1 ? data.length * 0.5 : data.width * 0.5;
  const center = data.position;
  const base = {
    x: center.x + halfX * xdir.x - data.height * perp.x,
    y: center.y + halfX * xdir.y - data.height * perp.y,
    z: center.z,
  };
  const origin = {
    x: base.x + data.waterLevelEleDimDist * xdir.x,
    y: base.y + data.waterLevelEleDimDist * xdir.y,
    z: base.z,
  };
  const levels = [data.pitBottom, data.stopPumpWaterLevel, data.pumpWaterLevel, data.alarmWaterLevel];
  if (!levels.every(Number.isFinite)) return [];
  const height = data.textHeight > 0 && Number.isFinite(data.textHeight) ? data.textHeight : 3.5;
  const prefix = data.elePrefix ? `${data.elePrefix}` : '';
  const points = levels.map(level => {
    const delta = level - data.pitBottom;
    return { x: origin.x + perp.x * delta, y: origin.y + perp.y * delta, z: origin.z };
  });
  const primitives: Primitive[] = [{ kind: 0, points: [points[0], points[3]] }];
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    primitives.push({ kind: 0, points: [
      { x: point.x - xdir.x * 50, y: point.y - xdir.y * 50, z: point.z },
      { x: point.x + xdir.x * 50, y: point.y + xdir.y * 50, z: point.z },
    ] });
    primitives.push(text(
      point.x + xdir.x * 100, point.y + xdir.y * 100, point.z,
      height, data.angle, `${prefix}${levels[index]}`, 7, 0,
    ));
  }
  bump(reasons, 'vendor.tch.sumppit_water_level_ele_dim_approx');
  return primitives;
}

/** Main-facade / side-elevation holes. After projection the source code draws
 * a hole rectangle of width holeSize (along xdir) and height holeHeight (along
 * perp) on a centerline through the location. */
function sumpPitProjectedHolePrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
  view: 1 | 2,
): Primitive[] {
  if (!data.showHole || data.holeCount <= 0 || !(data.holeSize > 0) || !(data.holeHeight > 0)) return [];
  const cos = Math.cos(data.angle), sin = Math.sin(data.angle);
  const xdir = { x: cos, y: sin };
  const perp = { x: -sin, y: cos };
  const count = Math.min(data.holeCount, data.holePositions.length);
  const primitives: Primitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const hole = data.holePositions[index];
    const t = view === 1
      ? (hole.x - data.position.x) * xdir.x + (hole.y - data.position.y) * xdir.y
      : (hole.x - data.position.x) * perp.x + (hole.y - data.position.y) * perp.y;
    const base = view === 1
      ? { x: data.position.x + t * xdir.x, y: data.position.y + t * xdir.y, z: hole.z }
      : { x: data.position.x + t * perp.x, y: data.position.y + t * perp.y, z: hole.z };
    const half = data.holeSize * 0.5;
    const corner = (sx: number, sy: number): Point3 => ({
      x: base.x + sx * xdir.x - sy * perp.x,
      y: base.y + sx * xdir.y - sy * perp.y,
      z: base.z,
    });
    primitives.push({ kind: 0, points: [
      corner(-half, 0), corner(-half, -data.holeHeight),
      corner(half, -data.holeHeight), corner(half, 0), corner(-half, 0),
    ] });
  }
  if (primitives.length > 0) bump(reasons, 'vendor.tch.sumppit_view_holes_assumed');
  return primitives;
}

/** Plan-view hole markers (circles or rotated squares) from the fixed fields. */
function sumpPitHolePrimitives(data: SumpPitViewData): Primitive[] {
  if (!data.showHole || data.holeCount <= 0 || !(data.holeSize > 0)) return [];
  const count = Math.min(data.holeCount, data.holePositions.length);
  const half = data.holeSize * 0.5;
  const sine = Math.sin(data.angle);
  const cosine = Math.cos(data.angle);
  const primitives: Primitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = data.holePositions[index];
    if (data.holeShape === 0) {
      primitives.push({ kind: 3, cx: point.x, cy: point.y, cz: point.z, radius: half });
      continue;
    }
    const corner = (x: number, y: number): Point3 => ({
      x: point.x + x * half * cosine - y * half * sine,
      y: point.y + x * half * sine + y * half * cosine,
      z: point.z,
    });
    primitives.push({ kind: 0, points: [
      corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1),
    ] });
  }
  return primitives;
}

/**
 * Fixed-view outer pit outlines. DrawPlanView/DrawMainFacadeView/
 * DrawSideElevationView build a 2D symbol in the object plane:
 *   plan: center = point - leftNormal*(width/2 + coverOffset), length x width
 *   main facade: center = point, length x height
 *   side elevation: center = point, width x height
 * The rectangle is rotated by `angle`; plan holes are emitted from `hole*` fields.
 * Pumps, covers and labels are not emitted yet.
 */
export function sumpPitPrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
): Primitive[] {
  if (data.viewType !== 0 && data.viewType !== 1 && data.viewType !== 2) return [];
  const sin = Math.sin(data.angle);
  const cos = Math.cos(data.angle);
  let halfX: number;
  let halfY: number;
  let center: Point3;
  if (data.viewType === 0) {
    const shift = data.width * 0.5 + data.coverOffset;
    center = {
      x: data.position.x + sin * shift,
      y: data.position.y - cos * shift,
      z: data.position.z,
    };
    halfX = data.length * 0.5;
    halfY = data.width * 0.5;
  } else if (data.viewType === 1) {
    center = data.position;
    halfX = data.length * 0.5;
    halfY = data.height * 0.5;
  } else {
    center = data.position;
    halfX = data.width * 0.5;
    halfY = data.height * 0.5;
  }
  if (
    !(halfX > 0) || !(halfY > 0) ||
    ![halfX, halfY, data.angle, center.x, center.y, center.z].every(Number.isFinite)
  ) {
    bump(reasons, 'vendor.tch.sumppit_geometry_invalid');
    return [];
  }
  const corner = (x: number, y: number): Point3 => ({
    x: center.x + x * halfX * cos - y * halfY * sin,
    y: center.y + x * halfX * sin + y * halfY * cos,
    z: center.z,
  });
  bump(reasons, 'vendor.tch.sumppit_view_outline_only');
  const primitives: Primitive[] = [{ kind: 0, points: [
    corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1),
  ] }];
  if (data.viewType === 0) {
    // DrawPlanView builds a second TDbRect for the pit cover. With the normal
    // coverFactor=1 it is concentric with the pit and grows by 2*coverOffset.
    if (data.coverFactor > 0 && Number.isFinite(data.coverOffset) && Number.isFinite(data.coverFactor)) {
      const coverLength = data.coverFactor * (data.length + 2 * data.coverOffset);
      const coverWidth = data.width + 2 * data.coverOffset;
      if (coverLength > 0 && coverWidth > 0) {
        const shift = (data.length + 2 * data.coverOffset - coverLength) * 0.5;
        const sign = data.coverFactor <= 0.001 ? 1 : -1;
        const coverCenter = {
          x: center.x + sign * shift * cos,
          y: center.y + sign * shift * sin,
          z: center.z,
        };
        const coverCorner = (x: number, y: number): Point3 => ({
          x: coverCenter.x + x * coverLength * 0.5 * cos - y * coverWidth * 0.5 * sin,
          y: coverCenter.y + x * coverLength * 0.5 * sin + y * coverWidth * 0.5 * cos,
          z: coverCenter.z,
        });
        primitives.push({ kind: 0, points: [
          coverCorner(-1, -1), coverCorner(1, -1), coverCorner(1, 1),
          coverCorner(-1, 1), coverCorner(-1, -1),
        ] });
        if (data.coverType === 1 || data.coverType === 2) {
          // CoverType 1/2 add a three-point opening polyline offset inside the
          // cover. Coordinates follow DrawPlanView: (shift, -w/2),
          // (shift-150, w/2-150), (-shift, w/2), shift=coverLength/2-offset.
          const shift = coverLength * 0.5 - data.coverOffset;
          const halfW = data.width * 0.5;
          const point = (dx: number, dy: number): Point3 => ({
            x: coverCenter.x + dx * cos - dy * sin,
            y: coverCenter.y + dx * sin + dy * cos,
            z: coverCenter.z,
          });
          primitives.push({ kind: 0, points: [
            point(shift, -halfW),
            point(shift - 150, halfW - 150),
            point(-shift, halfW),
          ] });
          bump(reasons, 'vendor.tch.sumppit_cover_opening');
          if (data.coverType === 2 && data.coverGap > 0) {
            // CoverType 2 adds grating lines across the cover, stepping from
            // the right opening edge by coverGap until the left edge.
            const span = 2 * shift;
            for (let step = 1; step * data.coverGap < span - 1e-9; step += 1) {
              const dx = step * data.coverGap;
              primitives.push({ kind: 0, points: [
                point(shift - dx, -halfW), point(shift - dx, halfW),
              ] });
            }
            bump(reasons, 'vendor.tch.sumppit_cover_grating');
          }
        }
      }
    }
    primitives.push(...sumpPitHolePrimitives(data));
    primitives.push(...sumpPitPumpPrimitives(data, reasons));
  } else if (data.viewType === 1 || data.viewType === 2) {
    primitives.push(...sumpPitWaterLevelPrimitives(data, reasons, data.viewType));
    primitives.push(...sumpPitElevationDimPrimitives(data, reasons, data.viewType));
    primitives.push(...sumpPitProjectedHolePrimitives(data, reasons, data.viewType));
    primitives.push(...sumpPitProjectedPumpPrimitives(data, reasons, data.viewType));
  }
  return primitives;
}
