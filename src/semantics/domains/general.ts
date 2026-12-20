// Semantics extract/rebuild converters for general classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Poly2D, Poly2DVertex } from '../../core/poly2d.ts';
import { parseCamera } from '../../entities/general/camera.ts';
import type { CameraData } from '../../entities/general/camera.ts';
import { parseCurveMeshPlain } from '../../entities/general/curve-mesh-plain.ts';
import type { CurveMeshPlainData } from '../../entities/general/curve-mesh-plain.ts';
import { parseCurveMesh } from '../../entities/general/curve-mesh.ts';
import type { CurveMeshData } from '../../entities/general/curve-mesh.ts';
import { parseKatana } from '../../entities/general/katana.ts';
import type { KatanaData } from '../../entities/general/katana.ts';
import { parsePolyCurve } from '../../entities/general/polycurve.ts';
import type { PolyCurveData } from '../../entities/general/polycurve.ts';
import { parsePolyMesh } from '../../entities/general/polymesh.ts';
import type { MeshVertex, PolyMeshData } from '../../entities/general/polymesh.ts';
import { parsePolyMesh2 } from '../../entities/general/polymesh2.ts';
import type { PolyMesh2Data } from '../../entities/general/polymesh2.ts';
import { parseRect } from '../../entities/general/rect.ts';
import type { RectData } from '../../entities/general/rect.ts';
import { parseRegion } from '../../entities/general/region.ts';
import type { RegionData } from '../../entities/general/region.ts';
import { parseStake } from '../../entities/general/stake.ts';
import type { StakeData } from '../../entities/general/stake.ts';
import { parseInterfacesBase } from '../../entities/general/interfaces-base.ts';
import type { InterfacesBaseData, InterfacesBaseKind } from '../../entities/general/interfaces-base.ts';
import { parseIndexInsight } from '../../entities/general/index-insight.ts';
import type { IndexInsightData } from '../../entities/general/index-insight.ts';
import { parseEdgeComp } from '../../entities/general/edge-comp.ts';
import type { EdgeCompData } from '../../entities/general/edge-comp.ts';
import { asParams, handleHex, integerFrom, numberFrom, numbersFrom, pointFrom, pointJson, polyFrom, polyJson, readMeshVertices, scaleUnits, unitScale } from '../helpers.ts';
import type { ExtractedParams, SemanticsRow, SemanticsSource } from '../types.ts';


export function katanaSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseKatana(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start), end: pointJson(data.end),
      third: pointJson(data.third), length: data.length,
    },
    refs: [], base: 4,
  };
}


export function katanaFromRow(row: SemanticsRow): KatanaData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const third = pointFrom(params.third);
  if (!start || !end || !third) return null;
  return { start, end, third, length: numberFrom(params.length) ?? 0, scale: unitScale(row.units) };
}


export function stakeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStake(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      point: pointJson(data.point), direction: pointJson(data.direction), label: data.label,
      stakeType: data.stakeType ?? 0, labelPlace: data.labelPlace ?? 1,
      textHeight: data.textHeight ?? 3, lineLength: data.lineLength ?? 7.5,
      lineWidth: data.lineWidth ?? 1, angle: data.angle ?? 0,
    },
    refs: [], base: 4, classVersion: data.version,
  };
}


export function stakeFromRow(row: SemanticsRow): StakeData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const direction = pointFrom(params.direction);
  if (!point || !direction) return null;
  return {
    point, direction,
    label: typeof params.label === 'string' ? params.label : '',
    version: 1, scale: unitScale(row.units),
    stakeType: numberFrom(params.stakeType) ?? 0,
    labelPlace: numberFrom(params.labelPlace) ?? 1,
    textHeight: numberFrom(params.textHeight) ?? 3,
    lineLength: numberFrom(params.lineLength) ?? 7.5,
    lineWidth: numberFrom(params.lineWidth) ?? 1,
    angle: numberFrom(params.angle) ?? 0,
  };
}


