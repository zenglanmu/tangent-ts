// World-space spatial representation for the host's 3D camera views.
//
// The projected `elevation` / `section` / `axon` views in `view.ts` produce
// screen-space 2D drawings. A 3D viewport needs the same parameter model in
// world coordinates instead, so this module emits the building elements as 3D
// edges (bottom/top outlines, vertical edges, opening frames and the 3D
// multi-view blocks). The host's camera then supplies elevation, side,
// isometric and orbit views without a per-camera re-decode.
//
// Only classes that have a 3D parameter model are replaced. Every other plan
// primitive (text, dimensions, symbols, equipment, pipes, …) stays in the
// spatial result unchanged, just as ordinary 2D CAD geometry remains visible in
// a 3D view. That keeps the derived representation complete while the 3D
// building model gains real height.

import type { Point3 } from '../core/bit-reader.ts';
import type { DecodedEntity, Primitive } from '../abi/types.ts';
import { mvInsertViewPrimitive } from '../entities/architecture/mvinsert.ts';
import { openingFrameSegments, openingSourceBlockPrimitives } from '../entities/architecture/opening.ts';
import { slabOcsBasis, slabOcsPoint } from '../entities/architecture/slab.ts';
import { handrailWireSegments } from '../entities/architecture/handrail.ts';
import type { RailData } from '../entities/architecture/rail.ts';
import { railBlockPlacements } from '../entities/architecture/rail.ts';
import type { WallData } from '../entities/architecture/wall.ts';
import {
  airletsViewSegments, apronViewSegments, areaRedLineViewSegments, ascentViewSegments,
  extinguisherViewSegments, eEquipmentViewPrism,
  evacPathViewSegments, fireViewSegments, openingSlotViewSegments, poolViewSegments,
  rectStairViewPrism, struHangerViewSegments,
  struBarViewSegments, struPlainNumberViewSegments, struReinBarViewSegments,
  struSelfBaseViewSegments, struStirrupViewSegments, struSymFocusViewSegments,
  struSymbInsituViewSegments, struWColuViewSegments, reinIndexDimViewSegments,
  beamViewSegments, ductViewSegments, flangeViewSegments, landformViewSegments,
  pipeViewSegments, pumpViewSegments, struHoleViewSegments, trenchFittingViewSegments,
  radiatorViewSegments, roofViewSegments, slopeViewSegments, ventPipeViewSegments,
  floorRectViewSegments, roofExtraViewSegments, sectionPathSignViewSegments, spaceViewSegments,
  verticalSectionFeedViewSegments, verticalSectionViewSegments, wallPatchViewSegments,
  struSectStairViewSegments, struSlabViewSegments, trenchViewSegments, wallPrism,
  wellViewSegments,
} from './view.ts';
import { poly2dPrimitives } from '../core/poly2d.ts';
import { tchBuiltinBlock3d } from '../blocks/tchsys3d.ts';
import type { CeilingScreenData } from '../entities/hvac/ceilingscreen.ts';
import type { Model } from './view.ts';

type Push = (handle: bigint, primitive: Primitive) => void;

interface SpatialResult {
  entities: DecodedEntity[];
  /** Handles whose plan primitives the spatial representation replaces. */
  replaced: Set<bigint>;
  diagnostics: string[];
}

/** Emit the world-space edges of a vertical prism. */
function emitPrism(handle: bigint, base: Point3[], height: number, push: Push): void {
  if (base.length < 3 || !(height > 0)) return;
  const z0 = base[0].z;
  const z1 = z0 + height;
  const points: Point3[] = [];
  for (let index = 0; index < base.length; index += 1) {
    const next = base[(index + 1) % base.length];
    const a = base[index];
    points.push(
      { x: a.x, y: a.y, z: z0 }, { x: next.x, y: next.y, z: z0 },
      { x: a.x, y: a.y, z: z1 }, { x: next.x, y: next.y, z: z1 },
      { x: a.x, y: a.y, z: z0 }, { x: a.x, y: a.y, z: z1 },
    );
  }
  push(handle, { kind: 1, points });
}

function emitOrientedPrism(
  handle: bigint,
  base: Point3[],
  height: number,
  direction: Point3,
  push: Push,
): void {
  if (base.length < 3 || !(height > 0)) return;
  const top = base.map(point => ({
    x: point.x + direction.x * height,
    y: point.y + direction.y * height,
    z: point.z + direction.z * height,
  }));
  const points: Point3[] = [];
  for (let index = 0; index < base.length; index += 1) {
    const next = (index + 1) % base.length;
    const a = base[index];
    const b = base[next];
    points.push(
      a, b, top[index], top[next], a, top[index],
    );
  }
  push(handle, { kind: 1, points });
}

