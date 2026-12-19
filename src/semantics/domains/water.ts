// Semantics extract/rebuild converters for water classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { parseFlange } from '../../entities/water/flange.ts';
import type { FlangeData } from '../../entities/water/flange.ts';
import { parsePipe } from '../../entities/water/pipe.ts';
import type { BlockPlacement, PipeData } from '../../entities/water/pipe.ts';
import { parsePipeLabel } from '../../entities/water/pipelabel.ts';
import type { PipeLabelData } from '../../entities/water/pipelabel.ts';
import { parsePipeMultDim } from '../../entities/water/pipemultdim.ts';
import type { PipeMultDimData, PipeMultDimPipe } from '../../entities/water/pipemultdim.ts';
import { parsePipeText } from '../../entities/water/pipetext.ts';
import type { PipeTextData } from '../../entities/water/pipetext.ts';
import { parsePool } from '../../entities/water/pool.ts';
import type { PoolData } from '../../entities/water/pool.ts';
import { parsePump } from '../../entities/water/pump.ts';
import type { PumpData } from '../../entities/water/pump.ts';
import { parseTrench } from '../../entities/water/trench.ts';
import type { TrenchData } from '../../entities/water/trench.ts';
import { parseTrenchFitting } from '../../entities/water/trenchfitting.ts';
import type { TrenchFittingData } from '../../entities/water/trenchfitting.ts';
import { parseVPipeDim } from '../../entities/water/vpipedim.ts';
import type { VPipeDimData } from '../../entities/water/vpipedim.ts';
import { parseWaterTank, waterTankDimensions, EMPTY_WATER_TANK_DIMENSIONS } from '../../entities/water/watertank.ts';
import type { WaterTankData, WaterTankDimensions } from '../../entities/water/watertank.ts';
import { parseWell } from '../../entities/water/well.ts';
import type { WellData } from '../../entities/water/well.ts';
import { parseWellDim } from '../../entities/water/welldim.ts';
import type { WellDimData } from '../../entities/water/welldim.ts';
import { asParams, equipmentBaseFromParams, equipmentBaseJson, handleHex, integerFrom, numberFrom, numbersFrom, pointFrom, pointJson, refHandle, scaleUnits, tdSpaceFromParams, tdSpaceJson, unitScale } from '../helpers.ts';
import { parseWaterAllot } from '../../entities/water/waterallot.ts';
import type { WaterAllotData } from '../../entities/water/waterallot.ts';
import { parseDoubleLinePipeReducer } from '../../entities/water/double-line-reducer.ts';
import type { DoubleLinePipeReducerData } from '../../entities/water/double-line-reducer.ts';
import type { TdbEquipmentBase14, EquipmentBaseInterface } from '../../entities/water/tdb-equipment-base14.ts';
import { parsePipeNode } from '../../entities/water/pipe-node.ts';
import type { PipeNodeData, PipeNodeInterface } from '../../entities/water/pipe-node.ts';
import { parsePipeAttachment } from '../../entities/water/pipe-attachment.ts';
import type { PipeAttachmentData } from '../../entities/water/pipe-attachment.ts';
import { parseVerticalSectionFeed } from '../../entities/water/verticalsection-feed.ts';
import type { VerticalSectionFeedData } from '../../entities/water/verticalsection-feed.ts';
import { parsePipePrototype } from '../../entities/water/pipe-prototype.ts';
import type { PipePrototypeData } from '../../entities/water/pipe-prototype.ts';
import { parsePipeCanal } from '../../entities/water/pipe-canal.ts';
import type { PipeCanalData } from '../../entities/water/pipe-canal.ts';
import { parseUnderlyingSurface } from '../../entities/water/underlying-surface.ts';
import type { UnderlyingSurfaceData } from '../../entities/water/underlying-surface.ts';
import { parseEstrm } from '../../entities/water/estrm.ts';
import type { EstrmData } from '../../entities/water/estrm.ts';
import { parsePipeBase } from '../../entities/water/pipe-base.ts';
import type { PipeBaseData } from '../../entities/water/pipe-base.ts';
import { parseFireExtinguisher } from '../../entities/water/fire-extinguisher.ts';
import type { FireExtinguisherData } from '../../entities/water/fire-extinguisher.ts';
import { PENDING_GEOMETRY_DIAGNOSTIC } from '../types.ts';
import type { ExtractedParams, SemanticsRow } from '../types.ts';
import { bump } from '../../core/diagnostics.ts';
import { parseSumpPitView, sumpPitPrimitives } from '../../entities/water/sumppit.ts';


export function poolSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePool(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), width: data.width, height: data.height },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function poolFromRow(row: SemanticsRow): PoolData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  if (!point || width === null || height === null) return null;
  return { point, width, height, version: 1, scale: unitScale(row.units) };
}


export function trenchSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseTrench(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end), width: data.width,
      depth: data.depth ?? 0, canalType: data.canalType ?? 0,
      lineWidth: data.lineWidth ?? 0, bracketMode: data.bracketMode ?? 0,
      bracketLength: data.bracketLength ?? 0, bracketSpacing: data.bracketSpacing ?? 0,
      bracketLineWidth: data.bracketLineWidth ?? 0,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function trenchFromRow(row: SemanticsRow): TrenchData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  if (!start || !end || width === null) return null;
  return {
    start, end, width, version: 1, scale: unitScale(row.units),
    depth: numberFrom(params.depth) ?? undefined,
    canalType: integerFrom(params.canalType) ?? undefined,
    lineWidth: numberFrom(params.lineWidth) ?? undefined,
    bracketMode: integerFrom(params.bracketMode) ?? undefined,
    bracketLength: numberFrom(params.bracketLength) ?? undefined,
    bracketSpacing: numberFrom(params.bracketSpacing) ?? undefined,
    bracketLineWidth: numberFrom(params.bracketLineWidth) ?? undefined,
  };
}


export function trenchFittingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseTrenchFitting(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), version: data.version },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function trenchFittingFromRow(row: SemanticsRow): TrenchFittingData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    point, version: numberFrom(params.version) ?? 1,
    scale: unitScale(row.units),
  };
}