export function cameraSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCamera(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      position: pointJson(data.position),
      target: pointJson(data.target),
      flag: data.flag,
      values: data.values.slice(),
      tail: data.tail,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function regionSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRegion(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      boundary: polyJson(data.boundary),
      labels: data.labels.slice(),
      values: data.values.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function curveMeshPlainSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCurveMeshPlain(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      flags: data.flags,
      normal: pointJson(data.normal),
      closed: data.closed,
      vertices: data.vertices.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
      })),
      point: [data.point.x, data.point.y],
      outline: data.outline ? polyJson(data.outline) : null,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function polyMesh2Semantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePolyMesh2(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      base: {
        closed: data.base.closed,
        vertices: data.base.vertices.map(vertex => ({
          x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
        })),
        normal: pointJson(data.base.normal),
      },
      helpers: {
        byteA: data.helpers.byteA,
        point: [data.helpers.point.x, data.helpers.point.y],
        outline: polyJson(data.helpers.outline),
      },
      polygons: data.polygons.map(polygon => polygon.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
      }))),
      doubles: data.doubles.slice(),
      points: data.points.map(pointJson),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function polyMeshSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePolyMesh(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      polygons: data.polygons.map(polygon => polygon.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
      }))),
      doubles: data.doubles.slice(),
      points: data.points.map(pointJson),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function rectSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRect(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      type: data.type,
      base: pointJson(data.base),
      width: data.width,
      height: data.height,
      rotation: data.rotation,
      spare: data.spare,
      normal: pointJson(data.normal),
      tail: data.tail,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function polyCurveSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePolyCurve(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      closed: data.closed,
      vertices: data.vertices.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
      })),
      normal: pointJson(data.normal),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


// ---------------------------------------------------------------------------
// Curve mesh rows
// ---------------------------------------------------------------------------

export function curveMeshSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCurveMesh(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      points: data.points.map(pointJson),
      bulges: data.bulges.slice(),
      closed: data.closed,
    },
    refs: [],
    classVersion: data.version,
  };
}


export function cameraFromRow(row: SemanticsRow): CameraData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const target = pointFrom(params.target);
  const flag = integerFrom(params.flag);
  const values = numbersFrom(params.values, 3);
  const tail = integerFrom(params.tail);
  if (!position || !target || flag === null || !values || tail === null) return null;
  return {
    version: 0, position, target, flag,
    values: [values[0], values[1], values[2]], tail,
    scale: unitScale(row.units),
  };
}


export function regionFromRow(row: SemanticsRow): RegionData | null {
  const params = asParams(row.params);
  const boundary = polyFrom(params.boundary);
  const values = numbersFrom(params.values, 3);
  const labelsRaw = params.labels;
  if (!boundary || !values || !Array.isArray(labelsRaw) || labelsRaw.length !== 2) return null;
  return {
    version: 0, boundary,
    labels: [
      typeof labelsRaw[0] === 'string' ? labelsRaw[0] : '',
      typeof labelsRaw[1] === 'string' ? labelsRaw[1] : '',
    ],
    values: [values[0], values[1], values[2]],
    scale: unitScale(row.units),
  };
}


export function curveMeshPlainFromRow(row: SemanticsRow): CurveMeshPlainData | null {
  const params = asParams(row.params);
  const normal = pointFrom(params.normal);
  const raw = params.vertices;
  const point = numbersFrom(params.point, 2);
  const outline = params.outline ? polyFrom(params.outline) : null;
  if (!normal || !Array.isArray(raw) || !point || (params.outline && !outline)) return null;
  const vertices = readMeshVertices(raw);
  if (!vertices) return null;
  return {
    version: 0,
    flags: integerFrom(params.flags) ?? 0,
    normal,
    closed: params.closed === true,
    vertices,
    point: { x: point[0], y: point[1] },
    outline,
    scale: unitScale(row.units),
  };
}


