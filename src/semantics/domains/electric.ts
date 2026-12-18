// Semantics extract/rebuild converters for electric classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { parseCableTray } from '../../entities/electric/cabletray.ts';
import type { CableTrayData } from '../../entities/electric/cabletray.ts';
import { parseEEquipment } from '../../entities/electric/eequipment.ts';
import type { EEquipmentData } from '../../entities/electric/eequipment.ts';
import { parseEFitting } from '../../entities/electric/efit.ts';
import type { EFittingData } from '../../entities/electric/efit.ts';
import { parseNetShelf } from '../../entities/electric/netshelf.ts';
import type { NetShelfData } from '../../entities/electric/netshelf.ts';
import { parseWireDim } from '../../entities/electric/wiredim.ts';
import type { WireDimData } from '../../entities/electric/wiredim.ts';
import { parseWireDim2 } from '../../entities/electric/wiredim2.ts';
import type { WireDim2Data } from '../../entities/electric/wiredim2.ts';
import { parseCableDim } from '../../entities/electric/cabledim.ts';
import type { CableDimData } from '../../entities/electric/cabledim.ts';
import { parseEquRelativeDim } from '../../entities/electric/equrelativedim.ts';
import type { EquRelativeDimData } from '../../entities/electric/equrelativedim.ts';
import { asParams, integerFrom, numberFrom, numbersFrom, pointFrom, pointJson, scaleUnits, unitScale } from '../helpers.ts';
import type { ExtractedParams, SemanticsRow } from '../types.ts';


export function wireDim2Semantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWireDim2(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      points: data.points.map(pointJson),
      flags: data.flags.slice(),
      values: data.values.slice(),
      labels: data.labels.slice(),
      labelsExtra: data.labelsExtra.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function cableTraySemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCableTray(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      items: data.items,
      segment: data.segment ?? null,
      start: data.start ? pointJson(data.start) : null,
      end: data.end ? pointJson(data.end) : null,
      width: data.width ?? null,
      height: data.height ?? null,
      elevation: data.elevation ?? null,
      normal: data.normal ? pointJson(data.normal) : null,
      style: data.style ?? null,
      cover: data.cover ?? null,
      segLen: data.segLen ?? null,
      segShow: data.segShow ?? null,
      showCenterLine: data.showCenterLine ?? null,
      edgeWidth: data.edgeWidth ?? null,
      edgeWeight: data.edgeWeight ?? null,
      tcable: data.tcable ?? null,
      corner: data.corner ?? null,
      type: data.type ?? '',
    },
    refs: [], base: 5, classVersion: data.version,
  };
}


export function cableTrayFromRow(row: SemanticsRow): CableTrayData | null {
  const params = asParams(row.params);
  const raw = params.items;
  if (!Array.isArray(raw)) return null;
  const items: CableTrayData['items'] = [];
  for (const item of raw) {
    if (!Array.isArray(item)) return null;
    const points = item.map(pointFrom);
    if (points.some(point => point === null)) return null;
    items.push(points as NonNullable<typeof points[number]>[]);
  }
  let segment: CableTrayData['segment'];
  const rawSegment = params.segment;
  if (rawSegment && typeof rawSegment === 'object') {
    const seg = rawSegment as Record<string, unknown>;
    const start = pointFrom(seg.start);
    const end = pointFrom(seg.end);
    const width = numberFrom(seg.width);
    if (start && end && width !== null) segment = { start, end, width };
  }
  const start = pointFrom(params.start) ?? segment?.start;
  const end = pointFrom(params.end) ?? segment?.end;
  const width = numberFrom(params.width) ?? segment?.width;
  const height = numberFrom(params.height);
  const normal = pointFrom(params.normal);
  const style = numberFrom(params.style);
  const cover = numberFrom(params.cover);
  const segLen = numberFrom(params.segLen);
  const segShow = numberFrom(params.segShow);
  const showCenterLine = numberFrom(params.showCenterLine);
  const edgeWidth = numberFrom(params.edgeWidth);
  const edgeWeight = numberFrom(params.edgeWeight);
  const tcable = numberFrom(params.tcable);
  const corner = numberFrom(params.corner);
  const type = typeof params.type === 'string' && params.type.length > 0 ? params.type : undefined;
  return {
    version: 1, items, scale: unitScale(row.units), segment,
    start: start ?? undefined, end: end ?? undefined,
    width: width ?? undefined, height: height ?? undefined,
    elevation: numberFrom(params.elevation) ?? undefined,
    normal: normal ?? undefined,
    style: style ?? undefined, cover: cover ?? undefined,
    segLen: segLen ?? undefined, segShow: segShow ?? undefined,
    showCenterLine: showCenterLine ?? undefined,
    edgeWidth: edgeWidth ?? undefined, edgeWeight: edgeWeight ?? undefined,
    tcable: tcable ?? undefined, corner: corner ?? undefined, type,
  };
}