export function wellDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWellDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      dimType: data.dimType, value: data.value,
      p1: pointJson({ x: data.p1.x, y: data.p1.y, z: 0 }),
      p2: pointJson({ x: data.p2.x, y: data.p2.y, z: 0 }),
    },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function wellDimFromRow(row: SemanticsRow): WellDimData | null {
  const params = asParams(row.params);
  const p1 = pointFrom(params.p1);
  const p2 = pointFrom(params.p2);
  const value = numberFrom(params.value);
  const dimType = numberFrom(params.dimType);
  if (!p1 || !p2 || value === null || dimType === null) return null;
  return {
    dimType, value,
    p1: { x: p1.x, y: p1.y }, p2: { x: p2.x, y: p2.y },
    version: 1, scale: unitScale(row.units),
  };
}


export function wellSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWell(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), radius: data.radius, label: data.label },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function wellFromRow(row: SemanticsRow): WellData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const radius = numberFrom(params.radius);
  if (!point || radius === null) return null;
  return {
    point, radius,
    label: typeof params.label === 'string' ? params.label : '',
    version: 1, scale: unitScale(row.units),
  };
}


export function pipeMultDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeMultDim(record, reasons);
  if (!data) return null;
  const pipe = data.pipe;
  const refs = data.pipeHandle !== undefined && data.pipeHandle !== 0n
    ? [{ role: 'pipe', handle: handleHex(data.pipeHandle), kind: 'entity' as const }]
    : [];
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      p1: pointJson({ x: data.p1.x, y: data.p1.y, z: 0 }),
      p2: pointJson({ x: data.p2.x, y: data.p2.y, z: 0 }),
      label: data.label,
      textHeight: data.textHeight ?? 2.5,
      lineLength: data.lineLength ?? 0,
      pipe: pipe ? {
        labelPrefix: pipe.labelPrefix,
        labelSuffix: pipe.labelSuffix,
        diameter: pipe.diameter,
        slope: pipe.slope,
        length: pipe.length,
        startX: pipe.start?.x ?? null,
        startY: pipe.start?.y ?? null,
        endX: pipe.end?.x ?? null,
        endY: pipe.end?.y ?? null,
      } : null,
    },
    refs, base: 4, classVersion: data.version,
  };
}


export function pipeMultDimFromRow(row: SemanticsRow): PipeMultDimData | null {
  const params = asParams(row.params);
  const p1 = pointFrom(params.p1);
  const p2 = pointFrom(params.p2);
  if (!p1 || !p2) return null;
  const textHeight = numberFrom(params.textHeight);
  const lineLength = numberFrom(params.lineLength);
  let pipe: PipeMultDimPipe | undefined;
  if (params.pipe && typeof params.pipe === 'object') {
    const raw = params.pipe as Record<string, unknown>;
    const diameter = numberFrom(raw.diameter);
    const slope = numberFrom(raw.slope);
    const length = numberFrom(raw.length);
    if (diameter !== null && slope !== null && length !== null) {
      pipe = {
        labelPrefix: typeof raw.labelPrefix === 'string' ? raw.labelPrefix : '',
        labelSuffix: typeof raw.labelSuffix === 'string' ? raw.labelSuffix : '',
        diameter, slope, length,
      };
      const startX = numberFrom(raw.startX);
      const startY = numberFrom(raw.startY);
      const endX = numberFrom(raw.endX);
      const endY = numberFrom(raw.endY);
      if (startX !== null && startY !== null && endX !== null && endY !== null) {
        pipe.start = { x: startX, y: startY };
        pipe.end = { x: endX, y: endY };
      }
    }
  }
  const pipeHandle = refHandle(row.refs, 'pipe');
  return {
    p1: { x: p1.x, y: p1.y }, p2: { x: p2.x, y: p2.y },
    label: typeof params.label === 'string' ? params.label : '',
    version: 1, scale: unitScale(row.units),
    textHeight: textHeight ?? 2.5, lineLength: lineLength ?? 0,
    pipeHandle, pipe,
  };
}


export function pipeLabelSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeLabel(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), direction: pointJson(data.direction), label: data.label },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function pipeLabelFromRow(row: SemanticsRow): PipeLabelData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const direction = pointFrom(params.direction);
  if (!point || !direction) return null;
  return {
    point, direction,
    label: typeof params.label === 'string' ? params.label : '',
    version: 1, scale: unitScale(row.units),
  };
}


export function pipeTextSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeText(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), direction: pointJson(data.direction), label: data.label },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function pipeTextFromRow(row: SemanticsRow): PipeTextData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const direction = pointFrom(params.direction);
  if (!point || !direction) return null;
  return {
    point, direction,
    label: typeof params.label === 'string' ? params.label : '',
    version: 1, scale: unitScale(row.units),
  };
}


export function waterTankSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWaterTank(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      points: data.points.map(pointJson), version: data.version,
      shapeType: data.shapeType, showType: data.showType,
      sleeperNum: data.sleeperNum, sleeperOrientation: data.sleeperOrientation,
      holeRect: data.holeRect,
      ...(data.sleeperLen !== undefined ? { sleeperLen: data.sleeperLen } : {}),
      bools: data.bools, dimensions: data.dimensions,
    },
    refs: [
      { role: 'text-layer', handle: handleHex(data.textLayerHandle ?? 0n), kind: 'block' },
      { role: 'cover-3d', handle: handleHex(data.block3dHandle ?? 0n), kind: 'block' },
    ],
    base: data.version === 3 ? 14 : 6, classVersion: data.version,
  };
}


function waterTankDimensionsFromRow(value: unknown): WaterTankDimensions | null {
  if (value === undefined) return { ...EMPTY_WATER_TANK_DIMENSIONS };
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const keys: Array<keyof WaterTankDimensions> = [
    'highLine', 'lowLine', 'holeWidth', 'sleeperWidth', 'height', 'length',
    'width', 'rotation', 'overfallEle', 'rushEle', 'waterInEle', 'spare',
  ];
  const values: number[] = [];
  for (const key of keys) {
    const item = numberFrom(source[key]);
    if (item === null) return null;
    values.push(item);
  }
  return waterTankDimensions(values);
}

