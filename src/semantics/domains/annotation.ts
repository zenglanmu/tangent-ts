// Semantics extract/rebuild converters for annotation classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { parseDrawingIndex, parseDrawingName, parseNorthThumb } from '../../entities/annotation/annotation-symbol.ts';
import type { DrawingIndexData, DrawingNameData, NorthThumbData } from '../../entities/annotation/annotation-symbol.ts';
import { parseArrow, parseElevation, parseMultiLeader } from '../../entities/annotation/annotation.ts';
import type { ArrowData, ElevationData, MultiLeaderData } from '../../entities/annotation/annotation.ts';
import { parseAreaRedLine } from '../../entities/annotation/arearedline.ts';
import type { AreaRedLineData } from '../../entities/annotation/arearedline.ts';
import { parseAxis } from '../../entities/annotation/axis.ts';
import type { AxisData } from '../../entities/annotation/axis.ts';
import { parseBlockInsert } from '../../entities/annotation/block-insert.ts';
import { parseModi, parseRupture } from '../../entities/annotation/break-line.ts';
import type { ModiData, RuptureData } from '../../entities/annotation/break-line.ts';
import { parseCircleText } from '../../entities/annotation/circletext.ts';
import type { CircleTextData } from '../../entities/annotation/circletext.ts';
import { parseComposing } from '../../entities/annotation/composing.ts';
import type { ComposingData } from '../../entities/annotation/composing.ts';
import { parseCoord } from '../../entities/annotation/coord.ts';
import type { CoordData } from '../../entities/annotation/coord.ts';
import { parseCut } from '../../entities/annotation/cut.ts';
import type { CutData } from '../../entities/annotation/cut.ts';
import { parseLegacyDimension } from '../../entities/annotation/dimension-old.ts';
import type { LegacyDimensionData } from '../../entities/annotation/dimension-old.ts';
import { parseAxisLabel, parseDimension2, parseRadiusDim } from '../../entities/annotation/dimension.ts';
import type { AxisLabelData, DimensionData, RadiusDimData } from '../../entities/annotation/dimension.ts';
import { parseEquipDim } from '../../entities/annotation/equipdim.ts';
import type { EquipDimData } from '../../entities/annotation/equipdim.ts';
import { parseEquipmentDim } from '../../entities/annotation/equipment-dim.ts';
import type { EquipmentDimData } from '../../entities/annotation/equipment-dim.ts';
import { parseEquipDim2 } from '../../entities/annotation/equipment-dim2.ts';
import type { EquipDim2Data } from '../../entities/annotation/equipment-dim2.ts';
import { parseCornerWindow, parseIndexPointer, parseSection } from '../../entities/annotation/index-symbol.ts';
import type { CornerWindowData, IndexPointerData, SectionData } from '../../entities/annotation/index-symbol.ts';
import { parseInsight } from '../../entities/annotation/insight.ts';
import type { InsightData } from '../../entities/annotation/insight.ts';
import { parseErrorMsg, parsePromptMark } from '../../entities/annotation/promptmark.ts';
import type { ErrorMsgData, PromptMarkData } from '../../entities/annotation/promptmark.ts';
import { parseSheet } from '../../entities/annotation/sheet.ts';
import type { SheetData } from '../../entities/annotation/sheet.ts';
import { parseSymmetry } from '../../entities/annotation/symmetry.ts';
import type { SymmetryData } from '../../entities/annotation/symmetry.ts';
import { parseText } from '../../entities/annotation/text.ts';
import { parseVerticalSection } from '../../entities/annotation/verticalsection.ts';
import type { VerticalSectionData } from '../../entities/annotation/verticalsection.ts';
import { asParams, handleHex, integerFrom, numberFrom, numbersFrom, pointFrom, pointJson, polyFrom, polyJson, scaleUnits, unitScale } from '../helpers.ts';
import type { ExtractedParams, SemanticsRow } from '../types.ts';


export function axisSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseAxis(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { start: pointJson(data.start), end: pointJson(data.end), bulge: data.bulge },
    refs: [], base: 4,
  };
}


export function axisFromRow(row: SemanticsRow): AxisData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  return { start, end, bulge: numberFrom(params.bulge) ?? 0, scale: unitScale(row.units) };
}


export function equipDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEquipDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end), labels: data.labels,
      flag: data.flag, value1: data.value1, value2: data.value2,
    },
    refs: [], base: 4,
  };
}


export function equipDimFromRow(row: SemanticsRow): EquipDimData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  const labels = Array.isArray(params.labels)
    ? params.labels.filter((value): value is string => typeof value === 'string')
    : [];
  return {
    start, end, labels, flag: params.flag === true,
    value1: numberFrom(params.value1) ?? 0, value2: numberFrom(params.value2) ?? 0,
    scale: unitScale(row.units), textHeight: 0,
  };
}

export function equipmentDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEquipmentDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      point1: pointJson(data.point1), point2: pointJson(data.point2),
      label1: data.label1, label2: data.label2,
      double1: data.double1, double2: data.double2,
      double3: data.double3, double4: data.double4,
      byte1: data.byte1, byte2: data.byte2,
      double5: data.double5, double6: data.double6,
      flag: data.flag,
      textHeight: data.symbol.textHeight,
      angle: data.symbol.angle,
      textColor: data.symbol.textColor,
      symbolVersion: data.symbol.symbolVersion,
    },
    refs: [], base: data.base, classVersion: data.classVersion,
  };
}