/** Curved wall: two concentric arcs at the base/top plus the four end edges. */
function emitCurvedWall(handle: bigint, wall: WallData, push: Push): void {
  const theta = wall.angle;
  const half = Math.abs(theta) / 2;
  const sinHalf = Math.sin(half);
  if (!(sinHalf > 1e-9)) return;
  const radius = wall.length / (2 * sinHalf);
  const rise = radius * Math.cos(half) * Math.sign(theta);
  const cx = (wall.start.x + wall.end.x) / 2 - ((wall.end.y - wall.start.y) / wall.length) * rise;
  const cy = (wall.start.y + wall.end.y) / 2 + ((wall.end.x - wall.start.x) / wall.length) * rise;
  const direction = Math.sign(theta);
  const startAngle = Math.atan2(wall.start.y - cy, wall.start.x - cx);
  const sweep = Math.abs(theta);
  const outer = direction > 0 ? radius + wall.right : radius + wall.left;
  const inner = direction > 0 ? radius - wall.left : radius - wall.right;
  if (![cx, cy, radius, startAngle, sweep, outer, inner].every(Number.isFinite) ||
      !(inner > 1e-6) || !(outer > inner)) {
    return;
  }
  const z0 = wall.start.z;
  const z1 = z0 + wall.height;
  const arc = (planeZ: number, circleRadius: number): Primitive => ({
    kind: 2, cx, cy, cz: planeZ, radius: circleRadius,
    startAngle, sweep: direction * sweep,
  });
  push(handle, arc(z0, outer));
  push(handle, arc(z1, outer));
  push(handle, arc(z0, inner));
  push(handle, arc(z1, inner));
  const endAngle = startAngle + direction * sweep;
  const endpoints: Point3[] = [];
  for (const [circleRadius, angle] of [
    [outer, startAngle], [inner, startAngle],
    [outer, endAngle], [inner, endAngle],
  ] as const) {
    const x = cx + circleRadius * Math.cos(angle);
    const y = cy + circleRadius * Math.sin(angle);
    endpoints.push({ x, y, z: z0 }, { x, y, z: z1 });
  }
  push(handle, { kind: 1, points: endpoints });
}

/** Vertical panel: the same rectangle the projected views use, in world space. */
function emitPanel(handle: bigint, panel: Model['vertslabs'][number]['data'], push: Push): void {
  const half = panel.width / 2;
  const x0 = panel.center.x - half;
  const x1 = panel.center.x + half;
  const y = panel.center.y;
  const z0 = panel.baseZ;
  const z1 = panel.baseZ + panel.height;
  push(handle, {
    kind: 1,
    points: [
      { x: x0, y, z: z0 }, { x: x1, y, z: z0 },
      { x: x0, y, z: z1 }, { x: x1, y, z: z1 },
      { x: x0, y, z: z0 }, { x: x0, y, z: z1 },
      { x: x1, y, z: z0 }, { x: x1, y, z: z1 },
    ],
  });
}

/** Railing: the top polyline plus one vertical post at every vertex. */
function emitRail(
  handle: bigint,
  rail: { points: Point3[]; height: number },
  push: Push,
): void {
  if (rail.points.length < 2 || !(rail.height > 0)) return;
  const points: Point3[] = [];
  for (let index = 0; index < rail.points.length; index += 1) {
    const point = rail.points[index];
    const top = { x: point.x, y: point.y, z: point.z + rail.height };
    if (index + 1 < rail.points.length) {
      const next = rail.points[index + 1];
      points.push(top, { x: next.x, y: next.y, z: next.z + rail.height });
    }
    points.push({ x: point.x, y: point.y, z: point.z }, top);
  }
  push(handle, { kind: 1, points });
}

function emitRailArray(handle: bigint, data: RailData, push: Push): number {
  const blockArray = railBlockPlacements(data);
  if (blockArray === null) {
    emitRail(handle, {
      points: data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z })),
      height: data.unitWidth,
    }, push);
    return 0;
  }
  for (const placement of blockArray.placements) {
    push(handle, {
      kind: 5,
      block: data.unitId ?? 0n,
      origin: placement.origin,
      scale: { x: placement.scaleX, y: 1, z: 1 },
      rotation: placement.rotation,
    });
  }
  return blockArray.slopePending;
}

/** Ceiling screen: extruded Poly2D outline (base/top edges plus vertex posts). */
function emitCeilingScreen(
  handle: bigint,
  screen: CeilingScreenData,
  push: Push,
): void {
  const { outline, elevation } = screen;
  if (outline.vertices.length < 2 || !(screen.height > 0)) return;
  const reasons = new Map<string, number>();
  const base = poly2dPrimitives(outline, elevation, reasons, 'vendor.tch.ceilingscreen');
  const top = poly2dPrimitives(outline, elevation + screen.height, reasons, 'vendor.tch.ceilingscreen');
  for (const primitive of [...base, ...top]) push(handle, primitive);
  const posts: Point3[] = [];
  for (const vertex of outline.vertices) {
    posts.push(
      { x: vertex.x, y: vertex.y, z: elevation },
      { x: vertex.x, y: vertex.y, z: elevation + screen.height },
    );
  }
  if (posts.length >= 2) push(handle, { kind: 1, points: posts });
}

