// Semantics extract/rebuild converters for hvac classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import { parseAirLets } from '../../entities/hvac/airlets.ts';
import type { AirLetsData } from '../../entities/hvac/airlets.ts';
import { parseDuctNode } from '../../entities/hvac/ductnode.ts';
import type { DuctNodeData } from '../../entities/hvac/ductnode.ts';
import { parseFire } from '../../entities/hvac/fire.ts';
import { parseCeilingScreen } from '../../entities/hvac/ceilingscreen.ts';
import type { CeilingScreenData } from '../../entities/hvac/ceilingscreen.ts';
import type { FireData } from '../../entities/hvac/fire.ts';
import { parseHvacDimension, parseHvacDuct, parseHvacEquipment, parseHvacFitting } from '../../entities/hvac/hvac.ts';
import type { HvacDimension, HvacEquipment, HvacFitting, HvacFittingKind } from '../../entities/hvac/hvac.ts';
import { parseRadiator } from '../../entities/hvac/radiator.ts';
import type { RadiatorData } from '../../entities/hvac/radiator.ts';
import { parseSectionPathSign } from '../../entities/hvac/sectionpathsign.ts';
import type { SectionPathSignData } from '../../entities/hvac/sectionpathsign.ts';
import { parseSlope } from '../../entities/hvac/slope.ts';
import type { SlopeData, SlopeNode } from '../../entities/hvac/slope.ts';
import { parseVentPipe } from '../../entities/hvac/ventpipe.ts';
import type { VentPipeData } from '../../entities/hvac/ventpipe.ts';
import { asParams, handleHex, integerFrom, numberFrom, numbersFrom, pointFrom, pointJson, polyFrom, polyJson, refHandle, refHandles, scaleUnits, tdSpaceFromParams, tdSpaceJson, unitScale } from '../helpers.ts';
import { equipmentBaseFromParams, equipmentBaseJson } from '../helpers.ts';
import { parseFan } from '../../entities/hvac/fan.ts';
import type { FanData } from '../../entities/hvac/fan.ts';
import { fanPrimitives } from '../../entities/hvac/fan.ts';
import { parseFloorPipe } from '../../entities/hvac/floorpipe.ts';
import type { FloorPipeData } from '../../entities/hvac/floorpipe.ts';
import { parseHvacDimensionEx } from '../../entities/hvac/hvacdimensionex.ts';
import type { HvacDimensionExData } from '../../entities/hvac/hvacdimensionex.ts';
import { parseIdentity } from '../../entities/hvac/identity.ts';
import type { IdentityData } from '../../entities/hvac/identity.ts';
import { parseHEquipment } from '../../entities/hvac/hequipment.ts';
import type { HEquipmentData } from '../../entities/hvac/hequipment.ts';
import { parseSmokeControlZone } from '../../entities/hvac/smoke-control-zone.ts';
import type { SmokeControlZoneData } from '../../entities/hvac/smoke-control-zone.ts';
import { parseIdProcessLine } from '../../entities/hvac/id-process-line.ts';
import type { IdProcessLineData } from '../../entities/hvac/id-process-line.ts';
import { parseIdDot } from '../../entities/hvac/id-dot.ts';
import type { IdDotData } from '../../entities/hvac/id-dot.ts';
import type { ExtractedParams, SemanticsRow } from '../types.ts';


export function slopeNodeJson(node: SlopeNode): Record<string, unknown> {
  return {
    elevation: node.elevation,
    boundary: polyJson(node.boundary),
    children: node.children.map(slopeNodeJson),
  };
}


