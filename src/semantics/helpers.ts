// Shared semantics JSON, unit, and reference helpers.

import type { Primitive } from '../abi/types.ts';
import type { Point3 } from '../core/bit-reader.ts';
import type { Poly2D, Poly2DVertex } from '../core/poly2d.ts';
import type { OpeningSegment } from '../entities/architecture/opening.ts';
import type { EquipmentBaseData, EquipmentInterface } from '../entities/hvac/equipment-base.ts';
import type { MeshVertex } from '../entities/general/polymesh.ts';
import type { TdSpaceData } from '../entities/general/tdb-space.ts';
import type { SemanticsRef, SemanticsRow, SemanticsUnits } from './types.ts';


export const encoder = new TextEncoder();

export const decoder = new TextDecoder('utf-8', { fatal: true });


export function polyJson(poly: Poly2D): { closed: boolean; vertices: Poly2DVertex[] } {
  return {
    closed: poly.closed,
    vertices: poly.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, bulge: vertex.bulge })),
  };
}


export function polyFrom(value: unknown): Poly2D | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const raw = record.vertices;
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const vertices: Poly2DVertex[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const vertex = item as Record<string, unknown>;
    const x = numberFrom(vertex.x);
    const y = numberFrom(vertex.y);
    if (x === null || y === null) return null;
    vertices.push({ x, y, bulge: numberFrom(vertex.bulge) ?? 0 });
  }
  return { closed: record.closed !== false, vertices };
}


export function sumCounts(counts: Map<string, number>): number {
  let total = 0;
  for (const value of counts.values()) total += value;
  return total;
}


// ---------------------------------------------------------------------------
// Row params → decoder value types
// ---------------------------------------------------------------------------

export function readMeshVertices(value: unknown): MeshVertex[] | null {
  if (!Array.isArray(value)) return null;
  const vertices: MeshVertex[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const record = item as Record<string, unknown>;
    const x = numberFrom(record.x);
    const y = numberFrom(record.y);
    const z = numberFrom(record.z);
    if (x === null || y === null || z === null) return null;
    vertices.push({ x, y, z, bulge: numberFrom(record.bulge) ?? 0 });
  }
  return vertices;
}


export function textPrimitives(row: SemanticsRow): Primitive[] | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const height = numberFrom(params.height);
  const rotation = numberFrom(params.rotation);
  const attachment = integerFrom(params.attachment);
  const text = params.text;
  if (!origin || height === null || !(height > 0) || rotation === null) return null;
  if (attachment === null || attachment < 1 || attachment > 9) return null;
  if (typeof text !== 'string' || text.length === 0) return null;
  return [{
    kind: 4,
    origin,
    height,
    rotation,
    wrapWidth: numberFrom(params.wrapWidth) ?? 0,
    attachment,
    text,
  }];
}


export function blockPrimitives(row: SemanticsRow): Primitive[] | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const scale = pointFrom(params.scale);
  const block = refHandle(row.refs, 'block');
  if (!origin || !scale || block === 0n) return null;
  if (scale.x === 0 || scale.y === 0 || scale.z === 0) return null;
  return [{
    kind: 5,
    block,
    origin,
    scale,
    rotation: numberFrom(params.rotation) ?? 0,
  }];
}


// ---------------------------------------------------------------------------
// JSON helpers
// ---------------------------------------------------------------------------

export function pointJson(point: Point3): number[] {
  return [point.x, point.y, point.z];
}


export function segmentJson(segment: OpeningSegment): Record<string, number> {
  return {
    x1: segment.x1,
    y1: segment.y1,
    x2: segment.x2,
    y2: segment.y2,
    bulge: segment.bulge,
  };
}


export function scaleUnits(scale: number | undefined): SemanticsUnits {
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? { scale } : {};
}


export function unitScale(units: SemanticsUnits | undefined): number {
  const scale = units?.scale;
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 0;
}


export function asParams(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}


export function asRefs(value: unknown): SemanticsRef[] {
  return Array.isArray(value) ? value as SemanticsRef[] : [];
}


export function refHandles(refs: SemanticsRef[] | undefined, role: string): bigint[] {
  if (!Array.isArray(refs)) return [];
  const out: bigint[] = [];
  for (const ref of refs) {
    if (ref?.role !== role || typeof ref.handle !== 'string') continue;
    if (!/^[0-9a-fA-F]{1,16}$/.test(ref.handle)) continue;
    out.push(BigInt(`0x${ref.handle}`));
  }
  return out;
}