export function waterTankFromRow(row: SemanticsRow): WaterTankData | null {
  const params = asParams(row.params);
  const raw = params.points;
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const points = raw.map(pointFrom);
  if (points.some(point => point === null)) return null;
  // Rows persisted before the view-selector fields existed are the old plan
  // layout: default both selectors to 0 instead of dropping the entity.
  const shapeType = numberFrom(params.shapeType) ?? 0;
  const showType = numberFrom(params.showType) ?? 0;
  if (!Number.isInteger(shapeType) || !Number.isInteger(showType)
      || shapeType < 0 || shapeType > 255 || showType < 0 || showType > 255) {
    return null;
  }
  const sleeperNum = numberFrom(params.sleeperNum) ?? 0;
  const sleeperOrientation = numberFrom(params.sleeperOrientation) ?? 0;
  const holeRect = params.holeRect === true;
  if (!Number.isInteger(sleeperNum) || !Number.isInteger(sleeperOrientation)) return null;
  let sleeperLen: number | undefined;
  if (params.sleeperLen !== undefined) {
    const value = numberFrom(params.sleeperLen);
    if (value === null) return null;
    sleeperLen = value;
  }
  const dimensions = waterTankDimensionsFromRow(params.dimensions);
  if (dimensions === null) return null;
  let bools: [boolean, boolean] = [false, false];
  if (params.bools !== undefined) {
    if (!Array.isArray(params.bools) || params.bools.length !== 2) return null;
    bools = [Boolean(params.bools[0]), Boolean(params.bools[1])];
  }
  return {
    points: points as NonNullable<typeof points[number]>[],
    version: numberFrom(params.version) ?? 1,
    scale: unitScale(row.units),
    shapeType, showType, sleeperNum, sleeperOrientation, holeRect, bools, dimensions,
    ...(sleeperLen !== undefined ? { sleeperLen } : {}),
    textLayerHandle: refHandle(row.refs, 'text-layer'),
    block3dHandle: refHandle(row.refs, 'cover-3d'),
  };
}



/** Sump pit: plan outline plus the persisted fixed-view selector/parameters. */
export function sumpPitSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSumpPitView(record, reasons);
  if (!data) return null;
  const viewReady = (data.viewType >= 0 && data.viewType <= 2) &&
    data.length > 0 && data.width > 0 && data.height > 0;
  if (!viewReady) bump(reasons, PENDING_GEOMETRY_DIAGNOSTIC);
  return {
    status: viewReady ? 'ok' : 'partial', units: scaleUnits(data.scale),
    params: {
      position: pointJson(data.position), viewType: data.viewType,
      length: data.length, width: data.width, height: data.height,
      angle: data.angle, coverType: data.coverType, coverOffset: data.coverOffset,
      coverFactor: data.coverFactor, coverGap: data.coverGap,
      holeSize: data.holeSize, holeHeight: data.holeHeight,
      holeCount: data.holeCount, showHole: data.showHole,
      holeShape: data.holeShape,
      holePositions: data.holePositions.map(pointJson),
      pumpVisible: data.pumpVisible,
      stopPumpWaterLevel: data.stopPumpWaterLevel,
      pumpWaterLevel: data.pumpWaterLevel,
      alarmWaterLevel: data.alarmWaterLevel,
      pitBottom: data.pitBottom,
      pumpLength: data.pumpLength,
      pumpWidth: data.pumpWidth, pumpHeight: data.pumpHeight,
      pumpCount: data.pumpCount,
      pumpPositions: data.pumpPositions.map(pointJson),
      pumpDisplayAlone: data.pumpDisplayAlone,
      pumpPlanLength: data.pumpPlanLength,
      pumpPlanWidth: data.pumpPlanWidth,
      pumpType: data.pumpType, pumpPower: data.pumpPower, pumpVoltage: data.pumpVoltage,
      textHeight: data.textHeight, elePrefix: data.elePrefix,
      waterLevelDimVisible: data.waterLevelDimVisible,
      waterLevelEleDimVisible: data.waterLevelEleDimVisible,
      waterLevelDimDist: data.waterLevelDimDist,
      waterLevelEleDimDist: data.waterLevelEleDimDist,
      textColor: data.textColor,
    },
    refs: [
      { role: 'pump-plan', handle: handleHex(data.pumpPlanHandle), kind: 'block' },
      { role: 'pump-main', handle: handleHex(data.pumpMainHandle), kind: 'block' },
      { role: 'pump-side', handle: handleHex(data.pumpSideHandle), kind: 'block' },
      { role: 'pump-3d', handle: handleHex(data.pump3dHandle), kind: 'block' },
    ],
    base: data.base, classVersion: data.classVersion,
  };
}

