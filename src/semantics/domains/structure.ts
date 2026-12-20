// Semantics extract/rebuild converters for structure classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { parseReinIndexDim } from '../../entities/structure/reindim.ts';
import type { ReinIndexDimData } from '../../entities/structure/reindim.ts';
import { parseStruBarBase } from '../../entities/structure/strubar.ts';
import type { StruBarData } from '../../entities/structure/strubar.ts';
import { parseStruBeam } from '../../entities/structure/strubeam.ts';
import type { StruBeamData } from '../../entities/structure/strubeam.ts';
import { parseStruHanger } from '../../entities/structure/struhanger.ts';
import type { StruHangerData } from '../../entities/structure/struhanger.ts';
import { parseStruHole } from '../../entities/structure/struhole.ts';
import type { StruHoleData } from '../../entities/structure/struhole.ts';
import { parseStruPlainNumber } from '../../entities/structure/struplainnumber.ts';
import type { StruPlainNumberData } from '../../entities/structure/struplainnumber.ts';
import { parseStruReinBar } from '../../entities/structure/strureinbar.ts';
import type { StruReinBarData } from '../../entities/structure/strureinbar.ts';
import { parseStruSectStair } from '../../entities/structure/strusectstair.ts';
import type { StruSectStairData } from '../../entities/structure/strusectstair.ts';
import { parseStruSelfBase } from '../../entities/structure/struselfbase.ts';
import type { StruSelfBaseData } from '../../entities/structure/struselfbase.ts';
import { parseStruFloorSlab } from '../../entities/structure/struslab.ts';
import type { StruFloorSlabData } from '../../entities/structure/struslab.ts';
import { parseStruStirrup } from '../../entities/structure/strustirrup.ts';
import type { StruStirrupData } from '../../entities/structure/strustirrup.ts';
import { parseStruSymbFocus } from '../../entities/structure/strusymbfocus.ts';
import type { StruSymbFocusData } from '../../entities/structure/strusymbfocus.ts';
import { parseStruSymbInsitu } from '../../entities/structure/strusymbinsitu.ts';
import type { StruSymbInsituData } from '../../entities/structure/strusymbinsitu.ts';
import { parseStruWColuSect } from '../../entities/structure/struwcolu.ts';
import type { StruWColuSectData } from '../../entities/structure/struwcolu.ts';
import { asParams, numberFrom, pointFrom, pointJson, scaleUnits, unitScale } from '../helpers.ts';
import type { ExtractedParams, SemanticsRow } from '../types.ts';


export function struReinBarSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruReinBar(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { points: data.points.map(pointJson), closed: data.closed },
    refs: [], base: 4,
  };
}


export function struReinBarFromRow(row: SemanticsRow): StruReinBarData | null {
  const params = asParams(row.params);
  const points = Array.isArray(params.points)
    ? params.points.map(pointFrom).filter((entry): entry is Point3 => entry !== null)
    : [];
  if (points.length < 2) return null;
  return { points, closed: params.closed === true, scale: unitScale(row.units) };
}


export function reinIndexDimSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseReinIndexDim(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), angle: data.angle, label: data.label },
    refs: [], base: 4,
  };
}


export function reinIndexDimFromRow(row: SemanticsRow): ReinIndexDimData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    point, angle: numberFrom(params.angle) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    scale: unitScale(row.units),
  };
}


export function struFloorSlabSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruFloorSlab(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { points: data.points.map(pointJson), bulges: data.bulges },
    refs: [], base: 4,
  };
}


export function struFloorSlabFromRow(row: SemanticsRow): StruFloorSlabData | null {
  const params = asParams(row.params);
  const points = Array.isArray(params.points)
    ? params.points.map(pointFrom).filter((entry): entry is Point3 => entry !== null)
    : [];
  const bulges = Array.isArray(params.bulges)
    ? params.bulges.filter((entry): entry is number => typeof entry === 'number')
    : [];
  if (points.length < 3) return null;
  return { points, bulges, scale: unitScale(row.units) };
}


export function struHoleSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruHole(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { points: data.points.map(pointJson), bulges: data.bulges },
    refs: [], base: 4,
  };
}


export function struHoleFromRow(row: SemanticsRow): StruHoleData | null {
  const params = asParams(row.params);
  const points = Array.isArray(params.points)
    ? params.points.map(pointFrom).filter((entry): entry is Point3 => entry !== null)
    : [];
  const bulges = Array.isArray(params.bulges)
    ? params.bulges.filter((entry): entry is number => typeof entry === 'number')
    : [];
  if (points.length === 0) return null;
  return { points, bulges, scale: unitScale(row.units) };
}


