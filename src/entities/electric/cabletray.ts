// `TCH_CABLETRY`: electrical cable tray (TDbECabletry, tch_PipeBase ).
//
// TDbPipeBase: interfaces version, pipe-base version, optional TDBXDATAMAP,
// extents-edge list (each edge: BitLong item count; each item: three point3d,
// BitShort, BitLong, BitDouble), handle count; then the cable-tray BitShort
// version (<2). The three points of every item form one tray outline segment.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { peekIsMapStart, readXDataMap } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface CableTrayData {
  version: number;
  items: Point3[][];
  scale: number;
  segment?: { start: Point3; end: Point3; width: number };
}

export function parseCableTray(record: VendorRecord, reasons: Map<string, number>): CableTrayData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const interfaces = main.readBitShort();
    if (interfaces < 1 || interfaces > 3) {
      bump(reasons, 'vendor.tch.cabletray_layout');
      return null;
    }
    if (interfaces >= 2) {
      main.readByte();
      if (interfaces > 2) {
        main.readByte();
        main.readBitShort();
      }
    }
    const pipeVersion = main.readBitShort();
    if (pipeVersion < 1 || pipeVersion > 3) {
      bump(reasons, 'vendor.tch.cabletray_unsupported_version');
      return null;
    }
    let map = base.map;
    if (pipeVersion < 2 && peekIsMapStart(streams.text)) map = readXDataMap(main, streams.text).map;
    if (pipeVersion >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.cabletray_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.cabletray_unsupported_version');
      return null;
    }
    const edgeCount = main.readBitLong();
    if (edgeCount < 0 || edgeCount > 4096) {
      bump(reasons, 'vendor.tch.cabletray_edge_count');
      return null;
    }
    const items: Point3[][] = [];
    for (let edge = 0; edge < edgeCount; edge += 1) {
      const count = main.readBitLong();
      if (count < 0 || count > 4096) {
        bump(reasons, 'vendor.tch.cabletray_edge_count');
        return null;
      }
      for (let item = 0; item < count; item += 1) {
        const points: Point3[] = [];
        for (let point = 0; point < 3; point += 1) points.push(main.read3BitDouble());
        main.readBitShort();
        main.readBitLong();
        main.readBitDouble();
        items.push(points);
      }
    }
    const handleCount = main.readBitLong();
    if (handleCount < 0 || handleCount > 4096) {
      bump(reasons, 'vendor.tch.cabletray_layout');
      return null;
    }
    const version = main.readBitShort();
    if (version > 1) {
      bump(reasons, 'vendor.tch.cabletray_unsupported_version');
      return null;
    }
    if (!items.every(points => points.every(point =>
      [point.x, point.y, point.z].every(Number.isFinite)))) {
      bump(reasons, 'vendor.tch.cabletray_geometry_invalid');
      return null;
    }
    let segment: CableTrayData['segment'];
    const start = map.point('Start');
    const end = map.point('End');
    const width = map.number('B') ?? map.number('H');
    if (start && end && width !== undefined && width > 0 && Number.isFinite(width) &&
        Math.hypot(end.x - start.x, end.y - start.y) > 1e-9) {
      segment = { start, end, width };
    }
    return { version, items, scale: base.scale, segment };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.cabletray_layout');
    return null;
  }
}

export function cableTrayPrimitives(data: CableTrayData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  for (const points of data.items) {
    if (points.length >= 2) out.push({ kind: 0, points: points.map(point => ({ ...point })) });
  }
  if (out.length === 0 && data.segment) {
    const { start, end, width } = data.segment;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const nx = -dy / length * width / 2;
    const ny = dx / length * width / 2;
    out.push({ kind: 0, points: [
      { x: start.x + nx, y: start.y + ny, z: start.z },
      { x: end.x + nx, y: end.y + ny, z: end.z },
      { x: end.x - nx, y: end.y - ny, z: end.z },
      { x: start.x - nx, y: start.y - ny, z: start.z },
      { x: start.x + nx, y: start.y + ny, z: start.z },
    ] });
  }
  if (out.length === 0) bump(reasons, 'vendor.tch.cabletray_no_edges');
  return out;
}