export function refHandle(refs: SemanticsRef[] | undefined, role: string): bigint {
  if (!Array.isArray(refs)) return 0n;
  const ref = refs.find(candidate => candidate?.role === role);
  if (!ref || typeof ref.handle !== 'string') return 0n;
  if (!/^[0-9a-fA-F]{1,16}$/.test(ref.handle)) return 0n;
  return BigInt(`0x${ref.handle}`);
}


export function pointFrom(value: unknown): Point3 | null {
  const values = numbersFrom(value, 3);
  return values ? { x: values[0], y: values[1], z: values[2] } : null;
}


export function numberFrom(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}


export function integerFrom(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}


export function numbersFrom(value: unknown, count: number): number[] | null {
  if (!Array.isArray(value) || value.length !== count) return null;
  const numbers: number[] = [];
  for (const entry of value) {
    const number = numberFrom(entry);
    if (number === null) return null;
    numbers.push(number);
  }
  return numbers;
}


export function segmentsFrom(value: unknown): OpeningSegment[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const segments: OpeningSegment[] = [];
  for (const raw of value) {
    if (raw === null || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    const x1 = numberFrom(item.x1);
    const y1 = numberFrom(item.y1);
    const x2 = numberFrom(item.x2);
    const y2 = numberFrom(item.y2);
    const bulge = numberFrom(item.bulge) ?? 0;
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    segments.push({ x1, y1, x2, y2, bulge });
  }
  return segments;
}


/** True when any number inside `value` is NaN/Infinity (JSON would emit null). */
export function hasNonFinite(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (Array.isArray(value)) return value.some(hasNonFinite);
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some(hasNonFinite);
  }
  return false;
}


export function handleHex(handle: bigint): string {
  return handle.toString(16).toUpperCase();
}

/** JSON form of the shared THDbEquipment base (semantics params). */
export function equipmentBaseJson(base: EquipmentBaseData): Record<string, unknown> {
  return {
    pipeNodeVersion: base.pipeNodeVersion,
    pipeNodeField: base.pipeNodeField,
    interfaces: base.interfaces.map(item => ({
      version: item.version,
      fields: item.fields.slice(),
      name: item.name,
      point: pointJson(item.point),
      vector: pointJson(item.vector),
      extraName: item.extraName,
    })),
    pipeNodeName: base.pipeNodeName,
    labelVersion: base.labelVersion,
    labelDataVersion: base.labelDataVersion,
    labelTextHeight: base.labelTextHeight,
    labelSecond: base.labelSecond,
    equipmentVersion: base.equipmentVersion,
    dataVersion: base.dataVersion,
    block2d: handleHex(base.block2d),
    block3d: handleHex(base.block3d),
    auxHandle: handleHex(base.auxHandle),
    location: pointJson(base.location),
    point2: pointJson(base.point2),
    point3: pointJson(base.point3),
    direction: pointJson(base.direction),
    sizeX: base.sizeX, sizeY: base.sizeY, sizeZ: base.sizeZ,
    flags: base.flags,
    label: base.label,
    drawLabel: base.drawLabel,
    angle: base.angle,
    mode: base.mode,
  };
}

function handleFromHex(value: unknown): bigint {
  if (typeof value !== 'string' || !/^[0-9a-fA-F]{1,16}$/.test(value)) return 0n;
  return BigInt(`0x${value}`);
}

