// `TCH_WATERTANK`: water tank (TDbWaterTank, tch_pipewire ).
//
// TDbEntity base + byte version <4. Version <3 stores seven point3d, two
// booleans, four bytes, twelve doubles, two hard pointers, optional version-2
// fields and a trailing string.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { bulgeArc } from '../../core/geometry.ts';

export const WATER_TANK_VIEWS = ['plan', 'main-section', 'left-section'] as const;
export type WaterTankView = (typeof WATER_TANK_VIEWS)[number];

export function waterTankView(showType: number): WaterTankView | null {
  return WATER_TANK_VIEWS[showType] ?? null;
}

export interface WaterTankDimensions {
  highLine: number;
  lowLine: number;
  holeWidth: number;
  sleeperWidth: number;
  height: number;
  length: number;
  width: number;
  /** Rotation in radians (TDbRect angle). */
  rotation: number;
  overfallEle: number;
  rushEle: number;
  waterInEle: number;
  spare: number;
}

export const EMPTY_WATER_TANK_DIMENSIONS: WaterTankDimensions = {
  highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0,
  height: 0, length: 0, width: 0, rotation: 0,
  overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
};

export function waterTankDimensions(values: readonly number[]): WaterTankDimensions {
  return {
    highLine: values[0] ?? 0, lowLine: values[1] ?? 0,
    holeWidth: values[2] ?? 0, sleeperWidth: values[3] ?? 0,
    height: values[4] ?? 0, length: values[5] ?? 0,
    width: values[6] ?? 0, rotation: values[7] ?? 0,
    overfallEle: values[8] ?? 0, rushEle: values[9] ?? 0,
    waterInEle: values[10] ?? 0, spare: values[11] ?? 0,
  };
}

export interface WaterTankData {
  points: Point3[];
  version: number;
  scale: number;
  /** Serialized tank shape/type family at object +0x200 (`GetShowType` sibling). */
  shapeType: number;
  /** Serialized fixed view selector at object +0x201 (`GetShowType()`). */
  showType: number;
  /** Two serialized flags at object +0x1f8/+0x1fc. */
  bools: [boolean, boolean];
  /** Serialized bytes at +0x202/+0x203 (sleeper count/orientation). */
  sleeperNum: number;
  sleeperOrientation: number;
  /** Version>=2 hole-rectangle flag at +0x278. */
  holeRect: boolean;
  /** Twelve serialized dimensions (`TDbWaterTank` +0x208 … +0x260). */
  dimensions: WaterTankDimensions;
  /** +0x268 TextLayer/DashLayer handle (shared base handle excluded). */
  textLayerHandle?: bigint;
  /** +0x270 cover block handle used by Draw3dCover. */
  block3dHandle?: bigint;
}

export function parseWaterTank(record: VendorRecord, reasons: Map<string, number>): WaterTankData | null {
  if (isBase14Record(record)) return parseWaterTankBase14(record, reasons);
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version < 1 || version >= 4) {
      bump(reasons, 'vendor.tch.watertank_unsupported_version');
      return null;
    }
    if (version >= 3) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.watertank_cipher_unsupported');
        return null;
      }
      bump(reasons, 'vendor.tch.watertank_unsupported_version');
      return null;
    }
    const points: Point3[] = [];
    for (let index = 0; index < 7; index += 1) points.push(main.read3BitDouble());
    const bools: [boolean, boolean] = [main.readBit() === 1, main.readBit() === 1];
    const viewBytes: number[] = [];
    for (let index = 0; index < 4; index += 1) viewBytes.push(main.readByte());
    const values: number[] = [];
    for (let index = 0; index < 12; index += 1) values.push(main.readBitDouble());
    // two hard-pointer handles are in the handle stream
    let holeRect = false;
    if (version >= 2) {
      holeRect = main.readBit() !== 0;
      main.readByte();
      main.read3BitDouble();
      streams.text.next();
    }
    if (!points.every(point => [point.x, point.y, point.z].every(Number.isFinite))) {
      bump(reasons, 'vendor.tch.watertank_geometry_invalid');
      return null;
    }
    let textLayerHandle = 0n;
    let block3dHandle = 0n;
    try {
      const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
      for (let index = 0; index < base.handles; index += 1) handles.readHandle(record.handle);
      handles.readHandle(record.handle); // shared base handle
      textLayerHandle = handles.readHandle(record.handle);
      block3dHandle = handles.readHandle(record.handle);
    } catch {
      bump(reasons, 'vendor.tch.watertank_handle_stream');
    }
    return {
      points, version, scale: base.scale,
      shapeType: viewBytes[0], showType: viewBytes[1],
      sleeperNum: viewBytes[2], sleeperOrientation: viewBytes[3],
      holeRect, bools, dimensions: waterTankDimensions(values),
      textLayerHandle, block3dHandle,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.watertank_layout');
    return null;
  }
}

