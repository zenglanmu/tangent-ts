// `TCH_RAIL`: rail polyline (points + bulges).
//
// After the `TDbPolyPathEnt` handle: version(byte, <2) → style handle
// → closed(byte) → count(BS) → count × (3×BD point, BD bulge)
// → two doubles → one byte.

import { MAX_BULGE, MAX_POINT_ABS, reader } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { ArcPrimitive, Primitive, VendorRecord } from '../../abi/types.ts';

export interface RailData {
  version: number;
  closed: boolean;
  vertices: Array<Point3 & { sweepAngle: number }>;
  unitWidth: number;
  initDist: number;
  flags: number;
  unitId?: bigint;
  scale: number;
}

export interface RailPlacement {
  origin: Point3;
  rotation: number;
  scaleX: number;
  /** Local-X shear into world Z for a segment with elevation change. */
  slope: number;
}

/** Convert one native placement to a kind-5 block or a kind-6 affine block. */
export function railPlacementPrimitive(block: bigint, placement: RailPlacement): Primitive {
  // Slope units keep an affine block reference: the record carries only the
  // unit block handle, not the block definition geometry, so the host block
  // table resolves the unit faces.
  if (Math.abs(placement.slope) > 0.001) {
    const cosine = Math.cos(placement.rotation);
    const sine = Math.sin(placement.rotation);
    const scaleX = placement.scaleX;
    const negativeSine = sine === 0 ? 0 : -sine;
    return {
      kind: 6,
      block,
      origin: placement.origin,
      xAxis: {
        x: cosine * scaleX,
        y: sine * scaleX,
        z: placement.slope * scaleX,
      },
      yAxis: { x: negativeSine, y: cosine, z: 0 },
      zAxis: { x: 0, y: 0, z: 1 },
    };
  }
  return {
    kind: 5,
    block,
    origin: placement.origin,
    scale: { x: placement.scaleX, y: 1, z: 1 },
    rotation: placement.rotation,
  };
}

export function railBlockPlacements(data: RailData): {
  placements: RailPlacement[];
  slopePending: number;
} | null {
  if ((data.unitId ?? 0n) === 0n || data.vertices.length < 2 || !(data.unitWidth > 0)) {
    return null;
  }
  const autoExpand = (data.flags & 2) !== 0;
  const leftAlign = (data.flags & 1) !== 0;
  const segmentCount = data.closed ? data.vertices.length : data.vertices.length - 1;
  const placements: RailPlacement[] = [];
  let slopePending = 0;
  for (let segment = 0; segment < segmentCount; segment += 1) {
    const from = data.vertices[segment];
    const to = data.vertices[(segment + 1) % data.vertices.length];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dy);
    if (!(length >= 0.001)) continue;
    const sweep = from.sweepAngle;
    if (Math.abs(sweep) > 1e-9) {
      const chord = Math.hypot(dx, dy);
      if (!(chord > 1e-9)) continue;
      const radius = chord / 2 / Math.sin(Math.abs(sweep) / 2);
      const toCentre = chord / 2 / Math.tan(sweep / 2);
      const midX = (from.x + to.x) / 2;
      const midY = (from.y + to.y) / 2;
      const cx = midX - (dy / chord) * toCentre;
      const cy = midY + (dx / chord) * toCentre;
      const startAngle = Math.atan2(from.y - cy, from.x - cx);
      const arcLength = Math.abs(sweep) * radius;
      const remainingArc = arcLength - data.initDist;
      const count = autoExpand
        ? Math.trunc(remainingArc / data.unitWidth + (remainingArc >= 0 ? 0.5 : -0.5))
        : Math.trunc((remainingArc + 0.001) / data.unitWidth);
      if (count < 1) continue;
      const step = autoExpand ? remainingArc / count : data.unitWidth;
      const sign = sweep >= 0 ? 1 : -1;
      const slope = dz / Math.abs(sweep * radius);
      for (let index = 0; index < count; index += 1) {
        const dist = (index + (leftAlign ? 0 : 0.5)) * step + data.initDist;
        const theta = startAngle + sign * dist / radius;
        const ratio = dist / arcLength;
        placements.push({
          origin: {
            x: cx + Math.cos(theta) * radius,
            y: cy + Math.sin(theta) * radius,
            z: from.z + dz * ratio,
          },
          rotation: theta + sign * Math.PI / 2,
          scaleX: step / data.unitWidth,
          slope,
        });
      }
      continue;
    }
    const remaining = length - data.initDist;
    const count = autoExpand
      ? Math.trunc(remaining / data.unitWidth + (remaining >= 0 ? 0.5 : -0.5))
      : Math.trunc((remaining + 0.001) / data.unitWidth);
    if (count < 1) continue;
    const step = autoExpand ? remaining / count : data.unitWidth;
    const slope = dz / length;
    for (let index = 0; index < count; index += 1) {
      const dist = (index + (leftAlign ? 0 : 0.5)) * step + data.initDist;
      const ratio = dist / length;
      placements.push({
        origin: {
          x: from.x + dx * ratio,
          y: from.y + dy * ratio,
          z: from.z + dz * ratio,
        },
        rotation: Math.atan2(dy, dx),
        scaleX: step / data.unitWidth,
        slope,
      });
    }
  }
  return { placements, slopePending };
}