export function struStirrupSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruStirrup(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), direction: pointJson(data.direction), width: data.width, label: data.label },
    refs: [], base: 4,
  };
}


export function struStirrupFromRow(row: SemanticsRow): StruStirrupData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const direction = pointFrom(params.direction);
  if (!point || !direction) return null;
  return {
    point, direction, width: numberFrom(params.width) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    scale: unitScale(row.units),
  };
}


export function struSelfBaseSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruSelfBase(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), label: data.label, count: data.count },
    refs: [], base: 4,
  };
}


export function struSelfBaseFromRow(row: SemanticsRow): StruSelfBaseData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    point, label: typeof params.label === 'string' ? params.label : '',
    count: numberFrom(params.count) ?? 0, scale: unitScale(row.units),
  };
}


export function struSymbInsituSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruSymbInsitu(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { start: pointJson(data.start), end: pointJson(data.end) },
    refs: [], base: 4,
  };
}


export function struSymbInsituFromRow(row: SemanticsRow): StruSymbInsituData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  return { start, end, scale: unitScale(row.units) };
}


export function struSymbFocusSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruSymbFocus(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      front: pointJson(data.front), labels: data.labels,
    },
    refs: [], base: 4,
  };
}


export function struSymbFocusFromRow(row: SemanticsRow): StruSymbFocusData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const front = pointFrom(params.front);
  if (!start || !end || !front) return null;
  const labels = Array.isArray(params.labels)
    ? params.labels.filter((value): value is string => typeof value === 'string')
    : [];
  return { start, end, front, labels, scale: unitScale(row.units) };
}


export function struWColuSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruWColuSect(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), ratio: data.ratio, labels: data.labels },
    refs: [], base: 4,
  };
}


export function struWColuFromRow(row: SemanticsRow): StruWColuSectData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  const labels = Array.isArray(params.labels)
    ? params.labels.filter((value): value is string => typeof value === 'string')
    : [];
  return { point, ratio: numberFrom(params.ratio) ?? 0, labels, scale: unitScale(row.units) };
}


export function struSectStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruSectStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { start: pointJson(data.start), end: pointJson(data.end), version: data.version },
    refs: [], base: 4,
  };
}


export function struSectStairFromRow(row: SemanticsRow): StruSectStairData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  return { start, end, version: numberFrom(params.version) ?? 2, scale: unitScale(row.units) };
}


export function struBeamSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruBeam(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { start: pointJson(data.start), end: pointJson(data.end) },
    refs: [], base: 4,
  };
}


export function struBeamFromRow(row: SemanticsRow): StruBeamData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  return { start, end, scale: unitScale(row.units) };
}


export function struBarSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruBarBase(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { start: pointJson(data.start), end: pointJson(data.end), value: data.value, label: data.label },
    refs: [], base: 4,
  };
}


export function struBarFromRow(row: SemanticsRow): StruBarData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  return {
    start, end, value: numberFrom(params.value) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    scale: unitScale(row.units),
  };
}


export function struHangerSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruHanger(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      point: pointJson(data.point), height: data.height,
      direction: pointJson(data.direction), direction2: pointJson(data.direction2),
      label: data.label, width: data.width, width2: data.width2, value: data.value,
      flag: data.flag, color: data.color,
    },
    refs: [], base: 4,
  };
}


export function struHangerFromRow(row: SemanticsRow): StruHangerData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const direction = pointFrom(params.direction);
  const direction2 = pointFrom(params.direction2);
  if (!point || !direction || !direction2) return null;
  return {
    point, direction, direction2,
    height: numberFrom(params.height) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    width: numberFrom(params.width) ?? 0, width2: numberFrom(params.width2) ?? 0,
    value: numberFrom(params.value) ?? 0, flag: params.flag === true,
    color: numberFrom(params.color) ?? 0, scale: unitScale(row.units),
  };
}


export function struPlainNumberSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStruPlainNumber(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      value: data.value, angle: data.angle, label: data.label,
      flag: data.flag, color: data.color,
    },
    refs: [], base: 4,
  };
}


export function struPlainNumberFromRow(row: SemanticsRow): StruPlainNumberData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  return {
    start, end, value: numberFrom(params.value) ?? 0,
    angle: numberFrom(params.angle) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    flag: params.flag === true, color: numberFrom(params.color) ?? 0,
    scale: unitScale(row.units),
  };
}