/**
 * Base-14 (`save version 21`) `TDbWaterTank::dwgInFields`:
 * class version 3, save version byte, seven main-stream point3d fields,
 * two encrypted booleans, four encrypted bytes (+0x200 shape / +0x201
 * ShowType / two more), twelve encrypted doubles, two handle-stream hard
 * pointers, version>=2 boolean + byte + point3d, and one plain trailing string.
 */
function parseWaterTankBase14(
  record: VendorRecord,
  reasons: Map<string, number>,
): WaterTankData | null {
  const stream = openBase14(record);
  const main = stream.main;
  const version = main.readByte();
  if (version !== 3) {
    bump(reasons, 'vendor.tch.watertank_unsupported_version');
    return null;
  }
  const saveVersion = main.readByte();
  if (saveVersion < 17) {
    bump(reasons, 'vendor.tch.watertank_unsupported_version');
    return null;
  }
  const points: Point3[] = [];
  for (let index = 0; index < 7; index += 1) points.push(readBase14Point3d(main, saveVersion));
  const bools: [boolean, boolean] = [stream.nextInt() !== 0, stream.nextInt() !== 0];
  const viewBytes: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const value = stream.nextInt();
    if (value < 0 || value > 255) {
      bump(reasons, 'vendor.tch.watertank_view_invalid');
      return null;
    }
    viewBytes.push(value);
  }
  const values: number[] = [];
  for (let index = 0; index < 12; index += 1) values.push(stream.nextDouble());
  // two hard-pointer ids live in the handle stream and are not consumed here
  const holeRect = stream.nextInt() !== 0;
  stream.nextInt(); // version>=2 byte
  readBase14Point3d(main, saveVersion); // version>=2 trailing point
  stream.nextPlain(); // trailing TWCString
  if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
    bump(reasons, 'vendor.tch.watertank_layout');
    return null;
  }
  if (!points.every(point => [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.watertank_geometry_invalid');
    return null;
  }
  let textLayerHandle = 0n;
  let block3dHandle = 0n;
  try {
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    handles.readHandle(record.handle); // shared base handle
    textLayerHandle = handles.readHandle(record.handle);
    block3dHandle = handles.readHandle(record.handle);
  } catch {
    bump(reasons, 'vendor.tch.watertank_handle_stream');
  }
  return {
    points, version, scale: stream.scale,
    shapeType: viewBytes[0], showType: viewBytes[1],
    sleeperNum: viewBytes[2], sleeperOrientation: viewBytes[3],
    holeRect, bools, dimensions: waterTankDimensions(values),
    textLayerHandle, block3dHandle,
  };
}

/**
 * Render the fixed 2D view selected by `showType` for the rectangular tank
 * family (`shapeType === 1`). Tianzheng's `ExplodeOrDraw2d` dispatches
 * `DrawPlan` / `DrawMainSect` / `DrawLeftSect`; all three build a centered
 * `TDbRect` with the object's rotation. Only the outer rectangle is emitted
 * here (details such as water lines, holes and labels are still pending).
 */
function waterTankInletPrimitives(
  data: WaterTankData,
  primitives: Primitive[],
  reasons: Map<string, number>,
): void {
  const nonzero = (point: Point3 | undefined): point is Point3 =>
    !!point && (point.x !== 0 || point.y !== 0 || point.z !== 0);
  const p = data.points;
  const addCircle = (point: Point3): void => {
    primitives.push({ kind: 3, cx: point.x, cy: point.y, cz: point.z, radius: 50 });
  };
  const addRect = (from: Point3, to: Point3): void => {
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (!(length > 1e-9)) return;
    const ux = dx / length, uy = dy / length;
    const center = { x: to.x - ux * 200, y: to.y - uy * 200, z: to.z };
    const cos = ux, sin = uy;
    const point = (x: number, y: number): Point3 => ({
      x: center.x + x * 100 * cos - y * 50 * sin,
      y: center.y + x * 100 * sin + y * 50 * cos,
      z: center.z,
    });
    primitives.push({ kind: 0, points: [
      point(-1, -1), point(1, -1), point(1, 1), point(-1, 1), point(-1, -1),
    ] });
  };
  if (nonzero(p[4]) && nonzero(p[5]) && nonzero(p[6])) {
    addCircle(p[4]); addCircle(p[5]);
    primitives.push(
      { kind: 0, points: [p[4], p[6]] },
      { kind: 0, points: [p[5], p[6]] },
    );
    addRect(p[4], p[6]);
    addRect(p[5], p[6]);
    bump(reasons, 'vendor.tch.watertank_inlet_circles_partial');
  }
  if (nonzero(p[2]) && nonzero(p[3])) {
    addCircle(p[2]); addCircle(p[3]);
    primitives.push({ kind: 0, points: [p[2], p[3]] });
    addRect(p[2], p[3]);
    bump(reasons, 'vendor.tch.watertank_inlet_circles_partial');
  }
}

export function waterTankPrimitives(data: WaterTankData, reasons: Map<string, number>): Primitive[] {
  const view = waterTankView(data.showType);
  if (data.shapeType === 1 && view !== null) {
    const dim = data.dimensions;
    let halfX: number;
    let halfY: number;
    if (view === 'plan') {
      halfX = dim.length * 500;
      halfY = dim.width * 500;
    } else if (view === 'main-section') {
      halfX = dim.length * 500;
      halfY = dim.height * 500;
    } else {
      halfX = dim.width * 500;
      halfY = dim.height * 500;
    }
    const center = data.points[0];
    const values = [
      halfX, halfY, dim.rotation, center.x, center.y, center.z,
    ];
    if (!values.every(Number.isFinite) || !(halfX > 0) || !(halfY > 0)) {
      bump(reasons, 'vendor.tch.watertank_geometry_invalid');
      return [];
    }
    const cosine = Math.cos(dim.rotation);
    const sine = Math.sin(dim.rotation);
    const corner = (x: number, y: number): Point3 => ({
      x: center.x + x * halfX * cosine - y * halfY * sine,
      y: center.y + x * halfX * sine + y * halfY * cosine,
      z: center.z,
    });
    bump(reasons, 'vendor.tch.watertank_view_outline_only');
    const primitives: Primitive[] = [{ kind: 0, points: [
      corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1),
    ] }];
    if (view === 'main-section' && data.bools[0] && dim.holeWidth > 0) {
      // DrawMainSect projects the hole insert onto the top edge, lifts it 50
      // along perp, and draws a holeWidth x height rectangle.
      const hole = data.points[1];
      if (hole) {
        const topLeft = corner(-1, 1);
        const along = (hole.x - topLeft.x) * cosine + (hole.y - topLeft.y) * sine;
        const holeCenter = {
          x: topLeft.x + along * cosine + 50 * (-sine),
          y: topLeft.y + along * sine + 50 * cosine,
          z: center.z,
        };
        const halfHoleX = dim.holeWidth * 500;
        const halfHoleY = dim.height * 500;
        const holeCorner = (x: number, y: number): Point3 => ({
          x: holeCenter.x + x * halfHoleX * cosine - y * halfHoleY * sine,
          y: holeCenter.y + x * halfHoleX * sine + y * halfHoleY * cosine,
          z: holeCenter.z,
        });
        primitives.push({ kind: 0, points: [
          holeCorner(-1, -1), holeCorner(1, -1), holeCorner(1, 1),
          holeCorner(-1, 1), holeCorner(-1, -1),
        ] });
        bump(reasons, 'vendor.tch.watertank_main_hole_rect');
      }
    }
    if (view !== 'plan') {
      // DrawMainSect/DrawLeftSect draw water-level lines at highLine/lowLine
      // above the outer rectangle's lower corners. DrawWaterLevel's tick
      // triangles are still pending.
      for (const level of [dim.highLine, dim.lowLine]) {
        if (level > 0) {
          const shift = level * 1000;
          const left = corner(-1, -1);
          const right = corner(1, -1);
          const a = { x: left.x + (-sine) * shift, y: left.y + cosine * shift, z: left.z };
          const b = { x: right.x + (-sine) * shift, y: right.y + cosine * shift, z: right.z };
          primitives.push({ kind: 0, points: [a, b] });
          // DrawWaterLevel builds three nested parallel bars on the inner side
          // of the level line (lengths 4/2/1 * 100, normal steps 50).
          const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, z: a.z };
          for (let index = 1; index <= 3; index += 1) {
            const basePoint = {
              x: mid.x - (-sine) * 50 * index,
              y: mid.y - cosine * 50 * index,
              z: mid.z,
            };
            const halfLen = 200 / Math.pow(2, index - 1);
            primitives.push({ kind: 0, points: [
              { x: basePoint.x - cosine * halfLen, y: basePoint.y - sine * halfLen, z: basePoint.z },
              { x: basePoint.x + cosine * halfLen, y: basePoint.y + sine * halfLen, z: basePoint.z },
            ] });
          }
          bump(reasons, 'vendor.tch.watertank_water_level_line');
        }
      }
    }
    if (view !== 'plan' && data.bools[1] && data.sleeperNum >= 2) {
      const count = Math.min(data.sleeperNum, 64);
      const downScale = dim.sleeperWidth * 500; // full sleeper width is 2*500*w; offset is half
      const down = { x: -(-sine), y: -cosine }; // -perp; below bottom edge
      const bottomLeft = corner(-1, -1);
      const bottomRight = corner(1, -1);
      const middle = {
        x: (bottomLeft.x + bottomRight.x) * 0.5,
        y: (bottomLeft.y + bottomRight.y) * 0.5,
        z: center.z,
      };
      const oneLong = (view === 'main-section' && data.sleeperOrientation === 0) ||
        (view === 'left-section' && data.sleeperOrientation === 1);
      if (oneLong) {
        const longLen = (data.sleeperOrientation === 0 ? dim.length : dim.width) + 0.1;
        const centerS = {
          x: middle.x + down.x * downScale,
          y: middle.y + down.y * downScale,
          z: center.z,
        };
        const hx = longLen * 500, hy = dim.sleeperWidth * 500;
        const rect = (x: number, y: number): Point3 => ({
          x: centerS.x + x * hx * cosine - y * hy * sine,
          y: centerS.y + x * hx * sine + y * hy * cosine,
          z: centerS.z,
        });
        primitives.push({ kind: 0, points: [rect(-1, -1), rect(1, -1), rect(1, 1), rect(-1, 1), rect(-1, -1)] });
      } else {
        const smallLen = (dim.spare > 0 ? dim.spare : dim.sleeperWidth) * 1000;
        const hx = smallLen * 500, hy = dim.sleeperWidth * 500;
        for (let index = 0; index < count; index += 1) {
          const t = count > 1 ? index / (count - 1) : 0.5;
          const centerS = {
            x: bottomLeft.x + (bottomRight.x - bottomLeft.x) * t + down.x * downScale,
            y: bottomLeft.y + (bottomRight.y - bottomLeft.y) * t + down.y * downScale,
            z: center.z,
          };
          const rect = (x: number, y: number): Point3 => ({
            x: centerS.x + x * hx * cosine - y * hy * sine,
            y: centerS.y + x * hx * sine + y * hy * cosine,
            z: centerS.z,
          });
          primitives.push({ kind: 0, points: [rect(-1, -1), rect(1, -1), rect(1, 1), rect(-1, 1), rect(-1, -1)] });
        }
      }
      bump(reasons, 'vendor.tch.watertank_section_sleepers');
    }
    if (view === 'left-section' && data.bools[0] && dim.holeWidth > 0) {
      // DrawLeftSect projects the hole point onto the right edge of a
      // length x width plan rectangle, then lifts it 50 along perp and draws
      // a holeWidth x height rectangle.
      const hole = data.points[1];
      if (hole) {
        const planHalfX = dim.length * 500;
        const planHalfY = dim.width * 500;
        const project = (hole.x - center.x) * sine + (hole.y - center.y) * cosine;
        const clamped = Math.max(-planHalfY, Math.min(planHalfY, project));
        const distance = dim.width * 500 - clamped;
        const upLeft = corner(-1, 1);
        const holeCenter = {
          x: upLeft.x + distance * cosine + 50 * (-sine),
          y: upLeft.y + distance * sine + 50 * cosine,
          z: center.z,
        };
        const halfHoleX = dim.holeWidth * 500;
        const halfHoleY = dim.height * 500;
        const holeCorner = (x: number, y: number): Point3 => ({
          x: holeCenter.x + x * halfHoleX * cosine - y * halfHoleY * sine,
          y: holeCenter.y + x * halfHoleX * sine + y * halfHoleY * cosine,
          z: holeCenter.z,
        });
        primitives.push({ kind: 0, points: [
          holeCorner(-1, -1), holeCorner(1, -1), holeCorner(1, 1),
          holeCorner(-1, 1), holeCorner(-1, -1),
        ] });
        bump(reasons, 'vendor.tch.watertank_left_hole_rect');
      }
    }
    if (view === 'plan') {
      // bools[0] selects the plan hole (drawn at points[1]). With the default
      // holeRect=false path the source draws a HoleWidth-sized square; the
      // cross/leader lines are still pending.
      if (data.bools[0] && dim.holeWidth > 0) {
        const centerHole = data.points[1];
        if (centerHole && (centerHole.x !== 0 || centerHole.y !== 0 || centerHole.z !== 0)) {
          if (data.holeRect) {
            primitives.push({
              kind: 3, cx: centerHole.x, cy: centerHole.y, cz: centerHole.z,
              radius: dim.holeWidth * 500,
            });
          } else {
          const half = dim.holeWidth * 500;
          const holeCorner = (x: number, y: number): Point3 => ({
            x: centerHole.x + x * half * cosine - y * half * sine,
            y: centerHole.y + x * half * sine + y * half * cosine,
            z: centerHole.z,
          });
          const upLeft = holeCorner(-1, 1);
          const lowLeft = holeCorner(-1, -1);
          const upRight = holeCorner(1, 1);
          primitives.push({ kind: 0, points: [
            holeCorner(-1, -1), holeCorner(1, -1), upRight,
            upLeft, lowLeft,
          ] });
          // The source then draws a diagonal from the hole centre to the
          // upper-left corner plus two short return segments.
          const mid = {
            x: (centerHole.x + upLeft.x) * 0.5,
            y: (centerHole.y + upLeft.y) * 0.5,
            z: centerHole.z,
          };
          primitives.push(
            { kind: 0, points: [centerHole, upLeft] },
            { kind: 0, points: [lowLeft, mid] },
            { kind: 0, points: [upRight, mid] },
          );
          }
          bump(reasons, 'vendor.tch.watertank_plan_hole_rect');
        }
      }
      // Sleepers: draw sleeperNum rows across the plan. GetSleeperLen falls
      // back to length/width + 0.1; the source's +0x260 width field is spare.
      if (data.bools[1] && data.sleeperNum >= 2) {
        const count = Math.min(data.sleeperNum, 64);
        const sleeperLen = (data.sleeperOrientation === 0 ? dim.length : dim.width) + 0.1;
        const sleeperWidth = dim.spare > 0 ? dim.spare : dim.sleeperWidth;
        const bandX = data.dimensions.length * 500;
        const bandY = data.dimensions.width * 500;
        const angle = data.sleeperOrientation === 0
          ? dim.rotation : dim.rotation + Math.PI / 2;
        const cosS = Math.cos(angle), sinS = Math.sin(angle);
        for (let index = 0; index < count; index += 1) {
          const t = index / (count - 1);
          const offsetX = data.sleeperOrientation === 0 ? 0 : (t - 0.5) * bandX * 2;
          const offsetY = data.sleeperOrientation === 0 ? (t - 0.5) * bandY * 2 : 0;
          const centerS = {
            x: center.x + offsetX * cosine - offsetY * sine,
            y: center.y + offsetX * sine + offsetY * cosine,
            z: center.z,
          };
          const hx = sleeperLen * 500, hy = sleeperWidth * 500;
          const pt = (x: number, y: number): Point3 => ({
            x: centerS.x + x * hx * cosS - y * hy * sinS,
            y: centerS.y + x * hx * sinS + y * hy * cosS,
            z: centerS.z,
          });
          primitives.push({ kind: 0, points: [
            pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1), pt(-1, -1),
          ] });
        }
        bump(reasons, 'vendor.tch.watertank_plan_sleepers');
      }
    }
    waterTankInletPrimitives(data, primitives, reasons);
    return primitives;
  }
  if (data.shapeType === 0 && view !== null && view !== 'plan') {
    // DrawCircleSect0 (shapeType 0, non-plan showType) builds a TDbRect of
    // Length x Height centered on the stored location; the rounded caps and
    // inner details are still pending.
    const dim = data.dimensions;
    const halfX = dim.length * 500;
    const halfY = dim.height * 500;
    const center = data.points[0];
    const values = [halfX, halfY, dim.rotation, center.x, center.y, center.z];
    if (!values.every(Number.isFinite) || !(halfX > 0) || !(halfY > 0)) {
      bump(reasons, 'vendor.tch.watertank_geometry_invalid');
      return [];
    }
    const cosine = Math.cos(dim.rotation);
    const sine = Math.sin(dim.rotation);
    const corner = (x: number, y: number): Point3 => ({
      x: center.x + x * halfX * cosine - y * halfY * sine,
      y: center.y + x * halfX * sine + y * halfY * cosine,
      z: center.z,
    });
    bump(reasons, 'vendor.tch.watertank_circle_section_outline_only');
    const primitives: Primitive[] = [{ kind: 0, points: [
      corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1),
    ] }];
    // DrawCircleSect0 also draws an arc above the top edge and one below the
    // bottom edge, each with sagitta 300 (the TDbRect corners are the arc ends).
    if (dim.length > 0) {
      const chord = dim.length * 1000;
      const bulge = 600 / chord;
      const topArc = bulgeArc(corner(-1, 1), corner(1, 1), -bulge);
      const bottomArc = bulgeArc(corner(-1, -1), corner(1, -1), bulge);
      if (topArc) primitives.push(topArc);
      if (bottomArc) primitives.push(bottomArc);
    }
    // Three sleeper/support TDbRects: one under the bottom centre and one at
    // each lower corner.
    const cosp = Math.cos(dim.rotation), sinp = Math.sin(dim.rotation);
    const xdir = { x: cosp, y: sinp };
    const perp = { x: -sinp, y: cosp };
    const makeRect = (center: { x: number; y: number; z: number }, halfX: number, halfY: number): Primitive => {
      const c = (sx: number, sy: number): Point3 => ({
        x: center.x + sx * halfX * xdir.x - sy * halfY * perp.x,
        y: center.y + sx * halfX * xdir.y - sy * halfY * perp.y,
        z: center.z,
      });
      return { kind: 0, points: [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), c(-1, -1)] };
    };
    const centerBase = {
      x: center.x - halfY * perp.x, y: center.y - halfY * perp.y, z: center.z,
    };
    const offset = (base: { x: number; y: number; z: number }, dx: number, dy: number) => ({
      x: base.x + dx * xdir.x + dy * perp.x,
      y: base.y + dx * xdir.y + dy * perp.y,
      z: base.z,
    });
    if (dim.width > 0 && dim.sleeperWidth > 0) {
      const supportHalfX = dim.sleeperWidth * 500;
      const centerSupport = offset(centerBase, 0, -(300 + dim.width * 500));
      primitives.push(makeRect(centerSupport, supportHalfX, dim.width * 500));
      const sideHalfY = (dim.width * 1000 + 300) / 2;
      const leftBase = offset(centerBase, -halfX, -sideHalfY);
      const rightBase = offset(centerBase, halfX, -sideHalfY);
      primitives.push(makeRect(offset(leftBase, supportHalfX, 0), supportHalfX, sideHalfY));
      primitives.push(makeRect(offset(rightBase, -supportHalfX, 0), supportHalfX, sideHalfY));
    }
    return primitives;
  }
  if (data.shapeType === 2 && view !== null) {
    const dim = data.dimensions;
    const center = data.points[0];
    if (view === 'left-section') {
      // DrawCircleLeftSect2 draws the circular section (radius Length/2*1000),
      // an optional top nameplate rectangle when bools[0] is set, and three
      // marker lines composed from two lower-circle points and their downward
      // width offsets.
      const radius = dim.length * 500;
      if (!(Number.isFinite(radius) && radius > 0)) {
        bump(reasons, 'vendor.tch.watertank_geometry_invalid');
        return [];
      }
      const cos = Math.cos(dim.rotation), sin = Math.sin(dim.rotation);
      const xdir = { x: cos, y: sin };
      const perp = { x: -sin, y: cos };
      const primitives: Primitive[] = [{
        kind: 3, cx: center.x, cy: center.y, cz: center.z, radius,
      }];
      if (data.bools[0]) {
        const plateCenter = {
          x: center.x + perp.x * (radius + 50),
          y: center.y + perp.y * (radius + 50),
          z: center.z,
        };
        const halfPlateX = dim.holeWidth * 500;
        const halfPlateY = 50;
        const plate = (sx: number, sy: number): Point3 => ({
          x: plateCenter.x + sx * halfPlateX * xdir.x - sy * halfPlateY * perp.x,
          y: plateCenter.y + sx * halfPlateX * xdir.y - sy * halfPlateY * perp.y,
          z: plateCenter.z,
        });
        primitives.push({ kind: 0, points: [
          plate(-1, -1), plate(1, -1), plate(1, 1), plate(-1, 1), plate(-1, -1),
        ] });
      }
      const r = radius / Math.SQRT2;
      const lowerLeft = {
        x: center.x - r * (xdir.x + perp.x),
        y: center.y - r * (xdir.y + perp.y),
        z: center.z,
      };
      const lowerRight = {
        x: center.x + r * (xdir.x - perp.x),
        y: center.y + r * (xdir.y - perp.y),
        z: center.z,
      };
      const drop = dim.width * 1000;
      const down = (point: Point3): Point3 => ({
        x: point.x - perp.x * drop, y: point.y - perp.y * drop, z: point.z,
      });
      const lowerLeftDown = down(lowerLeft);
      const lowerRightDown = down(lowerRight);
      primitives.push(
        { kind: 0, points: [lowerLeft, lowerLeftDown] },
        { kind: 0, points: [lowerRight, lowerRightDown] },
        { kind: 0, points: [lowerRightDown, lowerLeftDown] },
      );
      bump(reasons, 'vendor.tch.watertank_circle_left_section_outline_only');
      return primitives;
    }
    // DrawCirclePlan2 / DrawCircleMainSect2 start with a TDbRect of
    // Height x Length centered on the stored location.
    const halfX = dim.height * 500;
    const halfY = dim.length * 500;
    const values = [halfX, halfY, dim.rotation, center.x, center.y, center.z];
    if (!values.every(Number.isFinite) || !(halfX > 0) || !(halfY > 0)) {
      bump(reasons, 'vendor.tch.watertank_geometry_invalid');
      return [];
    }
    const cosine = Math.cos(dim.rotation);
    const sine = Math.sin(dim.rotation);
    const corner = (x: number, y: number): Point3 => ({
      x: center.x + x * halfX * cosine - y * halfY * sine,
      y: center.y + x * halfX * sine + y * halfY * cosine,
      z: center.z,
    });
    const primitives: Primitive[] = [{ kind: 0, points: [
      corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1),
    ] }];
    if (view === 'plan') {
      bump(reasons, 'vendor.tch.watertank_circle_plan2_outline_only');
      if (data.bools[0]) {
        const holeRadius = dim.holeWidth * 500;
        const holeCenter = data.points[1];
        if (Number.isFinite(holeRadius) && holeRadius > 0) {
          primitives.push({
            kind: 3, cx: holeCenter.x, cy: holeCenter.y, cz: holeCenter.z, radius: holeRadius,
          });
        }
      }
      // DrawCirclePlan2 places two inner TDbRects at the quarter points of the
      // line between the left/right edge midpoints (halfX/2 from the center).
      const innerHalfX = dim.holeWidth * 250;
      const innerHalfY = dim.length * 400;
      if (innerHalfX > 0 && innerHalfY > 0) {
        for (const sign of [-1, 1]) {
          const innerCenter = {
            x: center.x + sign * (halfX * 0.5) * cosine,
            y: center.y + sign * (halfX * 0.5) * sine,
            z: center.z,
          };
          const innerCorner = (x: number, y: number): Point3 => ({
            x: innerCenter.x + x * innerHalfX * cosine - y * innerHalfY * sine,
            y: innerCenter.y + x * innerHalfX * sine + y * innerHalfY * cosine,
            z: innerCenter.z,
          });
          primitives.push({ kind: 0, points: [
            innerCorner(-1, -1), innerCorner(1, -1), innerCorner(1, 1),
            innerCorner(-1, 1), innerCorner(-1, -1),
          ] });
        }
      }
    } else {
      // DrawCircleMainSect2 also bulges the left and right edges outward by
      // 300 (the vertical edges are the arc chords).
      if (dim.length > 0) {
        const bulge = 600 / (dim.length * 1000);
        const leftArc = bulgeArc(corner(-1, 1), corner(-1, -1), bulge);
        const rightArc = bulgeArc(corner(1, 1), corner(1, -1), -bulge);
        if (leftArc) primitives.push(leftArc);
        if (rightArc) primitives.push(rightArc);
      }
      // Optional top nameplate: project the stored insert point onto the top
      // edge, lift it 50 along perp and draw a holeWidth x 100 rectangle.
      if (data.bools[0] && dim.holeWidth > 0) {
        const topLeft = corner(-1, 1);
        const insert = data.points[1] ?? center;
        const along = (insert.x - topLeft.x) * cosine + (insert.y - topLeft.y) * sine;
        const plateCenter = {
          x: topLeft.x + along * cosine + 50 * (-sine),
          y: topLeft.y + along * sine + 50 * cosine,
          z: center.z,
        };
        const halfPlateX = dim.holeWidth * 500;
        const halfPlateY = 50;
        const plate = (x: number, y: number): Point3 => ({
          x: plateCenter.x + x * halfPlateX * cosine - y * halfPlateY * sine,
          y: plateCenter.y + x * halfPlateX * sine + y * halfPlateY * cosine,
          z: plateCenter.z,
        });
        primitives.push({ kind: 0, points: [
          plate(-1, -1), plate(1, -1), plate(1, 1), plate(-1, 1), plate(-1, -1),
        ] });
      }
      // DrawCircleMainSect2 samples the bottom edge at its quarter points and
      // emits two inner TDbRects (holeWidth/2 x width).
      if (dim.holeWidth > 0 && dim.width > 0) {
        const innerHalfX = dim.holeWidth * 250;
        const innerHalfY = dim.width * 500;
        for (const sign of [-1, 1]) {
          const innerCenter = {
            x: center.x + sign * halfX * 0.5 * cosine - halfY * (-sine),
            y: center.y + sign * halfX * 0.5 * sine - halfY * cosine,
            z: center.z,
          };
          const innerCorner = (x: number, y: number): Point3 => ({
            x: innerCenter.x + x * innerHalfX * cosine - y * innerHalfY * sine,
            y: innerCenter.y + x * innerHalfX * sine + y * innerHalfY * cosine,
            z: innerCenter.z,
          });
          primitives.push({ kind: 0, points: [
            innerCorner(-1, -1), innerCorner(1, -1), innerCorner(1, 1),
            innerCorner(-1, 1), innerCorner(-1, -1),
          ] });
        }
      }
      bump(reasons, 'vendor.tch.watertank_circle_main_section_outline_only');
    }
    return primitives;
  }
  if (data.shapeType === 0 && view === 'plan') {
    // TDbWaterTank::ExplodeOrDraw2d shapeType 0 / ShowType 0 draws the outer
    // circle (Length/2 * 1000) and, when the +0x1f8 flag is set, a second
    // circle around HoleInsert (HoleWidth/2 * 1000).
    const radius = data.dimensions.length * 500;
    if (Number.isFinite(radius) && radius > 0) {
      const center = data.points[0];
      const primitives: Primitive[] = [{
        kind: 3, cx: center.x, cy: center.y, cz: center.z, radius,
      }];
      const holeRadius = data.dimensions.holeWidth * 500;
      const holeCenter = data.points[1];
      if (data.bools[0] && Number.isFinite(holeRadius) && holeRadius > 0) {
        primitives.push({
          kind: 3, cx: holeCenter.x, cy: holeCenter.y, cz: holeCenter.z, radius: holeRadius,
        });
      }
      bump(reasons, 'vendor.tch.watertank_circle_plan');
      return primitives;
    }
  }
  if (view !== 'plan') {
    // Circle-family tanks (shapeType 0/2) and their section variants use the
    // dedicated DrawCircle* methods; those are not implemented yet.
    bump(reasons, 'vendor.tch.watertank_view_unsupported');
    return [];
  }
  // Legacy fallback for non-rectangular shapes: the bounding rectangle of the
  // seven control points (kept so existing shape 0/2 fixtures still draw).
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of data.points) {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  }
  if (!(maxX > minX) || !(maxY > minY)) {
    bump(reasons, 'vendor.tch.watertank_geometry_invalid');
    return [];
  }
  const z = data.points[0]?.z ?? 0;
  return [{ kind: 0, points: [
    { x: minX, y: minY, z }, { x: maxX, y: minY, z }, { x: maxX, y: maxY, z },
    { x: minX, y: maxY, z }, { x: minX, y: minY, z },
  ] }];
}