export function sumpPitFromRow(row: SemanticsRow): import('../../entities/water/sumppit.ts').SumpPitViewData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const viewType = integerFrom(params.viewType);
  if (!position || viewType === null || viewType < 0 || viewType > 255) return null;
  const length = numberFrom(params.length) ?? 0;
  const width = numberFrom(params.width) ?? 0;
  const height = numberFrom(params.height) ?? 0;
  const angle = numberFrom(params.angle) ?? 0;
  const coverType = integerFrom(params.coverType) ?? 0;
  const coverOffset = numberFrom(params.coverOffset) ?? 0;
  const coverFactor = numberFrom(params.coverFactor) ?? 1;
  const coverGap = numberFrom(params.coverGap) ?? 0;
  const holeSize = numberFrom(params.holeSize) ?? 0;
  const holeHeight = numberFrom(params.holeHeight) ?? 0;
  const holeCount = integerFrom(params.holeCount) ?? 0;
  const showHole = params.showHole === true;
  const holeShape = integerFrom(params.holeShape) ?? 0;
  const holePositions: Point3[] = [];
  if (Array.isArray(params.holePositions)) {
    for (const item of params.holePositions) {
      const point = pointFrom(item);
      if (!point) return null;
      holePositions.push(point);
    }
  }
  const pumpVisible = params.pumpVisible === true;
  const stopPumpWaterLevel = numberFrom(params.stopPumpWaterLevel) ?? 0;
  const pumpWaterLevel = numberFrom(params.pumpWaterLevel) ?? 0;
  const alarmWaterLevel = numberFrom(params.alarmWaterLevel) ?? 0;
  const pitBottom = numberFrom(params.pitBottom) ?? 0;
  const pumpLength = numberFrom(params.pumpLength) ?? 0;
  const pumpWidth = numberFrom(params.pumpWidth) ?? 0;
  const pumpHeight = numberFrom(params.pumpHeight) ?? 0;
  const pumpCount = integerFrom(params.pumpCount) ?? 0;
  const pumpPositions: Point3[] = [];
  if (Array.isArray(params.pumpPositions)) {
    for (const item of params.pumpPositions) {
      const point = pointFrom(item);
      if (!point) return null;
      pumpPositions.push(point);
    }
  }
  const pumpDisplayAlone = params.pumpDisplayAlone === true;
  const pumpPlanLength = numberFrom(params.pumpPlanLength) ?? 0;
  const pumpPlanWidth = numberFrom(params.pumpPlanWidth) ?? 0;
  const pumpType = typeof params.pumpType === 'string' ? params.pumpType : '';
  const pumpPower = typeof params.pumpPower === 'string' ? params.pumpPower : '';
  const pumpVoltage = typeof params.pumpVoltage === 'string' ? params.pumpVoltage : '';
  const textHeight = numberFrom(params.textHeight) ?? 0;
  const elePrefix = typeof params.elePrefix === 'string' ? params.elePrefix : '';
  const waterLevelDimVisible = integerFrom(params.waterLevelDimVisible) ?? 0;
  const waterLevelEleDimVisible = integerFrom(params.waterLevelEleDimVisible) ?? 0;
  const waterLevelDimDist = numberFrom(params.waterLevelDimDist) ?? 0;
  const waterLevelEleDimDist = numberFrom(params.waterLevelEleDimDist) ?? 0;
  const textColor = integerFrom(params.textColor) ?? 0;
  if (![length, width, height, angle, coverOffset, coverFactor, coverGap, holeSize, holeHeight,
    stopPumpWaterLevel, pumpWaterLevel, pumpLength, pumpWidth, pumpHeight,
    pumpPlanLength, pumpPlanWidth].every(Number.isFinite)) return null;
  return {
    position, viewType, length, width, height, angle, coverType, coverOffset,
    coverFactor, coverGap,
    holeSize, holeHeight, holeCount, showHole, holeShape, holePositions,
    pumpVisible, stopPumpWaterLevel, pumpWaterLevel, alarmWaterLevel, pitBottom,
    pumpLength, pumpWidth, pumpHeight, pumpCount, pumpPositions,
    pumpDisplayAlone, pumpPlanLength, pumpPlanWidth,
    pumpPlanHandle: refHandle(row.refs, 'pump-plan'),
    pumpMainHandle: refHandle(row.refs, 'pump-main'),
    pumpSideHandle: refHandle(row.refs, 'pump-side'),
    pump3dHandle: refHandle(row.refs, 'pump-3d'),
    pumpType, pumpPower, pumpVoltage, textHeight, elePrefix,
    waterLevelDimVisible, waterLevelEleDimVisible,
    waterLevelDimDist, waterLevelEleDimDist, textColor,
    version: 1, scale: unitScale(row.units), base: 14, classVersion: 1,
  };
}

export function pumpSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePump(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end), width: data.width,
      location: pointJson(data.location ?? data.start),
      insert: pointJson(data.insert ?? data.end),
      direction: pointJson(data.direction ?? { x: 1, y: 0, z: 0 }),
      scaleX: data.scaleX ?? 1, scaleY: data.scaleY ?? 1, scaleZ: data.scaleZ ?? 1,
      rotation: data.rotation ?? 0, version: data.version,
    },
    refs: [
      { role: 'block-2d', handle: handleHex(data.block2d ?? 0n), kind: 'block' },
      { role: 'block-3d', handle: handleHex(data.block3d ?? 0n), kind: 'block' },
    ],
    base: 4, classVersion: data.version,
  };
}


export function pumpFromRow(row: SemanticsRow): PumpData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  if (!start || !end || width === null) return null;
  const location = pointFrom(params.location) ?? start;
  const insert = pointFrom(params.insert) ?? end;
  const direction = pointFrom(params.direction) ?? { x: 1, y: 0, z: 0 };
  const scaleX = numberFrom(params.scaleX) ?? 1;
  const scaleY = numberFrom(params.scaleY) ?? 1;
  const scaleZ = numberFrom(params.scaleZ) ?? 1;
  const rotation = numberFrom(params.rotation) ?? 0;
  const version = numberFrom(params.version) ?? 1;
  const block2d = refHandle(row.refs, 'block-2d');
  const block3d = refHandle(row.refs, 'block-3d');
  return {
    start, end, width, version, scale: unitScale(row.units),
    location, insert, direction, scaleX, scaleY, scaleZ, rotation,
    ...(block2d !== 0n ? { block2d } : {}),
    ...(block3d !== 0n ? { block3d } : {}),
  };
}


export function flangeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseFlange(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), version: data.version },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function flangeFromRow(row: SemanticsRow): FlangeData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const version = numberFrom(params.version);
  if (!point || version === null) return null;
  return { point, version, scale: unitScale(row.units) };
}


export function vPipeDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseVPipeDim(record, reasons);
  if (!data) return null;
  const refs = data.pipeHandle !== undefined && data.pipeHandle !== 0n
    ? [{ role: 'pipe', handle: handleHex(data.pipeHandle), kind: 'entity' as const }]
    : [];
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      dimType: data.dimType, subType: data.subType,
      start: pointJson(data.start), turn: pointJson(data.turn),
      direction: pointJson(data.direction), first: data.first, second: data.second,
      label: data.label,
      ...(data.pipeSerial !== undefined ? { pipeSerial: data.pipeSerial } : {}),
    },
    refs, base: 6, classVersion: data.version,
  };
}


