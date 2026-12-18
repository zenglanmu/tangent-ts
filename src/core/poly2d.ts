// Shared `TGGePoly2D` reader and display builder.
//
// Many TCH classes store their outline through `TchExport2::ReadPoly2D`:
//
//   closed(byte) → count(BS) → count × (x raw double, y raw double, bulge BD)
//
// The same layout appears in space/slab/step/handrail/evacuation-path and in
// the wall/column profile. Keeping one validated reader here means every class
// refuses a malformed outline with its own stable reason instead of each
// decoder growing a slightly different copy.

import { MAX_BULGE, MAX_POINT_ABS } from './bit-reader.ts';
import type { BitReader, Point3 } from './bit-reader.ts';
import { bump } from './diagnostics.ts';
import { bulgeArc } from './geometry.ts';
import type { Primitive } from '../abi/types.ts';

export interface Poly2DVertex {
  x: number;
  y: number;
  bulge: number;
}

export interface Poly2D {
  closed: boolean;
  vertices: Poly2DVertex[];
}

/**
 * Read one `TGGePoly2D`. Returns `null` after recording `<prefix>_boundary_*`.
 *
 * `allowEmpty` accepts a zero-vertex outline (a slab without holes uses that
 * representation); other callers demand at least three vertices.
 */
export function readPoly2D(
  main: BitReader,
  reasons: Map<string, number>,
  prefix: string,
  options: { allowEmpty?: boolean } = {},
): Poly2D | null {
  const closedByte = main.readByte();
  if (closedByte !== 0 && closedByte !== 1) {
    bump(reasons, `${prefix}_boundary_layout`);
    return null;
  }
  const count = main.readBitShort();
  const minimum = options.allowEmpty ? 0 : 3;
  if (count < minimum || count > 4096) {
    bump(reasons, `${prefix}_boundary_count`);
    return null;
  }
  const vertices: Poly2DVertex[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = main.readRawDouble();
    const y = main.readRawDouble();
    const bulge = main.readBitDouble();
    if (
      !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(bulge) ||
      Math.abs(x) > MAX_POINT_ABS || Math.abs(y) > MAX_POINT_ABS ||
      Math.abs(bulge) > MAX_BULGE
    ) {
      bump(reasons, `${prefix}_boundary_invalid`);
      return null;
    }
    vertices.push({ x, y, bulge });
  }
  if (!options.allowEmpty && vertices.length >= 3 && !hasArea(vertices)) {
    bump(reasons, `${prefix}_boundary_degenerate`);
    return null;
  }
  return { closed: closedByte === 1, vertices };
}

/** Build lines/arcs for one outline at elevation `z`. */
export function poly2dPrimitives(
  poly: Poly2D,
  z: number,
  reasons: Map<string, number>,
  prefix: string,
): Primitive[] {
  if (poly.vertices.length === 0) return [];
  const points: Point3[] = poly.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z }));
  if (poly.vertices.length === 1) return [];
  const segments = poly.vertices.length - (poly.closed ? 0 : 1);
  const hasArc = poly.vertices.some(vertex => vertex.bulge !== 0);
  if (!hasArc) {
    const outline = poly.closed ? [...points, { ...points[0] }] : points;
    return outline.length >= 2 ? [{ kind: 0, points: outline }] : [];
  }

  const primitives: Primitive[] = [];
  const firstArc = poly.vertices.findIndex(vertex => vertex.bulge !== 0);
  const start = poly.closed ? firstArc : -1;
  let run: Point3[] = [];
  for (let step = 0; step < segments; step += 1) {
    const index = poly.closed
      ? (start + 1 + step) % poly.vertices.length
      : step;
    const next = poly.closed ? (index + 1) % poly.vertices.length : index + 1;
    if (poly.vertices[index].bulge === 0) {
      if (run.length === 0) run.push(points[index]);
      run.push(points[next]);
      continue;
    }
    if (run.length >= 2) primitives.push({ kind: 0, points: run });
    run = [];
    const arc = bulgeArc(points[index], points[next], poly.vertices[index].bulge);
    if (arc === null) {
      bump(reasons, `${prefix}_arc_invalid`);
      return primitives;
    }
    primitives.push(arc);
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives;
}

function hasArea(vertices: readonly Poly2DVertex[]): boolean {
  let area = 0;
  for (let index = 0; index < vertices.length; index += 1) {
    const a = vertices[index];
    const b = vertices[(index + 1) % vertices.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) > 1e-6;
}