export function polyMesh2FromRow(row: SemanticsRow): PolyMesh2Data | null {
  const params = asParams(row.params);
  const baseRaw = params.base;
  const helpersRaw = params.helpers;
  if (!baseRaw || typeof baseRaw !== 'object' || !helpersRaw || typeof helpersRaw !== 'object') {
    return null;
  }
  const baseParams = baseRaw as Record<string, unknown>;
  const helperParams = helpersRaw as Record<string, unknown>;
  const baseVertices = readMeshVertices(baseParams.vertices);
  const normal = pointFrom(baseParams.normal);
  const helperPoint = numbersFrom(helperParams.point, 2);
  const helperOutline = polyFrom(helperParams.outline);
  if (!baseVertices || !normal || !helperPoint || !helperOutline) return null;
  const polygonsRaw = params.polygons;
  if (!Array.isArray(polygonsRaw)) return null;
  const polygons: MeshVertex[][] = [];
  for (const raw of polygonsRaw) {
    const polygon = readMeshVertices(raw);
    if (!polygon) return null;
    polygons.push(polygon);
  }
  const doubles = Array.isArray(params.doubles)
    ? params.doubles.map(entry => numberFrom(entry) ?? 0) : [];
  const points = Array.isArray(params.points)
    ? params.points.map(entry => pointFrom(entry)).filter((point): point is Point3 => point !== null)
    : [];
  return {
    base: {
      version: 0,
      closed: baseParams.closed === true,
      vertices: baseVertices,
      normal,
      scale: unitScale(row.units),
    },
    version: 0,
    helpers: {
      byteA: integerFrom(helperParams.byteA) ?? 0,
      point: { x: helperPoint[0], y: helperPoint[1] },
      outline: helperOutline,
    },
    polygons, doubles, points,
    scale: unitScale(row.units),
  };
}


export function polyMeshFromRow(row: SemanticsRow): PolyMeshData | null {
  const params = asParams(row.params);
  const rawPolygons = params.polygons;
  if (!Array.isArray(rawPolygons)) return null;
  const polygons: PolyMeshData['polygons'] = [];
  for (const raw of rawPolygons) {
    if (!Array.isArray(raw)) return null;
    const polygon: PolyMeshData['polygons'][number] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') return null;
      const value = item as Record<string, unknown>;
      const x = numberFrom(value.x);
      const y = numberFrom(value.y);
      const z = numberFrom(value.z);
      if (x === null || y === null || z === null) return null;
      polygon.push({ x, y, z, bulge: numberFrom(value.bulge) ?? 0 });
    }
    polygons.push(polygon);
  }
  const doubles = Array.isArray(params.doubles)
    ? params.doubles.map(entry => numberFrom(entry) ?? 0) : [];
  const points = Array.isArray(params.points)
    ? params.points.map(entry => pointFrom(entry)).filter((point): point is Point3 => point !== null)
    : [];
  return { version: 0, polygons, doubles, points, scale: unitScale(row.units) };
}


export function rectFromRow(row: SemanticsRow): RectData | null {
  const params = asParams(row.params);
  const type = integerFrom(params.type);
  const base = pointFrom(params.base);
  const normal = pointFrom(params.normal);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  const rotation = numberFrom(params.rotation);
  const spare = numberFrom(params.spare);
  const tail = integerFrom(params.tail);
  if (type === null || !base || !normal || width === null || height === null ||
      rotation === null || spare === null || tail === null) return null;
  return { version: 0, type, base, width, height, rotation, spare, normal, tail, scale: unitScale(row.units) };
}


export function polyCurveFromRow(row: SemanticsRow): PolyCurveData | null {
  const params = asParams(row.params);
  const normal = pointFrom(params.normal);
  const raw = params.vertices;
  if (!normal || !Array.isArray(raw)) return null;
  const vertices: PolyCurveData['vertices'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    const z = numberFrom(value.z);
    if (x === null || y === null || z === null) return null;
    vertices.push({ x, y, z, bulge: numberFrom(value.bulge) ?? 0 });
  }
  if (vertices.length < 2) return null;
  return { version: 0, closed: params.closed === true, vertices, normal, scale: unitScale(row.units) };
}


export function curveMeshFromRow(row: SemanticsRow): CurveMeshData | null {
  const params = asParams(row.params);
  const rawPoints = params.points;
  const rawBulges = params.bulges;
  if (!Array.isArray(rawPoints) || !Array.isArray(rawBulges)) return null;
  if (rawPoints.length !== rawBulges.length || rawPoints.length < 3) return null;
  const points: Point3[] = [];
  const bulges: number[] = [];
  for (const raw of rawPoints) {
    const point = pointFrom(raw);
    if (!point) return null;
    points.push(point);
  }
  for (const raw of rawBulges) {
    const bulge = numberFrom(raw);
    if (bulge === null) return null;
    bulges.push(bulge);
  }
  const source = row.source as SemanticsSource | undefined;
  return {
    points,
    bulges,
    closed: params.closed === true,
    version: typeof source?.class_version === 'number' ? source.class_version : 0,
  };
}