export function vPipeDimFromRow(row: SemanticsRow): VPipeDimData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const turn = pointFrom(params.turn);
  const direction = pointFrom(params.direction);
  const first = numberFrom(params.first);
  const second = numberFrom(params.second);
  const dimType = numberFrom(params.dimType);
  const subType = numberFrom(params.subType);
  const label = typeof params.label === 'string' ? params.label : '';
  const pipeSerial = typeof params.pipeSerial === 'string' && params.pipeSerial.length > 0
    ? params.pipeSerial : undefined;
  const pipeHandle = refHandle(row.refs, 'pipe');
  if (!start || !turn || !direction || first === null || second === null ||
      dimType === null || subType === null) return null;
  return {
    version: 1, dimType, subType, start, turn, direction,
    first, second, label, scale: unitScale(row.units),
    ...(pipeSerial !== undefined ? { pipeSerial } : {}),
    ...(pipeHandle !== 0n ? { pipeHandle } : {}),
  };
}


export function pipeFittingSemantics(): ExtractedParams {
  return { status: 'ok', units: scaleUnits(100), params: {}, refs: [], base: 6, classVersion: 1 };
}


export function blockPlacementSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
  parse: (record: VendorRecord, reasons: Map<string, number>) => BlockPlacement | null,
): ExtractedParams | null {
  const data = parse(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      origin: pointJson(data.origin),
      scale: [data.scaleX, data.scaleY, 1],
      rotation: data.rotation,
    },
    refs: [{ role: 'block', handle: handleHex(data.block), kind: 'block' }],
  };
}


export function pipeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipe(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      sweep: data.sweep,
      riserRadius: data.riserRadius,
      diameter: data.diameter,
      label: data.label,
      labelX: data.labelX,
      labelY: data.labelY,
      labelHeight: data.labelHeight,
      labelPrefix: data.labelPrefix,
      labelSuffix: data.labelSuffix,
      visibleMiddle: data.visibleMiddle,
      visibleLength: data.visibleLength,
      width: data.width,
      bendRatio: data.bendRatio,
      doubleLine: data.doubleLine,
    },
    refs: [],
  };
}


export function pipeFromRow(row: SemanticsRow): PipeData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const scale = numberFrom(params.scale) ?? unitScale(row.units);
  const sweep = numberFrom(params.sweep) ?? 0;
  if (!start || !end || !(scale > 0)) return null;
  return {
    start,
    end,
    sweep,
    riserRadius: numberFrom(params.riserRadius) ?? 0,
    diameter: numberFrom(params.diameter) ?? 0,
    scale,
    label: params.label === true,
    labelX: numberFrom(params.labelX) ?? 0,
    labelY: numberFrom(params.labelY) ?? 0,
    labelHeight: numberFrom(params.labelHeight) ?? 3,
    labelPrefix: typeof params.labelPrefix === 'string' ? params.labelPrefix : '',
    labelSuffix: typeof params.labelSuffix === 'string' ? params.labelSuffix : '',
    visibleMiddle: numberFrom(params.visibleMiddle) ?? 0,
    visibleLength: numberFrom(params.visibleLength) ?? 0,
    width: numberFrom(params.width) ?? 0,
    bendRatio: numberFrom(params.bendRatio) ?? 1,
    doubleLine: params.doubleLine === true,
  };
}

export function waterAllotSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWaterAllot(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.base.scale),
    params: {
      ...equipmentBaseJson(data.base),
      byte1: data.byte1,
      values: data.values.slice(),
      byte2: data.byte2,
      classVersion: data.classVersion,
      selector: data.selector,
      saveVersion: data.saveVersion,
    },
    refs: [], base: data.base14, classVersion: data.classVersion,
  };
}

export function waterAllotFromRow(row: SemanticsRow): WaterAllotData | null {
  const params = asParams(row.params);
  const base = equipmentBaseFromParams(params, unitScale(row.units));
  if (!base) return null;
  const values = numbersFrom(params.values, 4);
  if (!values) return null;
  return {
    base,
    byte1: integerFrom(params.byte1) ?? 0,
    values,
    byte2: integerFrom(params.byte2) ?? 0,
    classVersion: integerFrom(params.classVersion) ?? integerFrom(row.source.class_version) ?? 2,
    selector: integerFrom(params.selector) ?? 2,
    saveVersion: integerFrom(params.saveVersion) ?? 21,
    base14: row.source.tch_base ?? 14,
  };
}

function equipmentBase14Json(base: TdbEquipmentBase14): Record<string, unknown> {
  return {
    nodeVersion: base.nodeVersion,
    nodeField: base.nodeField,
    interfaces: base.interfaces.map(item => ({
      version: item.version, fields: item.fields.slice(), name: item.name,
      point: pointJson(item.point), vector: pointJson(item.vector),
    })),
    nodeName: base.nodeName,
    version: base.version, dataVersion: base.dataVersion,
    handleA: handleHex(base.handleA), handleB: handleHex(base.handleB),
    handleC: handleHex(base.handleC),
    name: base.name,
    at: pointJson(base.at), point2: pointJson(base.point2),
    direction: pointJson(base.direction),
    scale: base.scale, flag: base.flag, mirror: base.mirror,
    double1: base.double1, double2: base.double2,
    extra: base.extra.slice(), flag2: base.flag2,
    byte254: base.byte254, byte255: base.byte255, byte256: base.byte256,
  };
}

function handle17(value: unknown): bigint {
  if (typeof value !== 'string' || !/^[0-9a-fA-F]{1,16}$/.test(value)) return 0n;
  return BigInt(`0x${value}`);
}

