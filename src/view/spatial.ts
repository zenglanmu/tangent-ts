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
import { ductNodeSpatialSegments } from '../entities/hvac/ductnode.ts';
import { cableTraySpatialPrimitives } from '../entities/electric/cabletray.ts';
import {
  openingFrameSegments,
  openingNative3d,
  openingSourceBlockPrimitives,
} from '../entities/architecture/opening.ts';
import { slabWireframe } from '../entities/architecture/slab.ts';
import { vertSlabWireframe } from '../entities/architecture/vertslab.ts';
import { handrailSpatialPrimitives } from '../entities/architecture/handrail.ts';
import { curveMeshPlain3dPrimitives } from '../entities/general/curve-mesh-plain.ts';
import { stepViewGeometry } from '../entities/architecture/step.ts';
import { lineStairViewSegments, rectStairHandrailPending, rectStairViewSegments } from '../entities/architecture/stair.ts';
import { autoStairSpatialSegments } from '../entities/architecture/autostair.ts';
import { doubleMulStairSpatialSegments } from '../entities/architecture/doublemulstair.ts';
import { scissorsStairSpatialSegments } from '../entities/architecture/scissorsstair.ts';
import { parallelStairSpatialSegments } from '../entities/architecture/parallelstair.ts';
import { rectCornerStairSpatialSegments } from '../entities/architecture/rectcornerstair.ts';
import { cornerStairSpatialSegments } from '../entities/architecture/cornerstair.ts';
import type { RailData } from '../entities/architecture/rail.ts';
import { railBlockPlacements, railPlacementPrimitive } from '../entities/architecture/rail.ts';
import { waterTankShape2CoverBlocks } from './block-affine.ts';
import { BLOCK_FIT_ANCHOR_CENTER_XY, blockFitPrimitive } from './block-fit.ts';
import type { WallData } from '../entities/architecture/wall.ts';
import {
  airletsViewSegments, apronViewSegments, areaRedLineViewSegments, ascentViewSegments,
  extinguisherViewSegments, eEquipmentViewPrism,
  evacPathViewSegments, fireViewSegments, openingSlotViewSegments, poolViewSegments,
  struHangerViewSegments,
  struBarViewSegments, struPlainNumberViewSegments, struReinBarViewSegments,
  struSelfBaseViewSegments, struStirrupViewSegments, struSymFocusViewSegments,
  struSymbInsituViewSegments, struWColuViewSegments, reinIndexDimViewSegments,
  beamViewSegments, ductViewSegments, flangeViewContext, landformViewSegments,
  pipeFittingViewContext, pipeViewContext, struHoleViewSegments, trenchFittingViewSegments,
  radiatorViewSegments, roofViewSegments, slopeViewSegments, ventPipeViewSegments,
  floorRectViewSegments, roofExtraViewSegments, sectionPathSignViewSegments, spaceViewSegments,
  verticalSectionFeedViewSegments, wallPatchViewSegments,
  struSectStairViewSegments, struSlabViewSegments, trenchViewSegments, wallPrism,
  wellViewSegments,
} from './view.ts';
import { spaceSpatialPrimitives } from '../entities/architecture/space.ts';
import { pipe3dSegments, pipeFittingSpatialSegments } from '../entities/water/pipe.ts';
import { trenchSpatialPrimitives } from '../entities/water/trench.ts';
import { buildHvacEquipment, hvacEquipmentBoxFaces } from '../entities/hvac/hvac.ts';
import { flangeViewSegments } from '../entities/water/flange.ts';
import { eEquipment3dPrimitives } from '../entities/electric/eequipment.ts';
import { eFitting3dPrimitives } from '../entities/electric/efit.ts';
import { pumpSpatialPrimitive } from '../entities/water/pump.ts';
import { poly2dPrimitives } from '../core/poly2d.ts';
import { tchBuiltinBlock3d } from '../blocks/tchsys3d.ts';
import type { CeilingScreenData } from '../entities/hvac/ceilingscreen.ts';
import type { Model } from './view.ts';
import { columnOutlinePath } from '../entities/architecture/column.ts';
import { wallCenterlinePrimitive, wallViewGeometry } from '../entities/architecture/wall.ts';
import { hvacFittingWireSegments } from '../entities/hvac/fitting-geometry.ts';
import { airLetsSpatialPrimitive } from '../entities/hvac/airlets.ts';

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

