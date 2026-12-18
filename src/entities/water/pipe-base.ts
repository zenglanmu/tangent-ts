// `TCH_PIPEBASE`: shared pipe base entity.
// Base-14 body after the TDbInterfacesObj header: pipe version 4, dataVersion,
// encrypted edge/soft-pointer list counts, then the tail Point3d/Point3d/
// Vector3d/Double/UInt16 fields. Non-empty edge or soft-pointer lists are
// refused explicitly until their record layouts are wired; the synthetic
// fixture uses empty lists.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { BitReader, Point3 } from '../../core/bit-reader.ts';
import { readBase14Point3d } from '../../core/base14.ts';
import { openBase14 } from '../../core/base14.ts';
import type { Base14Reader } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { reader } from '../../core/bit-reader.ts';

export interface PipeBaseData {
  interfacesVersion: number;
  interfacesDataVersion: number;
  interfaceHandleA: bigint;
  interfaceHandleB: bigint;
  fieldByte: number;
  fieldShort: number;
  pipeVersion: number;
  pipeDataVersion: number;
  edges: PipeBaseEdge[];
  softPointers: bigint[];
  point1: Point3;
  point2: Point3;
  vector: Point3;
  double1: number;
  uint16: number;
  scale: number;
  base: number;
}

export interface PipeBaseEdge {
  owner: bigint;
  items: PipeBaseEdgeItem[];
}

export interface PipeBaseEdgeItem {
  points: [Point3, Point3, Point3];
  uint16: number;
  uint32: number;
  double1: number;
}

function readPipeBaseEdge(
  main: BitReader,
  handles: BitReader,
  reference: bigint,
  reasons: Map<string, number>,
): PipeBaseEdge | null {
  const owner = handles.readHandle(reference);
  const count = main.readBitLong();
  if (count < 0 || count > 4096) {
    bump(reasons, 'vendor.tch.pipebase_edge_count');
    return null;
  }
  const items: PipeBaseEdgeItem[] = [];
  for (let index = 0; index < count; index += 1) {
    const p1 = readBase14Point3d(main, 21);
    const p2 = readBase14Point3d(main, 21);
    const p3 = readBase14Point3d(main, 21);
    const uint16 = main.readBitShort();
    const uint32 = main.readBitLong();
    const double1 = main.readBitDouble();
    if (![p1, p2, p3].every(point =>
      Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) ||
        !Number.isFinite(double1)) {
      bump(reasons, 'vendor.tch.pipebase_edge_geometry_invalid');
      return null;
    }
    items.push({ points: [p1, p2, p3], uint16, uint32, double1 });
  }
  return { owner, items };
}

export function parsePipeBase(
  record: VendorRecord,
  reasons: Map<string, number>,
): PipeBaseData | null {
  try {
    const stream: Base14Reader = openBase14(record);
    const main = stream.main;
    const interfacesVersion = main.readBitShort();
    if (interfacesVersion !== 3) {
      bump(reasons, 'vendor.tch.pipebase_unsupported_version');
      return null;
    }
    const interfacesDataVersion = main.readByte();
    if (interfacesDataVersion < 17) {
      bump(reasons, 'vendor.tch.pipebase_unsupported_version');
      return null;
    }
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    handles.readHandle(record.handle);
    const interfaceHandleA = handles.readHandle(record.handle);
    const interfaceHandleB = handles.readHandle(record.handle);
    const fieldByte = stream.nextInt();
    const fieldShort = stream.nextInt();
    const pipeVersion = main.readBitShort();
    if (pipeVersion !== 4) {
      bump(reasons, 'vendor.tch.pipebase_unsupported_version');
      return null;
    }
    const pipeDataVersion = main.readByte();
    if (pipeDataVersion < 17) {
      bump(reasons, 'vendor.tch.pipebase_unsupported_version');
      return null;
    }
    const edgeCount = stream.nextInt();
    if (edgeCount < 0 || edgeCount > 4096) {
      bump(reasons, 'vendor.tch.pipebase_layout');
      return null;
    }
    const edges: PipeBaseEdge[] = [];
    for (let index = 0; index < edgeCount; index += 1) {
      const edge = readPipeBaseEdge(main, handles, record.handle, reasons);
      if (!edge) return null;
      edges.push(edge);
    }
    const softPointerCount = stream.nextInt();
    if (softPointerCount < 0 || softPointerCount > 4096) {
      bump(reasons, 'vendor.tch.pipebase_layout');
      return null;
    }
    const softPointers: bigint[] = [];
    for (let index = 0; index < softPointerCount; index += 1) {
      softPointers.push(handles.readHandle(record.handle));
    }
    const point1 = readBase14Point3d(main, pipeDataVersion);
    const point2 = readBase14Point3d(main, pipeDataVersion);
    const vector = readBase14Point3d(main, pipeDataVersion);
    const double1 = stream.nextDouble();
    const uint16 = stream.nextInt();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipebase_layout');
      return null;
    }
    if (![
      point1.x, point1.y, point1.z, point2.x, point2.y, point2.z,
      vector.x, vector.y, vector.z, double1,
    ].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pipebase_geometry_invalid');
      return null;
    }
    return {
      interfacesVersion, interfacesDataVersion,
      interfaceHandleA, interfaceHandleB, fieldByte, fieldShort,
      pipeVersion, pipeDataVersion, edges, softPointers,
      point1, point2, vector, double1, uint16,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipebase_layout');
    return null;
  }
}

export function pipeBasePrimitives(
  data: PipeBaseData,
  reasons: Map<string, number>,
): Primitive[] {
  const primitives: Primitive[] = [];
  let approximated = false;
  for (const edge of data.edges) {
    for (const item of edge.items) {
      const points = item.points.map(point => ({ ...point }));
      if (points.some(point =>
        point.x !== points[0].x || point.y !== points[0].y || point.z !== points[0].z)) {
        primitives.push({ kind: 0, points });
        approximated = true;
      }
    }
  }
  if (primitives.length > 0) {
    if (approximated) bump(reasons, 'vendor.tch.pipebase_edges_outline_only');
    return primitives;
  }
  bump(reasons, 'vendor.tch.pipebase_no_geometry');
  return [];
}