function equipmentBase14FromParams(
  params: Record<string, unknown>,
  scale: number,
): TdbEquipmentBase14 | null {
  const at = pointFrom(params.at);
  const point2 = pointFrom(params.point2);
  const direction = pointFrom(params.direction);
  if (!at || !point2 || !direction) return null;
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  const i = (value: unknown): number => integerFrom(value) ?? 0;
  const interfaces: EquipmentBaseInterface[] = [];
  if (Array.isArray(params.interfaces)) {
    for (const raw of params.interfaces) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const item = raw as Record<string, unknown>;
      const point = pointFrom(item.point);
      const vector = pointFrom(item.vector);
      if (!point || !vector) continue;
      interfaces.push({
        version: i(item.version),
        fields: Array.isArray(item.fields)
          ? item.fields.map(entry => integerFrom(entry) ?? 0)
          : [],
        name: typeof item.name === 'string' ? item.name : '',
        point, vector,
      });
    }
  }
  return {
    nodeVersion: i(params.nodeVersion),
    nodeField: i(params.nodeField),
    interfaces,
    nodeName: typeof params.nodeName === 'string' ? params.nodeName : '',
    version: i(params.version),
    dataVersion: i(params.dataVersion),
    handleA: handle17(params.handleA),
    handleB: handle17(params.handleB),
    handleC: handle17(params.handleC),
    name: typeof params.name === 'string' ? params.name : '',
    at, point2, direction,
    scale: n(params.scale), flag: params.flag === true, mirror: i(params.mirror),
    double1: n(params.double1), double2: n(params.double2),
    extra: Array.isArray(params.extra)
      ? params.extra.map(entry => numberFrom(entry) ?? 0)
      : [0, 0, 0, 0],
    flag2: params.flag2 === true,
    byte254: i(params.byte254), byte255: i(params.byte255), byte256: i(params.byte256),
    scaleFactor: scale,
  };
}

export function doubleLinePipeReducerSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseDoubleLinePipeReducer(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.base.scaleFactor),
    params: {
      base: equipmentBase14Json(data.base),
      classVersion: data.classVersion,
      dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles: data.doubles.slice(),
      short1: data.short1, short2: data.short2,
      doubleA: data.doubleA, short3: data.short3, doubleB: data.doubleB,
      name: data.name,
    },
    refs: [], base: data.base14, classVersion: data.classVersion,
  };
}