export function ceilingScreenSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCeilingScreen(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, installWay: data.installWay, rigity: data.rigity,
      code: data.code, installCode: data.installCode,
      rigityCode: data.rigityCode, material: data.material,
      thickness: data.thickness, height: data.height,
      segmentLength: data.segmentLength, elevation: data.elevation,
      outline: polyJson(data.outline),
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function ceilingScreenFromRow(row: SemanticsRow): CeilingScreenData | null {
  const params = asParams(row.params);
  const version = numberFrom(params.version);
  const installWay = numberFrom(params.installWay);
  const rigity = numberFrom(params.rigity);
  const thickness = numberFrom(params.thickness);
  const height = numberFrom(params.height);
  const segmentLength = numberFrom(params.segmentLength);
  const elevation = numberFrom(params.elevation);
  if ([version, installWay, rigity, thickness, height, segmentLength, elevation].some(item => item === null)) {
    return null;
  }
  const strings = [params.code, params.installCode, params.rigityCode, params.material];
  if (strings.some(item => typeof item !== 'string')) return null;
  const raw = params.outline;
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const rawVertices = source.vertices;
  if (!Array.isArray(rawVertices)) return null;
  let outline: Poly2D | null;
  if (rawVertices.length === 0) {
    outline = { closed: source.closed !== false, vertices: [] };
  } else {
    outline = polyFrom(raw);
  }
  if (!outline) return null;
  return {
    base: 14,
    version: version!,
    saveVersion: 21,
    installWay: installWay!,
    rigity: rigity!,
    code: strings[0] as string,
    installCode: strings[1] as string,
    rigityCode: strings[2] as string,
    material: strings[3] as string,
    thickness: thickness!,
    height: height!,
    segmentLength: segmentLength!,
    elevation: elevation!,
    outline,
    scale: unitScale(row.units),
  };
}

export function ductNodeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseDuctNode(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), width: data.width, height: data.height },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function ductNodeFromRow(row: SemanticsRow): DuctNodeData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  if (!point || width === null || height === null) return null;
  return { point, width, height, version: 1, scale: unitScale(row.units) };
}


export function airLetsSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseAirLets(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { point: pointJson(data.point), radius: data.radius, label: data.label },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function airLetsFromRow(row: SemanticsRow): AirLetsData | null {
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


export function sectionPathSignSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSectionPathSign(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      direction: pointJson(data.direction), value: data.value,
      label: data.label, points: data.points.map(pointJson),
    },
    refs: [], base: 4,
  };
}


export function sectionPathSignFromRow(row: SemanticsRow): SectionPathSignData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const direction = pointFrom(params.direction);
  if (!start || !end || !direction) return null;
  const points = Array.isArray(params.points)
    ? params.points.map(pointFrom).filter((entry): entry is Point3 => entry !== null)
    : [];
  return {
    start, end, direction, value: numberFrom(params.value) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    points, scale: unitScale(row.units),
  };
}


export function fireSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseFire(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      name1: data.name1, name2: data.name2, point: pointJson(data.point),
      point2: pointJson(data.point2), direction: pointJson(data.direction),
      flag1: data.flag1, flag2: data.flag2, value1: data.value1, value2: data.value2,
      value3: data.value3, value4: data.value4, kind: data.kind, trailing: data.trailing,
    },
    refs: [], base: 4,
  };
}


export function fireFromRow(row: SemanticsRow): FireData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const point2 = pointFrom(params.point2);
  const direction = pointFrom(params.direction);
  if (!point || !point2 || !direction) return null;
  return {
    name1: typeof params.name1 === 'string' ? params.name1 : '',
    name2: typeof params.name2 === 'string' ? params.name2 : '',
    point, point2, direction,
    flag1: params.flag1 === true, flag2: params.flag2 === true,
    value1: numberFrom(params.value1) ?? 0, value2: numberFrom(params.value2) ?? 0,
    value3: numberFrom(params.value3) ?? 0, value4: numberFrom(params.value4) ?? 0,
    kind: numberFrom(params.kind) ?? 0, trailing: numberFrom(params.trailing) ?? 0,
    scale: unitScale(row.units),
  };
}


export function ventPipeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseVentPipe(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      width: data.width, height: data.height,
      sectionType: data.sectionType, ductType: data.ductType,
      bulge: data.bulge, kind: data.kind,
      verticalAngle: data.verticalAngle,
      flangeThickness: data.flangeThickness,
      flangeHead: data.flangeHead,
      ductWeight: data.ductWeight, mode: data.mode,
      calWeight: data.calWeight ?? 0,
      calFlag: data.calFlag ?? 0,
      calExtra: data.calExtra ?? 0,
      calLabel: data.calLabel ?? '',
    },
    refs: [], base: data.base ?? 4, classVersion: data.version,
  };
}


