// `TCH_SUMPPIT` fixed-view geometry: plan (0), main facade (1) and side
// elevation (2). The stored anchor, dimensions, cover settings, holes,
// pumps and water-level metadata drive the three exact fixed views.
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
import { text } from '../../core/geometry.ts';
import type { VendorRecord } from '../../abi/types.ts';
import {
  buildElevationSymbolPrimitives,
  elevationSymbolUnitHeight,
} from '../annotation/annotation.ts';
import {
  BLOCK_FIT_ANCHOR_BOTTOM_CENTER,
  BLOCK_FIT_ANCHOR_CENTER_XY,
  blockFitPrimitive,
} from '../../view/block-fit.ts';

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

function finitePoint(point: Point3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

interface PitBasis {
  xdir: Point3;
  perp: Point3;
}

function pitBasis(angle: number): PitBasis {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    xdir: { x: cos, y: sin, z: 0 },
    perp: { x: -sin, y: cos, z: 0 },
  };
}

function offsetPoint(point: Point3, direction: Point3, distance: number): Point3 {
  return {
    x: point.x + direction.x * distance,
    y: point.y + direction.y * distance,
    z: point.z + direction.z * distance,
  };
}

function linePrimitive(from: Point3, to: Point3): Primitive {
  return { kind: 0, points: [from, to] };
}

/** Closed rectangle laid out from its center, local X size and local Y size. */
function rectPrimitive(
  center: Point3,
  basis: PitBasis,
  sizeX: number,
  sizeY: number,
): Primitive | null {
  if (!(sizeX >= 0.001) || !(sizeY >= 0.001)) return null;
  const halfX = sizeX * 0.5;
  const halfY = sizeY * 0.5;
  const corner = (sx: number, sy: number): Point3 => ({
    x: center.x + sx * halfX * basis.xdir.x + sy * halfY * basis.perp.x,
    y: center.y + sx * halfX * basis.xdir.y + sy * halfY * basis.perp.y,
    z: center.z + sx * halfX * basis.xdir.z + sy * halfY * basis.perp.z,
  });
  const lowLeft = corner(-1, -1);
  const lowRight = corner(1, -1);
  const upRight = corner(1, 1);
  const upLeft = corner(-1, 1);
  return { kind: 0, points: [lowLeft, lowRight, upRight, upLeft, lowLeft] };
}

/** Closest point on a line segment; `extend` treats the line as infinite. */
function projectToLine(point: Point3, from: Point3, to: Point3, extend: boolean): Point3 | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const lengthSq = dx * dx + dy * dy + dz * dz;
  if (!(lengthSq > 1e-18)) return null;
  let t = ((point.x - from.x) * dx + (point.y - from.y) * dy + (point.z - from.z) * dz) / lengthSq;
  if (!extend) t = Math.max(0, Math.min(1, t));
  return { x: from.x + dx * t, y: from.y + dy * t, z: from.z + dz * t };
}

function distance3(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function holePolyline(base: Point3, basis: PitBasis, size: number, height: number): Primitive {
  const half = size * 0.5;
  const v0 = offsetPoint(base, basis.xdir, -half);
  const v1 = offsetPoint(v0, basis.perp, height);
  const v2 = offsetPoint(offsetPoint(base, basis.xdir, half), basis.perp, height);
  const v3 = offsetPoint(base, basis.xdir, half);
  return { kind: 0, points: [v0, v1, v2, v3] };
}

function sumpPitPlanHolePrimitives(data: SumpPitViewData, basis: PitBasis): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.showHole || data.holeCount <= 0) return primitives;
  const count = Math.min(data.holeCount, data.holePositions.length);
  const half = data.holeSize * 0.5;
  for (let index = 0; index < count; index += 1) {
    const hole = data.holePositions[index];
    if (!finitePoint(hole)) continue;
    if (data.holeShape === 0) {
      primitives.push({ kind: 3, cx: hole.x, cy: hole.y, cz: hole.z, radius: half });
      continue;
    }
    const c1 = offsetPoint(offsetPoint(hole, basis.perp, half), basis.xdir, -half);
    const c2 = offsetPoint(offsetPoint(hole, basis.perp, half), basis.xdir, half);
    const c3 = offsetPoint(offsetPoint(hole, basis.perp, -half), basis.xdir, half);
    const c4 = offsetPoint(offsetPoint(hole, basis.perp, -half), basis.xdir, -half);
    primitives.push({ kind: 0, points: [c1, c2, c3, c4, c1] });
  }
  return primitives;
}

function sumpPitPlanPumpPrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.pumpVisible || data.pumpCount <= 0 || data.pumpPlanHandle === 0n) return primitives;
  const sizeX = data.pumpDisplayAlone ? data.pumpPlanLength : data.pumpLength;
  const sizeY = data.pumpDisplayAlone ? data.pumpPlanWidth : data.pumpWidth;
  if (!Number.isFinite(sizeX) || !Number.isFinite(sizeY)) return primitives;
  const count = Math.min(data.pumpCount, data.pumpPositions.length);
  for (let index = 0; index < count; index += 1) {
    const position = data.pumpPositions[index];
    if (!finitePoint(position)) continue;
    const primitive = blockFitPrimitive({
      block: data.pumpPlanHandle,
      origin: position,
      targetSize: { x: sizeX, y: sizeY, z: -1 },
      rotation: data.angle,
      anchor: BLOCK_FIT_ANCHOR_CENTER_XY,
    });
    if (primitive) primitives.push(primitive);
    else bump(reasons, 'vendor.tch.sumppit_pump_block_invalid');
  }
  return primitives;
}

function sumpPitProjectedPumpPrimitives(
  data: SumpPitViewData,
  basis: PitBasis,
  reasons: Map<string, number>,
  view: 1 | 2,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.pumpVisible || data.pumpCount <= 0) return primitives;
  const handle = view === 1 ? data.pumpMainHandle : data.pumpSideHandle;
  if (handle === 0n) return primitives;
  const targetX = view === 1 ? data.pumpLength : data.pumpWidth;
  const targetY = data.pumpHeight;
  if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return primitives;
  const count = Math.min(data.pumpCount, data.pumpPositions.length);
  if (count <= 0) return primitives;
  const { position, length, width, height, coverOffset } = data;
  let from: Point3;
  let to: Point3;
  let corner: Point3;
  if (view === 1) {
    from = offsetPoint(offsetPoint(position, basis.xdir, -length * 0.5), basis.perp, -(width + coverOffset));
    to = offsetPoint(offsetPoint(position, basis.xdir, length * 0.5), basis.perp, -(width + coverOffset));
    corner = offsetPoint(offsetPoint(position, basis.xdir, -length * 0.5), basis.perp, -height);
  } else {
    from = offsetPoint(offsetPoint(position, basis.xdir, length * 0.5), basis.perp, -(width + coverOffset));
    to = offsetPoint(offsetPoint(position, basis.xdir, length * 0.5), basis.perp, -coverOffset);
    corner = offsetPoint(offsetPoint(position, basis.xdir, width * 0.5), basis.perp, -height);
  }
  const distances = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    const pump = data.pumpPositions[index];
    if (!finitePoint(pump)) continue;
    const closest = projectToLine(pump, from, to, true);
    if (!closest) continue;
    const distance = distance3(closest, from);
    if (Number.isFinite(distance)) distances.add(distance);
  }
  for (const distance of [...distances].sort((left, right) => left - right)) {
    const base = view === 1
      ? offsetPoint(corner, basis.xdir, distance)
      : offsetPoint(corner, basis.xdir, -distance);
    const primitive = blockFitPrimitive({
      block: handle,
      origin: base,
      targetSize: { x: targetX, y: targetY, z: -1 },
      rotation: data.angle,
      anchor: BLOCK_FIT_ANCHOR_BOTTOM_CENTER,
    });
    if (primitive) primitives.push(primitive);
    else bump(reasons, 'vendor.tch.sumppit_pump_block_invalid');
  }
  return primitives;
}