export function eFittingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEFitting(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      mid: pointJson(data.mid), length: data.length, width: data.width,
      direction: [data.direction.x, data.direction.y],
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function eFittingFromRow(row: SemanticsRow): EFittingData | null {
  const params = asParams(row.params);
  const mid = pointFrom(params.mid);
  const length = numberFrom(params.length);
  const width = numberFrom(params.width);
  const directionRaw = params.direction;
  if (!mid || length === null || width === null ||
      !Array.isArray(directionRaw) || directionRaw.length !== 2) return null;
  const dx = numberFrom(directionRaw[0]);
  const dy = numberFrom(directionRaw[1]);
  if (dx === null || dy === null) return null;
  return {
    mid, length, width, direction: { x: dx, y: dy },
    scale: unitScale(row.units),
  };
}


export function eEquipmentSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEEquipment(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      width: data.width, height: data.height,
    },
    refs: [], base: 6, classVersion: 1,
  };
}


export function eEquipmentFromRow(row: SemanticsRow): EEquipmentData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  if (!start || !end || width === null || height === null) return null;
  return { start, end, width, height, scale: unitScale(row.units) };
}


export function wireDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWireDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      points: data.points.map(pointJson),
      flag: data.flag,
      values: data.values.slice(),
      labels: data.labels.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function netShelfSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseNetShelf(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      width: data.width,
      height: data.height,
      flag: data.flag,
      points: data.points.map(pointJson),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function wireDim2FromRow(row: SemanticsRow): WireDim2Data | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const values = numbersFrom(params.values, 3);
  const labelsRaw = params.labels;
  const flagsRaw = params.flags;
  const pointsRaw = params.points;
  if (!start || !end || !values || !Array.isArray(labelsRaw) || labelsRaw.length !== 2 ||
      !Array.isArray(flagsRaw) || flagsRaw.length !== 2 || !Array.isArray(pointsRaw)) return null;
  const points: Point3[] = [];
  for (const item of pointsRaw) {
    const point = pointFrom(item);
    if (!point) return null;
    points.push(point);
  }
  const extra = Array.isArray(params.labelsExtra)
    ? params.labelsExtra.map(entry => (typeof entry === 'string' ? entry : '')) : [];
  return {
    version: 0, start, end, points,
    flags: [flagsRaw[0] === true, flagsRaw[1] === true],
    values: [values[0], values[1], values[2]],
    labels: [
      typeof labelsRaw[0] === 'string' ? labelsRaw[0] : '',
      typeof labelsRaw[1] === 'string' ? labelsRaw[1] : '',
    ],
    labelsExtra: extra,
    scale: unitScale(row.units),
  };
}


export function wireDimFromRow(row: SemanticsRow): WireDimData | null {
  const params = asParams(row.params);
  const rawPoints = params.points;
  const values = numbersFrom(params.values, 3);
  const labelsRaw = params.labels;
  if (!Array.isArray(rawPoints) || rawPoints.length !== 3 || !values ||
      !Array.isArray(labelsRaw) || labelsRaw.length !== 2) return null;
  const points: Point3[] = [];
  for (const item of rawPoints) {
    const point = pointFrom(item);
    if (!point) return null;
    points.push(point);
  }
  return {
    version: 0,
    points: [points[0], points[1], points[2]],
    flag: params.flag === true,
    values: [values[0], values[1], values[2]],
    labels: [
      typeof labelsRaw[0] === 'string' ? labelsRaw[0] : '',
      typeof labelsRaw[1] === 'string' ? labelsRaw[1] : '',
    ],
    scale: unitScale(row.units),
  };
}


export function netShelfFromRow(row: SemanticsRow): NetShelfData | null {
  const params = asParams(row.params);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  const raw = params.points;
  if (width === null || height === null || !Array.isArray(raw)) return null;
  const points = [];
  for (const item of raw) {
    const point = pointFrom(item);
    if (!point) return null;
    points.push(point);
  }
  if (points.length < 2) return null;
  return {
    version: 0, width, height, flag: params.flag === true, points,
    scale: unitScale(row.units),
  };
}

export function cableDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCableDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      double1: data.double1, double2: data.double2,
      start: pointJson(data.start), end: pointJson(data.end),
      direction: pointJson(data.direction),
      double3: data.double3, double4: data.double4,
      ushorts: data.ushorts.slice(),
      label1: data.label1, label2: data.label2,
      ushort1: data.ushort1, ushort2: data.ushort2,
      double5: data.double5, label3: data.label3,
      values: data.values.slice(), label4: data.label4,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function cableDimFromRow(row: SemanticsRow): CableDimData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const direction = pointFrom(params.direction);
  if (!start || !end || !direction) return null;
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  return {
    version: integerFrom(params.version) ?? 6,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    double1: n(params.double1), double2: n(params.double2),
    start, end, direction,
    double3: n(params.double3), double4: n(params.double4),
    ushorts: numbersFrom(params.ushorts, 5) ?? [0, 0, 0, 0, 0],
    label1: typeof params.label1 === 'string' ? params.label1 : '',
    label2: typeof params.label2 === 'string' ? params.label2 : '',
    ushort1: integerFrom(params.ushort1) ?? 0,
    ushort2: integerFrom(params.ushort2) ?? 0,
    double5: n(params.double5),
    label3: typeof params.label3 === 'string' ? params.label3 : '',
    values: Array.isArray(params.values)
      ? params.values.map(entry => numberFrom(entry) ?? 0)
      : [],
    label4: typeof params.label4 === 'string' ? params.label4 : '',
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function equRelativeDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEquRelativeDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {}, refs: [], base: data.base, classVersion: 0,
  };
}

export function equRelativeDimFromRow(row: SemanticsRow): EquRelativeDimData | null {
  return {
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}