export function ventPipeFromRow(row: SemanticsRow): VentPipeData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  if (!start || !end || width === null) return null;
  const height = numberFrom(params.height) ?? width;
  const bulge = numberFrom(params.bulge) ?? 0;
  const sectionType = integerFrom(params.sectionType) ?? 0;
  const ductType = integerFrom(params.ductType)
    ?? (Math.abs(bulge) > 1e-6 ? 2 : 1);
  const kind = integerFrom(params.kind) ?? 0;
  const verticalAngle = numberFrom(params.verticalAngle) ?? 0;
  const flangeThickness = numberFrom(params.flangeThickness) ?? 0;
  const flangeHead = numberFrom(params.flangeHead) ?? 0;
  const ductWeight = numberFrom(params.ductWeight) ?? 0;
  const mode = integerFrom(params.mode) ?? 0;
  const calWeight = numberFrom(params.calWeight) ?? 0;
  const calFlag = integerFrom(params.calFlag) ?? 0;
  const calExtra = numberFrom(params.calExtra) ?? 0;
  const calLabel = typeof params.calLabel === 'string' ? params.calLabel : '';
  if (![height, bulge, verticalAngle, flangeThickness, flangeHead,
    ductWeight, calWeight, calExtra].every(Number.isFinite)) return null;
  const version = row.source?.class_version ?? 1;
  return {
    start, end, width, height, sectionType, ductType, bulge, kind,
    verticalAngle, flangeThickness, flangeHead, ductWeight, mode,
    version, scale: unitScale(row.units),
    calWeight, calFlag, calExtra, calLabel,
  };
}


export function radiatorSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const first = record.main[0] ?? 0;
  if (first >= 9 && first <= 14) return null;
  const data = parseRadiator(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end), width: data.width,
      center: pointJson(data.center ?? data.start),
      rotation: data.rotation ?? 0,
      length: data.length ?? Math.hypot(data.end.x - data.start.x, data.end.y - data.start.y),
      height: data.height ?? 0,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function radiatorFromRow(row: SemanticsRow): RadiatorData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  if (!start || !end || width === null) return null;
  const center = pointFrom(params.center) ?? {
    x: (start.x + end.x) * 0.5,
    y: (start.y + end.y) * 0.5,
    z: start.z,
  };
  const rotation = numberFrom(params.rotation) ?? Math.atan2(end.y - start.y, end.x - start.x);
  const length = numberFrom(params.length) ?? Math.hypot(end.x - start.x, end.y - start.y);
  const height = numberFrom(params.height) ?? 0;
  return {
    start, end, width, center, rotation, length, height,
    version: 1, scale: unitScale(row.units),
  };
}


export function slopeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSlope(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      values: data.values.slice(),
      flags: data.flags.slice(),
      root: slopeNodeJson(data.root),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


// ---------------------------------------------------------------------------
// HVAC rows
// ---------------------------------------------------------------------------

export function hvacDuctSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacDuct(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      width: data.width,
      height: data.height ?? data.width,
      ductType: data.ductType ?? 1,
      sectionType: data.sectionType ?? 0,
      bulge: data.bulge ?? 0,
      normal: pointJson(data.normal ?? { x: 0, y: 0, z: 1 }),
    },
    refs: [],
  };
}


export function hvacFittingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacFitting(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      kind: data.type,
      pt0: pointJson(data.pt0),
      pt1: pointJson(data.pt1),
      pt2: pointJson(data.pt2),
      pt3: pointJson(data.pt3),
      pt5: pointJson(data.pt5),
      width0: data.width0,
      width2: data.width2,
      width3: data.width3,
      width5: data.width5,
      teeStyle: data.teeStyle,
      straight: data.straight,
      bend: data.bend,
      rise: data.rise,
      extra: data.extra,
      ratio: data.ratio,
      pieces: data.pieces,
      roundStart: data.roundStart,
      roundEnd: data.roundEnd,
      axis: pointJson(data.axis),
      planar: data.planar,
      ...(data.runtime !== undefined ? { runtime: data.runtime } : {}),
      ...(data.normal ? { normal: pointJson(data.normal) } : {}),
      ...(data.height0 !== undefined ? { height0: data.height0 } : {}),
      ...(data.height2 !== undefined ? { height2: data.height2 } : {}),
      ...(data.sectionType !== undefined ? { sectionType: data.sectionType } : {}),
      ...(data.style !== undefined ? { style: data.style } : {}),
    },
    refs: [],
  };
}


export function hvacDimensionSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacDimension(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      anchor: pointJson(data.anchor),
      corner: pointJson(data.corner),
      angle: data.angle,
      height: data.height,
      scale: data.scale,
      style: data.style,
      values: data.values.slice(),
    },
    refs: [],
  };
}


export function hvacEquipmentSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacEquipment(record, reasons);
  if (!data || data.blocks.length === 0) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      origin: pointJson(data.origin),
      rotation: data.rotation,
      scale: data.scale,
      blocks: data.blocks.map(handleHex),
      ...(data.box ? { box: [data.box.along, data.box.across, data.box.height] } : {}),
    },
    refs: data.blocks.map(handle => ({ role: 'block', handle: handleHex(handle), kind: 'block' })),
  };
}