export function doubleLinePipeReducerFromRow(row: SemanticsRow): DoubleLinePipeReducerData | null {
  const params = asParams(row.params);
  const baseParams = params.base && typeof params.base === 'object' && !Array.isArray(params.base)
    ? params.base as Record<string, unknown>
    : {};
  const scale = unitScale(row.units);
  const base = equipmentBase14FromParams(baseParams, scale);
  if (!base) return null;
  const point = pointFrom(params.point);
  const doubles = numbersFrom(params.doubles, 9);
  if (!point || !doubles) return null;
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  return {
    base,
    classVersion: integerFrom(params.classVersion) ?? integerFrom(row.source.class_version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point, doubles,
    short1: integerFrom(params.short1) ?? 0,
    short2: integerFrom(params.short2) ?? 0,
    doubleA: n(params.doubleA),
    short3: integerFrom(params.short3) ?? 0,
    doubleB: n(params.doubleB),
    name: typeof params.name === 'string' ? params.name : '',
    base14: row.source.tch_base ?? 14,
  };
}

export function pipeNodeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeNode(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, field: data.field, name: data.name,
      interfaces: data.interfaces.map(item => ({
        version: item.version, fields: item.fields.slice(), name: item.name,
        point: pointJson(item.point), vector: pointJson(item.vector),
      })),
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function pipeNodeFromRow(row: SemanticsRow): PipeNodeData | null {
  const params = asParams(row.params);
  const interfaces: PipeNodeInterface[] = [];
  if (Array.isArray(params.interfaces)) {
    for (const raw of params.interfaces) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const item = raw as Record<string, unknown>;
      const point = pointFrom(item.point);
      const vector = pointFrom(item.vector);
      if (!point || !vector) continue;
      interfaces.push({
        version: integerFrom(item.version) ?? 0,
        fields: Array.isArray(item.fields)
          ? item.fields.map(entry => integerFrom(entry) ?? 0)
          : [],
        name: typeof item.name === 'string' ? item.name : '',
        point, vector,
      });
    }
  }
  return {
    version: integerFrom(params.version) ?? 1,
    field: integerFrom(params.field) ?? 0,
    interfaces,
    name: typeof params.name === 'string' ? params.name : '',
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function pipeAttachmentSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeAttachment(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion, kind: data.kind,
      point: pointJson(data.point), direction: pointJson(data.direction),
      handle: handleHex(data.handle),
    },
    refs: data.handle !== 0n
      ? [{ role: 'attachment', handle: handleHex(data.handle), kind: 'entity' }]
      : [],
    base: data.base, classVersion: data.version,
  };
}

export function pipeAttachmentFromRow(row: SemanticsRow): PipeAttachmentData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const direction = pointFrom(params.direction);
  if (!point || !direction) return null;
  const handleText = typeof params.handle === 'string' ? params.handle : '0';
  const handle = /^[0-9a-fA-F]{1,16}$/.test(handleText) ? BigInt(`0x${handleText}`) : 0n;
  return {
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    kind: integerFrom(params.kind) ?? 0,
    point, direction, handle,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function verticalSectionFeedSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseVerticalSectionFeed(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      labelVersion: data.labelVersion, labelDataVersion: data.labelDataVersion,
      labelHeight: data.labelHeight, labelSecond: data.labelSecond,
      version: data.version, dataVersion: data.dataVersion,
      position: pointJson(data.position),
      ushort1: data.ushort1, ushort2: data.ushort2, ushort3: data.ushort3,
      doubles: data.doubles.slice(), header: data.header,
      wellCount: data.wellCount,
      points: data.points.map(pointJson),
      trailer: data.trailer,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function verticalSectionFeedFromRow(row: SemanticsRow): VerticalSectionFeedData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  if (!position) return null;
  const points: Point3[] = [];
  if (Array.isArray(params.points)) {
    for (const raw of params.points) {
      const point = pointFrom(raw);
      if (point) points.push(point);
    }
  }
  const doubles = numbersFrom(params.doubles, 4) ?? [0, 0, 0, 0];
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  return {
    labelVersion: integerFrom(params.labelVersion) ?? 3,
    labelDataVersion: integerFrom(params.labelDataVersion) ?? 21,
    labelHeight: n(params.labelHeight), labelSecond: n(params.labelSecond),
    version: integerFrom(params.version) ?? 3,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    position,
    ushort1: integerFrom(params.ushort1) ?? 0,
    ushort2: integerFrom(params.ushort2) ?? 0,
    ushort3: integerFrom(params.ushort3) ?? 0,
    doubles,
    header: typeof params.header === 'string' ? params.header : '',
    wellCount: integerFrom(params.wellCount) ?? 0,
    points,
    trailer: integerFrom(params.trailer) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function pipePrototypeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipePrototype(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      bytes: data.bytes.slice(),
      start: pointJson(data.start), end: pointJson(data.end),
      bulge: data.bulge, name: data.name,
      byte4: data.byte4, byte5: data.byte5, count: data.count,
      byte6: data.byte6, listCount: data.listCount,
      double1: data.double1, point: pointJson(data.point),
      flag: data.flag,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function pipePrototypeFromRow(row: SemanticsRow): PipePrototypeData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const point = pointFrom(params.point);
  if (!start || !end || !point) return null;
  const bytesRaw = Array.isArray(params.bytes) ? params.bytes : [];
  const bytes = bytesRaw.length === 3
    ? bytesRaw.map(entry => integerFrom(entry) ?? 0)
    : [0, 0, 0];
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  return {
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    bytes, start, end, bulge: n(params.bulge),
    name: typeof params.name === 'string' ? params.name : '',
    byte4: integerFrom(params.byte4) ?? 0,
    byte5: integerFrom(params.byte5) ?? 0,
    count: integerFrom(params.count) ?? 0,
    byte6: integerFrom(params.byte6) ?? 0,
    listCount: integerFrom(params.listCount) ?? 0,
    double1: n(params.double1), point,
    flag: params.flag === true,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

function pipePrototypeJsonProto(data: PipePrototypeData): Record<string, unknown> {
  return {
    version: data.version, dataVersion: data.dataVersion,
    bytes: data.bytes.slice(),
    start: pointJson(data.start), end: pointJson(data.end),
    bulge: data.bulge, name: data.name,
    byte4: data.byte4, byte5: data.byte5, count: data.count,
    byte6: data.byte6, listCount: data.listCount,
    double1: data.double1, point: pointJson(data.point), flag: data.flag,
  };
}

function pipePrototypeFromJson(value: unknown, scale: number): PipePrototypeData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const params = value as Record<string, unknown>;
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const point = pointFrom(params.point);
  if (!start || !end || !point) return null;
  const bytesRaw = Array.isArray(params.bytes) ? params.bytes : [];
  const bytes = bytesRaw.length === 3
    ? bytesRaw.map(entry => integerFrom(entry) ?? 0)
    : [0, 0, 0];
  const n = (input: unknown): number => numberFrom(input) ?? 0;
  return {
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    bytes, start, end, bulge: n(params.bulge),
    name: typeof params.name === 'string' ? params.name : '',
    byte4: integerFrom(params.byte4) ?? 0,
    byte5: integerFrom(params.byte5) ?? 0,
    count: integerFrom(params.count) ?? 0,
    byte6: integerFrom(params.byte6) ?? 0,
    listCount: integerFrom(params.listCount) ?? 0,
    double1: n(params.double1), point,
    flag: params.flag === true,
    scale,
    base: 14,
  };
}

export function pipeCanalSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeCanal(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      prototype: pipePrototypeJsonProto(data.prototype),
      pipeVersion: data.pipeVersion, pipeDataVersion: data.pipeDataVersion,
      pipeDoubles1: data.pipeDoubles1.slice(),
      pipeUshort: data.pipeUshort, pipeName: data.pipeName,
      pipeDoubles2: data.pipeDoubles2.slice(), pipeDouble3: data.pipeDouble3,
      pipeName2: data.pipeName2, pipeName3: data.pipeName3,
      pipeExtras: data.pipeExtras.map(([name, value]) => [name, value]),
      classVersion: data.classVersion, dataVersion: data.dataVersion,
      doubles: data.doubles.slice(), double4: data.double4,
      ushorts: data.ushorts.slice(), name: data.name,
    },
    refs: [], base: data.base, classVersion: data.classVersion,
  };
}

export function pipeCanalFromRow(row: SemanticsRow): PipeCanalData | null {
  const params = asParams(row.params);
  const scale = unitScale(row.units);
  const prototype = pipePrototypeFromJson(params.prototype, scale);
  if (!prototype) return null;
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  const doubles1 = numbersFrom(params.pipeDoubles1, 4) ?? [0, 0, 0, 0];
  const doubles2 = numbersFrom(params.pipeDoubles2, 2) ?? [0, 0];
  const doubles = numbersFrom(params.doubles, 3) ?? [0, 0, 0];
  const ushorts = numbersFrom(params.ushorts, 2) ?? [0, 0];
  const extras: Array<[string, number]> = [];
  if (Array.isArray(params.pipeExtras)) {
    for (const entry of params.pipeExtras) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      if (typeof entry[0] !== 'string') continue;
      extras.push([entry[0], integerFrom(entry[1]) ?? 0]);
    }
  }
  return {
    prototype,
    pipeVersion: integerFrom(params.pipeVersion) ?? 4,
    pipeDataVersion: integerFrom(params.pipeDataVersion) ?? 21,
    pipeDoubles1: doubles1,
    pipeUshort: integerFrom(params.pipeUshort) ?? 0,
    pipeName: typeof params.pipeName === 'string' ? params.pipeName : '',
    pipeDoubles2: doubles2,
    pipeDouble3: n(params.pipeDouble3),
    pipeName2: typeof params.pipeName2 === 'string' ? params.pipeName2 : '',
    pipeName3: typeof params.pipeName3 === 'string' ? params.pipeName3 : '',
    pipeExtras: extras,
    classVersion: integerFrom(params.classVersion) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    doubles, double4: n(params.double4), ushorts,
    name: typeof params.name === 'string' ? params.name : '',
    scale,
    base: row.source.tch_base ?? 14,
  };
}

export function fireExtinguisherSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseFireExtinguisher(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      string1: data.string1, string2: data.string2,
      point1: pointJson(data.point1), point2: pointJson(data.point2),
      vector: pointJson(data.vector),
      bool1: data.bool1, bool2: data.bool2,
      double1: data.double1, double2: data.double2,
      double3: data.double3, double4: data.double4,
      int1: data.int1, int2: data.int2, int3: data.int3,
      short1: data.short1, byte1: data.byte1,
    },
    refs: [], base: data.base, classVersion: 0,
  };
}