function sumpPitPumpSymbolLines(data: SumpPitViewData, basis: PitBasis): Primitive[] {
  const primitives: Primitive[] = [];
  const pumpActive = data.pumpVisible && data.pumpCount > 0;
  const adjustment = pumpActive
    ? data.pumpWaterLevel - (data.pitBottom + data.height)
    : 0;
  let center = offsetPoint(
    offsetPoint(data.position, basis.perp, -50),
    basis.perp,
    adjustment,
  );
  const lengths = [200, 120, 60];
  const offsets = [0, 25, 25];
  for (let index = 0; index < lengths.length; index += 1) {
    center = offsetPoint(center, basis.perp, -offsets[index]);
    const half = lengths[index] * 0.5;
    primitives.push(linePrimitive(
      offsetPoint(center, basis.xdir, -half),
      offsetPoint(center, basis.xdir, half),
    ));
  }
  return primitives;
}

function sumpPitWaterLinePrimitives(
  data: SumpPitViewData,
  basis: PitBasis,
  halfSpan: number,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.pumpVisible || data.pumpCount <= 0) return primitives;
  const topReference = data.pitBottom + data.height;
  const levels = [data.alarmWaterLevel, data.pumpWaterLevel, data.stopPumpWaterLevel];
  for (const level of levels) {
    const center = offsetPoint(data.position, basis.perp, level - topReference);
    primitives.push(linePrimitive(
      offsetPoint(center, basis.xdir, -halfSpan),
      offsetPoint(center, basis.xdir, halfSpan),
    ));
  }
  return primitives;
}

const SUMP_PIT_WATER_LEVEL_LABELS = ['集水坑底', '停泵水位', '启泵水位', '报警水位'] as const;

function sumpPitWaterLevelDimPrimitives(
  data: SumpPitViewData,
  basis: PitBasis,
  basePoint: Point3,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.waterLevelDimVisible || !finitePoint(basePoint)) return primitives;
  const scale = data.scale > 0 && Number.isFinite(data.scale) ? data.scale : 1;
  const textHeight = Number.isFinite(data.textHeight) && data.textHeight > 0
    ? data.textHeight * scale
    : 0;
  const widths = SUMP_PIT_WATER_LEVEL_LABELS.map(
    label => Array.from(label).length * 0.6 * textHeight,
  );
  const rowHeights = SUMP_PIT_WATER_LEVEL_LABELS.map(() => textHeight);
  const maxWidth = Math.max(...widths, 0);
  const verticalTop = offsetPoint(
    basePoint,
    basis.perp,
    data.height + data.holeHeight + rowHeights[0] + rowHeights[1] + rowHeights[2] + 60 + 100,
  );
  primitives.push(linePrimitive(basePoint, verticalTop));
  let rowBase = offsetPoint(basePoint, basis.perp, data.height + data.holeHeight + 100);
  const tickLength = maxWidth * 1.1;
  for (let index = 0; index < SUMP_PIT_WATER_LEVEL_LABELS.length; index += 1) {
    primitives.push(linePrimitive(rowBase, offsetPoint(rowBase, basis.xdir, tickLength)));
    const textPoint = offsetPoint(
      offsetPoint(rowBase, basis.xdir, tickLength * 0.5),
      basis.perp,
      10,
    );
    primitives.push(text(
      textPoint.x, textPoint.y, textPoint.z,
      textHeight, data.angle, SUMP_PIT_WATER_LEVEL_LABELS[index], 8,
    ));
    rowBase = offsetPoint(rowBase, basis.perp, rowHeights[index] + 20);
  }
  const diagonal = {
    x: Math.cos(data.angle + Math.PI / 4),
    y: Math.sin(data.angle + Math.PI / 4),
    z: 0,
  };
  const levels = [data.pitBottom, data.stopPumpWaterLevel, data.pumpWaterLevel, data.alarmWaterLevel];
  for (const level of levels) {
    const center = offsetPoint(basePoint, basis.perp, level - data.pitBottom);
    primitives.push(linePrimitive(
      offsetPoint(center, diagonal, -10),
      offsetPoint(center, diagonal, 10),
    ));
  }
  bump(reasons, 'vendor.tch.sumppit_water_level_dim_text_metrics_assumed');
  return primitives;
}