/** Prism edges plus one cap diagonal at each end, omitting zero-length edges. */
function emitPrismWithCapDiagonals(
  handle: bigint,
  base: Point3[],
  height: number,
  push: Push,
): void {
  if (base.length < 3 || !(height > 0)) return;
  const z0 = base[0].z;
  const z1 = z0 + height;
  const points: Point3[] = [];
  const segment = (a: Point3, b: Point3): void => {
    if (a.x === b.x && a.y === b.y && a.z === b.z) return;
    points.push(a, b);
  };
  for (let index = 0; index < base.length; index += 1) {
    const next = base[(index + 1) % base.length];
    const a = base[index];
    const aLow = { x: a.x, y: a.y, z: z0 };
    const bLow = { x: next.x, y: next.y, z: z0 };
    const aHigh = { x: a.x, y: a.y, z: z1 };
    const bHigh = { x: next.x, y: next.y, z: z1 };
    segment(aLow, bLow);
    segment(aHigh, bHigh);
    segment(aLow, aHigh);
  }
  if (base.length === 4) {
    const first = base[0];
    const opposite = base[2];
    segment(
      { x: first.x, y: first.y, z: z0 },
      { x: opposite.x, y: opposite.y, z: z0 },
    );
    segment(
      { x: first.x, y: first.y, z: z1 },
      { x: opposite.x, y: opposite.y, z: z1 },
    );
  }
  if (points.length > 0) push(handle, { kind: 1, points });
}

/** Axis-aligned vertical box edges between two Z levels (open faces as wireframe). */
function emitBoxEdges(handle: bigint, outline: Point3[], lowZ: number, highZ: number, push: Push): void {
  if (outline.length < 3) return;
  const points: Point3[] = [];
  for (let index = 0; index < outline.length; index += 1) {
    const a = outline[index];
    const b = outline[(index + 1) % outline.length];
    const aLow = { x: a.x, y: a.y, z: lowZ };
    const bLow = { x: b.x, y: b.y, z: lowZ };
    const aHigh = { x: a.x, y: a.y, z: highZ };
    const bHigh = { x: b.x, y: b.y, z: highZ };
    points.push(aLow, bLow, aHigh, bHigh, aLow, aHigh);
  }
  push(handle, { kind: 1, points });
}

/** Four edges of a horizontal face at one Z level. */
function emitFaceEdges(handle: bigint, outline: Point3[], z: number, push: Push): void {
  if (outline.length < 3) return;
  const points: Point3[] = [];
  for (let index = 0; index < outline.length; index += 1) {
    const a = outline[index];
    const b = outline[(index + 1) % outline.length];
    points.push({ x: a.x, y: a.y, z }, { x: b.x, y: b.y, z });
  }
  push(handle, { kind: 1, points });
}