/** Door/window frame as the vertical rectangle defined by its placement. */
function emitOpening(
  handle: bigint,
  opening: Model['openings'][number]['data'],
  push: Push,
): void {
  const sourceBlocks = openingSourceBlockPrimitives(opening);
  if (sourceBlocks.length > 0) {
    for (const block of sourceBlocks) push(handle, block);
    return;
  }
  // T30 routes only the ordinary door/window kinds through block3d; the
  // arc/bay/band/door-window/two-door kinds have dedicated drawing routines.
  const builtin3dName = opening.kind === 0
    ? '$TCHSYS$DOOR3D'
    : opening.kind === 1
      ? '$TCHSYS$WIN3D'
      : null;
  const builtin3d = builtin3dName ? tchBuiltinBlock3d(builtin3dName) : null;
  if (builtin3d && builtin3d.segments3d.length >= 6) {
    const points = builtin3d.segments3d;
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let index = 0; index + 2 < points.length; index += 3) {
      minX = Math.min(minX, points[index]); maxX = Math.max(maxX, points[index]);
      minY = Math.min(minY, points[index + 1]); maxY = Math.max(maxY, points[index + 1]);
      minZ = Math.min(minZ, points[index + 2]); maxZ = Math.max(maxZ, points[index + 2]);
    }
    const spanX = maxX - minX, spanY = maxY - minY, spanZ = maxZ - minZ;
    const depth = opening.thickness > 0 ? opening.thickness : spanY;
    if (spanX > 0 && spanZ > 0 && depth > 0 &&
        Number.isFinite(opening.width) && Number.isFinite(opening.height)) {
      const sxSignBase = opening.mirror === 1 || opening.mirror === 2 ? -1 : 1;
      const sySign = opening.mirror === 2 || opening.mirror === 3 ? -1 : 1;
      const sz = opening.height / spanZ;
      const cosine = Math.cos(opening.angle);
      const sine = Math.sin(opening.angle);
      const out: Point3[] = [];
      const parts = opening.kind === 7
        ? [
            { offset: -opening.width / 4, width: opening.width / 2, flip: 1 },
            { offset: opening.width / 4, width: opening.width / 2, flip: -1 },
          ]
        : [{ offset: 0, width: opening.width, flip: sxSignBase }];
      for (const part of parts) {
        const sx = part.flip * part.width / spanX;
        const sy = spanY > 0 ? sySign * depth / spanY : 0;
        for (let index = 0; index + 5 < points.length; index += 6) {
          for (let endpoint = 0; endpoint < 2; endpoint += 1) {
            const base = index + endpoint * 3;
            const lx = points[base] * sx + part.offset;
            const ly = points[base + 1] * sy;
            const lz = (points[base + 2] - minZ) * sz;
            out.push({
              x: opening.position.x + cosine * lx - sine * ly,
              y: opening.position.y + sine * lx + cosine * ly,
              z: opening.position.z + lz,
            });
          }
        }
      }
      push(handle, { kind: 1, points: out });
      return;
    }
  }
  const points: Point3[] = [];
  for (const [from, to] of openingFrameSegments(opening)) points.push(from, to);
  push(handle, { kind: 1, points });
}