export function slopeNodeFrom(value: unknown, depth = 0): SlopeNode | null {
  if (depth > 8 || !value || typeof value !== 'object') return null;
  const params = value as Record<string, unknown>;
  const elevation = numberFrom(params.elevation);
  const boundary = polyFrom(params.boundary);
  const raw = params.children;
  if (elevation === null || !boundary || !Array.isArray(raw)) return null;
  const children: SlopeNode[] = [];
  for (const item of raw) {
    const child = slopeNodeFrom(item, depth + 1);
    if (!child) return null;
    children.push(child);
  }
  return { elevation, boundary, children };
}


export function slopeFromRow(row: SemanticsRow): SlopeData | null {
  const params = asParams(row.params);
  const values = numbersFrom(params.values, 3);
  const flagsRaw = params.flags;
  const root = slopeNodeFrom(params.root);
  if (!values || !Array.isArray(flagsRaw) || flagsRaw.length !== 3 || !root) return null;
  return {
    version: 0,
    values: [values[0], values[1], values[2]],
    flags: [flagsRaw[0] === true, flagsRaw[1] === true, flagsRaw[2] === true],
    root,
    scale: unitScale(row.units),
  };
}


// ---------------------------------------------------------------------------
// HVAC rows → builder value types
// ---------------------------------------------------------------------------

export const HVAC_KINDS: readonly HvacFittingKind[] = ['flange', 'reducer', 'elbow', 'tee', 'cross', 'offset'];


export function hvacEquipmentFromRow(row: SemanticsRow): HvacEquipment | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const rotation = numberFrom(params.rotation);
  const scale = numberFrom(params.scale) ?? 1;
  const blocks = refHandles(row.refs, 'block');
  if (!origin || rotation === null || blocks.length === 0 || !(scale > 0)) return null;
  const boxRaw = params.box;
  const box = Array.isArray(boxRaw) && boxRaw.length === 3
    ? numbersFrom(boxRaw, 3)
    : null;
  const boxData = box && box[0] > 0 && box[1] > 0 && box[2] > 0
    ? { along: box[0], across: box[1], height: box[2] }
    : undefined;
  return { origin, rotation, scale, blocks, ...(boxData ? { box: boxData } : {}) };
}


export function hvacDuctFromRow(row: SemanticsRow): {
  start: Point3; end: Point3; width: number; height: number;
  ductType: number; sectionType: number; bulge: number; normal: Point3;
} | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  if (!start || !end || width === null || !(width > 0)) return null;
  const height = numberFrom(params.height) ?? width;
  const ductType = integerFrom(params.ductType) ?? 1;
  const sectionType = integerFrom(params.sectionType) ?? 0;
  const bulge = numberFrom(params.bulge) ?? 0;
  const normal = pointFrom(params.normal) ?? { x: 0, y: 0, z: 1 };
  if (!(height > 0) || ![height, ductType, sectionType, bulge].every(Number.isFinite)) {
    return null;
  }
  return { start, end, width, height, ductType, sectionType, bulge, normal };
}


export function hvacFittingFromRow(row: SemanticsRow): HvacFitting | null {
  const params = asParams(row.params);
  const kind = params.kind;
  if (typeof kind !== 'string' || !HVAC_KINDS.includes(kind as HvacFittingKind)) return null;
  const pt0 = pointFrom(params.pt0);
  const pt1 = pointFrom(params.pt1);
  const pt2 = pointFrom(params.pt2);
  const pt3 = pointFrom(params.pt3);
  const pt5 = pointFrom(params.pt5);
  const axis = pointFrom(params.axis);
  if (!pt0 || !pt1 || !pt2 || !pt3 || !pt5 || !axis) return null;
  const normal = params.normal !== undefined ? pointFrom(params.normal) : undefined;
  const runtime = params.runtime !== undefined ? integerFrom(params.runtime) ?? undefined : undefined;
  const height0 = params.height0 !== undefined ? numberFrom(params.height0) ?? undefined : undefined;
  const height2 = params.height2 !== undefined ? numberFrom(params.height2) ?? undefined : undefined;
  const sectionType = params.sectionType !== undefined ? integerFrom(params.sectionType) ?? undefined : undefined;
  const style = params.style !== undefined ? integerFrom(params.style) ?? undefined : undefined;
  return {
    type: kind as HvacFittingKind,
    pt0,
    pt1,
    pt2,
    pt3,
    pt5,
    width0: numberFrom(params.width0) ?? 0,
    width2: numberFrom(params.width2) ?? 0,
    width3: numberFrom(params.width3) ?? 0,
    width5: numberFrom(params.width5) ?? 0,
    teeStyle: integerFrom(params.teeStyle) ?? 1,
    straight: numberFrom(params.straight) ?? 50,
    bend: numberFrom(params.bend) ?? 0,
    rise: numberFrom(params.rise) ?? 0,
    extra: numberFrom(params.extra) ?? 0,
    ratio: numberFrom(params.ratio) ?? 0,
    pieces: integerFrom(params.pieces) ?? 0,
    roundStart: params.roundStart === true,
    roundEnd: params.roundEnd === true,
    axis,
    planar: params.planar !== false,
    ...(runtime !== undefined ? { runtime } : {}),
    ...(normal ? { normal } : {}),
    ...(height0 !== undefined ? { height0 } : {}),
    ...(height2 !== undefined ? { height2 } : {}),
    ...(sectionType !== undefined ? { sectionType } : {}),
    ...(style !== undefined ? { style } : {}),
  };
}