function interfacesKind(className: string): InterfacesBaseKind | null {
  switch (className) {
    case 'TCH_INTERFACESOBJ': return 'interfaces';
    case 'TCH_DBEQUIPMENTBASE': return 'equipment';
    case 'TCH_DBFITTINGBASE': return 'fitting';
    case 'TCH_DBPARTBASE': return 'part';
    default: return null;
  }
}

export function interfacesBaseSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const kind = interfacesKind(record.className);
  if (!kind) return null;
  const data = parseInterfacesBase(record, reasons, kind);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      kind: data.kind,
      version: data.version, dataVersion: data.dataVersion,
      handleA: handleHex(data.handleA), handleB: handleHex(data.handleB),
      fieldByte: data.fieldByte, fieldShort: data.fieldShort,
      subVersion: data.subVersion, subDataVersion: data.subDataVersion,
      subHandle: handleHex(data.subHandle),
      extraVersion: data.extraVersion, extraValue: data.extraValue,
      extraValue2: data.extraValue2,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function interfacesBaseFromRow(row: SemanticsRow): InterfacesBaseData | null {
  const kind = interfacesKind(row.class);
  if (!kind) return null;
  const params = asParams(row.params);
  const i = (value: unknown): number => integerFrom(value) ?? 0;
  const hex = (value: unknown): bigint => {
    if (typeof value !== 'string' || !/^[0-9a-fA-F]{1,16}$/.test(value)) return 0n;
    return BigInt(`0x${value}`);
  };
  return {
    kind,
    version: i(params.version),
    dataVersion: i(params.dataVersion),
    handleA: hex(params.handleA), handleB: hex(params.handleB),
    fieldByte: i(params.fieldByte), fieldShort: i(params.fieldShort),
    subVersion: i(params.subVersion), subDataVersion: i(params.subDataVersion),
    subHandle: hex(params.subHandle),
    extraVersion: i(params.extraVersion), extraValue: i(params.extraValue),
    extraValue2: i(params.extraValue2),
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function indexInsightSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseIndexInsight(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {}, refs: [], base: data.base, classVersion: 0,
  };
}

export function indexInsightFromRow(row: SemanticsRow): IndexInsightData | null {
  return {
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function edgeCompSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEdgeComp(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point), outline: polyJson(data.outline),
      double1: data.double1, byte1: data.byte1,
      secondOutline: data.secondOutline ? polyJson(data.secondOutline) : null,
      point2: pointJson(data.point2), point3: pointJson(data.point3),
      double2: data.double2, label: data.label,
      byte2: data.byte2, uint32: data.uint32, bytes: data.bytes.slice(),
      doubles1: data.doubles1.slice(), byte3: data.byte3,
      doubles2: data.doubles2.slice(), tail: data.tail,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function edgeCompFromRow(row: SemanticsRow): EdgeCompData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const outline = edgeCompPolyFrom(params.outline);
  const point2 = pointFrom(params.point2);
  const point3 = pointFrom(params.point3);
  if (!point || !outline || !point2 || !point3) return null;
  return {
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point, outline,
    double1: numberFrom(params.double1) ?? 0,
    byte1: integerFrom(params.byte1) ?? 0,
    secondOutline: params.secondOutline ? edgeCompPolyFrom(params.secondOutline) : null,
    point2, point3,
    double2: numberFrom(params.double2) ?? 0,
    label: typeof params.label === 'string' ? params.label : '',
    byte2: integerFrom(params.byte2) ?? 0,
    uint32: integerFrom(params.uint32) ?? 0,
    bytes: numbersFrom(params.bytes, 4) ?? [0, 0, 0, 0],
    doubles1: numbersFrom(params.doubles1, 2) ?? [0, 0],
    byte3: integerFrom(params.byte3) ?? 0,
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    tail: integerFrom(params.tail) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

/** Edge-component outlines may be empty; unlike the general poly helper they keep zero vertices. */
function edgeCompPolyFrom(value: unknown): Poly2D | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const raw = record.vertices;
  if (!Array.isArray(raw)) return null;
  const vertices: Poly2DVertex[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const vertex = item as Record<string, unknown>;
    const x = numberFrom(vertex.x);
    const y = numberFrom(vertex.y);
    if (x === null || y === null) return null;
    vertices.push({ x, y, bulge: numberFrom(vertex.bulge) ?? 0 });
  }
  return { closed: record.closed === true, vertices };
}
