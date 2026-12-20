// Shared 3D geometry for HVAC ducts and vent runs.
//
// HVAC duct surfaces are emitted as row × column point grids:
//  - straight rectangular: a closed 4-corner ring at both ends (5 × 2)
//  - straight circular: n angular rows at both ends (n + 1 × 2)
//  - arcs: closed rings swept along the centre arc
// The default angular step is 15 degrees (2π / 24), so a full circle uses 24
// sides. Vent runs emit rectangular/circular prisms with end caps; kind 1/2
// emits only the centre curve.

import type { Point3 } from '../../core/bit-reader.ts';
import type { HvacDuct } from './hvac.ts';
import type { VentPipeData } from './ventpipe.ts';

/** Default angular sampling step (radians, 15 degrees). */
export const DUCT_MIN_DIFF_ANGLE = 0.2617993877991494;
/** Floor(2π / MinDiffAng), 24 by default. */
export const DUCT_ROUND_SIDES = Math.floor((2 * Math.PI) / DUCT_MIN_DIFF_ANGLE);

const VENT_ROUND_SIDES = 40;
const VENT_CURVE_SEGMENTS = 41;
const RADIUS_REJECT_MARGIN = 0.001;
const FLANGE_MIN = 1e-5;
const DEFAULT_FLANGE_EXTENSION = 2.0;

export interface DuctMesh {
  layout: 'straight' | 'arc';
  section: 'rect' | 'round';
  rows: number;
  cols: number;
  /** Row-major points: index = row * cols + col. */
  points: Point3[];
  /** Closed dimension repeats its first point in the last entry. */
  closed: 'rows' | 'cols';
}

export interface VentPipeSolid {
  rings: Point3[][];
  section: 'rect' | 'round';
  layout: 'straight' | 'arc';
}