/** Build the world-space 3D result for one parameter model. */
export function renderSpatial(model: Model): SpatialResult {
  const byHandle = new Map<bigint, Primitive[]>();
  const push: Push = (handle, primitive) => {
    const list = byHandle.get(handle);
    if (list) list.push(primitive);
    else byHandle.set(handle, [primitive]);
  };

  for (const wall of model.walls) {
    emitPrism(wall.handle, wallPrism(wall.data).base, wall.data.height, push);
  }
  for (const wall of model.curvedWalls) {
    emitCurvedWall(wall.handle, wall.data, push);
  }
  for (const column of model.columns) {
    emitPrism(column.handle, column.data.outline, column.data.height, push);
  }
  for (const screen of model.ceilingscreens) {
    emitCeilingScreen(screen.handle, screen.data, push);
  }
  let waterTankCylinderApproximations = 0;
  let waterTankHoleApproximations = 0;
  let waterTankSleeperApproximations = 0;
  let waterTankCoverApproximations = 0;
  let waterTankCoverPending = 0;
  let waterTankCoverMissing = 0;
  let sumpPitBoxApproximations = 0;
  let sumpPitHoleApproximations = 0;
  let sumpPitPumpApproximations = 0;
  let sumpPitPumpBlockPending = 0;
  for (const pit of model.sumppits) {
    const data = pit.data;
    if (!(data.length > 0) || !(data.width > 0) || !(data.height > 0) ||
        ![data.angle, data.position.x, data.position.y, data.position.z, data.coverOffset].every(Number.isFinite)) {
      continue;
    }
    const cos = Math.cos(data.angle), sin = Math.sin(data.angle);
    const shift = data.width * 0.5 + data.coverOffset;
    const center = {
      x: data.position.x + sin * shift,
      y: data.position.y - cos * shift,
      z: data.position.z,
    };
    const halfX = data.length * 0.5, halfY = data.width * 0.5;
    const corner = (x: number, y: number): Point3 => ({
      x: center.x + x * halfX * cos - y * halfY * sin,
      y: center.y + x * halfX * sin + y * halfY * cos,
      z: center.z,
    });
    emitPrism(pit.handle, [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], data.height, push);
    sumpPitBoxApproximations += 1;
    const holeHeight = data.holeHeight > 0 ? data.holeHeight : data.height;
    if (data.showHole && data.holeCount > 0 && data.holeSize > 0 &&
        Number.isFinite(data.holeSize) && Number.isFinite(holeHeight) && holeHeight > 0) {
      const holeCount = Math.min(data.holeCount, data.holePositions.length);
      for (let index = 0; index < holeCount; index += 1) {
        const point = data.holePositions[index];
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y) ||
            !Number.isFinite(point.z)) {
          continue;
        }
        if (data.holeShape === 0) {
          const sides = 24;
          const base: Point3[] = [];
          const half = data.holeSize * 0.5;
          for (let side = 0; side < sides; side += 1) {
            const angle = side * (Math.PI * 2 / sides);
            base.push({
              x: point.x + Math.cos(angle) * half,
              y: point.y + Math.sin(angle) * half,
              z: point.z,
            });
          }
          emitPrism(pit.handle, base, holeHeight, push);
        } else {
          const half = data.holeSize * 0.5;
          const holeCorner = (x: number, y: number): Point3 => ({
            x: point.x + x * half * cos - y * half * sin,
            y: point.y + x * half * sin + y * half * cos,
            z: point.z,
          });
          emitPrism(
            pit.handle,
            [holeCorner(-1, -1), holeCorner(1, -1), holeCorner(1, 1), holeCorner(-1, 1)],
            holeHeight,
            push,
          );
        }
        sumpPitHoleApproximations += 1;
      }
    }
    if (data.pumpVisible && data.pumpCount > 0 && data.pumpPositions.length > 0) {
      const pumpLength = data.pumpLength > 0 ? data.pumpLength : data.pumpPlanLength;
      const pumpWidth = data.pumpWidth > 0 ? data.pumpWidth : data.pumpPlanWidth;
      const pumpHeight = data.pumpHeight > 0 ? data.pumpHeight : data.height;
      if (pumpLength > 0 && pumpWidth > 0 && pumpHeight > 0 &&
          [pumpLength, pumpWidth, pumpHeight].every(Number.isFinite)) {
        const pumpCount = Math.min(data.pumpCount, data.pumpPositions.length);
        for (let index = 0; index < pumpCount; index += 1) {
          const point = data.pumpPositions[index];
          if (!Number.isFinite(point.x) || !Number.isFinite(point.y) ||
              !Number.isFinite(point.z)) {
            continue;
          }
          if ((data.pump3dHandle ?? 0n) !== 0n) {
            push(pit.handle, {
              kind: 5,
              block: data.pump3dHandle ?? 0n,
              origin: { x: point.x, y: point.y, z: point.z },
              scale: { x: pumpLength, y: pumpWidth, z: pumpHeight },
              rotation: data.angle,
            });
            sumpPitPumpBlockPending += 1;
            sumpPitPumpApproximations += 1;
            continue;
          }
          const halfLength = pumpLength * 0.5;
          const halfWidth = pumpWidth * 0.5;
          const pumpCorner = (x: number, y: number): Point3 => ({
            x: point.x + x * halfLength * cos - y * halfWidth * sin,
            y: point.y + x * halfLength * sin + y * halfWidth * cos,
            z: point.z,
          });
          emitPrism(
            pit.handle,
            [pumpCorner(-1, -1), pumpCorner(1, -1), pumpCorner(1, 1), pumpCorner(-1, 1)],
            pumpHeight,
            push,
          );
          sumpPitPumpApproximations += 1;
      }
    }
  }
}
  for (const tank of model.watertanks) {
    const dimensions = tank.data.dimensions;
    const halfLength = dimensions.length * 500;
    const halfWidth = dimensions.width * 500;
    const height = dimensions.height * 1000;
    const center = tank.data.points[0];
    if (
      !(halfLength > 0) || !(halfWidth > 0) || !(height > 0) ||
      ![center.x, center.y, center.z, dimensions.rotation].every(Number.isFinite)
    ) {
      continue;
    }
    const cosine = Math.cos(dimensions.rotation);
    const sine = Math.sin(dimensions.rotation);
    if (tank.data.shapeType === 0) {
      const baseZ = center.z + dimensions.width * 1000;
      const radius = halfLength;
      const sides = 32;
      const points: Point3[] = [];
      for (let index = 0; index < sides; index += 1) {
        const angle = dimensions.rotation + index * (Math.PI * 2 / sides);
        points.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
          z: baseZ,
        });
      }
      emitPrism(tank.handle, points, height, push);
      if ((tank.data.block3dHandle ?? 0n) !== 0n) {
        const coverScale = dimensions.length * 500;
        push(tank.handle, {
          kind: 5,
          block: tank.data.block3dHandle ?? 0n,
          origin: {
            x: center.x, y: center.y,
            z: center.z + (dimensions.width + dimensions.height) * 1000,
          },
          scale: { x: coverScale, y: coverScale, z: coverScale },
          rotation: 0,
        });
        push(tank.handle, {
          kind: 5,
          block: tank.data.block3dHandle ?? 0n,
          origin: { x: center.x, y: center.y, z: center.z + dimensions.width * 1000 },
          scale: { x: coverScale, y: coverScale, z: -coverScale },
          rotation: 0,
        });
        waterTankCoverApproximations += 2;
      } else {
        waterTankCoverMissing += 1;
      }
      waterTankCylinderApproximations += 1;
      continue;
    }
    if (tank.data.shapeType === 2) {
      // Horizontal round tank: axis along xdir with length = Height and
      // radius = Length/2, resting on the stored location's z plane.
      const radius = halfLength;
      const halfAxis = height * 0.5;
      const axisZ = center.z + dimensions.length * 500 + dimensions.width * 1000;
      const sides = 32;
      const points: Point3[] = [];
      for (let index = 0; index < sides; index += 1) {
        const theta = index * (Math.PI * 2 / sides);
        const next = (index + 1) * (Math.PI * 2 / sides);
        const offset = (angle: number): Point3 => ({
          x: center.x - sine * Math.cos(angle) * radius,
          y: center.y + cosine * Math.cos(angle) * radius,
          z: axisZ + Math.sin(angle) * radius,
        });
        const a = offset(theta);
        const b = offset(next);
        const a0 = { x: a.x - cosine * halfAxis, y: a.y - sine * halfAxis, z: a.z };
        const a1 = { x: a.x + cosine * halfAxis, y: a.y + sine * halfAxis, z: a.z };
        const b0 = { x: b.x - cosine * halfAxis, y: b.y - sine * halfAxis, z: b.z };
        const b1 = { x: b.x + cosine * halfAxis, y: b.y + sine * halfAxis, z: b.z };
        points.push(a0, a1, b0, b1, a0, b0, a1, b1);
      }
      push(tank.handle, { kind: 1, points });
      if ((tank.data.block3dHandle ?? 0n) !== 0n) {
        waterTankCoverPending += 2;
      } else {
        waterTankCoverMissing += 1;
      }
      waterTankCylinderApproximations += 1;
      continue;
    }
    const baseZ = center.z + (tank.data.bools[1] ? dimensions.sleeperWidth * 1000 : 0);
    const corner = (x: number, y: number): Point3 => ({
      x: center.x + x * halfLength * cosine - y * halfWidth * sine,
      y: center.y + x * halfLength * sine + y * halfWidth * cosine,
      z: baseZ,
    });
    emitPrism(tank.handle, [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], height, push);
    if (tank.data.bools[0] && dimensions.holeWidth > 0) {
      const hole = tank.data.points[1];
      const holeZ = hole.z + dimensions.sleeperWidth * 1000 + height;
      const holeRadius = dimensions.holeWidth * 500;
      if (tank.data.holeRect) {
        const base: Point3[] = [];
        for (let side = 0; side < 24; side += 1) {
          const angle = side * (Math.PI * 2 / 24);
          base.push({
            x: hole.x + Math.cos(angle) * holeRadius,
            y: hole.y + Math.sin(angle) * holeRadius,
            z: holeZ,
          });
        }
        emitPrism(tank.handle, base, 100, push);
      } else {
        const halfHole = dimensions.holeWidth * 500;
        const holeCorner = (x: number, y: number): Point3 => ({
          x: hole.x + x * halfHole * cosine - y * halfHole * sine,
          y: hole.y + x * halfHole * sine + y * halfHole * cosine,
          z: holeZ,
        });
        emitPrism(
          tank.handle,
          [holeCorner(-1, -1), holeCorner(1, -1), holeCorner(1, 1), holeCorner(-1, 1)],
          100, push,
        );
      }
      waterTankHoleApproximations += 1;
    }
    if (tank.data.bools[1] && tank.data.sleeperNum >= 2 &&
        dimensions.spare > 0 && dimensions.sleeperWidth > 0) {
      const count = Math.min(tank.data.sleeperNum, 64);
      const orientation = tank.data.sleeperOrientation;
      const sleeperLength = (orientation === 0 ? dimensions.length : dimensions.width) + 0.1;
      const sleeperAngle = dimensions.rotation + (orientation === 0 ? 0 : Math.PI / 2);
      const sleeveCos = Math.cos(sleeperAngle);
      const sleeveSin = Math.sin(sleeperAngle);
      const axisLength = (orientation === 0 ? dimensions.width : dimensions.length) * 1000;
      const halfSleeperLength = sleeperLength * 500;
      const halfSleeperWidth = dimensions.spare * 500;
      for (let index = 0; index < count; index += 1) {
        const t = count > 1 ? index / (count - 1) : 0.5;
        const offset = (t - 0.5) * axisLength;
        const lx = orientation === 0 ? 0 : offset;
        const ly = orientation === 0 ? offset : 0;
        const px = center.x + lx * cosine - ly * sine;
        const py = center.y + lx * sine + ly * cosine;
        const sleeperCorner = (x: number, y: number): Point3 => ({
          x: px + x * halfSleeperLength * sleeveCos - y * halfSleeperWidth * sleeveSin,
          y: py + x * halfSleeperLength * sleeveSin + y * halfSleeperWidth * sleeveCos,
          z: center.z,
        });
        emitPrism(
          tank.handle,
          [
            sleeperCorner(-1, -1), sleeperCorner(1, -1),
            sleeperCorner(1, 1), sleeperCorner(-1, 1),
          ],
          dimensions.sleeperWidth * 1000,
          push,
        );
        waterTankSleeperApproximations += 1;
      }
    }
  }
  let openingNativePending = 0;
  let openingSourceBlockPending = 0;
  for (const opening of model.openings) {
    if (opening.data.kind >= 2 && opening.data.kind <= 7) openingNativePending += 1;
    if ((opening.data.block2d ?? 0n) !== 0n || (opening.data.block3d ?? 0n) !== 0n) {
      openingSourceBlockPending += 1;
    }
    emitOpening(opening.handle, opening.data, push);
  }
  let slabNormalPending = 0;
  for (const slab of model.slabs) {
    const normal = slab.data.normal;
    const normalMagnitude = normal
      ? Math.hypot(normal.x, normal.y, normal.z) : 0;
    const pendingNormal = !!normal && normalMagnitude > 1e-9 &&
      (Math.abs(normal.x) > 1e-6 || Math.abs(normal.y) > 1e-6 ||
        normal.z <= 0);
    const basis = pendingNormal ? slabOcsBasis(normal) : null;
    if (pendingNormal) {
      slabNormalPending += 1;
    }
    if (basis) {
      emitOrientedPrism(
        slab.handle,
        slab.data.base.map(point => slabOcsPoint(point, basis)),
        slab.data.height,
        basis.zAxis,
        push,
      );
    } else {
      emitPrism(slab.handle, slab.data.base, slab.data.height, push);
    }
    for (const hole of slab.data.holes ?? []) {
      if (basis) {
        emitOrientedPrism(
          slab.handle,
          hole.map(point => slabOcsPoint(point, basis)),
          slab.data.height,
          basis.zAxis,
          push,
        );
      } else {
        emitPrism(slab.handle, hole, slab.data.height, push);
      }
    }
  }
  for (const panel of model.vertslabs) {
    emitPanel(panel.handle, panel.data, push);
  }
  let railSlopePending = 0;
  let railUnitUnresolved = 0;
  for (const rail of model.rails) {
    if ((rail.data.unitId ?? 0n) === 0n) railUnitUnresolved += 1;
    railSlopePending += emitRailArray(rail.handle, rail.data, push);
  }
  for (const step of model.steps) emitPrism(step.handle, step.data.base, step.data.height, push);
  let handrailSpatialFallback = 0;
  for (const handrail of model.handrails) {
    const segments = handrailWireSegments(handrail.data);
    if (segments.length > 0) {
      const points: Point3[] = [];
      for (const [from, to] of segments) points.push(from, to);
      push(handrail.handle, { kind: 1, points });
    } else {
      handrailSpatialFallback += 1;
      emitRail(handrail.handle, {
        points: handrail.data.vertices,
        height: handrail.data.height,
      }, push);
    }
  }
  for (const balcony of model.balconies) {
    emitPrism(balcony.handle, balcony.data.base, balcony.data.thickness, push);
    if (balcony.data.railHeight > 0) {
      emitRail(balcony.handle, {
        points: balcony.data.base,
        height: balcony.data.railHeight,
      }, push);
    }
  }
  for (const insert of model.mvinserts) {
    const primitive = mvInsertViewPrimitive(insert.data);
    if (primitive) push(insert.handle, primitive);
  }
  for (const equipment of model.equipmentViews ?? []) {
    const primitive = mvInsertViewPrimitive(equipment.data);
    if (primitive) push(equipment.handle, primitive);
  }
  for (const pipe of model.pipes ?? []) {
    const segments = pipeViewSegments(pipe.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(pipe.handle, { kind: 1, points });
  }
  for (const duct of model.ducts ?? []) {
    const segments = ductViewSegments(duct.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(duct.handle, { kind: 1, points });
  }
  for (const roof of model.roofs ?? []) {
    const segments = roofViewSegments(roof.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(roof.handle, { kind: 1, points });
  }
  for (const beam of model.beams ?? []) {
    const segments = beamViewSegments(beam.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(beam.handle, { kind: 1, points });
  }
  for (const slab of model.struSlabs ?? []) {
    const segments = struSlabViewSegments(slab.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(slab.handle, { kind: 1, points });
  }
  for (const stair of model.struSectStairs ?? []) {
    const segments = struSectStairViewSegments(stair.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const trench of model.trenches ?? []) {
    const segments = trenchViewSegments(trench.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(trench.handle, { kind: 1, points });
  }
  for (const pool of model.pools ?? []) {
    const segments = poolViewSegments(pool.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(pool.handle, { kind: 1, points });
  }
  for (const well of model.wells ?? []) {
    const segments = wellViewSegments(well.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(well.handle, { kind: 1, points });
  }
  for (const item of model.extinguishers ?? []) {
    const segments = extinguisherViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const stair of model.rectStairs ?? []) {
    const prism = rectStairViewPrism(stair.data);
    if (prism) emitPrism(stair.handle, prism.base, prism.height, push);
  }
  for (const landform of model.landforms ?? []) {
    const segments = landformViewSegments(landform.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(landform.handle, { kind: 1, points });
  }
  for (const patch of model.wallPatches ?? []) {
    const segments = wallPatchViewSegments(patch.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(patch.handle, { kind: 1, points });
  }
  for (const radiator of model.radiators ?? []) {
    const segments = radiatorViewSegments(radiator.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(radiator.handle, { kind: 1, points });
  }
  for (const slope of model.slopes ?? []) {
    const segments = slopeViewSegments(slope.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(slope.handle, { kind: 1, points });
  }
  for (const pump of model.pumps ?? []) {
    const segments = pumpViewSegments(pump.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(pump.handle, { kind: 1, points });
  }
  for (const flange of model.flanges ?? []) {
    const segments = flangeViewSegments(flange.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(flange.handle, { kind: 1, points });
  }
  for (const fitting of model.trenchFittings ?? []) {
    const segments = trenchFittingViewSegments(fitting.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(fitting.handle, { kind: 1, points });
  }
  for (const hole of model.struHoles ?? []) {
    const segments = struHoleViewSegments(hole.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(hole.handle, { kind: 1, points });
  }
  for (const airlets of model.airlets ?? []) {
    const segments = airletsViewSegments(airlets.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(airlets.handle, { kind: 1, points });
  }
  for (const vent of model.ventPipes ?? []) {
    const segments = ventPipeViewSegments(vent.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(vent.handle, { kind: 1, points });
  }
  for (const sign of model.sectionPathSigns ?? []) {
    const segments = sectionPathSignViewSegments(sign.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(sign.handle, { kind: 1, points });
  }
  for (const equip of model.eEquipments ?? []) {
    const prism = eEquipmentViewPrism(equip.data);
    if (prism) emitPrism(equip.handle, prism.base, prism.height, push);
  }
  for (const fire of model.fires ?? []) {
    const segments = fireViewSegments(fire.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(fire.handle, { kind: 1, points });
  }
  for (const stirrup of model.struStirrups ?? []) {
    const segments = struStirrupViewSegments(stirrup.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stirrup.handle, { kind: 1, points });
  }
  for (const hanger of model.struHangers ?? []) {
    const segments = struHangerViewSegments(hanger.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(hanger.handle, { kind: 1, points });
  }
  for (const bar of model.struReinBars ?? []) {
    const segments = struReinBarViewSegments(bar.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(bar.handle, { kind: 1, points });
  }
  for (const bar of model.struBars ?? []) {
    const segments = struBarViewSegments(bar.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(bar.handle, { kind: 1, points });
  }
  for (const focus of model.struSymFocuses ?? []) {
    const segments = struSymFocusViewSegments(focus.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(focus.handle, { kind: 1, points });
  }
  for (const item of model.struWColus ?? []) {
    const segments = struWColuViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.struPlainNumbers ?? []) {
    const segments = struPlainNumberViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.struSelfBases ?? []) {
    const segments = struSelfBaseViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.struSymbInsitus ?? []) {
    const segments = struSymbInsituViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.reinIndexDims ?? []) {
    const segments = reinIndexDimViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.evacPaths ?? []) {
    const segments = evacPathViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  let openingSlotPending = 0;
  for (const item of model.openingSlots ?? []) {
    const segments = openingSlotViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
    openingSlotPending += 1;
  }
  for (const item of model.aprons ?? []) {
    const segments = apronViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.ascents ?? []) {
    const segments = ascentViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.roofExtras ?? []) {
    const segments = roofExtraViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.floorRects ?? []) {
    const segments = floorRectViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.spaces ?? []) {
    const segments = spaceViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.areaRedLines ?? []) {
    const segments = areaRedLineViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.verticalSections ?? []) {
    const segments = verticalSectionViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.verticalSectionFeeds ?? []) {
    const segments = verticalSectionFeedViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }

  const entities: DecodedEntity[] = [];
  const replaced = new Set<bigint>();
  for (const [handle, primitives] of [...byHandle.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (primitives.length === 0) continue;
    replaced.add(handle);
    entities.push({ handle, primitives });
  }
  const diagnostics = [...model.diagnostics];
  if (sumpPitBoxApproximations > 0) {
    diagnostics.push(`vendor.tch.sumppit_spatial: box_approximations=${sumpPitBoxApproximations}`);
  }
  if (sumpPitHoleApproximations > 0) {
    diagnostics.push(`vendor.tch.sumppit_spatial: hole_approximations=${sumpPitHoleApproximations}`);
  }
  if (sumpPitPumpApproximations > 0) {
    diagnostics.push(`vendor.tch.sumppit_spatial: pump_approximations=${sumpPitPumpApproximations}`);
  }
  if (sumpPitPumpBlockPending > 0) {
    diagnostics.push(`vendor.tch.sumppit_spatial: pump_block_extent_pending=${sumpPitPumpBlockPending}`);
  }
  if (railSlopePending > 0) {
    diagnostics.push(`vendor.tch.rail_spatial: slope_shear_pending=${railSlopePending}`);
  }
  if (handrailSpatialFallback > 0) {
    diagnostics.push(`vendor.tch.handrail_spatial: fallback_approximations=${handrailSpatialFallback}`);
  }
  if (railUnitUnresolved > 0) {
    diagnostics.push(`vendor.tch.rail_spatial: unit_id_unresolved=${railUnitUnresolved}`);
  }
  if (slabNormalPending > 0) {
    diagnostics.push(`vendor.tch.slab_spatial: normal_orientation_pending=${slabNormalPending}`);
  }
  if (openingSlotPending > 0) {
    diagnostics.push(`vendor.tch.openingSlot_spatial: native_dispatch_pending=${openingSlotPending}`);
  }
  if (waterTankCylinderApproximations > 0) {
    diagnostics.push(`vendor.tch.watertank_spatial: cylinder_approximations=${waterTankCylinderApproximations}`);
  }
  if (waterTankHoleApproximations > 0) {
    diagnostics.push(`vendor.tch.watertank_spatial: hole_approximations=${waterTankHoleApproximations}`);
  }
  if (waterTankSleeperApproximations > 0) {
    diagnostics.push(`vendor.tch.watertank_spatial: sleeper_approximations=${waterTankSleeperApproximations}`);
  }
  if (waterTankCoverApproximations > 0) {
    diagnostics.push(`vendor.tch.watertank_spatial: cover_approximations=${waterTankCoverApproximations}`);
  }
  if (waterTankCoverPending > 0) {
    diagnostics.push(`vendor.tch.watertank_spatial: cover_3d_rotation_pending=${waterTankCoverPending}`);
  }
  if (waterTankCoverMissing > 0) {
    diagnostics.push(`vendor.tch.watertank_spatial: cover_block_missing=${waterTankCoverMissing}`);
  }
  if (openingNativePending > 0) {
    diagnostics.push(`vendor.tch.opening_native_dispatch_pending: ${openingNativePending}`);
  }
  if (openingSourceBlockPending > 0) {
    diagnostics.push(`vendor.tch.opening_source_block_pending: ${openingSourceBlockPending}`);
  }
  diagnostics.push(`vendor.tch.view_spatial: ${entities.length}`);
  return { entities, replaced, diagnostics };
}