export function hvacDimensionFromRow(row: SemanticsRow): HvacDimension | null {
  const params = asParams(row.params);
  const anchor = pointFrom(params.anchor);
  const corner = pointFrom(params.corner);
  const height = numberFrom(params.height);
  const scale = numberFrom(params.scale);
  const style = integerFrom(params.style);
  if (!anchor || !corner || height === null || !(height > 0) || scale === null || !(scale > 0)) return null;
  if (style !== 0 && style !== 1 && style !== 4) return null;
  const rawValues = params.values;
  if (!Array.isArray(rawValues) || rawValues.length !== 4) return null;
  const values: string[] = [];
  for (const value of rawValues) {
    if (typeof value !== 'string') return null;
    values.push(value);
  }
  return {
    anchor,
    corner,
    angle: numberFrom(params.angle) ?? 0,
    height,
    scale,
    style,
    values,
  };
}

export function fanSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseFan(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.base.scale),
    params: {
      ...equipmentBaseJson(data.base),
      values: data.values.slice(),
      classVersion: data.classVersion,
      dataVersion: data.dataVersion,
    },
    refs: [], base: data.base14, classVersion: data.classVersion,
  };
}

export function fanFromRow(row: SemanticsRow): FanData | null {
  const params = asParams(row.params);
  const base = equipmentBaseFromParams(params, unitScale(row.units));
  if (!base) return null;
  const values = numbersFrom(params.values, 4);
  if (!values) return null;
  return {
    base, values,
    classVersion: integerFrom(params.classVersion) ?? integerFrom(row.source.class_version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    base14: row.source.tch_base ?? 14,
  };
}

export function floorPipeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseFloorPipe(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version,
      dataVersion: data.dataVersion,
      start: pointJson(data.start), end: pointJson(data.end),
      double1: data.double1,
      ushort1: data.ushort1, ushort2: data.ushort2,
      doubles1: data.doubles1.slice(),
      doubles2: data.doubles2.slice(),
      bool1: data.bool1,
      double2: data.double2,
      ushort3: data.ushort3,
      doubles3: data.doubles3.slice(),
      bool2: data.bool2,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function floorPipeFromRow(row: SemanticsRow): FloorPipeData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!start || !end) return null;
  const n = (value: unknown): number => numberFrom(value) ?? 0;
  const list = (value: unknown, count: number): number[] | null =>
    Array.isArray(value) && value.length === count
      ? value.map(entry => numberFrom(entry) ?? 0)
      : null;
  const doubles1 = list(params.doubles1, 4) ?? [0, 0, 0, 0];
  const doubles2 = list(params.doubles2, 2) ?? [0, 0];
  const doubles3 = list(params.doubles3, 2) ?? [0, 0];
  return {
    version: integerFrom(params.version) ?? 5,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    start, end,
    double1: n(params.double1),
    ushort1: integerFrom(params.ushort1) ?? 0,
    ushort2: integerFrom(params.ushort2) ?? 0,
    doubles1, doubles2,
    bool1: params.bool1 === true,
    double2: n(params.double2),
    ushort3: integerFrom(params.ushort3) ?? 0,
    doubles3,
    bool2: params.bool2 === true,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function hvacDimensionExSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacDimensionEx(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { version: data.version },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function hvacDimensionExFromRow(row: SemanticsRow): HvacDimensionExData | null {
  const params = asParams(row.params);
  return {
    version: integerFrom(params.version) ?? 1,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function identitySemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseIdentity(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      position: pointJson(data.position), double1: data.double1,
      ushorts: data.ushorts.slice(), doubles: data.doubles.slice(),
      flags: data.flags.slice(), label: data.label,
      scaleFactor: data.scaleFactor,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function identityFromRow(row: SemanticsRow): IdentityData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  if (!position) return null;
  const ushorts = numbersFrom(params.ushorts, 8) ?? [0, 0, 0, 0, 0, 0, 0, 0];
  const doubles = numbersFrom(params.doubles, 4) ?? [0, 0, 0, 0];
  const flags = Array.isArray(params.flags)
    ? params.flags.map(value => value === true)
    : [false, false, false, false, false, false];
  return {
    version: integerFrom(params.version) ?? 4,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    position,
    double1: numberFrom(params.double1) ?? 0,
    ushorts, doubles, flags,
    label: typeof params.label === 'string' ? params.label : '',
    scaleFactor: numberFrom(params.scaleFactor) ?? 1,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function hEquipmentSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHEquipment(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.base.scale),
    params: {
      ...equipmentBaseJson(data.base),
      classVersion: data.classVersion,
    },
    refs: [], base: data.base14, classVersion: data.classVersion,
  };
}

export function hEquipmentFromRow(row: SemanticsRow): HEquipmentData | null {
  const params = asParams(row.params);
  const base = equipmentBaseFromParams(params, unitScale(row.units));
  if (!base) return null;
  return {
    base,
    classVersion: integerFrom(params.classVersion) ?? 2,
    base14: row.source.tch_base ?? 14,
  };
}

export function smokeControlZoneSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSmokeControlZone(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      space: tdSpaceJson(data.space),
      version: data.version, dataVersion: data.dataVersion,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function smokeControlZoneFromRow(row: SemanticsRow): SmokeControlZoneData | null {
  const params = asParams(row.params);
  const space = tdSpaceFromParams(params.space, unitScale(row.units));
  if (!space) return null;
  return {
    space,
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function idProcessLineSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseIdProcessLine(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      flag: data.flag, mode: data.mode,
      points: [pointJson(data.points[0]), pointJson(data.points[1])],
    },
    refs: [
      { role: 'idprocessline_handle1', handle: handleHex(data.handles[0]), kind: 'entity' },
      { role: 'idprocessline_handle2', handle: handleHex(data.handles[1]), kind: 'entity' },
      { role: 'idprocessline_handle3', handle: handleHex(data.handles[2]), kind: 'entity' },
    ],
    base: data.base, classVersion: data.version,
  };
}

export function idProcessLineFromRow(row: SemanticsRow): IdProcessLineData | null {
  const params = asParams(row.params);
  const first = pointFrom(params.points && Array.isArray(params.points) ? params.points[0] : null);
  const second = pointFrom(params.points && Array.isArray(params.points) ? params.points[1] : null);
  if (!first || !second) return null;
  const handles3: [bigint, bigint, bigint] = [
    refHandles(row.refs, 'idprocessline_handle1')[0] ?? 0n,
    refHandles(row.refs, 'idprocessline_handle2')[0] ?? 0n,
    refHandles(row.refs, 'idprocessline_handle3')[0] ?? 0n,
  ];
  return {
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    handles: handles3,
    flag: params.flag === true,
    mode: integerFrom(params.mode) ?? 0,
    points: [first, second],
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function idDotSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseIdDot(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      point1: pointJson(data.point1), point2: pointJson(data.point2),
      flag: data.flag, label: data.label, value: data.value, mode: data.mode,
    },
    refs: [
      { role: 'iddot_handle1', handle: handleHex(data.handle1), kind: 'entity' },
      { role: 'iddot_hardpointer', handle: handleHex(data.hardPointer), kind: 'entity' },
    ],
    base: data.base, classVersion: data.version,
  };
}

export function idDotFromRow(row: SemanticsRow): IdDotData | null {
  const params = asParams(row.params);
  const point1 = pointFrom(params.point1);
  const point2 = pointFrom(params.point2);
  if (!point1 || !point2) return null;
  const handle1 = refHandle(row.refs, 'iddot_handle1');
  const hardPointer = refHandle(row.refs, 'iddot_hardpointer');
  return {
    version: integerFrom(params.version) ?? 3,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point1, handle1, point2,
    flag: params.flag === true,
    label: typeof params.label === 'string' ? params.label : '',
    value: integerFrom(params.value) ?? 0,
    hardPointer,
    mode: integerFrom(params.mode) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}