function finitePoint(point: Point3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function add(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(value: Point3, factor: number): Point3 {
  return { x: value.x * factor, y: value.y * factor, z: value.z * factor };
}

function dot(a: Point3, b: Point3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function magnitude(value: Point3): number {
  return Math.hypot(value.x, value.y, value.z);
}

function unit(value: Point3): Point3 | null {
  const length = magnitude(value);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  return scale(value, 1 / length);
}

/** Rodrigues rotation of a vector around a unit axis. */
function rotateAroundAxis(value: Point3, axis: Point3, angle: number): Point3 {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const axisCross = cross(axis, value);
  const projection = scale(axis, dot(axis, value) * (1 - cosine));
  return add(add(scale(value, cosine), scale(axisCross, sine)), projection);
}

function rotatePointAroundAxis(point: Point3, center: Point3, axis: Point3, angle: number): Point3 {
  return add(center, rotateAroundAxis(sub(point, center), axis, angle));
}

interface BulgeArc {
  center: Point3;
  radius: number;
  angle: number;
  radialStart: Point3;
  normal: Point3;
}

/** Planar bulge arc in the plane through start/end with the given normal. */
function bulgeArc3d(start: Point3, end: Point3, bulge: number, normal: Point3): BulgeArc | null {
  const chord = sub(end, start);
  const length = magnitude(chord);
  if (!(length > 1e-9)) return null;
  const angle = 4 * Math.atan(bulge);
  if (!(Math.abs(angle) > 1e-12) || !Number.isFinite(angle)) return null;
  const dir = scale(chord, 1 / length);
  const axis = unit(normal);
  if (!axis) return null;
  if (Math.abs(dot(dir, axis)) > 1 - 1e-6) return null;
  const sinHalf = Math.sin(angle / 2);
  if (Math.abs(sinHalf) < 1e-12) return null;
  const signedRadius = length / (2 * sinHalf);
  const height = signedRadius * Math.cos(angle / 2);
  const left = unit(cross(axis, dir));
  if (!left) return null;
  const center = add(scale(add(start, end), 0.5), scale(left, height));
  const radialStart = unit(sub(start, center));
  if (!radialStart) return null;
  return {
    center,
    radius: Math.abs(signedRadius),
    angle,
    radialStart,
    normal: axis,
  };
}

/**
 * HVAC duct surface grid (rows × cols).
 *
 * Straight rectangular ducts use a 5-row closed perimeter ring with 2 end
 * columns; circular ducts use 25 angular rows (24 sides + closure) with 2 end
 * columns; arcs use one row per station and a closed ring per row.
 */
export function hvacDuctMesh(data: HvacDuct): DuctMesh | null {
  const { start, end, width } = data;
  if (!finitePoint(start) || !finitePoint(end)) return null;
  if (!(width > 0) || !Number.isFinite(width)) return null;
  const sectionType = data.sectionType ?? 0;
  const ductType = data.ductType ?? 1;
  const height = data.height !== undefined && data.height > 0 && Number.isFinite(data.height)
    ? data.height
    : width;
  const rawNormal = data.normal && finitePoint(data.normal) ? data.normal : { x: 0, y: 0, z: 1 };
  let normal = unit(rawNormal) ?? { x: 0, y: 0, z: 1 };
  const chord = sub(end, start);
  const length = magnitude(chord);
  if (!(length > 1e-9)) return null;
  const dir = scale(chord, 1 / length);
  if (Math.abs(dot(dir, normal)) > 1 - 1e-6) {
    normal = unit(Math.abs(dir.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 })
      ?? normal;
  }

  const straight = (): DuctMesh | null => {
    if (sectionType === 0) {
      if (!(height > 0)) return null;
      const side = unit(cross(normal, dir));
      if (!side) return null;
      const halfWidth = width / 2;
      const halfHeight = height / 2;
      const corner = (base: Point3, sx: number, sy: number): Point3 => add(
        base,
        add(scale(side, sx * halfWidth), scale(normal, sy * halfHeight)),
      );
      const ring = (base: Point3): Point3[] => [
        corner(base, 1, 1),
        corner(base, 1, -1),
        corner(base, -1, -1),
        corner(base, -1, 1),
        corner(base, 1, 1),
      ];
      const startRing = ring(start);
      const points: Point3[] = [];
      for (let row = 0; row < 5; row += 1) {
        const first = startRing[row];
        points.push(first, add(first, chord));
      }
      return { layout: 'straight', section: 'rect', rows: 5, cols: 2, points, closed: 'rows' };
    }
    if (sectionType === 1) {
      const sides = DUCT_ROUND_SIDES;
      const side = unit(cross(normal, dir));
      if (!side) return null;
      const up = unit(cross(dir, side));
      if (!up) return null;
      const radius = width / 2;
      const points: Point3[] = [];
      for (let row = 0; row <= sides; row += 1) {
        if (row === sides) {
          points.push({ ...points[0] }, { ...points[1] });
          continue;
        }
        const angle = (row * 2 * Math.PI) / sides;
        const offset = add(
          scale(side, Math.cos(angle) * radius),
          scale(up, Math.sin(angle) * radius),
        );
        const first = add(start, offset);
        points.push(first, add(first, chord));
      }
      return {
        layout: 'straight',
        section: 'round',
        rows: sides + 1,
        cols: 2,
        points,
        closed: 'rows',
      };
    }
    return null;
  };

  const arc = (): DuctMesh | null => {
    if (sectionType !== 0 && sectionType !== 1) return null;
    const bulge = data.bulge ?? 0;
    if (!Number.isFinite(bulge)) return null;
    const geometry = bulgeArc3d(start, end, bulge, normal);
    if (!geometry) return null;
    if (geometry.radius - width < RADIUS_REJECT_MARGIN) return null;
    const absAngle = Math.abs(geometry.angle);
    const segments = Math.floor(absAngle / DUCT_MIN_DIFF_ANGLE) + 1;
    if (!(segments >= 1)) return null;
    const step = geometry.angle / segments;
    const points: Point3[] = [];
    if (sectionType === 0) {
      if (!(height > 0)) return null;
      for (let row = 0; row <= segments; row += 1) {
        const radial = rotateAroundAxis(geometry.radialStart, geometry.normal, step * row);
        const center = add(geometry.center, scale(radial, geometry.radius));
        const corner = (sx: number, sy: number): Point3 => add(
          center,
          add(scale(radial, sx * width / 2), scale(geometry.normal, sy * height / 2)),
        );
        const ring = [corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)];
        points.push(ring[0], ring[1], ring[2], ring[3], { ...ring[0] });
      }
      return { layout: 'arc', section: 'rect', rows: segments + 1, cols: 5, points, closed: 'cols' };
    }
    const ringCount = DUCT_ROUND_SIDES + 1;
    const radius = width / 2;
    for (let row = 0; row <= segments; row += 1) {
      const radial = rotateAroundAxis(geometry.radialStart, geometry.normal, step * row);
      const center = add(geometry.center, scale(radial, geometry.radius));
      const first = add(center, scale(radial, radius));
      for (let column = 0; column <= ringCount; column += 1) {
        if (column === ringCount) {
          points.push({ ...first });
          continue;
        }
        const angle = (column * 2 * Math.PI) / ringCount;
        points.push(add(
          center,
          add(
            scale(radial, Math.cos(angle) * radius),
            scale(geometry.normal, Math.sin(angle) * radius),
          ),
        ));
      }
    }
    return {
      layout: 'arc',
      section: 'round',
      rows: segments + 1,
      cols: ringCount + 1,
      points,
      closed: 'cols',
    };
  };

  if (ductType === 1) return straight();
  if (ductType === 2) {
    const bulge = data.bulge ?? 0;
    if (!Number.isFinite(bulge)) return null;
    if (Math.abs(bulge) < 1e-6) return straight();
    return arc();
  }
  return null;
}

/** Side-only wireframe of the HVAC duct surface mesh (no end caps). */
export function hvacDuctWireSegments(data: HvacDuct): Array<[Point3, Point3]> {
  const mesh = hvacDuctMesh(data);
  if (!mesh) return [];
  const point = (row: number, column: number): Point3 => mesh.points[row * mesh.cols + column];
  const segments: Array<[Point3, Point3]> = [];
  if (mesh.layout === 'straight') {
    const uniqueRows = mesh.rows - 1;
    for (let row = 0; row < uniqueRows; row += 1) {
      for (let column = 0; column < mesh.cols; column += 1) {
        segments.push([point(row, column), point(row + 1, column)]);
      }
      for (let column = 0; column + 1 < mesh.cols; column += 1) {
        segments.push([point(row, column), point(row, column + 1)]);
      }
    }
  } else {
    const uniqueCols = mesh.cols - 1;
    for (let row = 0; row + 1 < mesh.rows; row += 1) {
      for (let column = 0; column < uniqueCols; column += 1) {
        segments.push([point(row, column), point(row + 1, column)]);
      }
    }
    for (let row = 0; row < mesh.rows; row += 1) {
      for (let column = 0; column < uniqueCols; column += 1) {
        segments.push([point(row, column), point(row, (column + 1) % uniqueCols)]);
      }
    }
  }
  return segments;
}

function ventPipeCenterPoints(data: VentPipeData, segments: number): Point3[] {
  const { start, end } = data;
  const bulge = data.bulge ?? 0;
  const planar = Math.hypot(end.x - start.x, end.y - start.y);
  if (Math.abs(bulge) > 1e-6 && planar > 1e-9) {
    const arc = bulgeArc3d(start, end, bulge, { x: 0, y: 0, z: 1 });
    if (arc) {
      const points: Point3[] = [];
      for (let index = 0; index <= segments; index += 1) {
        const ratio = index / segments;
        const radial = rotateAroundAxis(arc.radialStart, arc.normal, arc.angle * ratio);
        const point = add(arc.center, scale(radial, arc.radius));
        point.z = start.z + (end.z - start.z) * ratio;
        points.push(point);
      }
      return points;
    }
  }
  const points: Point3[] = [];
  for (let index = 0; index <= segments; index += 1) {
    const ratio = index / segments;
    points.push({
      x: start.x + (end.x - start.x) * ratio,
      y: start.y + (end.y - start.y) * ratio,
      z: start.z + (end.z - start.z) * ratio,
    });
  }
  return points;
}

function ventPipeRings(data: VentPipeData): VentPipeSolid | null {
  const { start, end, width } = data;
  if (!finitePoint(start) || !finitePoint(end)) return null;
  if (!(width > 0) || !Number.isFinite(width)) return null;
  const height = data.height > 0 && Number.isFinite(data.height) ? data.height : width;
  const sectionType = data.sectionType ?? 0;
  if (sectionType !== 0 && sectionType !== 1) return null;
  const bulge = data.bulge ?? 0;
  const planar = Math.hypot(end.x - start.x, end.y - start.y);
  const isArc = Math.abs(bulge) > 1e-6 && planar > 1e-9;
  let extension = (Number.isFinite(data.flangeThickness) ? data.flangeThickness : 0) * 0.5;
  if (Math.abs(extension) < FLANGE_MIN) extension = DEFAULT_FLANGE_EXTENSION;

  const ringFor = (center: Point3, u: Point3, v: Point3): Point3[] => {
    if (sectionType === 1) {
      const radius = width / 2;
      const points: Point3[] = [];
      for (let index = 0; index < VENT_ROUND_SIDES; index += 1) {
        const angle = (index * 2 * Math.PI) / VENT_ROUND_SIDES;
        points.push(add(
          center,
          add(
            scale(u, Math.cos(angle) * radius),
            scale(v, Math.sin(angle) * radius),
          ),
        ));
      }
      return points;
    }
    return [
      add(center, add(scale(u, width / 2), scale(v, height / 2))),
      add(center, add(scale(u, width / 2), scale(v, -height / 2))),
      add(center, add(scale(u, -width / 2), scale(v, -height / 2))),
      add(center, add(scale(u, -width / 2), scale(v, height / 2))),
    ];
  };

  if (!isArc) {
    const chord = sub(end, start);
    const length = magnitude(chord);
    if (!(length > 1e-9)) return null;
    const dir = scale(chord, 1 / length);
    // Native vent runs trim both ends inward by half the flange thickness
    // (default 2.0) before building the prism faces.
    const extendedStart = add(start, scale(dir, extension));
    const extendedEnd = sub(end, scale(dir, extension));
    const vertical = planar < 1e-9;
    if (sectionType === 1) {
      let u: Point3;
      let v: Point3;
      if (vertical) {
        u = { x: 1, y: 0, z: 0 };
        v = { x: 0, y: 1, z: 0 };
      } else {
        u = unit(cross(dir, { x: 0, y: 0, z: 1 })) ?? { x: 1, y: 0, z: 0 };
        v = unit(cross(dir, u)) ?? { x: 0, y: 1, z: 0 };
      }
      return {
        rings: [ringFor(extendedStart, u, v), ringFor(extendedEnd, u, v)],
        section: 'round',
        layout: 'straight',
      };
    }
    let u: Point3;
    let v: Point3;
    if (vertical) {
      const angle = Number.isFinite(data.verticalAngle) ? data.verticalAngle : 0;
      u = { x: Math.cos(angle), y: Math.sin(angle), z: 0 };
      v = { x: -Math.sin(angle), y: Math.cos(angle), z: 0 };
    } else {
      const worldUp = { x: 0, y: 0, z: 1 };
      const projected = unit(sub(worldUp, scale(dir, dot(worldUp, dir)))) ?? worldUp;
      v = projected;
      const widthAxis = unit(cross(v, dir));
      if (!widthAxis) return null;
      u = widthAxis;
    }
    return {
      rings: [ringFor(extendedStart, u, v), ringFor(extendedEnd, u, v)],
      section: 'rect',
      layout: 'straight',
    };
  }

  const arc = bulgeArc3d(start, end, bulge, { x: 0, y: 0, z: 1 });
  if (!arc) return null;
  const delta = arc.radius > 1e-9 ? extension / arc.radius : 0;
  const sign = arc.angle >= 0 ? 1 : -1;
  const startPhi = -sign * delta;
  const endPhi = arc.angle + sign * delta;
  const span = endPhi - startPhi;
  const rings: Point3[][] = [];
  for (let index = 0; index <= VENT_CURVE_SEGMENTS; index += 1) {
    const ratio = index / VENT_CURVE_SEGMENTS;
    const phi = startPhi + span * ratio;
    const radial = rotateAroundAxis(arc.radialStart, arc.normal, phi);
    const center = add(arc.center, scale(radial, arc.radius));
    center.z = start.z + (end.z - start.z) * ratio;
    const v = { x: 0, y: 0, z: 1 };
    rings.push(ringFor(center, radial, v));
  }
  return { rings, section: sectionType === 0 ? 'rect' : 'round', layout: 'arc' };
}

/** Triangular fan cap for a circular vent ring. */
function roundCapFaces(center: Point3, ring: Point3[], faces: Point3[][]): void {
  const count = ring.length;
  if (count < 3) return;
  for (let index = 0; index < count; index += 1) {
    faces.push([center, ring[index], ring[(index + 1) % count]]);
  }
}

/** Native-style vent pipe face list (quads for rectangular/round sides, triangle fans for round caps). */
export function ventPipeFaces(data: VentPipeData): Point3[][] {
  const kind = data.kind ?? 0;
  if (kind === 1 || kind === 2) return [];
  const solid = ventPipeRings(data);
  if (!solid) return [];
  const faces: Point3[][] = [];
  const ringCount = solid.rings[0].length;
  for (let station = 0; station + 1 < solid.rings.length; station += 1) {
    const a = solid.rings[station];
    const b = solid.rings[station + 1];
    for (let index = 0; index < ringCount; index += 1) {
      const next = (index + 1) % ringCount;
      faces.push([a[index], a[next], b[next], b[index]]);
    }
  }
  const first = solid.rings[0];
  const last = solid.rings[solid.rings.length - 1];
  if (solid.section === 'rect') {
    faces.push(first.map(point => ({ ...point })));
    faces.push(last.map(point => ({ ...point })));
  } else {
    const center = (ring: Point3[]): Point3 => {
      const sum = ring.reduce((acc, point) => add(acc, point), { x: 0, y: 0, z: 0 });
      return scale(sum, 1 / ring.length);
    };
    roundCapFaces(center(first), first, faces);
    roundCapFaces(center(last), last, faces);
  }
  return faces;
}

/** Native-style vent pipe wireframe: centre curve for kind 1/2, prism edges otherwise. */
export function ventPipeWireSegments(data: VentPipeData): Array<[Point3, Point3]> {
  const kind = data.kind ?? 0;
  if (kind === 1 || kind === 2) {
    const planar = Math.hypot(data.end.x - data.start.x, data.end.y - data.start.y);
    const isArc = Math.abs(data.bulge ?? 0) > 1e-6 && planar > 1e-9;
    if (!isArc && Math.hypot(
      data.end.x - data.start.x, data.end.y - data.start.y, data.end.z - data.start.z,
    ) < 1e-9) {
      return [];
    }
    const points = ventPipeCenterPoints(data, isArc ? VENT_CURVE_SEGMENTS : 1);
    const segments: Array<[Point3, Point3]> = [];
    for (let index = 0; index + 1 < points.length; index += 1) {
      segments.push([points[index], points[index + 1]]);
    }
    return segments;
  }
  const solid = ventPipeRings(data);
  if (!solid) return [];
  const segments: Array<[Point3, Point3]> = [];
  const ringCount = solid.rings[0].length;
  for (const ring of solid.rings) {
    for (let index = 0; index < ringCount; index += 1) {
      segments.push([ring[index], ring[(index + 1) % ringCount]]);
    }
  }
  for (let station = 0; station + 1 < solid.rings.length; station += 1) {
    const a = solid.rings[station];
    const b = solid.rings[station + 1];
    for (let index = 0; index < ringCount; index += 1) {
      segments.push([a[index], b[index]]);
    }
  }
  return segments;
}

/** Centre-line points for a vent run (2 endpoints for a line, sampled for an arc). */
export function ventPipeCenterCurve(data: VentPipeData): Point3[] {
  const planar = Math.hypot(data.end.x - data.start.x, data.end.y - data.start.y);
  const isArc = Math.abs(data.bulge ?? 0) > 1e-6 && planar > 1e-9;
  return ventPipeCenterPoints(data, isArc ? VENT_CURVE_SEGMENTS : 1);
}