export function parseRail(record: VendorRecord, reasons: Map<string, number>): RailData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  let baseHandles = 0;
  try {
    const base = readBase6(streams);
    scale = base.scale;
    baseHandles = base.handles;
  } catch {
    bump(reasons, 'vendor.tch.rail_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version > 2) {
    bump(reasons, 'vendor.tch.rail_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.rail_unsupported_version');
    return null;
  }
  if (version === 2) {
    const key = main.readByte();
    if (key >= 16) {
      bump(reasons, 'vendor.tch.rail_cipher_unsupported');
      return null;
    }
  }
  const closedByte = main.readByte();
  if (closedByte !== 0 && closedByte !== 1) {
    bump(reasons, 'vendor.tch.rail_layout');
    return null;
  }
  const count = main.readBitShort();
  if (count < 2 || count > 8192) {
    bump(reasons, 'vendor.tch.rail_vertex_count');
    return null;
  }
  const vertices: RailData['vertices'] = [];
  for (let index = 0; index < count; index += 1) {
    const point = main.read3BitDouble();
    const sweepAngle = main.readBitDouble();
    if (![point.x, point.y, point.z, sweepAngle].every(
      value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
    ) || Math.abs(sweepAngle) > MAX_BULGE) {
      bump(reasons, 'vendor.tch.rail_geometry_invalid');
      return null;
    }
    vertices.push({ ...point, sweepAngle });
  }
  const unitWidth = main.readBitDouble();
  const initDist = main.readBitDouble();
  const flags = main.readByte();
  if (!Number.isFinite(unitWidth) || !Number.isFinite(initDist)) {
    bump(reasons, 'vendor.tch.rail_geometry_invalid');
    return null;
  }
  let unitId = 0n;
  try {
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    const slots: bigint[] = [];
    while (handles.remaining >= 8) {
      const start = handles.position;
      try {
        slots.push(handles.readHandle(record.handle));
      } catch {
        handles.position = start;
        break;
      }
    }
    const classStart = Math.min(baseHandles, slots.length);
    if (slots.length > classStart) unitId = slots[slots.length - 1];
    else bump(reasons, 'vendor.tch.rail_handle_stream');
  } catch {
    bump(reasons, 'vendor.tch.rail_handle_stream');
  }
  return { version, closed: closedByte === 1, vertices, unitWidth, initDist, flags, unitId, scale };
}

export function railPrimitives(data: RailData, reasons: Map<string, number>): Primitive[] {
  // Bit 2 selects the plan drawing; when clear only the 3D array is drawn.
  if ((data.flags & 4) === 0) return [];
  const blockArray = railBlockPlacements(data);
  if (blockArray !== null) {
    return blockArray.placements.map(placement =>
      railPlacementPrimitive(data.unitId ?? 0n, placement));
  }
  if ((data.unitId ?? 0n) === 0n) {
    bump(reasons, 'vendor.tch.rail_unit_unresolved');
  }
  const points: Point3[] = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
  const segments = data.vertices.length - (data.closed ? 0 : 1);
  const hasArc = data.vertices.some(vertex => vertex.sweepAngle !== 0);
  if (!hasArc) {
    const outline = data.closed ? [...points, { ...points[0] }] : points;
    return outline.length >= 2 ? [{ kind: 0, points: outline }] : [];
  }
  const primitives: Primitive[] = [];
  const firstArc = data.vertices.findIndex(vertex => vertex.sweepAngle !== 0);
  const start = data.closed ? firstArc : -1;
  let run: Point3[] = [];
  for (let step = 0; step < segments; step += 1) {
    const index = data.closed
      ? (start + 1 + step) % data.vertices.length
      : step;
    const next = data.closed ? (index + 1) % data.vertices.length : index + 1;
    if (data.vertices[index].sweepAngle === 0) {
      if (run.length === 0) run.push(points[index]);
      run.push(points[next]);
      continue;
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
    const arc = sweepArc(points[index], points[next], data.vertices[index].sweepAngle);
    if (arc === null) {
      bump(reasons, 'vendor.tch.rail_arc_invalid');
      return primitives;
    }
    primitives.push({ ...arc, cz: points[index].z });
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives;
}

function sweepArc(from: Point3, to: Point3, angle: number): ArcPrimitive | null {
  if (!Number.isFinite(angle) || angle === 0) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-12) return null;
  const radius = length / 2 / Math.sin(angle / 2);
  const height = radius * Math.cos(angle / 2);
  const cx = (from.x + to.x) / 2 - (dy / length) * height;
  const cy = (from.y + to.y) / 2 + (dx / length) * height;
  const startAngle = Math.atan2(from.y - cy, from.x - cx);
  if (![cx, cy, radius, startAngle, angle].every(Number.isFinite)) return null;
  return { kind: 2, cx, cy, cz: from.z, radius: Math.abs(radius), startAngle, sweep: angle };
}
