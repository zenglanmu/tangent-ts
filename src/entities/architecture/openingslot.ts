// `TCH_OPENINGSLOT`: opening slot path (门窗套/槽).
//
// Plain versions 1…2 after the shared base:
//   version(byte) → subtype(BS) → style handle → boolean(1 bit)
//   → three enums(BS) → closed(BS) → pointCount(BS)
//   → pointCount × (3×BD point, BD bulge)
//   → twelve doubles → one BS → (v>1) two handles.
//
// The visible geometry is the path; the enums/doubles are parameters. Handles
// live in the handle stream, so skipping them keeps the main cursor aligned.

import { MAX_BULGE, MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface OpeningSlotVertex extends Point3 {
  bulge: number;
}

export interface OpeningSlotData {
  version: number;
  subtype: number;
  typeA: number;
  typeB: number;
  typeC: number;
  closed: boolean;
  vertices: OpeningSlotVertex[];
  values: number[];
  tail: number;
  scale: number;
}

export function parseOpeningSlot(
  record: VendorRecord,
  reasons: Map<string, number>,
): OpeningSlotData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.openingslot_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, 'vendor.tch.openingslot_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.openingslot_unsupported_version');
    return null;
  }
  const subtype = main.readBitShort();
  main.readBit(); // style boolean
  const typeA = main.readBitShort();
  const typeB = main.readBitShort();
  const typeC = main.readBitShort();
  const closedRaw = main.readBitShort();
  const count = main.readBitShort();
  if (count < 2 || count > 8192 || (closedRaw !== 0 && closedRaw !== 1)) {
    bump(reasons, 'vendor.tch.openingslot_layout');
    return null;
  }
  const vertices: OpeningSlotVertex[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    const bulge = main.readBitDouble();
    if (![point.x, point.y, point.z, bulge].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    ) || Math.abs(bulge) > MAX_BULGE) {
      bump(reasons, 'vendor.tch.openingslot_geometry_invalid');
      return null;
    }
    vertices.push({ ...point, bulge });
  }
  const values: number[] = [];
  for (let index = 0; index < 12; index += 1) {
    const value = main.readBitDouble();
    if (!Number.isFinite(value) || Math.abs(value) > MAX_POINT_ABS) {
      bump(reasons, 'vendor.tch.openingslot_geometry_invalid');
      return null;
    }
    values.push(value);
  }
  const tail = main.readBitShort();
  return {
    version, subtype, typeA, typeB, typeC,
    closed: closedRaw === 1, vertices, values, tail, scale,
  };
}

export function openingSlotPrimitives(
  data: OpeningSlotData,
  reasons: Map<string, number>,
): Primitive[] {
  const points: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
  const segments = data.vertices.length - (data.closed ? 0 : 1);
  const hasArc = data.vertices.some(vertex => vertex.bulge !== 0);
  if (!hasArc) {
    const outline = data.closed ? [...points, { ...points[0] }] : points;
    return outline.length >= 2 ? [{ kind: 0, points: outline }] : [];
  }
  const primitives: Primitive[] = [];
  const firstArc = data.vertices.findIndex(vertex => vertex.bulge !== 0);
  const start = data.closed ? firstArc : -1;
  let run: Point3[] = [];
  for (let step = 0; step < segments; step += 1) {
    const index = data.closed ? (start + 1 + step) % data.vertices.length : step;
    const next = data.closed ? (index + 1) % data.vertices.length : index + 1;
    if (data.vertices[index].bulge === 0) {
      if (run.length === 0) run.push(points[index]);
      run.push(points[next]);
      continue;
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
    const arc = bulgeArc(points[index], points[next], data.vertices[index].bulge);
    if (arc === null) {
      bump(reasons, 'vendor.tch.openingslot_arc_invalid');
      return primitives;
    }
    primitives.push({ ...arc, cz: points[index].z });
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives;
}
