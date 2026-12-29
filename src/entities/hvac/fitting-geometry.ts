// Native 3D wireframe geometry for HVAC fittings.
//
// The native fitting service is selected by the record object kind (map
// `Runtime`): 2 elbow, 4 reducer, 5 tee, 7 cross, 9 flange, 10 offset. Flange
// and rectangular elbow branches are ported as row-by-row box/ring grids; the
// remaining services keep the plan fallback and report an explicit pending
// code instead of guessing face geometry.

import type { Point3 } from '../../core/bit-reader.ts';
import type { HvacFitting } from './hvac.ts';
import { DUCT_MIN_DIFF_ANGLE } from './duct-geometry.ts';

const EPS = 1e-9;

export interface FittingWireResult {
  segments: Array<[Point3, Point3]>;
  pending: string[];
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

function finitePoint(point: Point3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function rotateAroundAxis(value: Point3, axis: Point3, angle: number): Point3 {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const axisCross = cross(axis, value);
  const projection = scale(axis, dot(axis, value) * (1 - cosine));
  return add(add(scale(value, cosine), scale(axisCross, sine)), projection);
}

function perpendicular(value: Point3, axis: Point3): Point3 | null {
  const projected = sub(value, scale(axis, dot(value, axis)));
  return unit(projected);
}

function boxEdges(
  center: Point3,
  wAxis: Point3,
  hAxis: Point3,
  tAxis: Point3,
  w0: number, w1: number,
  h0: number, h1: number,
  t0: number, t1: number,
  out: Array<[Point3, Point3]>,
): void {
  const corner = (w: number, h: number, t: number): Point3 => add(
    center,
    add(add(scale(wAxis, w), scale(hAxis, h)), scale(tAxis, t)),
  );
  const points: Point3[] = [
    corner(w0, h0, t0), corner(w1, h0, t0), corner(w1, h1, t0), corner(w0, h1, t0),
    corner(w0, h0, t1), corner(w1, h0, t1), corner(w1, h1, t1), corner(w0, h1, t1),
  ];
  const edges: ReadonlyArray<readonly [number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (const [a, b] of edges) out.push([points[a], points[b]]);
}

function flangeWire(data: HvacFitting, out: Array<[Point3, Point3]>): string[] {
  const pending: string[] = [];
  const { pt0, pt2, width0 } = data;
  if (!(width0 > 0) || !finitePoint(pt0) || !finitePoint(pt2)) return pending;
  const height = data.height0 !== undefined && data.height0 > 0 ? data.height0 : width0;
  const thicknessVector = sub(pt2, pt0);
  const thickness = magnitude(thicknessVector);
  if (!(thickness > EPS)) {
    pending.push('flange_zero_thickness');
    return pending;
  }
  const tAxis = unit(thicknessVector);
  if (!tAxis) {
    pending.push('flange_zero_thickness');
    return pending;
  }
  const rawNormal = data.normal && finitePoint(data.normal) ? data.normal : { x: 0, y: 0, z: 1 };
  let normal = unit(rawNormal);
  if (normal && Math.abs(dot(normal, tAxis)) > 1 - 1e-6) normal = null;
  if (!normal) normal = perpendicular(Math.abs(tAxis.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }, tAxis);
  if (!normal) return pending;
  const wAxis = unit(cross(normal, tAxis));
  if (!wAxis) return pending;
  const hAxis = normal;
  const center = scale(add(pt0, pt2), 0.5);
  const rim = data.extra;
  const halfT = thickness / 2;
  if ((data.sectionType ?? 0) === 1) {
    pending.push('flange_round_approximate');
    const sides = 24;
    const inner = width0 / 2;
    const outer = inner + rim;
    const ring = (radius: number, t: number): Point3[] => {
      const points: Point3[] = [];
      for (let index = 0; index < sides; index += 1) {
        const angle = (index * 2 * Math.PI) / sides;
        points.push(add(center, add(
          scale(wAxis, Math.cos(angle) * radius),
          add(scale(hAxis, Math.sin(angle) * radius), scale(tAxis, t)),
        )));
      }
      return points;
    };
    const outerLow = ring(outer, -halfT);
    const outerHigh = ring(outer, halfT);
    const innerLow = ring(inner, -halfT);
    const innerHigh = ring(inner, halfT);
    for (let index = 0; index < sides; index += 1) {
      const next = (index + 1) % sides;
      out.push([outerLow[index], outerLow[next]], [outerHigh[index], outerHigh[next]]);
      out.push([innerLow[index], innerLow[next]], [innerHigh[index], innerHigh[next]]);
      out.push([outerLow[index], outerHigh[index]], [innerLow[index], innerHigh[index]]);
      out.push([outerLow[index], innerLow[index]], [outerHigh[index], innerHigh[index]]);
    }
    return pending;
  }
  const innerW = width0 / 2;
  const innerH = height / 2;
  const outerW = innerW + rim;
  const outerH = innerH + rim;
  if (!(outerW > innerW) || !(outerH > innerH)) {
    pending.push('flange_zero_rim');
    return pending;
  }
  // Four bars: the top/bottom bars span the outer width, while the side bars
  // sit between the inner horizontal edges (native ring layout).
  boxEdges(center, wAxis, hAxis, tAxis, -outerW, outerW, innerH, outerH, -halfT, halfT, out);
  boxEdges(center, wAxis, hAxis, tAxis, -outerW, outerW, -outerH, -innerH, -halfT, halfT, out);
  boxEdges(center, wAxis, hAxis, tAxis, innerW, outerW, -innerH, innerH, -halfT, halfT, out);
  boxEdges(center, wAxis, hAxis, tAxis, -outerW, -innerW, -innerH, innerH, -halfT, halfT, out);
  return pending;
}

function elbowWire(data: HvacFitting, out: Array<[Point3, Point3]>): string[] {
  const pending: string[] = [];
  const { pt0, pt1, pt2 } = data;
  if (!finitePoint(pt0) || !finitePoint(pt1) || !finitePoint(pt2)) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  if ((data.sectionType ?? 0) === 1) {
    pending.push('elbow_round_pending');
    return pending;
  }
  if (data.style !== undefined && ![1, 2, 0x10, 0x11].includes(data.style)) {
    pending.push('elbow_style_pending');
  }
  const arm0 = sub(pt0, pt1);
  const arm2 = sub(pt2, pt1);
  const length0 = magnitude(arm0);
  const length2 = magnitude(arm2);
  if (!(length0 > EPS) || !(length2 > EPS)) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  const uDir = scale(arm0, 1 / length0);
  const vDir = scale(arm2, 1 / length2);
  const cosine = Math.max(-1, Math.min(1, dot(uDir, vDir)));
  const angle = Math.acos(cosine);
  if (!(angle > 1e-6) || !(angle < Math.PI - 1e-6)) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  // The bend axis is the normal of the plane spanned by the two arms. The
  // elbow turns by the deflection angle between the incoming arm (-uDir) and
  // the outgoing arm (vDir), not by the angle between the arms themselves.
  let axis = unit(cross(vDir, uDir));
  if (!axis) {
    const normal = data.normal && finitePoint(data.normal) ? unit(data.normal) : null;
    axis = normal;
  }
  if (!axis) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  const deflection = Math.PI - angle;
  const cut = Number.isFinite(data.straight) && data.straight >= 0 ? data.straight : 50;
  const tangent0 = length0 - cut;
  const tangent2 = length2 - cut;
  if (!(tangent0 > EPS) || !(tangent2 > EPS)) {
    pending.push('elbow_cut_exceeds_arm');
    return pending;
  }
  const tanHalf = Math.tan(deflection / 2);
  if (!(tanHalf > 1e-12) || !Number.isFinite(tanHalf)) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  const radius0 = tangent0 / tanHalf;
  const radius2 = tangent2 / tanHalf;
  if (!(radius0 > EPS) || !(radius2 > EPS)) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  if (Math.abs(radius0 - radius2) > 1e-3 * Math.max(radius0, radius2, 1)) {
    pending.push('elbow_noncircular_bend');
  }
  const width0 = data.width0 > 0 ? data.width0 : data.width2;
  const width2 = data.width2 > 0 ? data.width2 : width0;
  const height0 = data.height0 !== undefined && data.height0 > 0 ? data.height0 : width0;
  const height2 = data.height2 !== undefined && data.height2 > 0 ? data.height2 : height0;
  if (!(width0 > 0) || !(width2 > 0) || !(height0 > 0) || !(height2 > 0)) {
    pending.push('elbow_section_invalid');
    return pending;
  }
  const segments = Math.max(1, Math.round(deflection / DUCT_MIN_DIFF_ANGLE));
  const tangentStart = add(pt1, scale(uDir, tangent0));
  // The station radius at the first tangent point is the in-plane direction
  // perpendicular to the incoming arm; rotating it by the deflection around
  // the bend axis sweeps the bend.
  const radialStart = unit(add(scale(vDir, -1), scale(uDir, dot(vDir, uDir))));
  if (!radialStart) {
    pending.push('elbow_geometry_invalid');
    return pending;
  }
  const arcCenter = sub(tangentStart, scale(radialStart, radius0));
  const stations: Array<{ center: Point3; radial: Point3; width: number; height: number }> = [
    { center: pt0, radial: radialStart, width: width0, height: height0 },
  ];
  for (let index = 0; index <= segments; index += 1) {
    const t = index / segments;
    const radial = rotateAroundAxis(radialStart, axis, deflection * t);
    const radius = radius0 + (radius2 - radius0) * t;
    stations.push({
      center: add(arcCenter, scale(radial, radius)),
      radial,
      width: width0 + (width2 - width0) * t,
      height: height0 + (height2 - height0) * t,
    });
  }
  const radialEnd = rotateAroundAxis(radialStart, axis, deflection);
  stations.push({ center: pt2, radial: radialEnd, width: width2, height: height2 });
  // In a horizontal (plan) bend the section height stays world-vertical and
  // the width stays horizontal, as on the connected horizontal ducts. A
  // nearly-horizontal bend whose arms change elevation still keeps vertical
  // side walls, so its section axis is world Z rather than the tilted bend
  // plane normal.
  const planBend = Math.abs(axis.z) > 0.5;
  const acrossAxis = planBend
    ? { x: 0, y: 0, z: axis.z > 0 ? 1 : -1 }
    : axis;
  const horizontal = (value: Point3): Point3 | null => {
    const projected = sub(value, scale(acrossAxis, dot(value, acrossAxis)));
    return unit(projected);
  };
  const rings: Point3[][] = stations.map((station) => {
    const wAxis = acrossAxis;
    const hAxis = planBend ? (horizontal(station.radial) ?? station.radial) : station.radial;
    // The elbow record's `R3`/`R8` (`height`) is the section dimension across
    // the bend plane (along the bend axis); `R5`/`R7` (`width`) is the
    // in-plane dimension along the station radius. This matches the connected
    // ducts' width (side axis) and height (duct-plane normal).
    const corner = (sw: number, sh: number): Point3 => add(
      station.center,
      add(scale(wAxis, sw * station.height / 2), scale(hAxis, sh * station.width / 2)),
    );
    return [corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)];
  });
  for (const ring of rings) {
    for (let index = 0; index < 4; index += 1) {
      out.push([ring[index], ring[(index + 1) % 4]]);
    }
  }
  for (let index = 0; index + 1 < rings.length; index += 1) {
    const a = rings[index];
    const b = rings[index + 1];
    for (let corner = 0; corner < 4; corner += 1) out.push([a[corner], b[corner]]);
  }
  return pending;
}

/** Native 3D wireframe for one fitting; unresolved branches return a pending code. */
export function hvacFittingWireSegments(data: HvacFitting): FittingWireResult {
  const segments: Array<[Point3, Point3]> = [];
  const pending: string[] = [];
  const runtime = data.runtime;
  const kind = runtime === 9 ? 'flange'
    : runtime === 2 ? 'elbow'
      : runtime === 4 ? 'reducer'
        : runtime === 5 ? 'tee'
          : runtime === 7 ? 'cross'
            : runtime === 10 ? 'offset'
              : data.type;
  if (kind === 'flange') {
    pending.push(...flangeWire(data, segments));
  } else if (kind === 'elbow') {
    pending.push(...elbowWire(data, segments));
  } else {
    pending.push(`${kind}_3d_pending`);
  }
  return { segments, pending };
}