function sumpPitWaterLevelEleDimPrimitives(
  data: SumpPitViewData,
  basis: PitBasis,
  basePoint: Point3,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.waterLevelEleDimVisible || !finitePoint(basePoint)) return primitives;
  const baseScale = data.scale > 0 && Number.isFinite(data.scale) ? data.scale : 1;
  const textHeight = Number.isFinite(data.textHeight) && data.textHeight > 0
    ? data.textHeight
    : 0;
  const levels = [data.pitBottom, data.stopPumpWaterLevel, data.pumpWaterLevel, data.alarmWaterLevel];
  const prefix = data.elePrefix ?? '';
  const labelFor = (level: number): string => prefix + (level * 0.001).toFixed(3);
  const symbolFlags = 4;
  // Arch-elevation and up/down-text bits stay set; line-side is cleared.
  const symbolFlags2 = 4 | 8;
  const symbolRatio = 0.1;
  const symbolLineLength = 15;
  const stopLabel = labelFor(levels[1]);
  const pumpLabel = labelFor(levels[2]);
  const stopHeight = baseScale * elevationSymbolUnitHeight({
    value: stopLabel,
    textHeight,
    flags: symbolFlags,
    flags2: symbolFlags2,
    lineLength: symbolLineLength,
    ratio: symbolRatio,
  });
  const pumpHeight = baseScale * elevationSymbolUnitHeight({
    value: pumpLabel,
    textHeight,
    flags: symbolFlags,
    flags2: symbolFlags2,
    lineLength: symbolLineLength,
    ratio: symbolRatio,
  });
  const measured = stopHeight + pumpHeight + symbolRatio * textHeight * baseScale * 3;
  const gap = Math.abs(data.pumpWaterLevel - data.stopPumpWaterLevel);
  let fitScale = measured > 0 && Number.isFinite(gap) ? gap / measured : 1;
  if (!Number.isFinite(fitScale) || fitScale <= 0) fitScale = 1;
  if (fitScale > 1) fitScale = 1;
  const symbolScale = baseScale * fitScale;
  for (let index = 0; index < levels.length; index += 1) {
    const location = index === 0
      ? basePoint
      : offsetPoint(basePoint, basis.perp, levels[index] - data.pitBottom);
    const items = buildElevationSymbolPrimitives({
      x: location.x,
      y: location.y,
      scale: symbolScale,
      textHeight,
      rotation: data.angle,
      value: labelFor(levels[index]),
      flags: symbolFlags,
      flags2: symbolFlags2,
      lineLength: symbolLineLength,
      ratio: symbolRatio,
    }, reasons);
    for (const item of items) {
      if (item.kind === 4) {
        item.origin.z = location.z;
      } else if (item.kind === 0 || item.kind === 1) {
        for (const vertex of item.points) vertex.z = location.z;
      }
      primitives.push(item);
    }
  }
  bump(reasons, 'vendor.tch.sumppit_water_level_ele_dim_text_metrics_assumed');
  return primitives;
}