/** Side-wall wireframe of a faceted cylinder between two matching rings. */
function emitRingWall(handle: bigint, lowRing: Point3[], highRing: Point3[], push: Push): void {
  if (lowRing.length !== highRing.length || lowRing.length < 3) return;
  const points: Point3[] = [];
  for (let index = 0; index < lowRing.length; index += 1) {
    const next = (index + 1) % lowRing.length;
    points.push(
      lowRing[index], lowRing[next],
      highRing[index], highRing[next],
      lowRing[index], highRing[index],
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

function emitRailArray(
  handle: bigint,
  data: RailData,
  push: Push,
): { slopePending: number; slopeFacePending: number } {
  const blockArray = railBlockPlacements(data);
  if (blockArray === null) {
    emitRail(handle, {
      points: data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z })),
      height: data.unitWidth,
    }, push);
    return { slopePending: 0, slopeFacePending: 0 };
  }
  let slopeFacePending = 0;
  for (const placement of blockArray.placements) {
    if (Math.abs(placement.slope) > 0.001) slopeFacePending += 1;
    push(handle, railPlacementPrimitive(data.unitId ?? 0n, placement));
  }
  return { slopePending: blockArray.slopePending, slopeFacePending };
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

  const wallOpenings = new Map<bigint, Array<{
    position: Point3; width: number; height: number; kind?: number; topOffset?: number;
  }>>();
  for (const opening of model.openings) {
    const wallHandle = opening.data.wall ?? 0n;
    if (wallHandle === 0n) continue;
    const list = wallOpenings.get(wallHandle);
    if (list) list.push(opening.data);
    else wallOpenings.set(wallHandle, [opening.data]);
  }
  const wallPending = new Map<string, number>();
  const fittingPending = new Map<string, number>();
  const equipmentPending = new Map<string, number>();
  const hvacFittingPending = new Map<string, number>();
  const suppressed = new Set<bigint>();
  const ductNodePending = new Map<string, number>();
  const cableTrayPending = new Map<string, number>();
  for (const node of model.ductNodes ?? []) {
    const result = ductNodeSpatialSegments(node.data);
    for (const code of result.pending) {
      ductNodePending.set(code, (ductNodePending.get(code) ?? 0) + 1);
    }
    if (result.segments.length > 0) {
      const points: Point3[] = [];
      for (const [from, to] of result.segments) points.push(from, to);
      push(node.handle, { kind: 1, points });
    } else if (result.replace) {
      suppressed.add(node.handle);
    }
  }
  for (const tray of model.cabletrays ?? []) {
    const reasons = new Map<string, number>();
    const primitives = cableTraySpatialPrimitives(tray.data, reasons);
    for (const [code, count] of reasons) {
      cableTrayPending.set(code, (cableTrayPending.get(code) ?? 0) + count);
    }
    if (primitives.length > 0) {
      for (const primitive of primitives) push(tray.handle, primitive);
    } else {
      suppressed.add(tray.handle);
    }
  }
  const accumulateWallPending = (source: ReadonlyMap<string, number>): void => {
    for (const [code, count] of source) {
      wallPending.set(code, (wallPending.get(code) ?? 0) + count);
    }
  };

  for (const wall of model.walls) {
    if (wall.data.kind === 3) {
      const center = wallCenterlinePrimitive(wall.data);
      if (center) push(wall.handle, center);
      continue;
    }
    const geometry = wallViewGeometry(wall.data, wallOpenings.get(wall.handle) ?? []);
    accumulateWallPending(geometry.pending);
    if (geometry.primitives.length === 0 &&
        (geometry.pending.has('wall_height_rejected') || geometry.pending.has('wall_geometry_invalid'))) {
      suppressed.add(wall.handle);
    }
    for (const primitive of geometry.primitives) push(wall.handle, primitive);
  }
  for (const wall of model.curvedWalls) {
    if (wall.data.kind === 3) {
      const center = wallCenterlinePrimitive(wall.data);
      if (center) push(wall.handle, center);
      continue;
    }
    const geometry = wallViewGeometry(wall.data, wallOpenings.get(wall.handle) ?? []);
    accumulateWallPending(geometry.pending);
    if (geometry.primitives.length === 0 &&
        (geometry.pending.has('wall_height_rejected') || geometry.pending.has('wall_geometry_invalid'))) {
      suppressed.add(wall.handle);
    }
    for (const primitive of geometry.primitives) push(wall.handle, primitive);
  }
  let columnFortifiedSkipped = 0;
  let columnHeightRejected = 0;
  let columnShellPending = 0;
  for (const column of model.columns) {
    const flags = column.data.flags ?? 0;
    if ((flags & 1) !== 0) {
      columnFortifiedSkipped += 1;
      suppressed.add(column.handle);
      continue;
    }
    if (!(column.data.height > 1e-9) || !Number.isFinite(column.data.height)) {
      columnHeightRejected += 1;
      suppressed.add(column.handle);
      continue;
    }
    if ((flags & 6) !== 0) columnShellPending += 1;
    const vertices = column.data.vertices;
    const bulged = vertices?.some(vertex => vertex.bulge !== 0) ?? false;
    if (!vertices || !bulged) {
      emitPrismWithCapDiagonals(column.handle, column.data.outline, column.data.height, push);
      continue;
    }
    const reasons = new Map<string, number>();
    const basePath = columnOutlinePath(vertices, column.data.position.z, reasons);
    if (!basePath) {
      emitPrism(column.handle, column.data.outline, column.data.height, push);
      continue;
    }
    const z0 = column.data.position.z;
    const z1 = z0 + column.data.height;
    for (const primitive of basePath) {
      if (primitive.kind === 0) {
        push(column.handle, { kind: 0, points: primitive.points.map(point => ({ ...point, z: z0 })) });
        push(column.handle, { kind: 0, points: primitive.points.map(point => ({ ...point, z: z1 })) });
      } else if (primitive.kind === 2) {
        push(column.handle, { ...primitive, cz: z0 });
        push(column.handle, { ...primitive, cz: z1 });
      } else {
        push(column.handle, primitive);
      }
    }
    const posts: Point3[] = [];
    for (const vertex of vertices) {
      posts.push({ x: vertex.x, y: vertex.y, z: z0 }, { x: vertex.x, y: vertex.y, z: z1 });
    }
    if (posts.length >= 2) push(column.handle, { kind: 1, points: posts });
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
  let sumpPitHoleApproximations = 0;
  let rectStairChildrenPending = 0;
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
    const pitOutline = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    const topZ = data.position.z;
    emitBoxEdges(pit.handle, pitOutline, topZ - data.height, topZ, push);
    const coverHalfX = halfX + data.coverOffset;
    const coverHalfY = halfY + data.coverOffset;
    if (coverHalfX > 0 && coverHalfY > 0) {
      const coverCorner = (x: number, y: number): Point3 => ({
        x: center.x + x * coverHalfX * cos - y * coverHalfY * sin,
        y: center.y + x * coverHalfX * sin + y * coverHalfY * cos,
        z: topZ,
      });
      emitFaceEdges(pit.handle, [
        coverCorner(-1, -1), coverCorner(1, -1), coverCorner(1, 1), coverCorner(-1, 1),
      ], topZ, push);
    }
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
          emitBoxEdges(pit.handle, base, point.z, point.z + holeHeight, push);
          sumpPitHoleApproximations += 1;
        } else {
          const half = data.holeSize * 0.5;
          const holeCorner = (x: number, y: number): Point3 => ({
            x: point.x + x * half * cos - y * half * sin,
            y: point.y + x * half * sin + y * half * cos,
            z: point.z,
          });
          emitBoxEdges(
            pit.handle,
            [holeCorner(-1, -1), holeCorner(1, -1), holeCorner(1, 1), holeCorner(-1, 1)],
            point.z, point.z + holeHeight, push,
          );
        }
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
            const primitive = blockFitPrimitive({
              block: data.pump3dHandle ?? 0n,
              origin: { x: point.x, y: point.y, z: point.z },
              targetSize: { x: pumpLength, y: pumpWidth, z: pumpHeight },
              rotation: data.angle,
              anchor: BLOCK_FIT_ANCHOR_CENTER_XY,
            });
            if (primitive) push(pit.handle, primitive);
          }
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
      const sides = 8;
      const lowRing: Point3[] = [];
      const highRing: Point3[] = [];
      for (let index = 0; index < sides; index += 1) {
        const angle = index * (Math.PI * 2 / sides);
        lowRing.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
          z: baseZ,
        });
        highRing.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
          z: baseZ + height,
        });
      }
      emitRingWall(tank.handle, lowRing, highRing, push);
      if (tank.data.bools[1] && tank.data.sleeperNum > 0 && dimensions.sleeperWidth > 0) {
        const legCount = Math.min(tank.data.sleeperNum, 64);
        const legRadius = dimensions.sleeperWidth * 1000;
        const legCenterRadius = radius - legRadius;
        if (legRadius > 0 && legCenterRadius > 0) {
          for (let leg = 0; leg < legCount; leg += 1) {
            const legAngle = dimensions.rotation + leg * (Math.PI * 2 / legCount);
            const legX = center.x + Math.cos(legAngle) * legCenterRadius;
            const legY = center.y + Math.sin(legAngle) * legCenterRadius;
            const legLow: Point3[] = [];
            const legHigh: Point3[] = [];
            for (let side = 0; side < 8; side += 1) {
              const angle = side * (Math.PI * 2 / 8);
              const x = legX + Math.cos(angle) * legRadius;
              const y = legY + Math.sin(angle) * legRadius;
              legLow.push({ x, y, z: center.z });
              legHigh.push({ x, y, z: baseZ });
            }
            emitRingWall(tank.handle, legLow, legHigh, push);
          }
        }
      }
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
      const sides = 8;
      const lowRing: Point3[] = [];
      const highRing: Point3[] = [];
      for (let index = 0; index < sides; index += 1) {
        const angle = index * (Math.PI * 2 / sides);
        const radialX = -sine * Math.cos(angle) * radius;
        const radialY = cosine * Math.cos(angle) * radius;
        const radialZ = Math.sin(angle) * radius;
        lowRing.push({
          x: center.x + radialX - cosine * halfAxis,
          y: center.y + radialY - sine * halfAxis,
          z: axisZ + radialZ,
        });
        highRing.push({
          x: center.x + radialX + cosine * halfAxis,
          y: center.y + radialY + sine * halfAxis,
          z: axisZ + radialZ,
        });
      }
      emitRingWall(tank.handle, lowRing, highRing, push);
      if (tank.data.bools[1] && dimensions.holeWidth > 0) {
        const supportHalfX = dimensions.holeWidth * 250;
        const supportHalfY = dimensions.length * 400;
        const supportZ = center.z + dimensions.width * 2000;
        if (supportHalfX > 0 && supportHalfY > 0) {
          for (const sign of [-1, 1]) {
            const supportCenter = {
              x: center.x + cosine * sign * halfAxis * 0.5,
              y: center.y + sine * sign * halfAxis * 0.5,
              z: center.z,
            };
            const supportCorner = (x: number, y: number): Point3 => ({
              x: supportCenter.x + x * supportHalfX * cosine - y * supportHalfY * sine,
              y: supportCenter.y + x * supportHalfX * sine + y * supportHalfY * cosine,
              z: center.z,
            });
            emitBoxEdges(tank.handle, [
              supportCorner(-1, -1), supportCorner(1, -1),
              supportCorner(1, 1), supportCorner(-1, 1),
            ], center.z, supportZ, push);
          }
        }
      }
      if ((tank.data.block3dHandle ?? 0n) !== 0n) {
        const covers = waterTankShape2CoverBlocks(tank.data);
        if (covers.length > 0) {
          for (const cover of covers) push(tank.handle, cover);
          waterTankCoverApproximations += covers.length;
        } else {
          waterTankCoverMissing += 1;
        }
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
    emitPrismWithCapDiagonals(
      tank.handle,
      [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
      height,
      push,
    );
    if (tank.data.bools[0] && dimensions.holeWidth > 0) {
      const hole = tank.data.points[1];
      const holeZ = hole.z + dimensions.sleeperWidth * 1000 + height;
      const holeRadius = dimensions.holeWidth * 500;
      if (tank.data.holeRect) {
        const lowRing: Point3[] = [];
        const highRing: Point3[] = [];
        for (let side = 0; side < 8; side += 1) {
          const angle = side * (Math.PI * 2 / 8);
          const x = hole.x + Math.cos(angle) * holeRadius;
          const y = hole.y + Math.sin(angle) * holeRadius;
          lowRing.push({
            x, y, z: holeZ,
          });
          highRing.push({
            x, y, z: holeZ + 100,
          });
        }
        emitRingWall(tank.handle, lowRing, highRing, push);
      } else {
        const halfHole = dimensions.holeWidth * 500;
        const holeCorner = (x: number, y: number): Point3 => ({
          x: hole.x + x * halfHole * cosine - y * halfHole * sine,
          y: hole.y + x * halfHole * sine + y * halfHole * cosine,
          z: holeZ,
        });
        emitPrismWithCapDiagonals(
          tank.handle,
          [holeCorner(-1, -1), holeCorner(1, -1), holeCorner(1, 1), holeCorner(-1, 1)],
          100, push,
        );
      }
      waterTankHoleApproximations += 1;
    }
    if (tank.data.bools[1] && tank.data.sleeperNum >= 2 &&
        dimensions.sleeperWidth > 0) {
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
        emitPrismWithCapDiagonals(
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
  const openingPending = new Map<string, number>();
  const openingHandled = new Set<bigint>();
  const wallByHandle = new Map<bigint, WallData>();
  for (const wall of model.walls) wallByHandle.set(wall.handle, wall.data);
  for (const wall of model.curvedWalls) wallByHandle.set(wall.handle, wall.data);
  for (const opening of model.openings) {
    if ((opening.data.block2d ?? 0n) !== 0n || (opening.data.block3d ?? 0n) !== 0n) {
      openingSourceBlockPending += 1;
    }
    if (opening.data.kind >= 3 && opening.data.kind <= 7) {
      openingHandled.add(opening.handle);
      const native = openingNative3d(
        opening.data,
        wallByHandle.get(opening.data.wall ?? 0n),
      );
      for (const code of native.pending) {
        openingPending.set(code, (openingPending.get(code) ?? 0) + 1);
      }
      for (const primitive of native.primitives) push(opening.handle, primitive);
      continue;
    }
    if (opening.data.kind === 2) openingNativePending += 1;
    emitOpening(opening.handle, opening.data, push);
  }
  const slabPending = new Map<string, number>();
  const vertslabPending = new Map<string, number>();
  for (const slab of model.slabs) {
    const result = slabWireframe(slab.data);
    for (const primitive of result.primitives) push(slab.handle, primitive);
    for (const code of result.pending) {
      slabPending.set(code, (slabPending.get(code) ?? 0) + 1);
    }
  }
  for (const panel of model.vertslabs) {
    const result = vertSlabWireframe(panel.data);
    for (const primitive of result.primitives) push(panel.handle, primitive);
    for (const code of result.pending) {
      vertslabPending.set(code, (vertslabPending.get(code) ?? 0) + 1);
    }
  }
  let railSlopePending = 0;
  let railSlopeFacePending = 0;
  let railUnitUnresolved = 0;
  for (const rail of model.rails) {
    if ((rail.data.flags & 8) !== 0) {
      suppressed.add(rail.handle);
      continue;
    }
    if ((rail.data.unitId ?? 0n) === 0n) railUnitUnresolved += 1;
    const railResult = emitRailArray(rail.handle, rail.data, push);
    railSlopePending += railResult.slopePending;
    railSlopeFacePending += railResult.slopeFacePending;
  }
  const stepPending = new Map<string, number>();
  for (const step of model.steps) {
    const geometry = stepViewGeometry(step.data);
    if (geometry.segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of geometry.segments) points.push(from, to);
    push(step.handle, { kind: 1, points });
    for (const code of geometry.pending) {
      stepPending.set(code, (stepPending.get(code) ?? 0) + 1);
    }
  }
  const handrailSpatialPending = new Map<string, number>();
  for (const handrail of model.handrails) {
    const reasons = new Map<string, number>();
    const primitives = handrailSpatialPrimitives(handrail.data, reasons);
    for (const [code, count] of reasons) {
      handrailSpatialPending.set(code, (handrailSpatialPending.get(code) ?? 0) + count);
    }
    if (primitives.length > 0) {
      for (const primitive of primitives) push(handrail.handle, primitive);
    } else {
      suppressed.add(handrail.handle);
    }
  }
  const curveMeshPending = new Map<string, number>();
  for (const mesh of model.curveMeshes ?? []) {
    const reasons = new Map<string, number>();
    const primitives = curveMeshPlain3dPrimitives(mesh.data, reasons);
    for (const [code, count] of reasons) {
      curveMeshPending.set(code, (curveMeshPending.get(code) ?? 0) + count);
    }
    if (primitives.length > 0) {
      for (const primitive of primitives) push(mesh.handle, primitive);
    } else {
      suppressed.add(mesh.handle);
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
  let pipeFittingsUnresolved = 0;
  let pipeConfigFallback = 0;
  const pipeContext = pipeViewContext(model);
  const flangeContext = flangeViewContext(model);
  const fittingContext = pipeFittingViewContext(model);
  const pipeFittingPending = new Map<string, number>();
  const flangePending = new Map<string, number>();
  for (const fitting of model.pipeFittingData ?? []) {
    const reasons = new Map<string, number>();
    const segments = pipeFittingSpatialSegments(fitting.data, fittingContext, reasons);
    for (const [code, count] of reasons) {
      pipeFittingPending.set(code, (pipeFittingPending.get(code) ?? 0) + count);
    }
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(fitting.handle, { kind: 1, points });
  }
  for (const pipe of model.pipes ?? []) {
    const geometry = pipe3dSegments(pipe.data, pipeContext);
    pipeFittingsUnresolved += geometry.unresolvedFittings;
    pipeConfigFallback += geometry.configFallback;
    const segments = geometry.segments;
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
  for (const fitting of model.fittings ?? []) {
    const geometry = hvacFittingWireSegments(fitting.data);
    for (const code of geometry.pending) {
      hvacFittingPending.set(code, (hvacFittingPending.get(code) ?? 0) + 1);
    }
    if (geometry.segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of geometry.segments) points.push(from, to);
    push(fitting.handle, { kind: 1, points });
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
    const faces = trenchSpatialPrimitives(trench.data);
    if (faces.length > 0) {
      for (const primitive of faces) push(trench.handle, primitive);
      continue;
    }
    const segments = trenchViewSegments(trench.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(trench.handle, { kind: 1, points });
  }
  for (const equipment of model.hvacEquipments ?? []) {
    for (const primitive of buildHvacEquipment(equipment.data)) push(equipment.handle, primitive);
    for (const primitive of hvacEquipmentBoxFaces(equipment.data)) push(equipment.handle, primitive);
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
    if (rectStairHandrailPending(stair.data)) rectStairChildrenPending += 1;
    const segments = rectStairViewSegments(stair.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.lineStairs ?? []) {
    const segments = lineStairViewSegments(stair.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.autoStairs ?? []) {
    const segments = autoStairSpatialSegments(stair.data);
    if (segments.length === 0) {
      suppressed.add(stair.handle);
      continue;
    }
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.doubleMulStairs ?? []) {
    const segments = doubleMulStairSpatialSegments(stair.data);
    if (segments.length === 0) {
      suppressed.add(stair.handle);
      continue;
    }
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.scissorsStairs ?? []) {
    const segments = scissorsStairSpatialSegments(stair.data);
    if (segments.length === 0) { suppressed.add(stair.handle); continue; }
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.parallelStairs ?? []) {
    const segments = parallelStairSpatialSegments(stair.data);
    if (segments.length === 0) { suppressed.add(stair.handle); continue; }
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.rectCornerStairs ?? []) {
    const segments = rectCornerStairSpatialSegments(stair.data);
    if (segments.length === 0) { suppressed.add(stair.handle); continue; }
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.cornerStairs ?? []) {
    const segments = cornerStairSpatialSegments(stair.data);
    if (segments.length === 0) { suppressed.add(stair.handle); continue; }
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(stair.handle, { kind: 1, points });
  }
  for (const stair of model.sectStairs ?? []) {
    suppressed.add(stair.handle);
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
  const pumpPending = new Map<string, number>();
  for (const pump of model.pumps ?? []) {
    const result = pumpSpatialPrimitive(pump.data);
    if (result.primitive) push(pump.handle, result.primitive);
    if (result.pending) {
      pumpPending.set(result.pending, (pumpPending.get(result.pending) ?? 0) + 1);
    }
  }
  for (const flange of model.flanges ?? []) {
    const reasons = new Map<string, number>();
    const segments = flangeViewSegments(flange.data, flangeContext, reasons);
    for (const [code, count] of reasons) {
      flangePending.set(code, (flangePending.get(code) ?? 0) + count);
    }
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
    const block = airLetsSpatialPrimitive(airlets.data);
    if (block) {
      push(airlets.handle, block);
      continue;
    }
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
    if (equip.data.native) {
      const reasons = new Map<string, number>();
      const faces = eEquipment3dPrimitives(equip.data, reasons);
      for (const [code, count] of reasons) {
        equipmentPending.set(code, (equipmentPending.get(code) ?? 0) + count);
      }
      for (const face of faces) push(equip.handle, face);
    } else {
      const prism = eEquipmentViewPrism(equip.data);
      if (prism) emitPrism(equip.handle, prism.base, prism.height, push);
    }
  }
  for (const fitting of model.eFittings ?? []) {
    if (!fitting.data.native) continue;
    const reasons = new Map<string, number>();
    const primitives = eFitting3dPrimitives(fitting.data, reasons);
    for (const [code, count] of reasons) {
      fittingPending.set(code, (fittingPending.get(code) ?? 0) + count);
    }
    for (const primitive of primitives) push(fitting.handle, primitive);
    suppressed.add(fitting.handle);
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
    if (item.data.version === 5) {
      suppressed.add(item.handle);
      continue;
    }
    if (item.data.version === 4) {
      const primitives = spaceSpatialPrimitives(item.data);
      if (primitives.length === 0) {
        suppressed.add(item.handle);
        continue;
      }
      for (const primitive of primitives) push(item.handle, primitive);
      continue;
    }
    const segments = spaceViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  for (const item of model.sheets ?? []) {
    suppressed.add(item.handle);
  }
  for (const item of model.areaRedLines ?? []) {
    const segments = areaRedLineViewSegments(item.data);
    if (segments.length === 0) continue;
    const points: Point3[] = [];
    for (const [from, to] of segments) points.push(from, to);
    push(item.handle, { kind: 1, points });
  }
  let verticalSectionPlanOnly = 0;
  for (const item of model.verticalSections ?? []) {
    suppressed.add(item.handle);
    verticalSectionPlanOnly += 1;
  }
  let wellDimPlanOnly = 0;
  for (const item of model.wellDims ?? []) {
    suppressed.add(item.handle);
    wellDimPlanOnly += 1;
  }
  let annotationPlanOnly = 0;
  for (const item of model.planOnlyAnnotations ?? []) {
    suppressed.add(item.handle);
    annotationPlanOnly += 1;
  }
  let dimensionPlanOnly = 0;
  for (const item of model.planOnly ?? []) {
    suppressed.add(item.handle);
    dimensionPlanOnly += 1;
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
  for (const handle of openingHandled) replaced.add(handle);
  for (const handle of suppressed) replaced.add(handle);
  const diagnostics = [...model.diagnostics];
  if (sumpPitHoleApproximations > 0) {
    diagnostics.push(`vendor.tch.sumppit_spatial: hole_approximations=${sumpPitHoleApproximations}`);
  }
  if (verticalSectionPlanOnly > 0) {
    diagnostics.push(`vendor.tch.verticalsection_spatial: plan_only=${verticalSectionPlanOnly}`);
  }
  if (wellDimPlanOnly > 0) {
    diagnostics.push(`vendor.tch.welldim_spatial: plan_only=${wellDimPlanOnly}`);
  }
  if (annotationPlanOnly > 0) {
    diagnostics.push(`vendor.tch.annotation_spatial: plan_only=${annotationPlanOnly}`);
  }
  if (dimensionPlanOnly > 0) {
    diagnostics.push(`vendor.tch.dimension_spatial: plan_only=${dimensionPlanOnly}`);
  }
  if (rectStairChildrenPending > 0) {
    diagnostics.push(`vendor.tch.rectstair_spatial: handrail_curvemesh_pending=${rectStairChildrenPending}`);
  }
  if (railSlopePending > 0) {
    diagnostics.push(`vendor.tch.rail_spatial: slope_shear_pending=${railSlopePending}`);
  }
  if (railSlopeFacePending > 0) {
    diagnostics.push(`vendor.tch.rail_spatial: slope_unit_faces_pending=${railSlopeFacePending}`);
  }
  for (const [code, count] of [...handrailSpatialPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.handrail_spatial: ${code.replace('vendor.tch.', '')}=${count}`);
  }
  for (const [code, count] of [...curveMeshPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.curvemesh_spatial: ${code.replace('vendor.tch.', '')}=${count}`);
  }
  for (const [code, count] of [...stepPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.step_spatial: ${code}=${count}`);
  }
  if (railUnitUnresolved > 0) {
    diagnostics.push(`vendor.tch.rail_spatial: unit_id_unresolved=${railUnitUnresolved}`);
  }
  for (const [code, count] of [...slabPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.slab_spatial: ${code}=${count}`);
  }
  for (const [code, count] of [...ductNodePending.entries()].sort()) {
    diagnostics.push(`vendor.tch.ductnode_spatial_pending: ${code}=${count}`);
  }
  for (const [code, count] of [...cableTrayPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.cabletray_spatial_pending: ${code}=${count}`);
  }
  for (const [code, count] of [...vertslabPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.vertslab_spatial: ${code}=${count}`);
  }
  for (const [code, count] of [...wallPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.wall_spatial: ${code}=${count}`);
  }
  if (columnFortifiedSkipped > 0) {
    diagnostics.push(`vendor.tch.column_spatial: fortified_skipped=${columnFortifiedSkipped}`);
  }
  if (columnHeightRejected > 0) {
    diagnostics.push(`vendor.tch.column_spatial: height_rejected=${columnHeightRejected}`);
  }
  if (columnShellPending > 0) {
    diagnostics.push(`vendor.tch.column_spatial: shell_visibility_pending=${columnShellPending}`);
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
  for (const [code, count] of [...pumpPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.pump_spatial: ${code}=${count}`);
  }
  if (openingNativePending > 0) {
    diagnostics.push(`vendor.tch.opening_native_dispatch_pending: ${openingNativePending}`);
  }
  if (openingSourceBlockPending > 0) {
    diagnostics.push(`vendor.tch.opening_source_block_pending: ${openingSourceBlockPending}`);
  }
  if (pipeFittingsUnresolved > 0) {
    diagnostics.push(`vendor.tch.pipe_spatial: fitting_unresolved=${pipeFittingsUnresolved}`);
  }
  for (const [code, count] of [...equipmentPending.entries()].sort()) {
    diagnostics.push(`${code}: ${count}`);
  }
  for (const [code, count] of [...fittingPending.entries()].sort()) {
    diagnostics.push(`${code}: ${count}`);
  }
  if (pipeConfigFallback > 0) {
    diagnostics.push(`vendor.tch.pipe_spatial: config_fallback=${pipeConfigFallback}`);
  }
  for (const [code, count] of [...pipeFittingPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.pipefitting_spatial: ${code}=${count}`);
  }
  for (const [code, count] of [...flangePending.entries()].sort()) {
    diagnostics.push(`vendor.tch.flange_spatial: ${code}=${count}`);
  }
  for (const [code, count] of [...hvacFittingPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.hvacfitting_spatial: ${code}=${count}`);
  }
  for (const [code, count] of [...openingPending.entries()].sort()) {
    diagnostics.push(`vendor.tch.${code}: ${count}`);
  }
  diagnostics.push(`vendor.tch.view_spatial: ${entities.length}`);
  return { entities, replaced, diagnostics };
}