export function equipmentDimFromRow(row: SemanticsRow): EquipmentDimData | null {
  const params = asParams(row.params);
  const point1 = pointFrom(params.point1);
  const point2 = pointFrom(params.point2);
  if (!point1 || !point2) return null;
  const number = (value: unknown): number => numberFrom(value) ?? 0;
  return {
    point1, point2,
    label1: typeof params.label1 === 'string' ? params.label1 : '',
    label2: typeof params.label2 === 'string' ? params.label2 : '',
    double1: number(params.double1), double2: number(params.double2),
    double3: number(params.double3), double4: number(params.double4),
    byte1: integerFrom(params.byte1) ?? 0, byte2: integerFrom(params.byte2) ?? 0,
    double5: number(params.double5), double6: number(params.double6),
    flag: params.flag === true,
    symbol: {
      symbolVersion: integerFrom(params.symbolVersion) ?? 4,
      dataVersion: 21,
      textHeight: number(params.textHeight),
      angle: number(params.angle),
      textColor: integerFrom(params.textColor) ?? 0,
    },
    scale: unitScale(row.units),
    classVersion: integerFrom(row.source.class_version) ?? 2,
    base: row.source.tch_base ?? 14,
  };
}

export function equipDim2Semantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEquipDim2(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      flag: data.flag, value1: data.value1, value2: data.value2,
      labels: data.labels.slice(), tail: data.tail,
      textHeight: data.symbol.textHeight,
      angle: data.symbol.angle,
      textColor: data.symbol.textColor,
      symbolVersion: data.symbol.symbolVersion,
    },
    refs: [], base: data.base, classVersion: data.classVersion,
  };
}

export function equipDim2FromRow(row: SemanticsRow): EquipDim2Data | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  const number = (value: unknown): number => numberFrom(value) ?? 0;
  const labels = Array.isArray(params.labels)
    ? params.labels.filter((value): value is string => typeof value === 'string')
    : [];
  return {
    start, end,
    flag: params.flag === true,
    value1: integerFrom(params.value1) ?? 0,
    value2: integerFrom(params.value2) ?? 0,
    labels, tail: integerFrom(params.tail) ?? 0,
    symbol: {
      symbolVersion: integerFrom(params.symbolVersion) ?? 4,
      dataVersion: 21,
      textHeight: number(params.textHeight),
      angle: number(params.angle),
      textColor: integerFrom(params.textColor) ?? 0,
    },
    scale: unitScale(row.units),
    classVersion: integerFrom(row.source.class_version) ?? 3,
    base: row.source.tch_base ?? 14,
  };
}


export function verticalSectionSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseVerticalSection(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      point: pointJson(data.point), label: data.label,
      wellCount: data.wellCount, points: data.points.map(pointJson),
      version: data.version,
    },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function verticalSectionFromRow(row: SemanticsRow): VerticalSectionData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const points = Array.isArray(params.points)
    ? params.points.map(pointFrom).filter((entry): entry is Point3 => entry !== null)
    : [];
  if (!point) return null;
  return {
    point, label: typeof params.label === 'string' ? params.label : '',
    wellCount: numberFrom(params.wellCount) ?? 0, points,
    version: numberFrom(params.version) ?? 1, scale: unitScale(row.units),
  };
}


export function circleTextSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCircleText(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      center: pointJson({ x: data.cx, y: data.cy, z: 0 }),
      radius: data.radius,
      textHeight: data.textHeight,
      label: data.label,
    },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function circleTextFromRow(row: SemanticsRow): CircleTextData | null {
  const params = asParams(row.params);
  const center = pointFrom(params.center);
  const radius = numberFrom(params.radius);
  if (!center || radius === null) return null;
  const textHeight = numberFrom(params.textHeight);
  return {
    cx: center.x, cy: center.y, radius,
    label: typeof params.label === 'string' ? params.label : '',
    version: 1, scale: unitScale(row.units),
    textHeight: textHeight !== null && textHeight > 0 ? textHeight : 3.5,
  };
}


export function coordSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCoord(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      textHeight: data.textHeight,
      attachment: data.attachment,
      flags: data.flags.slice(),
      first: [data.first.x, data.first.y],
      second: [data.second.x, data.second.y],
      turn: data.turn ? [data.turn.x, data.turn.y] : null,
      values: data.values.slice(),
      labelPosition: data.labelPosition ? [data.labelPosition.x, data.labelPosition.y] : null,
      label: data.label,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function insightSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseInsight(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      type: data.type,
      labels: data.labels.slice(),
      anchor: pointJson(data.anchor),
      values: data.values.slice(),
      mode: data.mode,
      flag: data.flag,
      textHeight: data.textHeight,
      attachment: data.attachment,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function promptMarkSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePromptMark(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      text: data.text,
      position: pointJson(data.position),
      height: data.height,
      rotation: data.rotation,
      widthFactor: data.widthFactor,
      type: data.type,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}

export function errorMsgSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseErrorMsg(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      type: data.type, shape: data.shape, text: data.text,
      center: pointJson({ x: data.center.x, y: data.center.y, z: 0 }),
      width: data.width, height: data.height, tail: data.tail,
    },
    refs: [], base: 4, classVersion: 3,
  };
}

