// `TCH_CURVEMESH2`: Tianzheng poly-curve mesh.
//
// Plain (non-cipher) layout from MiniCAD `TchCurveMesh.h`: T20 base, class
// version byte, `BS` vertex count, per-vertex `3BD` point + `BD` bulge, a closed
// bit and a normal. The cipher variant (`ReadCipherPolyCurve`, base 9…14) is
// refused explicitly. MiniCAD's plausibility scan for unverified plain payloads
// is deliberately not ported: the plugin reports an unsupported layout instead
// of guessing points.
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { openT20Streams, readT20Base, T20LayoutError } from '../../core/t20.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const MAX_VERTICES = 100000;
const MAX_COORD = 1e9;

export interface CurveMeshData {
  points: Point3[];
  bulges: number[];
  closed: boolean;
  version: number;
}

export function parseCurveMesh(record: VendorRecord, reasons: Map<string, number>): CurveMeshData | null {
  try {
    const streams = openT20Streams(record);
    readT20Base(streams);
    const version = streams.main.readByte();
    const count = streams.main.readBitShort();
    if (count < 3 || count > MAX_VERTICES) {
      bump(reasons, 'vendor.tch.curvemesh_vertex_count');
      return null;
    }
    const points: Point3[] = [];
    const bulges: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const point = streams.main.read3BitDouble();
      const bulge = streams.main.readBitDouble();
      if (!validPoint(point) || !Number.isFinite(bulge) || Math.abs(bulge) > 1e6) {
        bump(reasons, 'vendor.tch.curvemesh_geometry');
        return null;
      }
      points.push(point);
      bulges.push(bulge);
    }
    const closed = streams.main.readBit() !== 0;
    streams.main.read3BitDouble(); // normal
    if (streams.main.remaining !== 0) {
      bump(reasons, 'vendor.tch.curvemesh_layout');
      return null;
    }
    return { points, bulges, closed, version };
  } catch (error) {
    if (error instanceof T20LayoutError) {
      bump(reasons, `vendor.tch.curvemesh_${error.reason.replace('vendor.tch.', '')}`);
      return null;
    }
    if (error instanceof Error && error.message === 'vendor.truncated') {
      bump(reasons, 'vendor.tch.curvemesh_truncated');
      return null;
    }
    bump(reasons, 'vendor.tch.curvemesh_layout');
    return null;
  }
}

export function decodeCurveMesh(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const mesh = parseCurveMesh(record, reasons);
  return mesh ? buildCurveMesh(mesh) : null;
}

export function buildCurveMesh(mesh: CurveMeshData): Primitive[] | null {
  if (mesh.points.length < 3) return null;
  const vertices = mesh.points.map((point, index) => ({
    x: point.x,
    y: point.y,
    z: point.z,
    bulge: mesh.bulges[index] ?? 0,
  }));
  const first = mesh.points[0];
  const last = mesh.points[mesh.points.length - 1];
  const coincide = Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6;
  if (coincide) vertices.pop();
  if (mesh.closed || coincide) {
    vertices.push({ x: first.x, y: first.y, z: first.z, bulge: 0 });
  }
  return vertices.length >= 2 ? pathPrimitives(vertices) : null;
}

interface PathVertex { x: number; y: number; z: number; bulge: number }

/** Straight kind-0 runs + kind-2 arcs, matching the other path builders. */
function pathPrimitives(vertices: readonly PathVertex[]): Primitive[] {
  const out: Primitive[] = [];
  let run: Point3[] = [];
  const flush = (): void => {
    if (run.length >= 2) out.push({ kind: 0, points: run });
    run = [];
  };
  for (let index = 0; index + 1 < vertices.length; index += 1) {
    const from = vertices[index];
    const to = vertices[index + 1];
    const fromPoint: Point3 = { x: from.x, y: from.y, z: from.z };
    const toPoint: Point3 = { x: to.x, y: to.y, z: to.z };
    if (from.bulge) {
      flush();
      const arc = bulgeArc(fromPoint, toPoint, from.bulge);
      if (arc) out.push(arc);
      else run = [fromPoint, toPoint];
    } else {
      if (run.length === 0) run.push(fromPoint);
      run.push(toPoint);
    }
  }
  flush();
  return out;
}

function validPoint(point: Point3): boolean {
  return [point.x, point.y, point.z].every(value =>
    Number.isFinite(value) && Math.abs(value) <= MAX_COORD);
}