function sumpPitProjectedHolePrimitives(
  data: SumpPitViewData,
  basis: PitBasis,
  view: 1 | 2,
): Primitive[] {
  const primitives: Primitive[] = [];
  if (!data.showHole || data.holeCount <= 0) return primitives;
  const count = Math.min(data.holeCount, data.holePositions.length);
  if (count <= 0) return primitives;
  const { position, length, width, height, coverOffset } = data;
  const entries: Array<{ distance: number; base: Point3 }> = [];
  if (view === 1) {
    const firstFrom = offsetPoint(
      offsetPoint(position, basis.xdir, -length * 0.5),
      basis.perp,
      -(height + width) * 0.5,
    );
    const firstTo = offsetPoint(
      offsetPoint(position, basis.xdir, length * 0.5),
      basis.perp,
      -(height + width) * 0.5,
    );
    const topFrom = offsetPoint(position, basis.xdir, -length * 0.5);
    const topTo = offsetPoint(position, basis.xdir, length * 0.5);
    for (let index = 0; index < count; index += 1) {
      const hole = data.holePositions[index];
      if (!finitePoint(hole)) continue;
      const projected = projectToLine(hole, firstFrom, firstTo, false);
      if (!projected) continue;
      const base = projectToLine(hole, topFrom, topTo, false) ?? topFrom;
      entries.push({ distance: distance3(projected, hole), base });
    }
  } else {
    const lineFrom = offsetPoint(
      offsetPoint(position, basis.xdir, length * 0.5),
      basis.perp,
      -(width + coverOffset),
    );
    const lineTo = offsetPoint(
      offsetPoint(position, basis.xdir, length * 0.5),
      basis.perp,
      -coverOffset,
    );
    for (let index = 0; index < count; index += 1) {
      const hole = data.holePositions[index];
      if (!finitePoint(hole)) continue;
      const projected = projectToLine(hole, lineFrom, lineTo, false);
      if (!projected) continue;
      const along = distance3(projected, lineFrom);
      const base = offsetPoint(position, basis.xdir, along - width * 0.5);
      entries.push({ distance: distance3(projected, hole), base });
    }
  }
  entries.sort((left, right) => left.distance - right.distance);
  for (const entry of entries) {
    primitives.push(holePolyline(entry.base, basis, data.holeSize, data.holeHeight));
  }
  return primitives;
}