export function errorMsgFromRow(row: SemanticsRow): ErrorMsgData | null {
  const params = asParams(row.params);
  const center = pointFrom(params.center);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  if (!center || width === null || height === null) return null;
  return {
    version: 3,
    type: integerFrom(params.type) ?? 0,
    shape: integerFrom(params.shape) ?? 0,
    text: typeof params.text === 'string' ? params.text : '',
    center: { x: center.x, y: center.y },
    width, height,
    tail: integerFrom(params.tail) ?? 0,
    scale: unitScale(row.units),
  };
}


export function sectionSemantics(record: VendorRecord, reasons: Map<string, number>): ExtractedParams | null {
  const data = parseSection(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      textHeight: data.textHeight, kind: data.kind,
      viewAngle: data.viewAngle, endViewAngle: data.endViewAngle,
      points: data.points.map(pointJson), label: data.label,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function sectionFromRow(row: SemanticsRow): SectionData | null {
  const params = asParams(row.params);
  const textHeight = numberFrom(params.textHeight);
  const kind = integerFrom(params.kind);
  const viewAngle = numberFrom(params.viewAngle);
  const endViewAngle = numberFrom(params.endViewAngle);
  const pointsRaw = params.points;
  if (textHeight === null || kind === null || viewAngle === null ||
      endViewAngle === null || !Array.isArray(pointsRaw)) return null;
  const points: Point3[] = [];
  for (const item of pointsRaw) {
    const point = pointFrom(item);
    if (!point) return null;
    points.push(point);
  }
  return {
    scale: unitScale(row.units), textHeight, kind, viewAngle, endViewAngle, points,
    label: typeof params.label === 'string' ? params.label : '',
  };
}


export function indexPointerSemantics(record: VendorRecord, reasons: Map<string, number>): ExtractedParams | null {
  const data = parseIndexPointer(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      textHeight: data.textHeight, kind: data.kind,
      pointX: data.pointX, pointY: data.pointY, cornerX: data.cornerX, cornerY: data.cornerY,
      radius: data.radius, run: data.run, mark: data.mark,
      number: data.number, sheet: data.sheet, above: data.above, below: data.below,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function indexPointerFromRow(row: SemanticsRow): IndexPointerData | null {
  const params = asParams(row.params);
  const textHeight = numberFrom(params.textHeight);
  const kind = integerFrom(params.kind);
  const pointX = numberFrom(params.pointX); const pointY = numberFrom(params.pointY);
  const cornerX = numberFrom(params.cornerX); const cornerY = numberFrom(params.cornerY);
  const radius = numberFrom(params.radius); const run = numberFrom(params.run);
  const mark = integerFrom(params.mark);
  if ([textHeight, kind, pointX, pointY, cornerX, cornerY, radius, run, mark].some(value => value === null)) return null;
  return {
    scale: unitScale(row.units), textHeight: textHeight as number, kind: kind as number,
    pointX: pointX as number, pointY: pointY as number,
    cornerX: cornerX as number, cornerY: cornerY as number,
    radius: radius as number, run: run as number, mark: mark as number,
    number: typeof params.number === 'string' ? params.number : '',
    sheet: typeof params.sheet === 'string' ? params.sheet : '',
    above: typeof params.above === 'string' ? params.above : '',
    below: typeof params.below === 'string' ? params.below : '',
  };
}


export function cornerWindowSemantics(record: VendorRecord, reasons: Map<string, number>): ExtractedParams | null {
  const data = parseCornerWindow(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      x: data.x, y: data.y, length1: data.length1, length2: data.length2,
      angle1: data.angle1, angle2: data.angle2,
      thickness: data.thickness, thickness2: data.thickness2,
      labelX: data.labelX, labelY: data.labelY, labelHeight: data.labelHeight, label: data.label,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function cornerWindowFromRow(row: SemanticsRow): CornerWindowData | null {
  const params = asParams(row.params);
  const keys = ['x', 'y', 'length1', 'length2', 'angle1', 'angle2', 'thickness', 'thickness2', 'labelX', 'labelY', 'labelHeight'] as const;
  const values: Record<string, number> = {};
  for (const key of keys) {
    const value = numberFrom(params[key]);
    if (value === null) return null;
    values[key] = value;
  }
  return {
    scale: unitScale(row.units), x: values.x, y: values.y,
    length1: values.length1, length2: values.length2,
    angle1: values.angle1, angle2: values.angle2,
    thickness: values.thickness, thickness2: values.thickness2,
    labelX: values.labelX, labelY: values.labelY, labelHeight: values.labelHeight,
    label: typeof params.label === 'string' ? params.label : '',
  };
}


export function drawingIndexSemantics(record: VendorRecord, reasons: Map<string, number>): ExtractedParams | null {
  const data = parseDrawingIndex(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      x: data.x, y: data.y, radius: data.radius, lineWidth: data.lineWidth,
      number: data.number, sheet: data.sheet, scaleText: data.scaleText,
      scaleHeight: data.scaleHeight, showScale: data.showScale,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function drawingIndexFromRow(row: SemanticsRow): DrawingIndexData | null {
  const params = asParams(row.params);
  const x = numberFrom(params.x); const y = numberFrom(params.y);
  const radius = numberFrom(params.radius); const lineWidth = numberFrom(params.lineWidth);
  const scaleHeight = numberFrom(params.scaleHeight);
  if (x === null || y === null || radius === null || lineWidth === null || scaleHeight === null) return null;
  return {
    scale: unitScale(row.units), x, y, radius, lineWidth,
    number: typeof params.number === 'string' ? params.number : '',
    sheet: typeof params.sheet === 'string' ? params.sheet : '',
    scaleText: typeof params.scaleText === 'string' ? params.scaleText : '',
    scaleHeight, showScale: params.showScale === true,
  };
}


export function drawingNameSemantics(record: VendorRecord, reasons: Map<string, number>): ExtractedParams | null {
  const data = parseDrawingName(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      x: data.x, y: data.y, z: data.z, name: data.name, scaleText: data.scaleText,
      nameHeight: data.nameHeight, scaleHeight: data.scaleHeight,
      lineWidth: data.lineWidth, gap: data.gap, showScale: data.showScale,
      lineMode: data.lineMode, color: data.color,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function drawingNameFromRow(row: SemanticsRow): DrawingNameData | null {
  const params = asParams(row.params);
  const x = numberFrom(params.x); const y = numberFrom(params.y);
  const nameHeight = numberFrom(params.nameHeight); const scaleHeight = numberFrom(params.scaleHeight);
  const lineWidth = numberFrom(params.lineWidth); const gap = numberFrom(params.gap);
  const lineMode = integerFrom(params.lineMode); const color = integerFrom(params.color);
  if (x === null || y === null || nameHeight === null || scaleHeight === null ||
      lineWidth === null || gap === null || lineMode === null || color === null) return null;
  return {
    scale: unitScale(row.units), x, y,
    z: numberFrom(params.z) ?? 0,
    name: typeof params.name === 'string' ? params.name : '',
    scaleText: typeof params.scaleText === 'string' ? params.scaleText : '',
    nameHeight, scaleHeight, lineWidth, gap, showScale: params.showScale === true,
    lineMode, color,
  };
}


export function northThumbSemantics(record: VendorRecord, reasons: Map<string, number>): ExtractedParams | null {
  const data = parseNorthThumb(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      x: data.x, y: data.y, radius: data.radius, rotation: data.rotation,
      textHeight: data.textHeight, color: data.color, text: data.text,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function northThumbFromRow(row: SemanticsRow): NorthThumbData | null {
  const params = asParams(row.params);
  const x = numberFrom(params.x); const y = numberFrom(params.y);
  const radius = numberFrom(params.radius); const rotation = numberFrom(params.rotation);
  const textHeight = numberFrom(params.textHeight); const color = integerFrom(params.color);
  if (x === null || y === null || radius === null || rotation === null ||
      textHeight === null || color === null) return null;
  return { scale: unitScale(row.units), x, y, radius, rotation, textHeight, color,
    text: typeof params.text === 'string' ? params.text : '' };
}


export function axisLabelSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseAxisLabel(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      axes: data.axes.map(axis => ({
        spacing: axis.spacing, flags: axis.flags,
        startLeader: axis.startLeader, endLeader: axis.endLeader,
        startTrim: axis.startTrim, endTrim: axis.endTrim, label: axis.label,
      })),
      mode: data.mode, startExtension: data.startExtension,
      endExtension: data.endExtension, radius: data.radius, showText: data.showText,
    },
    refs: [], base: data.base ?? 6, classVersion: data.classVersion ?? 1,
  };
}


export function axisLabelFromRow(row: SemanticsRow): AxisLabelData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const mode = integerFrom(params.mode);
  const startExtension = numberFrom(params.startExtension);
  const endExtension = numberFrom(params.endExtension);
  const radius = numberFrom(params.radius);
  const axesRaw = params.axes;
  if (!start || !end || mode === null || startExtension === null ||
      endExtension === null || radius === null || !Array.isArray(axesRaw)) return null;
  const axes: AxisLabelData['axes'] = [];
  for (const item of axesRaw) {
    if (!item || typeof item !== 'object') return null;
    const axis = item as Record<string, unknown>;
    const spacing = numberFrom(axis.spacing);
    const flags = integerFrom(axis.flags);
    const startLeader = numberFrom(axis.startLeader);
    const endLeader = numberFrom(axis.endLeader);
    const startTrim = numberFrom(axis.startTrim);
    const endTrim = numberFrom(axis.endTrim);
    if (spacing === null || flags === null || startLeader === null ||
        endLeader === null || startTrim === null || endTrim === null) return null;
    axes.push({
      spacing, flags, startLeader, endLeader, startTrim, endTrim,
      label: typeof axis.label === 'string' ? axis.label : '',
    });
  }
  return {
    scale: unitScale(row.units), start, end, axes, mode,
    startExtension, endExtension, radius, showText: params.showText === true,
  };
}


export function radiusDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRadiusDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      flags: data.flags, leader: data.leader, center: pointJson(data.center),
      tipX: data.tipX, tipY: data.tipY, textOverride: data.textOverride,
      hasTextPosition: data.hasTextPosition, textX: data.textX, textY: data.textY,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function radiusDimFromRow(row: SemanticsRow): RadiusDimData | null {
  const params = asParams(row.params);
  const flags = integerFrom(params.flags);
  const leader = numberFrom(params.leader);
  const center = pointFrom(params.center);
  const tipX = numberFrom(params.tipX);
  const tipY = numberFrom(params.tipY);
  const textX = numberFrom(params.textX);
  const textY = numberFrom(params.textY);
  if (flags === null || leader === null || !center || tipX === null || tipY === null ||
      textX === null || textY === null) return null;
  return {
    scale: unitScale(row.units), flags, leader, center, tipX, tipY,
    textOverride: typeof params.textOverride === 'string' ? params.textOverride : '',
    hasTextPosition: params.hasTextPosition === true, textX, textY,
  };
}


export function modiSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseModi(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(100),
    params: {
      closed: data.closed,
      points: data.points.map(item => ({ x: item.x, y: item.y })),
      bulge: data.bulge,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function modiFromRow(row: SemanticsRow): ModiData | null {
  const params = asParams(row.params);
  const pointsRaw = params.points;
  const bulge = numberFrom(params.bulge);
  if (!Array.isArray(pointsRaw) || bulge === null) return null;
  const points = [];
  for (const item of pointsRaw) {
    if (!item || typeof item !== 'object') return null;
    const point = item as Record<string, unknown>;
    const x = numberFrom(point.x);
    const y = numberFrom(point.y);
    if (x === null || y === null) return null;
    points.push({ x, y, z: 0 });
  }
  if (points.length < 2) return null;
  return { closed: params.closed === true, points, bulge };
}


export function ruptureSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRupture(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { x1: data.x1, y1: data.y1, x2: data.x2, y2: data.y2, count: data.count },
    refs: [], base: 6, classVersion: 1,
  };
}


export function ruptureFromRow(row: SemanticsRow): RuptureData | null {
  const params = asParams(row.params);
  const x1 = numberFrom(params.x1);
  const y1 = numberFrom(params.y1);
  const x2 = numberFrom(params.x2);
  const y2 = numberFrom(params.y2);
  const count = integerFrom(params.count);
  if (x1 === null || y1 === null || x2 === null || y2 === null || count === null) return null;
  return { scale: unitScale(row.units), x1, y1, x2, y2, count };
}


export function arrowSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseArrow(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      textHeight: data.textHeight, mode: data.mode,
      vertices: data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, bulge: vertex.bulge })),
      arrowLength: data.arrowLength, head: data.head, closed: data.closed,
      hasText2: data.hasText2, text1: data.text1, text2: data.text2,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function arrowFromRow(row: SemanticsRow): ArrowData | null {
  const params = asParams(row.params);
  const textHeight = numberFrom(params.textHeight);
  const mode = integerFrom(params.mode);
  const arrowLength = numberFrom(params.arrowLength);
  const head = integerFrom(params.head);
  const verticesRaw = params.vertices;
  if (textHeight === null || mode === null || arrowLength === null ||
      head === null || !Array.isArray(verticesRaw)) return null;
  const vertices = [];
  for (const item of verticesRaw) {
    if (!item || typeof item !== 'object') return null;
    const vertex = item as Record<string, unknown>;
    const x = numberFrom(vertex.x);
    const y = numberFrom(vertex.y);
    if (x === null || y === null) return null;
    vertices.push({ x, y, bulge: numberFrom(vertex.bulge) ?? 0 });
  }
  return {
    scale: unitScale(row.units), textHeight, mode, vertices, arrowLength, head,
    closed: params.closed === true, hasText2: params.hasText2 === true,
    text1: typeof params.text1 === 'string' ? params.text1 : '',
    text2: typeof params.text2 === 'string' ? params.text2 : '',
  };
}


export function multiLeaderSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseMultiLeader(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      textHeight: data.textHeight, arrow: data.arrow,
      elbowX: data.elbowX, elbowY: data.elbowY, lineLength: data.lineLength,
      side: data.side, arrowSize: data.arrowSize,
      targets: data.targets.map(pointJson),
      upper: data.upper, lower: data.lower, gap: data.gap, align: data.align,
      upperAnchorOffset: data.upperAnchorOffset ?? 0,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function multiLeaderFromRow(row: SemanticsRow): MultiLeaderData | null {
  const params = asParams(row.params);
  const textHeight = numberFrom(params.textHeight);
  const arrow = integerFrom(params.arrow);
  const elbowX = numberFrom(params.elbowX);
  const elbowY = numberFrom(params.elbowY);
  const lineLength = numberFrom(params.lineLength);
  const side = integerFrom(params.side);
  const arrowSize = numberFrom(params.arrowSize);
  const gap = numberFrom(params.gap);
  const upperAnchorOffset = numberFrom(params.upperAnchorOffset);
  const align = integerFrom(params.align);
  const targetsRaw = params.targets;
  if (textHeight === null || arrow === null || elbowX === null || elbowY === null ||
      lineLength === null || side === null || arrowSize === null || gap === null ||
      align === null || !Array.isArray(targetsRaw)) return null;
  const targets: Point3[] = [];
  for (const item of targetsRaw) {
    const target = pointFrom(item);
    if (!target) return null;
    targets.push(target);
  }
  return {
    scale: unitScale(row.units), textHeight, arrow, elbowX, elbowY, lineLength,
    side, arrowSize, targets,
    upper: typeof params.upper === 'string' ? params.upper : '',
    lower: typeof params.lower === 'string' ? params.lower : '',
    gap, align,
    upperAnchorOffset: upperAnchorOffset ?? 0,
  };
}


export function elevationSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseElevation(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      textHeight: data.textHeight, flags: data.flags,
      x: data.x, y: data.y, lineLength: data.lineLength, value: data.value,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function elevationFromRow(row: SemanticsRow): ElevationData | null {
  const params = asParams(row.params);
  const textHeight = numberFrom(params.textHeight);
  const flags = integerFrom(params.flags);
  const x = numberFrom(params.x);
  const y = numberFrom(params.y);
  const lineLength = numberFrom(params.lineLength);
  if (textHeight === null || flags === null || x === null || y === null || lineLength === null) {
    return null;
  }
  return {
    scale: unitScale(row.units), textHeight, flags, x, y, lineLength,
    value: typeof params.value === 'string' ? params.value : '',
  };
}


export function dimension2Semantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseDimension2(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      position: pointJson(data.position),
      angle: data.angle,
      offset: data.offset,
      spans: data.spans.slice(),
      flags: data.flags,
      arcRadius: data.arcRadius,
      measuredRadius: data.measuredRadius,
      textOverrides: [...data.textOverrides.entries()],
      textPositions: [...data.textPositions.entries()].map(([index, at]) => [index, at.x, at.y]),
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function dimension2FromRow(row: SemanticsRow): DimensionData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const angle = numberFrom(params.angle);
  const offset = numberFrom(params.offset);
  const flags = integerFrom(params.flags);
  const arcRadius = numberFrom(params.arcRadius);
  const measuredRadius = numberFrom(params.measuredRadius);
  const spans = Array.isArray(params.spans)
    ? params.spans.map(entry => numberFrom(entry) ?? 0) : null;
  if (!position || angle === null || offset === null || flags === null ||
      arcRadius === null || measuredRadius === null || !spans) return null;
  const textOverrides = new Map<number, string>();
  if (Array.isArray(params.textOverrides)) {
    for (const item of params.textOverrides) {
      if (!Array.isArray(item) || item.length < 2) return null;
      const index = integerFrom(item[0]);
      if (index === null || typeof item[1] !== 'string') return null;
      textOverrides.set(index, item[1]);
    }
  }
  const textPositions = new Map<number, { x: number; y: number }>();
  if (Array.isArray(params.textPositions)) {
    for (const item of params.textPositions) {
      if (!Array.isArray(item) || item.length < 3) return null;
      const index = integerFrom(item[0]);
      const x = numberFrom(item[1]);
      const y = numberFrom(item[2]);
      if (index === null || x === null || y === null) return null;
      textPositions.set(index, { x, y });
    }
  }
  return {
    scale: unitScale(row.units), position, angle, offset, spans, flags,
    arcRadius, measuredRadius, textOverrides, textPositions,
  };
}


export function legacyDimensionSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseLegacyDimension(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      base: pointJson(data.base),
      values: data.values.slice(),
      flags: data.flags,
      segments: data.segments.map(segment => ({ type: segment.type, x: segment.point.x, y: segment.point.y })),
      texts: data.texts.slice(),
      labelHeight: data.labelHeight,
      startAngle: data.startAngle,
      angular: data.angular ? [data.angular.radius0, data.angular.radius1] : null,
      offset: data.offset,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function legacyDimensionFromRow(row: SemanticsRow): LegacyDimensionData | null {
  const params = asParams(row.params);
  const base = pointFrom(params.base);
  const values = Array.isArray(params.values)
    ? params.values.map(entry => numberFrom(entry) ?? 0) : [];
  const flags = integerFrom(params.flags);
  const labelHeight = numberFrom(params.labelHeight);
  const startAngle = numberFrom(params.startAngle);
  const offset = numberFrom(params.offset);
  if (!base || flags === null || labelHeight === null || startAngle === null || offset === null) {
    return null;
  }
  const segmentsRaw = params.segments;
  const segments: LegacyDimensionData['segments'] = [];
  if (Array.isArray(segmentsRaw)) {
    for (const item of segmentsRaw) {
      if (!item || typeof item !== 'object') return null;
      const segment = item as Record<string, unknown>;
      const type = integerFrom(segment.type);
      const x = numberFrom(segment.x);
      const y = numberFrom(segment.y);
      if (type === null || x === null || y === null) return null;
      segments.push({ type, point: { x, y } });
    }
  }
  const angularRaw = params.angular;
  const angular = Array.isArray(angularRaw) && angularRaw.length === 2
    ? { radius0: numberFrom(angularRaw[0]) ?? 0, radius1: numberFrom(angularRaw[1]) ?? 0 }
    : null;
  const texts = Array.isArray(params.texts)
    ? params.texts.map(entry => (typeof entry === 'string' ? entry : '')) : [];
  return {
    version: 0, base, values, flags, segments, texts,
    labelHeight, startAngle, angular, offset,
    scale: unitScale(row.units),
  };
}


export function sheetSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSheet(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      version: data.version,
      origin: pointJson(data.origin),
      columns: data.columns.map(column => ({ width: column.width, style: column.style, divider: column.divider })),
      rows: data.rows.map(row => ({ height: row.height, divider: row.divider })),
      cells: data.cells.map(cell => ({ text: cell.text, style: cell.style, rangeIndex: cell.rangeIndex ?? 0 })),
      cellSize: data.cellSize,
      grid: data.grid,
      borderDivider: data.borderDivider,
      rowDivider: data.rowDivider,
      colDivider: data.colDivider,
      title: { height: data.title.height, divider: data.title.divider, cell: { text: data.title.cell.text, style: data.title.cell.style, rangeIndex: data.title.cell.rangeIndex ?? 0 } },
      rangeCount: data.rangeCount,
      ranges: data.ranges,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function areaRedLineSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseAreaRedLine(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      base: pointJson(data.base),
      subtype: data.subtype,
      closed: data.closed,
      height: data.height,
      points: data.points.map(entry => ({
        point: pointJson(entry.point),
        label: entry.label,
      })),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function composingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseComposing(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      type: data.type,
      value: data.value,
      textHeight: data.textHeight,
      attachment: data.attachment,
      first: [data.first.x, data.first.y],
      second: [data.second.x, data.second.y],
      label: data.label,
      extras: data.extras.slice(),
    },
    refs: [], base: 6,
  };
}


export function symmetrySemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSymmetry(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      first: [data.first.x, data.first.y],
      second: [data.second.x, data.second.y],
      values: data.values.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function cutSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCut(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      boundary: polyJson(data.boundary),
      type: data.type,
      limbs: data.limbs.slice(),
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function textSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseText(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      text: data.text,
      origin: pointJson(data.origin),
      height: data.height,
      rotation: data.rotation,
      attachment: data.attachment,
      wrapWidth: data.wrapWidth,
    },
    refs: [],
    base: data.base ?? 6,
    classVersion: data.version,
  };
}


export function blockInsertSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseBlockInsert(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.baseScale),
    params: {
      origin: pointJson(data.origin),
      scale: pointJson(data.scale),
      rotation: data.rotation,
      normal: pointJson(data.normal),
    },
    refs: [{ role: 'block', handle: handleHex(data.block), kind: 'block' }],
    base: data.baseScale === undefined ? undefined : 6,
    classVersion: data.version,
  };
}


export function coordFromRow(row: SemanticsRow): CoordData | null {
  const params = asParams(row.params);
  const textHeight = numberFrom(params.textHeight);
  const attachment = integerFrom(params.attachment);
  const flagsRaw = params.flags;
  const first = numbersFrom(params.first, 2);
  const second = numbersFrom(params.second, 2);
  if (textHeight === null || attachment === null || !first || !second ||
      !Array.isArray(flagsRaw) || flagsRaw.length !== 2) return null;
  const turn = numbersFrom(params.turn, 2);
  const labelPosition = numbersFrom(params.labelPosition, 2);
  const values = Array.isArray(params.values)
    ? params.values.map(entry => numberFrom(entry) ?? 0) : [];
  return {
    version: 0, textHeight, attachment,
    flags: [integerFrom(flagsRaw[0]) ?? 0, integerFrom(flagsRaw[1]) ?? 0],
    first: { x: first[0], y: first[1] },
    second: { x: second[0], y: second[1] },
    turn: turn ? { x: turn[0], y: turn[1] } : null,
    values,
    labelPosition: labelPosition ? { x: labelPosition[0], y: labelPosition[1] } : null,
    label: typeof params.label === 'string' ? params.label : '',
    scale: unitScale(row.units),
  };
}


export function insightFromRow(row: SemanticsRow): InsightData | null {
  const params = asParams(row.params);
  const type = integerFrom(params.type);
  const anchor = pointFrom(params.anchor);
  const values = numbersFrom(params.values, 3);
  const mode = integerFrom(params.mode);
  const flag = integerFrom(params.flag);
  const textHeight = numberFrom(params.textHeight);
  const attachment = integerFrom(params.attachment);
  const labelsRaw = params.labels;
  if (type === null || !anchor || !values || mode === null || flag === null ||
      textHeight === null || attachment === null ||
      !Array.isArray(labelsRaw) || labelsRaw.length !== 2) return null;
  return {
    version: 0, type,
    labels: [
      typeof labelsRaw[0] === 'string' ? labelsRaw[0] : '',
      typeof labelsRaw[1] === 'string' ? labelsRaw[1] : '',
    ],
    anchor,
    values: [values[0], values[1], values[2]],
    mode, flag, scale: unitScale(row.units), textHeight, attachment,
  };
}


export function promptMarkFromRow(row: SemanticsRow): PromptMarkData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const height = numberFrom(params.height);
  const rotation = numberFrom(params.rotation);
  const widthFactor = numberFrom(params.widthFactor);
  const type = integerFrom(params.type);
  if (!position || height === null || rotation === null ||
      widthFactor === null || type === null) return null;
  return {
    version: 0,
    text: typeof params.text === 'string' ? params.text : '',
    position, height, rotation, widthFactor, type,
    scale: unitScale(row.units),
  };
}


export function sheetFromRow(row: SemanticsRow): SheetData | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const rawColumns = params.columns;
  const rawRows = params.rows;
  const rawCells = params.cells;
  const cellSize = numberFrom(params.cellSize) ?? 0;
  if (!origin || !Array.isArray(rawColumns) || !Array.isArray(rawRows) || !Array.isArray(rawCells)) {
    return null;
  }
  const columns: SheetData['columns'] = [];
  for (const item of rawColumns) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const width = numberFrom(value.width);
    if (width === null) return null;
    columns.push({
      width,
      style: gridStyleFrom(value.style),
      divider: dividerStyleFrom(value.divider),
    });
  }
  const rows: SheetData['rows'] = [];
  for (const item of rawRows) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const height = numberFrom(value.height);
    if (height === null) return null;
    rows.push({ height, divider: dividerStyleFrom(value.divider) });
  }
  const cells: SheetData['cells'] = [];
  for (const item of rawCells) {
    const value = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    cells.push({
      text: typeof value.text === 'string' ? value.text : '',
      style: value.style === null || value.style === undefined ? null : gridStyleFrom(value.style),
      rangeIndex: integerFrom(value.rangeIndex) ?? 0,
    });
  }
  const rawTitle = params.title && typeof params.title === 'object'
    ? params.title as Record<string, unknown> : {};
  const rawTitleCell = rawTitle.cell && typeof rawTitle.cell === 'object'
    ? rawTitle.cell as Record<string, unknown> : {};
  const defaultDivider = { type: 0, shortA: 0, doubleA: 0 };
  const grid = gridStyleFrom(params.grid);
  const ranges: SheetData['ranges'] = [];
  if (Array.isArray(params.ranges)) {
    for (const item of params.ranges) {
      if (!item || typeof item !== 'object') continue;
      const value = item as Record<string, unknown>;
      ranges.push({
        row1: integerFrom(value.row1) ?? 0,
        col1: integerFrom(value.col1) ?? 0,
        row2: integerFrom(value.row2) ?? 0,
        col2: integerFrom(value.col2) ?? 0,
        text: typeof value.text === 'string' ? value.text : '',
        style: value.style === null || value.style === undefined ? null : gridStyleFrom(value.style),
      });
    }
  }
  return {
    version: integerFrom(params.version) ?? integerFrom(row.source?.class_version) ?? 0,
    columns,
    rows,
    cells,
    origin,
    cellSize,
    scale: unitScale(row.units),
    grid,
    borderDivider: params.borderDivider === undefined ? defaultDivider : dividerStyleFrom(params.borderDivider),
    rowDivider: params.rowDivider === undefined ? defaultDivider : dividerStyleFrom(params.rowDivider),
    colDivider: params.colDivider === undefined ? defaultDivider : dividerStyleFrom(params.colDivider),
    title: {
      height: numberFrom(rawTitle.height) ?? 0,
      divider: rawTitle.divider === undefined ? defaultDivider : dividerStyleFrom(rawTitle.divider),
      cell: {
        text: typeof rawTitleCell.text === 'string' ? rawTitleCell.text : '',
        style: rawTitleCell.style === null || rawTitleCell.style === undefined
          ? null : gridStyleFrom(rawTitleCell.style),
        rangeIndex: integerFrom(rawTitleCell.rangeIndex) ?? 0,
      },
    },
    rangeCount: integerFrom(params.rangeCount) ?? 0,
    ranges,
  };
}

function gridStyleFrom(value: unknown): {
  flags: number; valueA: number; valueB: number; shortA: number; byteA: number; doubleA: number; doubleB: number; tail: number;
} {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    flags: integerFrom(source.flags) ?? 0,
    valueA: integerFrom(source.valueA) ?? 0,
    valueB: integerFrom(source.valueB) ?? 0,
    shortA: integerFrom(source.shortA) ?? 0,
    byteA: integerFrom(source.byteA) ?? 0,
    doubleA: numberFrom(source.doubleA) ?? 0,
    doubleB: numberFrom(source.doubleB) ?? 0,
    tail: integerFrom(source.tail) ?? 0,
  };
}

function dividerStyleFrom(value: unknown): { type: number; shortA: number; doubleA: number } {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    type: integerFrom(source.type) ?? 0,
    shortA: integerFrom(source.shortA) ?? 0,
    doubleA: numberFrom(source.doubleA) ?? 0,
  };
}


export function areaRedLineFromRow(row: SemanticsRow): AreaRedLineData | null {
  const params = asParams(row.params);
  const base = pointFrom(params.base);
  const subtype = integerFrom(params.subtype);
  const height = numberFrom(params.height);
  const raw = params.points;
  if (!base || subtype === null || height === null || !Array.isArray(raw)) return null;
  const points: AreaRedLineData['points'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const point = pointFrom(value.point);
    if (!point) return null;
    points.push({ point, label: typeof value.label === 'string' ? value.label : '' });
  }
  if (points.length < 3) return null;
  return {
    version: 0, base, subtype, closed: params.closed === true, height, points,
    scale: unitScale(row.units),
  };
}


export function composingFromRow(row: SemanticsRow): ComposingData | null {
  const params = asParams(row.params);
  const type = integerFrom(params.type);
  const value = numberFrom(params.value);
  const textHeight = numberFrom(params.textHeight);
  const attachment = integerFrom(params.attachment);
  const first = numbersFrom(params.first, 2);
  const second = numbersFrom(params.second, 2);
  const extrasRaw = params.extras;
  if (type === null || value === null || textHeight === null || attachment === null ||
      !first || !second || !Array.isArray(extrasRaw)) return null;
  const extras = extrasRaw.map(entry => numberFrom(entry) ?? 0);
  return {
    version: 0, type, value, textHeight, attachment,
    first: { x: first[0], y: first[1] },
    second: { x: second[0], y: second[1] },
    label: typeof params.label === 'string' ? params.label : '',
    extras, scale: unitScale(row.units),
  };
}


export function symmetryFromRow(row: SemanticsRow): SymmetryData | null {
  const params = asParams(row.params);
  const first = numbersFrom(params.first, 2);
  const second = numbersFrom(params.second, 2);
  const values = numbersFrom(params.values, 3);
  if (!first || !second || !values) return null;
  return {
    version: 0,
    first: { x: first[0], y: first[1] },
    second: { x: second[0], y: second[1] },
    values: [values[0], values[1], values[2]],
    scale: unitScale(row.units),
  };
}


export function cutFromRow(row: SemanticsRow): CutData | null {
  const params = asParams(row.params);
  const boundary = polyFrom(params.boundary);
  const type = integerFrom(params.type);
  const limbsRaw = params.limbs;
  if (!boundary || type === null || !Array.isArray(limbsRaw)) return null;
  const limbs = limbsRaw.map(value => value === true);
  return { version: 0, boundary, type, limbs, scale: unitScale(row.units) };
}