export function fireExtinguisherFromRow(row: SemanticsRow): FireExtinguisherData | null {
  const params = asParams(row.params);
  const point1 = pointFrom(params.point1);
  const point2 = pointFrom(params.point2);
  const vector = pointFrom(params.vector);
  if (!point1 || !point2 || !vector) return null;
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  return {
    string1: typeof params.string1 === 'string' ? params.string1 : '',
    string2: typeof params.string2 === 'string' ? params.string2 : '',
    point1, point2, vector,
    bool1: params.bool1 === true, bool2: params.bool2 === true,
    double1: n(params.double1), double2: n(params.double2),
    double3: n(params.double3), double4: n(params.double4),
    int1: integerFrom(params.int1) ?? 0,
    int2: integerFrom(params.int2) ?? 0,
    int3: integerFrom(params.int3) ?? 0,
    short1: integerFrom(params.short1) ?? 0,
    byte1: integerFrom(params.byte1) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function underlyingSurfaceSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseUnderlyingSurface(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      space: tdSpaceJson(data.space),
      version: data.version, dataVersion: data.dataVersion,
      byte1: data.byte1, ushort: data.ushort,
      double1: data.double1, byte2: data.byte2, double2: data.double2,
      strings: data.strings.slice(), tailUshort: data.tailUshort,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function underlyingSurfaceFromRow(row: SemanticsRow): UnderlyingSurfaceData | null {
  const params = asParams(row.params);
  const space = tdSpaceFromParams(params.space, unitScale(row.units));
  if (!space) return null;
  const strings = Array.isArray(params.strings)
    ? params.strings.slice(0, 6).map(item => typeof item === 'string' ? item : '')
    : [];
  return {
    space,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    byte1: integerFrom(params.byte1) ?? 0,
    ushort: integerFrom(params.ushort) ?? 0,
    double1: numberFrom(params.double1) ?? 0,
    byte2: integerFrom(params.byte2) ?? 0,
    double2: numberFrom(params.double2) ?? 0,
    strings,
    tailUshort: integerFrom(params.tailUshort) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function estrmSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEstrm(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      count: data.count, points: data.points.map(pointJson),
      flag: data.flag, double1: data.double1,
    },
    refs: [{ role: 'estrm_reference', handle: handleHex(data.reference), kind: 'entity' }],
    base: data.base, classVersion: 0,
  };
}

export function estrmFromRow(row: SemanticsRow): EstrmData | null {
  const params = asParams(row.params);
  const points: Point3[] = [];
  if (Array.isArray(params.points)) {
    for (const raw of params.points) {
      const point = pointFrom(raw);
      if (!point) return null;
      points.push(point);
    }
  }
  return {
    count: integerFrom(params.count) ?? points.length,
    points,
    flag: params.flag === true,
    double1: numberFrom(params.double1) ?? 0,
    reference: refHandle(row.refs, 'estrm_reference'),
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function pipeBaseSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipeBase(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      interfacesVersion: data.interfacesVersion,
      interfacesDataVersion: data.interfacesDataVersion,
      fieldByte: data.fieldByte, fieldShort: data.fieldShort,
      pipeVersion: data.pipeVersion, pipeDataVersion: data.pipeDataVersion,
      point1: pointJson(data.point1), point2: pointJson(data.point2),
      vector: pointJson(data.vector),
      double1: data.double1, uint16: data.uint16,
      edges: data.edges.map(edge => ({
        owner: handleHex(edge.owner),
        items: edge.items.map(item => ({
          points: item.points.map(pointJson),
          uint16: item.uint16, uint32: item.uint32, double1: item.double1,
        })),
      })),
      softPointers: data.softPointers.map(handleHex),
    },
    refs: [
      { role: 'pipebase_handleA', handle: handleHex(data.interfaceHandleA), kind: 'entity' },
      { role: 'pipebase_handleB', handle: handleHex(data.interfaceHandleB), kind: 'entity' },
    ],
    base: data.base, classVersion: data.pipeVersion,
  };
}

export function pipeBaseFromRow(row: SemanticsRow): PipeBaseData | null {
  const params = asParams(row.params);
  const point1 = pointFrom(params.point1);
  const point2 = pointFrom(params.point2);
  const vector = pointFrom(params.vector);
  if (!point1 || !point2 || !vector) return null;
  const big = (value: unknown): bigint =>
    typeof value === 'string' && /^[0-9a-fA-F]{1,16}$/.test(value)
      ? BigInt(`0x${value}`) : 0n;
  const edges: PipeBaseData['edges'] = [];
  if (Array.isArray(params.edges)) {
    for (const rawEdge of params.edges) {
      if (!rawEdge || typeof rawEdge !== 'object') continue;
      const edge = rawEdge as Record<string, unknown>;
      const items: PipeBaseData['edges'][number]['items'] = [];
      if (Array.isArray(edge.items)) {
        for (const rawItem of edge.items) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const item = rawItem as Record<string, unknown>;
          if (!Array.isArray(item.points) || item.points.length !== 3) return null;
          const points = item.points.map(pointFrom);
          if (points.some(point => !point)) return null;
          items.push({
            points: points as [Point3, Point3, Point3],
            uint16: integerFrom(item.uint16) ?? 0,
            uint32: integerFrom(item.uint32) ?? 0,
            double1: numberFrom(item.double1) ?? 0,
          });
        }
      }
      edges.push({ owner: big(edge.owner), items });
    }
  }
  const softPointers = Array.isArray(params.softPointers)
    ? params.softPointers.map(big) : [];
  return {
    interfacesVersion: integerFrom(params.interfacesVersion) ?? 3,
    interfacesDataVersion: integerFrom(params.interfacesDataVersion) ?? 21,
    interfaceHandleA: refHandle(row.refs, 'pipebase_handleA'),
    interfaceHandleB: refHandle(row.refs, 'pipebase_handleB'),
    fieldByte: integerFrom(params.fieldByte) ?? 0,
    fieldShort: integerFrom(params.fieldShort) ?? 0,
    pipeVersion: integerFrom(params.pipeVersion) ?? 4,
    pipeDataVersion: integerFrom(params.pipeDataVersion) ?? 21,
    edges, softPointers,
    point1, point2, vector,
    double1: numberFrom(params.double1) ?? 0,
    uint16: integerFrom(params.uint16) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}