/** Rebuild the shared THDbEquipment base from semantics params. */
export function equipmentBaseFromParams(
  params: Record<string, unknown>,
  scale: number,
): EquipmentBaseData | null {
  const location = pointFrom(params.location);
  const point2 = pointFrom(params.point2);
  const point3 = pointFrom(params.point3);
  const direction = pointFrom(params.direction);
  if (!location || !point2 || !point3 || !direction) return null;
  const number = (value: unknown): number => numberFrom(value) ?? 0;
  const integer = (value: unknown): number => integerFrom(value) ?? 0;
  const interfaces: EquipmentInterface[] = [];
  if (Array.isArray(params.interfaces)) {
    for (const raw of params.interfaces) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const item = raw as Record<string, unknown>;
      const point = pointFrom(item.point);
      const vector = pointFrom(item.vector);
      if (!point || !vector) continue;
      interfaces.push({
        version: integer(item.version),
        fields: Array.isArray(item.fields)
          ? item.fields.map(entry => integerFrom(entry) ?? 0)
          : [],
        name: typeof item.name === 'string' ? item.name : '',
        point, vector,
        extraName: typeof item.extraName === 'string' ? item.extraName : '',
      });
    }
  }
  return {
    pipeNodeVersion: integer(params.pipeNodeVersion),
    pipeNodeField: integer(params.pipeNodeField),
    interfaces,
    pipeNodeName: typeof params.pipeNodeName === 'string' ? params.pipeNodeName : '',
    labelVersion: integer(params.labelVersion),
    labelDataVersion: integer(params.labelDataVersion),
    labelTextHeight: number(params.labelTextHeight),
    labelSecond: number(params.labelSecond),
    equipmentVersion: integer(params.equipmentVersion),
    dataVersion: integer(params.dataVersion),
    block2d: handleFromHex(params.block2d),
    block3d: handleFromHex(params.block3d),
    auxHandle: handleFromHex(params.auxHandle),
    location, point2, point3, direction,
    sizeX: number(params.sizeX), sizeY: number(params.sizeY), sizeZ: number(params.sizeZ),
    flags: integer(params.flags),
    label: typeof params.label === 'string' ? params.label : '',
    drawLabel: params.drawLabel === true,
    angle: number(params.angle),
    mode: integer(params.mode),
    scale,
  };
}

export function tdSpaceJson(data: TdSpaceData): Record<string, unknown> {
  return {
    version: data.version, dataVersion: data.dataVersion,
    ushort1: data.ushort1, point: pointJson(data.point),
    strings1: data.strings1.slice(),
    doubles1: data.doubles1.slice(), outline: polyJson(data.outline),
    byte1: data.byte1, doubles2: data.doubles2.slice(),
    doubles3: data.doubles3.slice(), strings2: data.strings2.slice(),
    uint32: data.uint32, int8: data.int8, string3: data.string3,
    ushort2: data.ushort2, doubles4: data.doubles4.slice(),
    byte2: data.byte2, string4: data.string4,
    polygons: data.polygons.map(polyJson),
    double1: data.double1, double2: data.double2,
    tailByte: data.tailByte, tailString: data.tailString,
    tailDouble: data.tailDouble,
  };
}

export function tdSpaceFromParams(
  value: unknown,
  scale: number,
): TdSpaceData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const params = value as Record<string, unknown>;
  const point = pointFrom(params.point);
  const outline = polyFrom(params.outline);
  if (!point || !outline) return null;
  const n = (entry: unknown): number => numberFrom(entry) ?? 0;
  const i = (entry: unknown): number => integerFrom(entry) ?? 0;
  const strings = (entry: unknown, count: number): string[] => {
    if (!Array.isArray(entry)) return [];
    return entry.slice(0, count).map(item => typeof item === 'string' ? item : '');
  };
  const polygons: Poly2D[] = [];
  if (Array.isArray(params.polygons)) {
    for (const raw of params.polygons) {
      const poly = polyFrom(raw);
      if (poly) polygons.push(poly);
    }
  }
  return {
    version: i(params.version) || 9,
    dataVersion: i(params.dataVersion) || 21,
    ushort1: i(params.ushort1),
    point,
    strings1: strings(params.strings1, 2),
    doubles1: numbersFrom(params.doubles1, 10) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    outline,
    byte1: i(params.byte1),
    doubles2: numbersFrom(params.doubles2, 3) ?? [0, 0, 0],
    doubles3: numbersFrom(params.doubles3, 5) ?? [0, 0, 0, 0, 0],
    strings2: strings(params.strings2, 2),
    uint32: i(params.uint32), int8: i(params.int8),
    string3: typeof params.string3 === 'string' ? params.string3 : '',
    ushort2: i(params.ushort2),
    doubles4: numbersFrom(params.doubles4, 2) ?? [0, 0],
    byte2: i(params.byte2),
    string4: typeof params.string4 === 'string' ? params.string4 : '',
    polygons,
    double1: n(params.double1), double2: n(params.double2),
    tailByte: i(params.tailByte),
    tailString: typeof params.tailString === 'string' ? params.tailString : '',
    tailDouble: n(params.tailDouble),
    scale, base: 14,
  };
}