export function sumpPitPrimitives(
  data: SumpPitViewData,
  reasons: Map<string, number>,
): Primitive[] {
  if (data.viewType !== 0 && data.viewType !== 1 && data.viewType !== 2) return [];
  const requiresFinite = [
    data.length, data.width, data.height, data.angle,
    data.coverOffset, data.coverFactor, data.coverGap,
    data.holeSize, data.holeHeight,
    data.stopPumpWaterLevel, data.pumpWaterLevel, data.alarmWaterLevel, data.pitBottom,
    data.pumpLength, data.pumpWidth, data.pumpHeight,
    data.pumpPlanLength, data.pumpPlanWidth,
    data.textHeight, data.waterLevelDimDist, data.waterLevelEleDimDist,
    data.position.x, data.position.y, data.position.z,
  ];
  if (!requiresFinite.every(Number.isFinite)) {
    bump(reasons, 'vendor.tch.sumppit_geometry_invalid');
    return [];
  }
  const basis = pitBasis(data.angle);
  const primitives: Primitive[] = [];
  const { position, length, width, height, coverOffset, coverFactor } = data;
  if (data.viewType === 0) {
    const pitCenter = offsetPoint(position, basis.perp, -(width * 0.5 + coverOffset));
    const pit = rectPrimitive(pitCenter, basis, length, width);
    if (pit) primitives.push(pit);
    const coverLength = Math.abs(coverFactor) * (length + 2 * coverOffset);
    const coverWidth = width + 2 * coverOffset;
    let coverCenter = pitCenter;
    if (Math.abs(coverFactor) + 0.001 < 1.0) {
      const delta = ((length + 2 * coverOffset) - coverLength) * 0.5;
      coverCenter = coverFactor <= 0.001
        ? offsetPoint(pitCenter, basis.xdir, -delta)
        : offsetPoint(pitCenter, basis.xdir, delta);
    }
    const cover = rectPrimitive(coverCenter, basis, coverLength, coverWidth);
    if (cover) primitives.push(cover);
    if (data.coverType === 1 || data.coverType === 2) {
      const t = coverLength * 0.5 - coverOffset;
      const a = offsetPoint(offsetPoint(coverCenter, basis.xdir, -t), basis.perp, width * 0.5);
      const b = offsetPoint(offsetPoint(coverCenter, basis.xdir, -t), basis.perp, -width * 0.5);
      const c = offsetPoint(offsetPoint(coverCenter, basis.xdir, t), basis.perp, -width * 0.5);
      const d = offsetPoint(offsetPoint(b, basis.xdir, 150), basis.perp, 150);
      primitives.push({ kind: 0, points: [a, d, c] });
      if (data.coverType === 2 && data.coverGap > 0) {
        const distance = distance3(b, c);
        for (let step = 1; step * data.coverGap + 0.001 < distance; step += 1) {
          const shift = step * data.coverGap;
          primitives.push(linePrimitive(
            offsetPoint(a, basis.xdir, shift),
            offsetPoint(b, basis.xdir, shift),
          ));
        }
      }
    }
    primitives.push(...sumpPitPlanHolePrimitives(data, basis));
    primitives.push(...sumpPitPlanPumpPrimitives(data, reasons));
    return primitives;
  }
  const halfSpan = data.viewType === 1 ? length * 0.5 : width * 0.5;
  const c1 = offsetPoint(position, basis.xdir, -halfSpan);
  const c2 = offsetPoint(position, basis.xdir, halfSpan);
  const c3 = offsetPoint(c2, basis.perp, -height);
  const c4 = offsetPoint(c1, basis.perp, -height);
  if (data.viewType === 1) {
    primitives.push(linePrimitive(c1, c2));
    primitives.push(linePrimitive(c1, c4));
    primitives.push(linePrimitive(c3, c4));
    primitives.push(linePrimitive(c2, c3));
    const coverLength = Math.abs(coverFactor) * (length + 2 * coverOffset);
    let coverCenter = position;
    if (Math.abs(coverFactor) + 0.001 < 1.0) {
      const delta = ((length + 2 * coverOffset) - coverLength) * 0.5;
      coverCenter = coverFactor <= 0.001
        ? offsetPoint(position, basis.xdir, -delta)
        : offsetPoint(position, basis.xdir, delta);
    }
    primitives.push(linePrimitive(
      offsetPoint(coverCenter, basis.xdir, -coverLength * 0.5),
      offsetPoint(coverCenter, basis.xdir, coverLength * 0.5),
    ));
  } else {
    primitives.push(linePrimitive(
      offsetPoint(c1, basis.xdir, -coverOffset),
      offsetPoint(c2, basis.xdir, coverOffset),
    ));
    primitives.push(linePrimitive(c1, c4));
    primitives.push(linePrimitive(c3, c4));
    primitives.push(linePrimitive(c2, c3));
  }
  primitives.push(...sumpPitPumpSymbolLines(data, basis));
  if (data.pumpVisible && data.pumpCount > 0) {
    primitives.push(...sumpPitWaterLinePrimitives(data, basis, halfSpan));
    primitives.push(...sumpPitProjectedPumpPrimitives(data, basis, reasons, data.viewType));
    const bottomC3 = offsetPoint(c2, basis.perp, -height);
    const bottomC4 = offsetPoint(c1, basis.perp, -height);
    if (data.waterLevelDimVisible) {
      const anchor = offsetPoint(bottomC3, basis.xdir, data.waterLevelDimDist);
      primitives.push(...sumpPitWaterLevelDimPrimitives(data, basis, anchor, reasons));
    }
    if (data.waterLevelEleDimVisible) {
      const anchor = offsetPoint(bottomC4, basis.xdir, data.waterLevelEleDimDist);
      primitives.push(...sumpPitWaterLevelEleDimPrimitives(data, basis, anchor, reasons));
    }
  }
  primitives.push(...sumpPitProjectedHolePrimitives(data, basis, data.viewType));
  return primitives;
}
