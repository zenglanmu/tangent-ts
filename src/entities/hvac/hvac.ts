// `TCH_DBHVACDUCT` / `TCH_DBHFITTING` / `TCH_HVACDIMENSION`.
//
// Ported from MiniCAD `TchHvac.h` and its `ReadCableTrayMap` /
// `ReadCableFittingMap` base readers in `TchElec.h`. HVAC geometry lives almost
// entirely in the Tianzheng xdata map (`Pt0`, `R5`, `I4`, …), so every decoder
// here starts with the shared T20 base + map reader (`t20.ts`).
//
// Coverage: plain base 6…8 layouts in R2004+ records. T30 cipher bodies (base
// 9…14) are refused with a stable `vendor.tch.hvac_cipher_unsupported` reason;
// nothing is guessed.
import { reader } from '../../core/bit-reader.ts';
import type { BitReader, Point3 } from '../../core/bit-reader.ts';
import { bump } from '../../core/diagnostics.ts';
import { bulgeArc, decodeUnicodeEscapes, text } from '../../core/geometry.ts';
import { isCachedRecordHandle } from '../../plugin/properties.ts';
import { openT20Streams, peekIsMapStart, readT20Base, readXDataMap, T20LayoutError } from '../../core/t20.ts';
import type { T20Streams, XDataMap } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { hvacFittingWireSegments } from './fitting-geometry.ts';

const EPS = 1e-9;
const HALF_PI = Math.PI / 2;
const MAX_COORD = 1e12;

interface V2 { x: number; y: number }
interface PathVertex { x: number; y: number; z?: number; bulge?: number }

// ---------------------------------------------------------------------------
// Duct (`TCH_DBHVACDUCT`)
// ---------------------------------------------------------------------------

export interface HvacDuct {
  start: Point3;
  end: Point3;
  width: number;
  height?: number;
  ductType?: number;
  sectionType?: number;
  bulge?: number;
  normal?: Point3;
  /** T30 records draw plan as origin-anchored native curves. */
  nativePlan?: boolean;
}

export function parseHvacDuct(record: VendorRecord, reasons: Map<string, number>): HvacDuct | null {
  try {
    const streams = openT20Streams(record);
    const base = readT20Base(streams);
    let map: XDataMap;
    if (isMergedClassMap(streams, base, ['Start', 'End', 'R2'])) {
      map = base.map;
      if (!readMergedTail(streams, reasons, 'vendor.tch.hvacduct')) return null;
    } else {
      readInterfaces(streams.main);
      if (streams.main.readBitShort() !== 1) {
        bump(reasons, 'vendor.tch.hvacduct_unsupported_version');
        return null;
      }
      map = readClassMap(streams);
      readCachedTail(streams, reasons, 'vendor.tch.hvacduct');
    }
    const start = map.point('Start');
    const end = map.point('End');
    const width = map.number('R2');
    if (!start || !end || width === undefined || !finitePoint(start) || !finitePoint(end) || !(width > 0) || !Number.isFinite(width)) {
      bump(reasons, 'vendor.tch.hvacduct_geometry');
      return null;
    }
    const height = map.number('R3') ?? width;
    const ductType = map.number('I4') ?? 1;
    const sectionType = map.number('I0') ?? 0;
    const bulge = map.number('R23') ?? 0;
    const normal = map.point('Normal') ?? { x: 0, y: 0, z: 1 };
    if (!Number.isFinite(height) || !(height > 0) ||
        !Number.isFinite(ductType) || !Number.isFinite(sectionType) ||
        !Number.isFinite(bulge) ||
        ![normal.x, normal.y, normal.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.hvacduct_geometry');
      return null;
    }
    const nativePlan = map.has('I0') || map.has('I4') || map.has('R3') ||
      map.has('R23') || map.has('Normal');
    return { start, end, width, height, ductType, sectionType, bulge, normal, nativePlan };
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.hvacduct');
    return null;
  }
}

export function decodeHvacDuct(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const duct = parseHvacDuct(record, reasons);
  return duct ? buildHvacDuct(duct) : null;
}

/** Vertical ducts have no plan rectangle; the record is valid with no display. */
export function buildHvacDuct(duct: HvacDuct): Primitive[] {
  if ((duct.sectionType ?? 0) === 2) return [];
  const dx = duct.end.x - duct.start.x;
  const dy = duct.end.y - duct.start.y;
  const length = Math.hypot(dx, dy);
  const dz = duct.end.z - duct.start.z;
  // Risers store a vertical column whose start/end plan coordinates can drift
  // by a few 1e-9; treat plan drift negligible against the run length as
  // vertical instead of drawing a sliver rectangle.
  const verticalTolerance = Math.max(EPS, 1e-9 * Math.abs(dz));
  if (!(length > verticalTolerance)) {
    // Vertical ducts draw their cross-section in plan at the start elevation;
    // a zero-length record stays no-display.
    if (!(Math.abs(dz) >= EPS)) return [];
    const height = duct.height !== undefined && duct.height > 0 && Number.isFinite(duct.height)
      ? duct.height
      : duct.width;
    const normal = duct.normal && finitePoint(duct.normal) ? duct.normal : { x: 0, y: 0, z: 1 };
    const normalLength = Math.hypot(normal.x, normal.y);
    // The duct-plane normal is the section's height axis (the same convention
    // the straight prism mesh and the flange/elbow rings use); the width runs
    // perpendicular to it.
    const heightAxis: V2 = normalLength >= EPS
      ? { x: normal.x / normalLength, y: normal.y / normalLength }
      : { x: 0, y: 1 };
    const widthAxis: V2 = { x: -heightAxis.y, y: heightAxis.x };
    const corner = (sw: number, sh: number): PathVertex => ({
      x: duct.start.x + widthAxis.x * (duct.width / 2) * sw + heightAxis.x * (height / 2) * sh,
      y: duct.start.y + widthAxis.y * (duct.width / 2) * sw + heightAxis.y * (height / 2) * sh,
    });
    if (duct.nativePlan) {
      const ring = [corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)];
      const out: Primitive[] = [];
      for (let index = 0; index < 4; index += 1) {
        const from = ring[index];
        const to = ring[(index + 1) % 4];
        out.push(planLine(from.x, from.y, to.x, to.y));
      }
      // Native vertical ducts also draw a two-segment end line across the
      // section, turning at the quarter-section offset from the centre.
      const extraX = duct.start.x + widthAxis.x * (duct.width / 4) +
        heightAxis.x * (height / 4);
      const extraY = duct.start.y + widthAxis.y * (duct.width / 4) +
        heightAxis.y * (height / 4);
      out.push(planLine(ring[3].x, ring[3].y, extraX, extraY));
      out.push(planLine(extraX, extraY, ring[1].x, ring[1].y));
      return out;
    }
    const first = corner(1, 1);
    return pathPrimitives([first, corner(1, -1), corner(-1, -1), corner(-1, 1), first]);
  }
  const bulge = duct.bulge ?? 0;
  if ((duct.ductType ?? 1) === 2 && Math.abs(bulge) > 1e-6) {
    const angle = 4 * Math.atan(bulge);
    const sinHalf = Math.sin(angle / 2);
    if (Math.abs(sinHalf) < 1e-12) return [];
    const signedRadius = length / (2 * sinHalf);
    const radius = Math.abs(signedRadius);
    if (radius - duct.width < 0.001) return [];
    const height = signedRadius * Math.cos(angle / 2);
    const leftX = -dy / length;
    const leftY = dx / length;
    const cx = (duct.start.x + duct.end.x) / 2 + leftX * height;
    const cy = (duct.start.y + duct.end.y) / 2 + leftY * height;
    const rx0 = (duct.start.x - cx) / radius;
    const ry0 = (duct.start.y - cy) / radius;
    const outer: PathVertex[] = [];
    const inner: PathVertex[] = [];
    const centerLine: PathVertex[] = [];
    const half = duct.width / 2;
    for (let index = 0; index <= 41; index += 1) {
      const phi = angle * (index / 41);
      const cosine = Math.cos(phi);
      const sine = Math.sin(phi);
      const rx = rx0 * cosine - ry0 * sine;
      const ry = rx0 * sine + ry0 * cosine;
      const x = cx + rx * radius;
      const y = cy + ry * radius;
      outer.push({ x: x + rx * half, y: y + ry * half });
      inner.push({ x: x - rx * half, y: y - ry * half });
      centerLine.push({ x, y });
    }
    const outline: PathVertex[] = [
      ...outer,
      ...inner.slice().reverse(),
      outer[0],
    ];
    return [...pathPrimitives(outline), ...pathPrimitives(centerLine)];
  }
  const nx = (-dy / length) * duct.width / 2;
  const ny = (dx / length) * duct.width / 2;
  if (duct.nativePlan) {
    const corners: Array<{ x: number; y: number }> = [
      { x: duct.start.x + nx, y: duct.start.y + ny },
      { x: duct.end.x + nx, y: duct.end.y + ny },
      { x: duct.end.x - nx, y: duct.end.y - ny },
      { x: duct.start.x - nx, y: duct.start.y - ny },
    ];
    const out: Primitive[] = [];
    for (let index = 0; index < 4; index += 1) {
      const from = corners[index];
      const to = corners[(index + 1) % 4];
      out.push(planLine(from.x, from.y, to.x, to.y));
    }
    out.push(planLine(duct.start.x, duct.start.y, duct.end.x, duct.end.y));
    return out;
  }
  const corners: PathVertex[] = [
    { x: duct.start.x + nx, y: duct.start.y + ny },
    { x: duct.end.x + nx, y: duct.end.y + ny },
    { x: duct.end.x - nx, y: duct.end.y - ny },
    { x: duct.start.x - nx, y: duct.start.y - ny },
    { x: duct.start.x + nx, y: duct.start.y + ny },
  ];
  return [
    ...pathPrimitives(corners),
    ...pathPrimitives([
      { x: duct.start.x, y: duct.start.y },
      { x: duct.end.x, y: duct.end.y },
    ]),
  ];
}

export { hvacDuctMesh, hvacDuctWireSegments } from './duct-geometry.ts';
export type { DuctMesh } from './duct-geometry.ts';

// ---------------------------------------------------------------------------
// Equipment symbols (`TCH_DBHEQUIPMENT`)
// ---------------------------------------------------------------------------

/**
 * An HVAC equipment record drawn as one or more imported symbol blocks.
 *
 * `TCH_DBHEQUIPMENT` keeps no positional geometry: the T20 class map carries
 * the insertion point (`Pt0`), the plan direction (`Vt5`) and the symbol block
 * handles in its `Id3`/`Id4`/`Id5` slots. The surviving tail is three
 * `BitShort`s (`1, 2, 1` in the real AC1018 HVAC sample).
 *
 * FQZHN branch joints carry only `Id0` (a layer) and are drawn by their
 * connected `TCH_PIPE` records, so the record is valid with no display.
 */
export interface HvacEquipment {
  origin: Point3;
  /** Plan rotation of the symbol (radians, about world Z). */
  rotation: number;
  /** Drawing scale factor (`base.scale / 100`, 1 when unset). */
  scale: number;
  /** Unique symbol block handles in `Id3` → `Id4` → `Id5` order. */
  blocks: bigint[];
  /** Native box dimensions from map R2/R28/R3 when all three are present. */
  box?: { along: number; across: number; height: number };
}

/**
 * Plan rotation for one equipment symbol.
 *
 * Plan-view symbols (outlets, diffusers, fan coils) put their local X along
 * `Vt5` and their normal along `Vt6`. Wall-mounted grilles are vertical-plane
 * symbols: `Vt5` is world Z and `Vt6` is the horizontal wall normal, so the
 * block's width follows the wall and the rotation comes from the normal. A
 * degenerate frame falls back to `Vt5` (or 0).
 */
export function equipmentRotation(direction: Point3, normal: Point3): number {
  const horizontal = Math.hypot(direction.x, direction.y);
  if (horizontal > 1e-9 && Math.abs(direction.z) <= 0.5) {
    return Math.atan2(direction.y, direction.x);
  }
  const normalPlan = Math.hypot(normal.x, normal.y);
  if (normalPlan > 1e-9 && Math.abs(normal.z) <= 0.5) {
    return Math.atan2(normal.y, normal.x) + Math.PI / 2;
  }
  if (horizontal > 1e-9) return Math.atan2(direction.y, direction.x);
  return 0;
}

const EQUIPMENT_BLOCK_KEYS: readonly string[] = ['Id3', 'Id4', 'Id5'];
const EQUIPMENT_TAIL: readonly number[] = [1, 2, 1];

export function parseHvacEquipment(
  record: VendorRecord,
  reasons: Map<string, number>,
): HvacEquipment | null {
  try {
    const streams = openT20Streams(record);
    const base = readT20Base(streams);
    let map = base.map;
    if (base.version === 5) {
      // R2000 base 5: interfaces version, equipment-base version, then the
      // class-level TDBXDATAMAP block (the base no longer carries it).
      const interfaces = streams.main.readBitShort();
      if (interfaces < 1 || interfaces > 3) {
        bump(reasons, 'vendor.tch.dbhequipment_layout');
        return null;
      }
      if (interfaces >= 2) {
        streams.main.readByte();
        if (interfaces > 2) {
          streams.main.readByte();
          streams.main.readBitShort();
        }
      }
      const equipmentVersion = streams.main.readBitShort();
      if (equipmentVersion < 1 || equipmentVersion > 2) {
        bump(reasons, 'vendor.tch.dbhequipment_unsupported_version');
        return null;
      }
      // the equipment-base handle lives in the handle stream
      if (peekIsMapStart(streams.text)) map = readXDataMap(streams.main, streams.text).map;
    }
    const origin = map.point('Pt0');
    const direction = map.point('Vt5') ?? map.point('Normal');
    const normal = map.point('Vt6') ?? map.point('Normal') ?? { x: 0, y: 0, z: 1 };
    if (!origin || !direction || !finitePoint(origin) || !finitePoint(direction) || !finitePoint(normal)) {
      bump(reasons, 'vendor.tch.dbhequipment_geometry');
      return null;
    }
    const main = streams.main;
    if (main.remaining > 0) {
      if (base.version === 5) {
        // The R2000 equipment tail is not the base-6 EQUIPMENT_TAIL array;
        // the map above already carries the geometry fields.
        while (main.remaining > 0) main.readBitShort();
      } else {
        const tail: number[] = [];
        while (main.remaining > 0) tail.push(main.readBitShort());
        if (tail.length !== EQUIPMENT_TAIL.length ||
            tail.some((value, index) => value !== EQUIPMENT_TAIL[index])) {
          bump(reasons, 'vendor.tch.dbhequipment_tail');
          return null;
        }
      }
    }
    const keys = map.handleKeys();
    if (keys.length === 0) {
      bump(reasons, 'vendor.tch.dbhequipment_no_handles');
      return null;
    }
    const bagHandles = base.handles - base.mapHandles;
    if (bagHandles < 0) throw new T20LayoutError('vendor.tch.base_layout');
    const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    for (let index = 0; index < bagHandles; index += 1) handles.readHandle(record.handle);
    const blocks: bigint[] = [];
    const seen = new Set<bigint>();
    for (const key of keys) {
      const value = handles.readHandle(record.handle);
      if (!EQUIPMENT_BLOCK_KEYS.includes(key) || value === 0n) continue;
      // A map slot may point at a connected TCH entity (the FP-238 variant):
      // handles are unique, so anything in the record set is not a block.
      if (seen.has(value) || isCachedRecordHandle(value)) continue;
      seen.add(value);
      blocks.push(value);
    }
    // A record whose symbol slots are absent is still valid: the connected
    // pipes own the visible geometry (the FQZHN branch-joint variant). It
    // lands in the `no_display` bucket instead of being refused.
    if (blocks.length === 0) bump(reasons, 'vendor.tch.dbhequipment_pipe_only');
    const scale = base.scale > 0 ? base.scale / 100 : 1;
    // Vertical-plane symbols have no horizontal `Vt5`; the plan rotation comes
    // from the wall normal (documented approximation, counted for the report).
    if (Math.abs(direction.z) > 0.5 && Math.hypot(normal.x, normal.y) > 1e-9 && Math.abs(normal.z) <= 0.5) {
      bump(reasons, 'vendor.tch.dbhequipment_vertical_plane');
    }
    const along = map.number('R2');
    const across = map.number('R28');
    const height = map.number('R3');
    const box = along !== undefined && across !== undefined && height !== undefined &&
      along > 0 && across > 0 && height > 0 ? { along, across, height } : undefined;
    return {
      origin, rotation: equipmentRotation(direction, normal), scale, blocks,
      ...(box ? { box } : {}),
    };
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.dbhequipment');
    return null;
  }
}

export function buildHvacEquipment(equipment: HvacEquipment): Primitive[] {
  const rotation = equipment.rotation;
  if (!Number.isFinite(rotation) || !Number.isFinite(equipment.scale) || equipment.scale <= 0) {
    return [];
  }
  return equipment.blocks.map(block => ({
    kind: 5,
    block,
    origin: equipment.origin,
    scale: { x: equipment.scale, y: equipment.scale, z: 1 },
    rotation,
  }));
}

/** Native 3D body box: six faces around the plan origin, z..z+height. */
export function hvacEquipmentBoxFaces(equipment: HvacEquipment): Primitive[] {
  const box = equipment.box;
  if (!box || !(box.along > 0) || !(box.across > 0) || !(box.height > 0)) return [];
  const c = Math.cos(equipment.rotation);
  const s = Math.sin(equipment.rotation);
  const ha = box.along / 2;
  const hb = box.across / 2;
  const p = (a: number, b: number, z: number): Point3 => ({
    x: equipment.origin.x + c * a - s * b,
    y: equipment.origin.y + s * a + c * b,
    z,
  });
  const z0 = equipment.origin.z;
  const z1 = z0 + box.height;
  const a0 = p(-ha, -hb, 0);
  const a1 = p(ha, -hb, 0);
  const a2 = p(ha, hb, 0);
  const a3 = p(-ha, hb, 0);
  const at = (v: Point3, z: number): Point3 => ({ x: v.x, y: v.y, z });
  const b0 = at(a0, z0); const b1 = at(a1, z0); const b2 = at(a2, z0); const b3 = at(a3, z0);
  const t0 = at(a0, z1); const t1 = at(a1, z1); const t2 = at(a2, z1); const t3 = at(a3, z1);
  const face = (v0: Point3, v1: Point3, v2: Point3, v3: Point3): Primitive => ({
    kind: 0, points: [v0, v1, v2, v3, v0],
  });
  return [
    face(t0, t1, t2, t3),
    face(b0, b1, b2, b3),
    face(b0, b1, t1, t0),
    face(b1, b2, t2, t1),
    face(b2, b3, t3, t2),
    face(b3, b0, t0, t3),
  ];
}

export function decodeHvacEquipment(
  record: VendorRecord,
  reasons: Map<string, number>,
): Primitive[] | null {
  const equipment = parseHvacEquipment(record, reasons);
  if (!equipment) return null;
  if (equipment.blocks.length === 0) return [];
  const primitives = buildHvacEquipment(equipment);
  if (primitives.length === 0) {
    bump(reasons, 'vendor.tch.dbhequipment_geometry');
    return null;
  }
  return primitives;
}

// ---------------------------------------------------------------------------
// Fittings (`TCH_DBHFITTING`)
// ---------------------------------------------------------------------------

export type HvacFittingKind = 'flange' | 'reducer' | 'elbow' | 'tee' | 'cross' | 'offset';

export interface HvacFitting {
  type: HvacFittingKind;
  pt0: Point3;
  pt1: Point3;
  pt2: Point3;
  pt3: Point3;
  pt5: Point3;
  width0: number;
  width2: number;
  width3: number;
  width5: number;
  teeStyle: number;
  straight: number;
  bend: number;
  rise: number;
  extra: number;
  ratio: number;
  pieces: number;
  roundStart: boolean;
  roundEnd: boolean;
  axis: Point3;
  /** `false` for riser flanges/reducers whose two ends coincide in plan. */
  planar: boolean;
  /** Native object kind (`Runtime` map field): 2 elbow, 4 reducer, 5 tee, 7 cross, 9 flange, 10 offset. */
  runtime?: number;
  /** Duct-plane normal (`Normal` map field). */
  normal?: Point3;
  /** Section height at the first port (`R3`/`R6`). */
  height0?: number;
  /** Section height at the second port (`R8`). */
  height2?: number;
  /** Flange section type (`I0`: 0 rectangular, 1 round). */
  sectionType?: number;
  /** Native fitting style byte (`I4`), used for elbow 3D dispatch. */
  style?: number;
}

function zeroPoint(): Point3 {
  return { x: 0, y: 0, z: 0 };
}

export function parseHvacFitting(record: VendorRecord, reasons: Map<string, number>): HvacFitting | null {
  try {
    const streams = openT20Streams(record);
    const base = readT20Base(streams);
    let map: XDataMap;
    if (isMergedClassMap(streams, base, ['Pt0', 'Pt2'])) {
      map = base.map;
      if (!readMergedTail(streams, reasons, 'vendor.tch.hvacfitting')) return null;
    } else {
      readInterfaces(streams.main);
      if (streams.main.readBitShort() !== 1) {
        bump(reasons, 'vendor.tch.hvacfitting_unsupported_version');
        return null;
      }
      map = readClassMap(streams);
      readCachedTail(streams, reasons, 'vendor.tch.hvacfitting');
    }
    return classifyFitting(map, base.scale, reasons);
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.hvacfitting');
    return null;
  }
}

function classifyFitting(
  map: XDataMap,
  scale: number,
  reasons: Map<string, number>,
): HvacFitting | null {
  const p0 = map.point('Pt0');
  const p2 = map.point('Pt2');
  if (!p0 || !p2 || !finitePoint(p0) || !finitePoint(p2)) {
    bump(reasons, 'vendor.tch.hvacfitting_geometry');
    return null;
  }
  const band = (key: string): number | undefined => {
    const value = map.number(key);
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
  };
  const fitting: HvacFitting = {
    type: 'flange',
    pt0: p0,
    pt1: zeroPoint(),
    pt2: p2,
    pt3: zeroPoint(),
    pt5: zeroPoint(),
    width0: 0,
    width2: 0,
    width3: 0,
    width5: 0,
    teeStyle: 1,
    straight: 50,
    bend: 0,
    rise: 0,
    extra: 0,
    ratio: 0,
    pieces: 0,
    roundStart: false,
    roundEnd: false,
    axis: zeroPoint(),
    planar: true,
  };
  const runtimeRaw = map.number('Runtime');
  const runtime = runtimeRaw !== undefined && Number.isFinite(runtimeRaw)
    ? Math.trunc(runtimeRaw)
    : undefined;
  if (runtime !== undefined) fitting.runtime = runtime;
  const normal = map.point('Normal');
  if (normal && finitePoint(normal)) fitting.normal = normal;
  const p1 = map.point('Pt1');
  const classifyTee = (): boolean => {
    const w0 = band('R5');
    const w2 = band('R7');
    const w3 = band('R9');
    const style = map.number('I4');
    const p3 = map.point('Pt3');
    if (w0 === undefined || w2 === undefined || w3 === undefined || !p3 || !finitePoint(p3)) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return false;
    }
    if (style !== 1 && style !== 3 && style !== 5 && style !== 7) {
      bump(reasons, 'vendor.tch.hvacfitting_tee_style');
      return false;
    }
    fitting.type = 'tee';
    fitting.teeStyle = style;
    const r0 = map.number('R0');
    if (r0 !== undefined && Number.isFinite(r0) && r0 >= 0) fitting.straight = r0;
    fitting.pt3 = p3;
    fitting.width0 = w0;
    fitting.width2 = w2;
    fitting.width3 = w3;
    const height = map.number('R3');
    if (height !== undefined && Number.isFinite(height) && height > 0) fitting.height0 = height;
    const dx = fitting.pt2.x - fitting.pt0.x;
    const dy = fitting.pt2.y - fitting.pt0.y;
    const length = Math.hypot(dx, dy);
    const along = ((p3.x - p0.x) * dx + (p3.y - p0.y) * dy) / length;
    const side = Math.abs((p3.x - p0.x) * dy - (p3.y - p0.y) * dx) / length;
    if (length < EPS || side <= Math.max(w0, w2) / 2 ||
        along - w3 / 2 < 0 || along + w3 / 2 > length) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return false;
    }
    return true;
  };
  const classifyCross = (): boolean => {
    const w0 = band('R5');
    const w2 = band('R7');
    const w4 = band('R11');
    const w5 = band('R13');
    const p4 = map.point('Pt4');
    const p5 = map.point('Pt5');
    if (w0 === undefined || w2 === undefined || w4 === undefined || w5 === undefined ||
        !p4 || !p5 || !finitePoint(p4) || !finitePoint(p5)) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return false;
    }
    fitting.type = 'cross';
    fitting.pt3 = p4;
    fitting.pt5 = p5;
    fitting.width0 = w0;
    fitting.width2 = w2;
    fitting.width3 = w4;
    fitting.width5 = w5;
    const r0 = map.number('R0');
    if (r0 !== undefined && Number.isFinite(r0) && r0 >= 0) fitting.straight = r0;
    const height = map.number('R3');
    if (height !== undefined && Number.isFinite(height) && height > 0) fitting.height0 = height;
    return true;
  };
  let handled = false;
  if (runtime === 9) {
    // Native model kind 9 selects the flange service; its map may carry
    // additional junction keys that the flange geometry ignores.
    const width = band('R2') ?? band('R5');
    const rim = map.number('R22');
    if (width === undefined || rim === undefined || !Number.isFinite(rim) || rim < 0) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    fitting.type = 'flange';
    fitting.width0 = width;
    fitting.width2 = width;
    fitting.extra = rim * (scale > 0 ? scale : 100) / 100;
    const height = map.number('R3');
    if (height !== undefined && Number.isFinite(height) && height > 0) fitting.height0 = height;
    const section = map.number('I0');
    if (section !== undefined && Number.isFinite(section)) fitting.sectionType = Math.trunc(section);
    const style = map.number('I4');
    if (style !== undefined && Number.isFinite(style)) fitting.style = Math.trunc(style);
    handled = true;
  } else if (runtime === 2) {
    const w0 = band('R5') ?? band('R2');
    const w2 = band('R7') ?? w0;
    if (w0 === undefined || w2 === undefined || !p1 || !finitePoint(p1)) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    fitting.type = 'elbow';
    fitting.pt1 = p1;
    fitting.width0 = w0;
    fitting.width2 = w2;
    const ratio = band('R21');
    if (ratio !== undefined) fitting.ratio = ratio;
    const straight = map.number('R0');
    fitting.straight = straight !== undefined && Number.isFinite(straight) && straight >= 0 ? straight : 50;
    fitting.extra = fitting.straight;
    const height = map.number('R3');
    fitting.height0 = height !== undefined && Number.isFinite(height) && height > 0 ? height : w0;
    const height2 = map.number('R8');
    fitting.height2 = height2 !== undefined && Number.isFinite(height2) && height2 > 0 ? height2 : fitting.height0;
    const pieces = map.number('I5');
    if (pieces !== undefined && pieces >= 2 && pieces < 64) fitting.pieces = Math.trunc(pieces);
    const section = map.number('I0');
    if (section !== undefined && Number.isFinite(section)) fitting.sectionType = Math.trunc(section);
    const style = map.number('I4');
    if (style !== undefined && Number.isFinite(style)) fitting.style = Math.trunc(style);
    handled = true;
  } else if (runtime === 5) {
    if (!classifyTee()) return null;
    handled = true;
  } else if (runtime === 7) {
    if (!classifyCross()) return null;
    handled = true;
  } else if (runtime === 4) {
    const w0 = band('R5');
    const w2 = band('R7');
    const round0 = map.number('I0');
    const round2 = map.number('I7');
    if (w0 === undefined || w2 === undefined) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    if ((round0 !== undefined && round0 !== 0 && round0 !== 1) ||
        (round2 !== undefined && round2 !== 0 && round2 !== 1)) {
      bump(reasons, 'vendor.tch.hvacfitting_transition');
      return null;
    }
    fitting.type = 'reducer';
    fitting.width0 = w0;
    fitting.width2 = w2;
    fitting.roundStart = round0 === 1;
    fitting.roundEnd = round2 === 1;
    const height = map.number('R6');
    fitting.height0 = height !== undefined && Number.isFinite(height) && height > 0 ? height : w0;
    const height2 = map.number('R8');
    fitting.height2 = height2 !== undefined && Number.isFinite(height2) && height2 > 0 ? height2 : fitting.height0;
    const axis = map.point('Vt0');
    if (axis && finitePoint(axis) && Math.hypot(axis.x, axis.y) > EPS) fitting.axis = axis;
    handled = true;
  } else if (runtime === 0x1d) {
    bump(reasons, 'vendor.tch.hvacfitting_type');
    return null;
  }
  if (!handled && map.has('R22')) {
    const width = band('R2');
    const rim = map.number('R22');
    if (width === undefined || rim === undefined || !Number.isFinite(rim) || rim < 0) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    fitting.type = 'flange';
    fitting.width0 = width;
    fitting.width2 = width;
    fitting.extra = rim * (scale > 0 ? scale : 100) / 100;
  } else if (!handled && map.has('R21') && p1) {
    const w0 = band('R5');
    const w2 = map.number('R7');
    const ratio = band('R21');
    const straight = map.number('R0');
    if (w0 === undefined || ratio === undefined || !finitePoint(p1)) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    if (w2 !== undefined && Math.abs(w2 - w0) > 1e-6) {
      bump(reasons, 'vendor.tch.hvacfitting_reducing_elbow');
      return null;
    }
    fitting.type = 'elbow';
    fitting.pt1 = p1;
    fitting.width0 = w0;
    fitting.width2 = w0;
    fitting.ratio = ratio;
    fitting.extra = straight !== undefined && Number.isFinite(straight) && straight > 0 ? straight : 0;
    const style = map.number('I4');
    if (style !== undefined && style >= 3 && style < 64) {
      const pieces = map.number('I5');
      fitting.pieces = pieces !== undefined && pieces >= 2 && pieces < 64
        ? Math.trunc(pieces)
        : Math.trunc(style) - 1;
    }
  } else if (!handled && map.has('R11') && map.has('R13') && map.point('Pt4') && map.point('Pt5')) {
    if (!classifyCross()) return null;
  } else if (!handled && map.has('R9') && map.point('Pt3')) {
    if (!classifyTee()) return null;
  } else if (!handled && map.has('R28') && map.has('R34') && !map.has('Vt6')) {
    const w = band('R5');
    const depth = map.number('R3');
    const rise = band('R2');
    const bend = band('R34');
    if (w === undefined || rise === undefined || bend === undefined || bend >= HALF_PI + EPS) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    fitting.type = 'offset';
    fitting.width0 = w;
    fitting.width2 = w;
    fitting.width3 = depth !== undefined && Number.isFinite(depth) && depth > 0 ? depth : w;
    fitting.rise = rise;
    fitting.bend = bend;
    const r0 = map.number('R0');
    if (r0 !== undefined && Number.isFinite(r0) && r0 >= 0) fitting.straight = r0;
    const axis = map.point('Vt0');
    if (axis && finitePoint(axis) && Math.hypot(axis.x, axis.y) > EPS) fitting.axis = axis;
  } else if (!handled && map.has('R28') && map.has('Vt6')) {
    const w0 = band('R5');
    const w2 = band('R7');
    const round0 = map.number('I0');
    const round2 = map.number('I7');
    if (w0 === undefined || w2 === undefined) {
      bump(reasons, 'vendor.tch.hvacfitting_geometry');
      return null;
    }
    if ((round0 !== undefined && round0 !== 0 && round0 !== 1) ||
        (round2 !== undefined && round2 !== 0 && round2 !== 1)) {
      bump(reasons, 'vendor.tch.hvacfitting_transition');
      return null;
    }
    fitting.type = 'reducer';
    fitting.width0 = w0;
    fitting.width2 = w2;
    fitting.roundStart = round0 === 1;
    fitting.roundEnd = round2 === 1;
    const axis = map.point('Vt0');
    if (axis && finitePoint(axis) && Math.hypot(axis.x, axis.y) > EPS) fitting.axis = axis;
  } else if (!handled) {
    bump(reasons, 'vendor.tch.hvacfitting_type');
    return null;
  }
  if (Math.hypot(fitting.pt2.x - fitting.pt0.x, fitting.pt2.y - fitting.pt0.y) < EPS) {
    // Risers connect flanges/reducers between floors; their two ends coincide
    // in plan, so they are valid but have no drawable outline.
    if (fitting.type === 'flange' || fitting.type === 'reducer') {
      // Native Runtime flanges keep their planar ring outline (e.g. a flange
      // whose thickness is a short normal offset); legacy risers do not.
      fitting.planar = runtime === 9 || runtime === 4;
      return fitting;
    }
    bump(reasons, 'vendor.tch.hvacfitting_geometry');
    return null;
  }
  return fitting;
}

export function decodeHvacFitting(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const fitting = parseHvacFitting(record, reasons);
  return fitting ? buildHvacFitting(fitting) : null;
}

function unit(dx: number, dy: number): V2 {
  const length = Math.hypot(dx, dy);
  if (!(length >= EPS)) return { x: 1, y: 0 };
  return { x: dx / length, y: dy / length };
}

function at(origin: V2, direction: V2, t: number, normal: V2, s: number): V2 {
  return {
    x: origin.x + direction.x * t + normal.x * s,
    y: origin.y + direction.y * t + normal.y * s,
  };
}

function arcBulge(center: V2, from: V2, to: V2): number {
  const ax = from.x - center.x;
  const ay = from.y - center.y;
  const bx = to.x - center.x;
  const by = to.y - center.y;
  const cross = ax * by - ay * bx;
  return Math.tan(Math.atan2(Math.abs(cross), ax * bx + ay * by) / 4) * (cross >= 0 ? 1 : -1);
}

export function buildHvacFitting(fitting: HvacFitting): Primitive[] {
  if (fitting.runtime !== undefined) {
    const native = nativeFittingPlan(fitting);
    if (native) return native;
  }
  const out: Primitive[] = [];
  if (!fitting.planar) return out;
  const o0: V2 = fitting.pt0;
  const o2: V2 = fitting.pt2;
  const length2d = Math.hypot(o2.x - o0.x, o2.y - o0.y);
  const d = unit(o2.x - o0.x, o2.y - o0.y);
  const n: V2 = { x: -d.y, y: d.x };

  if (fitting.type === 'flange') {
    if (fitting.runtime === 9) {
      const wire = hvacFittingWireSegments(fitting);
      out.push(...linePairs(wire.segments.map(([from, to]) => [
        { x: from.x, y: from.y },
        { x: to.x, y: to.y },
      ])));
      return out;
    }
    const mid: V2 = { x: (o0.x + o2.x) / 2, y: (o0.y + o2.y) / 2 };
    const half = fitting.width0 / 2 + fitting.extra;
    out.push(...linePairs([[at(mid, d, 0, n, -half), at(mid, d, 0, n, half)]]));
    return out;
  }

  if (fitting.type === 'reducer') {
    const w0 = fitting.width0 / 2;
    const w2 = fitting.width2 / 2;
    const axis = Math.hypot(fitting.axis.x, fitting.axis.y) > EPS
      ? unit(fitting.axis.x, fitting.axis.y)
      : d;
    const m: V2 = { x: -axis.y, y: axis.x };
    const a0 = at(o0, axis, 0, m, w0);
    const b0 = at(o0, axis, 0, m, -w0);
    const a2 = at(o2, axis, 0, m, w2);
    const b2 = at(o2, axis, 0, m, -w2);
    out.push(...pathPrimitives([a0, a2]));
    out.push(...pathPrimitives([b0, b2]));
    out.push(...pathPrimitives([a0, b0]));
    out.push(...pathPrimitives([a2, b2]));
    out.push(...pathPrimitives([o0, o2]));
    if (fitting.roundEnd && !fitting.roundStart) {
      out.push(...pathPrimitives([o2, a0]));
      out.push(...pathPrimitives([o2, b0]));
    } else if (fitting.roundStart && !fitting.roundEnd) {
      out.push(...pathPrimitives([o0, a2]));
      out.push(...pathPrimitives([o0, b2]));
    }
    return out;
  }

  if (fitting.type === 'offset') {
    const axis = Math.hypot(fitting.axis.x, fitting.axis.y) > EPS
      ? unit(-fitting.axis.x, -fitting.axis.y)
      : d;
    const m: V2 = { x: -axis.y, y: axis.x };
    const rx = o2.x - o0.x;
    const ry = o2.y - o0.y;
    const run = rx * axis.x + ry * axis.y;
    const lateral = rx * m.x + ry * m.y;
    const dir = run < 0 ? -1 : 1;
    const u: V2 = { x: axis.x * dir, y: axis.y * dir };
    const v: V2 = { x: -u.y, y: u.x };
    const offset = lateral * dir;
    const length = Math.abs(run);
    if (Math.abs(offset) < 1e-6) {
      const w = fitting.width3 / 2;
      const k = (u.y < -1e-6 ? -1 : 1) * w / 3;
      const tick = length / 12;
      const lean = (fitting.pt2.z > fitting.pt0.z ? 1 : -1) * (k > 0 ? 1 : -1) * tick * Math.tan(Math.PI / 24);
      out.push(...pathPrimitives([at(o0, u, 0, v, w), at(o0, u, length, v, w)]));
      out.push(...pathPrimitives([at(o0, u, 0, v, -w), at(o0, u, length, v, -w)]));
      out.push(...pathPrimitives([
        at(o0, u, length / 4, v, -k),
        at(o0, u, length * 5 / 12, v, -k),
        at(o0, u, length * 7 / 12, v, k),
        at(o0, u, length * 3 / 4, v, k),
        at(o0, u, length * 3 / 4 - tick, v, k + lean),
      ]));
      out.push(...pathPrimitives([at(o0, u, 0, v, w), at(o0, u, 0, v, -w)]));
      out.push(...pathPrimitives([at(o0, u, length, v, w), at(o0, u, length, v, -w)]));
      out.push(...pathPrimitives([o0, at(o0, u, length, v, 0)]));
      return out;
    }
    const side = offset > 0 ? 1 : -1;
    const theta = fitting.bend;
    const radius = Math.abs(offset) / (2 * (1 - Math.cos(theta)));
    const straight = Math.max(0, (length - 2 * radius * Math.sin(theta)) / 2);
    const half = fitting.width0 / 2;
    const a: V2 = { x: o0.x + u.x * straight, y: o0.y + u.y * straight };
    const b: V2 = { x: o2.x - u.x * straight, y: o2.y - u.y * straight };
    const mid: V2 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const t: V2 = {
      x: u.x * Math.cos(theta) - u.y * Math.sin(theta) * side,
      y: u.y * Math.cos(theta) + u.x * Math.sin(theta) * side,
    };
    const tn: V2 = { x: -t.y, y: t.x };
    const k = Math.tan(theta / 4) * side;
    const edge = (s: number): PathVertex[] => [
      at(o0, u, 0, v, s),
      { ...at(a, u, 0, v, s), bulge: k },
      { x: mid.x + tn.x * s, y: mid.y + tn.y * s, bulge: -k },
      at(b, u, 0, v, s),
      at(o2, u, 0, v, s),
    ];
    out.push(...pathPrimitives(edge(half)));
    out.push(...pathPrimitives(edge(-half)));
    out.push(...pathPrimitives(edge(0)));
    out.push(...pathPrimitives([at(o0, u, 0, v, half), at(o0, u, 0, v, -half)]));
    out.push(...pathPrimitives([at(o2, u, 0, v, half), at(o2, u, 0, v, -half)]));
    return out;
  }

  if ((fitting.type === 'tee' && fitting.teeStyle !== 1) || fitting.type === 'cross') {
    // Curved branch: main straight R0, quarter arcs into the branch edges.
    const length = Math.hypot(o2.x - o0.x, o2.y - o0.y);
    const r0 = fitting.straight;
    const h0 = fitting.width0 / 2;
    const h2 = fitting.width2 / 2;
    const style = fitting.type === 'cross' ? 3 : fitting.teeStyle;
    const local = (b: V2, t: number, s: number): V2 => ({
      x: o0.x + d.x * t + b.x * s,
      y: o0.y + d.y * t + b.y * s,
    });
    let inner: V2 = { x: 0, y: 0 };
    let innerR = 0;
    const branch = (pt: Point3, width: number): V2 => {
      const along = (pt.x - o0.x) * d.x + (pt.y - o0.y) * d.y;
      const toward = (pt.x - o0.x) * n.x + (pt.y - o0.y) * n.y;
      const b: V2 = toward >= 0 ? n : { x: -n.x, y: -n.y };
      const depth = Math.abs(toward);
      const h3 = width / 2;
      const rIn = along - h3 - r0;
      const c1 = local(b, r0, h0 + rIn);
      const near: PathVertex[] = [{ ...local(b, 0, h0) }];
      if (rIn > EPS) {
        near.push({
          ...local(b, r0, h0),
          bulge: arcBulge(c1, local(b, r0, h0), local(b, along - h3, h0 + rIn)),
        });
        near.push(local(b, along - h3, h0 + rIn));
      } else {
        near.push(local(b, along - h3, h0));
      }
      near.push(local(b, along - h3, depth));
      out.push(...pathPrimitives(near));

      const far: PathVertex[] = [local(b, along + h3, depth)];
      const r2 = length - r0 - (along + h3);
      if (style === 3 && rIn > EPS) {
        const rOut = rIn + 2 * h3;
        const lift = h0 + rIn - h2;
        const from = local(b, along + h3, h0 + rIn);
        far.push({ ...from });
        if (rOut > Math.abs(lift)) {
          const to = local(b, r0 + Math.sqrt(rOut * rOut - lift * lift), h2);
          far[far.length - 1].bulge = arcBulge(c1, from, to);
          far.push(to);
        }
      } else if (style !== 3 && r2 > EPS) {
        const c2 = local(b, length - r0, h2 + r2);
        const from = local(b, along + h3, h2 + r2);
        const to = local(b, length - r0, h2);
        far.push({ ...from, bulge: arcBulge(c2, from, to) });
        far.push(to);
      }
      far.push(local(b, length, h2));
      out.push(...pathPrimitives(far));
      out.push(...linePairs([[local(b, along - h3, depth), local(b, along + h3, depth)]]));
      out.push(...linePairs([[{ x: pt.x, y: pt.y }, local(b, along, 0)]]));
      inner = c1;
      innerR = rIn;
      return b;
    };
    const b = branch(fitting.pt3, fitting.width3);
    if (fitting.type === 'cross') {
      branch(fitting.pt5, fitting.width5);
    } else {
      const opposite: V2 = { x: -b.x, y: -b.y };
      const along = (fitting.pt3.x - o0.x) * d.x + (fitting.pt3.y - o0.y) * d.y;
      const r2 = length - r0 - (along + fitting.width3 / 2);
      const far: PathVertex[] = [local(opposite, 0, h0), local(opposite, r0, h0)];
      if (style === 5 && innerR > EPS && r2 > EPS) {
        const c2 = local(b, length - r0, h2 + r2);
        const ra = innerR + 2 * h0;
        const rb = r2 + 2 * h2;
        const dx = c2.x - inner.x;
        const dy = c2.y - inner.y;
        const dist = Math.hypot(dx, dy);
        if (dist > EPS && dist < ra + rb && dist > Math.abs(ra - rb)) {
          const t = (ra * ra - rb * rb + dist * dist) / (2 * dist);
          const height = Math.sqrt(Math.max(0, ra * ra - t * t));
          const base: V2 = { x: inner.x + (dx / dist) * t, y: inner.y + (dy / dist) * t };
          const x1: V2 = { x: base.x - (dy / dist) * height, y: base.y + (dx / dist) * height };
          const x2: V2 = { x: base.x + (dy / dist) * height, y: base.y - (dx / dist) * height };
          const away = (q: V2): number => (q.x - o0.x) * opposite.x + (q.y - o0.y) * opposite.y;
          const x = away(x1) > away(x2) ? x1 : x2;
          far[far.length - 1].bulge = arcBulge(inner, local(opposite, r0, h0), x);
          far.push({ ...x, bulge: arcBulge(c2, x, local(opposite, length - r0, h2)) });
        }
        far.push(local(opposite, length - r0, h2));
      } else if (style === 7) {
        far.push(local(opposite, length - r0, h2));
      }
      far.push(local(opposite, length, h2));
      out.push(...pathPrimitives(far));
    }
    out.push(...linePairs([[at(o0, d, 0, n, h0), at(o0, d, 0, n, -h0)]]));
    out.push(...linePairs([[at(o2, d, 0, n, h2), at(o2, d, 0, n, -h2)]]));
    out.push(...linePairs([[o0, o2]]));
    return out;
  }

  if (fitting.type === 'tee') {
    const length = Math.hypot(o2.x - o0.x, o2.y - o0.y);
    const along = (fitting.pt3.x - o0.x) * d.x + (fitting.pt3.y - o0.y) * d.y;
    const toward = (fitting.pt3.x - o0.x) * n.x + (fitting.pt3.y - o0.y) * n.y > 0 ? 1 : -1;
    const b: V2 = { x: n.x * toward, y: n.y * toward };
    const w0 = fitting.width0 / 2;
    const w2 = fitting.width2 / 2;
    const w3 = fitting.width3 / 2;
    const edge = (t: number): number => w0 + ((w2 - w0) * t) / length;
    const c = at(o0, d, along, b, 0);
    const ia = at(o0, d, along - w3, b, edge(along - w3));
    const ib = at(o0, d, along + w3, b, edge(along + w3));
    const ea = at(fitting.pt3, d, -w3, b, 0);
    const eb = at(fitting.pt3, d, w3, b, 0);
    out.push(...pathPrimitives([at(o0, d, 0, b, -w0), at(o2, d, 0, b, -w2)]));
    out.push(...pathPrimitives([at(o0, d, 0, b, w0), ia]));
    out.push(...pathPrimitives([ib, at(o2, d, 0, b, w2)]));
    out.push(...pathPrimitives([ia, ea]));
    out.push(...pathPrimitives([ib, eb]));
    const m = at(o0, d, along, b, edge(along) - 0.15 * fitting.width3);
    const ax = ia.x - m.x;
    const ay = ia.y - m.y;
    const bx = ib.x - m.x;
    const by = ib.y - m.y;
    const angle = Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by);
    const right = (ib.x - ia.x) * (m.y - ia.y) - (ib.y - ia.y) * (m.x - ia.x);
    out.push(...pathPrimitives([
      { ...ia, bulge: Math.tan((Math.PI - angle) / 2) * (right < 0 ? 1 : -1) },
      ib,
    ]));
    out.push(...linePairs([[at(o0, d, 0, b, w0), at(o0, d, 0, b, -w0)]]));
    out.push(...linePairs([[at(o2, d, 0, b, w2), at(o2, d, 0, b, -w2)]]));
    out.push(...linePairs([[ea, eb]]));
    out.push(...linePairs([[o0, c]]));
    out.push(...linePairs([[o2, c]]));
    out.push(...linePairs([[fitting.pt3, c]]));
    return out;
  }

  // Elbow (round or segmented).
  const l0 = Math.hypot(fitting.pt1.x - o0.x, fitting.pt1.y - o0.y);
  const l2 = Math.hypot(o2.x - fitting.pt1.x, o2.y - fitting.pt1.y);
  if (l0 < EPS || l2 < EPS || length2d < EPS) {
    if (fitting.runtime === 2) {
      const wire = hvacFittingWireSegments(fitting);
      out.push(...linePairs(wire.segments.map(([from, to]) => [
        { x: from.x, y: from.y },
        { x: to.x, y: to.y },
      ])));
    }
    return out;
  }
  const u = unit(fitting.pt1.x - o0.x, fitting.pt1.y - o0.y);
  const v = unit(o2.x - fitting.pt1.x, o2.y - fitting.pt1.y);
  const turn = Math.atan2(Math.abs(u.x * v.y - u.y * v.x), u.x * v.x + u.y * v.y);
  if (turn < 1e-6 || turn > Math.PI - 1e-6) {
    if (fitting.runtime === 2) {
      const wire = hvacFittingWireSegments(fitting);
      out.push(...linePairs(wire.segments.map(([from, to]) => [
        { x: from.x, y: from.y },
        { x: to.x, y: to.y },
      ])));
    }
    return out;
  }
  const cross = u.x * v.y - u.y * v.x;
  // `R0` (`extra`) is the straight length at each arm end for every bend
  // angle; the arm length then equals straight + bendRadius * tan(turn / 2)
  // (the native field relation, independent of the bend angle).
  const straight = Number.isFinite(fitting.extra) && fitting.extra > 0 ? fitting.extra : 0;
  const tangent = Math.max(0, l0 - straight);
  const half = fitting.width0 / 2;
  const bulge = Math.tan(turn / 4) * (cross > 0 ? 1 : -1);
  const nu: V2 = { x: -u.y, y: u.x };
  const nv: V2 = { x: -v.y, y: v.x };
  const a: V2 = { x: fitting.pt1.x - u.x * tangent, y: fitting.pt1.y - u.y * tangent };
  const b: V2 = { x: fitting.pt1.x + v.x * tangent, y: fitting.pt1.y + v.y * tangent };
  const edge = (s: number): PathVertex[] => [
    at(o0, u, 0, nu, s),
    { ...at(a, u, 0, nu, s), bulge },
    at(b, v, 0, nv, s),
    at(o2, v, 0, nv, s),
  ];
  if (fitting.pieces > 0) {
    const side = cross > 0 ? 1 : -1;
    const radius = tangent / Math.tan(turn / 2);
    const center: V2 = { x: a.x + nu.x * side * radius, y: a.y + nu.y * side * radius };
    const onArc = (k: number, s: number): V2 => {
      const phi = side * turn * k / fitting.pieces;
      const rx = a.x - center.x;
      const ry = a.y - center.y;
      const c = Math.cos(phi);
      const sn = Math.sin(phi);
      const q: V2 = { x: center.x + rx * c - ry * sn, y: center.y + rx * sn + ry * c };
      const len = Math.hypot(q.x - center.x, q.y - center.y);
      const k2 = (len - side * s) / len;
      return { x: center.x + (q.x - center.x) * k2, y: center.y + (q.y - center.y) * k2 };
    };
    for (const s of [half, -half]) {
      const vertices: PathVertex[] = [at(o0, u, 0, nu, s)];
      for (let k = 0; k <= fitting.pieces; k += 1) vertices.push(onArc(k, s));
      vertices.push(at(o2, v, 0, nv, s));
      out.push(...pathPrimitives(vertices));
    }
    for (let k = 1; k < fitting.pieces; k += 1) {
      out.push(...linePairs([[onArc(k, half), onArc(k, -half)]]));
    }
  } else {
    out.push(...pathPrimitives(edge(half)));
    out.push(...pathPrimitives(edge(-half)));
  }
  out.push(...pathPrimitives(edge(0)));
  out.push(...linePairs([[at(o0, u, 0, nu, half), at(o0, u, 0, nu, -half)]]));
  out.push(...linePairs([[at(o2, v, 0, nv, half), at(o2, v, 0, nv, -half)]]));
  return out;
}

function p3Sub(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function p3Add(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function p3Scale(a: Point3, factor: number): Point3 {
  return { x: a.x * factor, y: a.y * factor, z: a.z * factor };
}

function p3Cross(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function p3Dot(a: Point3, b: Point3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function p3Unit(a: Point3): Point3 | null {
  const length = Math.hypot(a.x, a.y, a.z);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  return p3Scale(a, 1 / length);
}

function p3Rotate(value: Point3, axis: Point3, angle: number): Point3 {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return p3Add(
    p3Add(p3Scale(value, cosine), p3Scale(p3Cross(axis, value), sine)),
    p3Scale(axis, p3Dot(axis, value) * (1 - cosine)),
  );
}

/** Native T30 fitting plan output in world coordinates. */
function nativeFittingPlan(fitting: HvacFitting): Primitive[] | null {
  if (fitting.runtime === 9 && (fitting.sectionType ?? 0) === 0) {
    const thickness = p3Unit(p3Sub(fitting.pt2, fitting.pt0));
    if (!thickness) return null;
    const rawNormal = fitting.normal && finitePoint(fitting.normal)
      ? fitting.normal
      : { x: 0, y: 0, z: 1 };
    let normal = p3Unit(rawNormal);
    if (normal && Math.abs(p3Dot(normal, thickness)) > 1 - 1e-6) normal = null;
    if (!normal) {
      const fallback = Math.abs(thickness.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
      normal = p3Unit(p3Sub(fallback, p3Scale(thickness, p3Dot(fallback, thickness))));
    }
    if (!normal) return null;
    const widthAxis = p3Unit(p3Cross(normal, thickness));
    if (!widthAxis) return null;
    const heightAxis = normal;
    const center = p3Scale(p3Add(fitting.pt0, fitting.pt2), 0.5);
    const halfW = fitting.width0 / 2;
    const halfH = (fitting.height0 !== undefined && fitting.height0 > 0
      ? fitting.height0 : fitting.width0) / 2;
    const outerW = halfW + fitting.extra;
    const outerH = halfH + fitting.extra;
    const area = Math.abs(widthAxis.x * heightAxis.y - widthAxis.y * heightAxis.x);
    if (area > 1e-9) {
      const corner = (sw: number, sh: number): Point3 => p3Add(
        center,
        p3Add(p3Scale(widthAxis, sw * outerW), p3Scale(heightAxis, sh * outerH)),
      );
      const ring = [corner(1, 1), corner(-1, 1), corner(-1, -1), corner(1, -1)];
      const out: Primitive[] = [];
      for (let index = 0; index < 4; index += 1) {
        const from = ring[index];
        const to = ring[(index + 1) % 4];
        out.push(planLine(from.x, from.y, to.x, to.y));
      }
      return out;
    }
    // Edge-on flange: the native provider draws a single extent line along
    // the in-plane width axis.
    const useWidth = Math.hypot(widthAxis.x, widthAxis.y) >= Math.hypot(heightAxis.x, heightAxis.y);
    const flatAxis = useWidth ? widthAxis : heightAxis;
    const extent = useWidth ? outerW : outerH;
    const start = p3Add(center, p3Scale(flatAxis, -extent));
    const end = p3Add(center, p3Scale(flatAxis, extent));
    return [planLine(start.x, start.y, end.x, end.y)];
  }
  if (fitting.runtime === 2 && (fitting.sectionType ?? 0) === 0 &&
      (fitting.style === undefined || [1, 2, 0x10, 0x11].includes(fitting.style))) {
    const arm0 = p3Sub(fitting.pt0, fitting.pt1);
    const arm2 = p3Sub(fitting.pt2, fitting.pt1);
    const uDir = p3Unit(arm0);
    const vDir = p3Unit(arm2);
    if (!uDir || !vDir) return null;
    const cosine = Math.max(-1, Math.min(1, p3Dot(uDir, vDir)));
    const angle = Math.acos(cosine);
    if (!(angle > 1e-6) || !(angle < Math.PI - 1e-6)) return null;
    const axis = p3Unit(p3Cross(vDir, uDir));
    if (!axis) return null;
    // A planar (horizontal) elbow turns inside the plan itself: its outline is
    // the two edge arcs and end lines built by the generic elbow planter, not
    // this projected rectangle. Only riser elbows project onto the plan as a
    // rectangle.
    if (Math.abs(axis.z) > 0.5) return null;
    const deflection = Math.PI - angle;
    const radialStart = p3Unit(p3Add(
      p3Scale(vDir, -1),
      p3Scale(uDir, p3Dot(vDir, uDir)),
    ));
    if (!radialStart) return null;
    const radialEnd = p3Rotate(radialStart, axis, deflection);
    // The elbow's across-plane dimension is the section height (`R3`/`R8`)
    // and the in-plane dimension (toward the bend centre) is its width
    // (`R5`/`R7`), matching the 3D ring and the connected duct sections.
    const across0 = fitting.height0 !== undefined && fitting.height0 > 0
      ? fitting.height0
      : (fitting.width0 > 0 ? fitting.width0 : fitting.width2);
    const inPlane2 = fitting.width2 > 0 ? fitting.width2 : (fitting.width0 > 0 ? fitting.width0 : across0);
    const across2 = fitting.height2 !== undefined && fitting.height2 > 0 ? fitting.height2 : across0;
    const rightA = p3Add(fitting.pt0, p3Scale(axis, across0 / 2));
    const rightB = p3Add(fitting.pt0, p3Scale(axis, -across0 / 2));
    const leftBase = p3Add(fitting.pt2, p3Scale(radialEnd, inPlane2 / 2));
    const leftA = p3Add(leftBase, p3Scale(axis, across2 / 2));
    const leftB = p3Add(leftBase, p3Scale(axis, -across2 / 2));
    const ring = [rightA, rightB, leftB, leftA];
    const out: Primitive[] = [];
    for (let index = 0; index < 4; index += 1) {
      const from = ring[index];
      const to = ring[(index + 1) % 4];
      out.push(planLine(from.x, from.y, to.x, to.y));
    }
    out.push(planLine(fitting.pt0.x, fitting.pt0.y, fitting.pt1.x, fitting.pt1.y));
    return out;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Duct dimension (`TCH_HVACDIMENSION`)
// ---------------------------------------------------------------------------

export interface HvacDimension {
  anchor: Point3;
  corner: Point3;
  angle: number;
  height: number;
  scale: number;
  style: number;
  values: string[];
}

export function parseHvacDimension(record: VendorRecord, reasons: Map<string, number>): HvacDimension | null {
  try {
    const streams = openT20Streams(record);
    const base = readT20Base(streams);
    let map: XDataMap;
    if (isMergedClassMap(streams, base, ['Pt6'])) {
      map = base.map;
      // Merged R2004 records keep a short class-version tail; the cached
      // edges/links of other classes are not present here.
      if (streams.main.remaining > 0) {
        const version = streams.main.readBitShort();
        if (version < 1 || version > 2) {
          bump(reasons, 'vendor.tch.hvacdimension_layout');
          return null;
        }
      }
      streams.main.position = streams.main.bitLength;
    } else {
      if (streams.main.readBitShort() !== 1) {
        bump(reasons, 'vendor.tch.hvacdimension_unsupported_version');
        return null;
      }
      map = readClassMap(streams);
      if (streams.main.remaining !== 0) {
        bump(reasons, 'vendor.tch.hvacdimension_layout');
        return null;
      }
    }
    const anchor = map.point('Pt6');
    if (!anchor || !finitePoint(anchor)) {
      bump(reasons, 'vendor.tch.hvacdimension_geometry');
      return null;
    }
    const cornerPoint = map.point('Pt7');
    const corner = cornerPoint && finitePoint(cornerPoint) ? cornerPoint : anchor;
    const angle = map.number('R25');
    const height = map.number('R24');
    const style = map.number('I4');
    const dimension: HvacDimension = {
      anchor,
      corner,
      angle: angle !== undefined && Number.isFinite(angle) ? angle : 0,
      height: height !== undefined && Number.isFinite(height) && height > 0 ? height : 3,
      scale: base.scale > 0 ? base.scale : 100,
      style: style !== undefined ? Math.trunc(style) : 0,
      values: [],
    };
    if (dimension.style !== 0 && dimension.style !== 1 && dimension.style !== 4) {
      bump(reasons, 'vendor.tch.hvacdimension_style');
      return null;
    }
    const whole = decodeUnicodeEscapes(map.text('S1'));
    dimension.values = whole.split('|');
    while (dimension.values.length < 4) dimension.values.push('');
    dimension.values = dimension.values.slice(0, 4);
    return dimension;
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.hvacdimension');
    return null;
  }
}

export function decodeHvacDimension(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const dimension = parseHvacDimension(record, reasons);
  return dimension ? buildHvacDimension(dimension) : null;
}

/** Symbol `TchTextStyleRule{}` defaults: ASCII step 0.604, wide step 0.69. */
function sheetTextWidth(value: string, nominal: number): number {
  let width = 0;
  let superscript = false;
  for (let index = 0; index < value.length;) {
    if (value.startsWith('^U', index)) {
      superscript = !superscript;
      index += 2;
      continue;
    }
    const code = value.codePointAt(index) ?? 0;
    const wide = code >= 0x80;
    const step = wide ? 0.69 : (code === 0x2e || code === 0x2c ? 0.2 * 0.604 : 0.604);
    width += (superscript ? 0.35 : 1) * step;
    index += code > 0xffff ? 2 : 1;
  }
  return width * nominal;
}

export function buildHvacDimension(dimension: HvacDimension): Primitive[] {
  const out: Primitive[] = [];
  const addText = (x: number, y: number, rotation: number, value: string): void => {
    if (!value) return;
    out.push(text(x, y, 0, dimension.height * dimension.scale, rotation, value, 5));
  };
  if (dimension.style === 0 || dimension.style === 1) {
    addText(dimension.anchor.x, dimension.anchor.y, upright(dimension.angle), dimension.values[0] ?? '');
    // The R2004 sample uses style 1 for the same label plus a leader from the
    // anchor to the corner; style 0 stops at the text.
    if (dimension.style === 1) {
      out.push(...linePairs([[dimension.anchor, dimension.corner]]));
    }
    return out;
  }
  const height = dimension.height * dimension.scale;
  const row = 1.6 * height;
  const pad = 0.3 * height;
  const width = (a: number, b: number): number => {
    return Math.max(
      sheetTextWidth(dimension.values[a] ?? '', height),
      sheetTextWidth(dimension.values[b] ?? '', height),
    ) + 2 * pad;
  };
  const c1 = width(0, 2);
  const c2 = width(1, 3);
  const total = c1 + c2;
  const left = Math.cos(dimension.angle) < 0 ? dimension.corner.x - total : dimension.corner.x;
  const mid = left + c1;
  const right = left + total;
  const y = dimension.corner.y;
  const top = y + row;
  const bottom = y - row;
  out.push(...linePairs([[dimension.anchor, dimension.corner]]));
  out.push(...linePairs([[{ x: left, y }, { x: right, y }]]));
  out.push(...pathPrimitives([
    { x: left, y },
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: left, y },
  ]));
  out.push(...linePairs([[{ x: mid, y: top }, { x: mid, y: bottom }]]));
  addText((left + mid) / 2, y + row / 2, 0, dimension.values[0] ?? '');
  addText((mid + right) / 2, y + row / 2, 0, dimension.values[1] ?? '');
  addText((left + mid) / 2, y - row / 2, 0, dimension.values[2] ?? '');
  addText((mid + right) / 2, y - row / 2, 0, dimension.values[3] ?? '');
  return out;
}

function upright(angle: number): number {
  const twoPi = Math.PI * 2;
  let value = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (value > HALF_PI + 1e-9) value -= Math.PI;
  else if (value <= -HALF_PI + 1e-9) value += Math.PI;
  return value;
}

// ---------------------------------------------------------------------------
// Shared stream helpers
// ---------------------------------------------------------------------------

function readInterfaces(main: BitReader): void {
  const version = main.readBitShort();
  if (version > 1) throw new T20LayoutError('vendor.tch.interfaces_version');
  // Version 1 adds two interface handles; the plugin never resolves them.
}

/** R2004 HVAC records merge the base and class maps into one block. */
function isMergedClassMap(streams: T20Streams, base: { map: XDataMap }, keys: readonly string[]): boolean {
  return streams.inline && keys.every(key => base.map.has(key));
}

/**
 * Merged R2004 tail: interfaces version, pipe/class version, then the cached
 * edge/link lists. The map already carries every parameter the builders use;
 * the cached lists are consumed wholesale (never interpreted as geometry).
 */
function readMergedTail(
  streams: T20Streams,
  reasons: Map<string, number>,
  prefix: string,
): boolean {
  const main = streams.main;
  const interfaces = main.readBitShort();
  const version = main.readBitShort();
  if (interfaces > 1 || version < 1 || version > 2) {
    bump(reasons, `${prefix}_unsupported_version`);
    return false;
  }
  if (main.remaining > 0) {
    bump(reasons, `${prefix}_cached_edges_ignored`);
    main.position = main.bitLength;
  }
  return true;
}

function readClassMap(streams: T20Streams): XDataMap {
  // `readT20Base` already consumed the base bag and its map, so the class map
  // starts exactly at the current cursors (MiniCAD re-reads from the start and
  // skips `base.TextCount`, landing in the same place).
  return readXDataMap(streams.main, streams.text).map;
}

function readEdgesAndLinks(main: BitReader): void {
  const edges = main.readBitLong();
  if (edges < 0 || edges > 1024) throw new T20LayoutError('vendor.tch.hvac_edges');
  for (let edge = 0; edge < edges; edge += 1) {
    const segments = main.readBitLong();
    if (segments < 0 || segments > 4096) throw new T20LayoutError('vendor.tch.hvac_edges');
    for (let segment = 0; segment < segments; segment += 1) {
      main.read3BitDouble();
      main.readBitShort();
      main.readBitLong();
      main.readBitDouble();
    }
  }
  const links = main.readBitLong();
  if (links < 0 || links > 4096) throw new T20LayoutError('vendor.tch.hvac_links');
}

/**
 * Consume the optional cached-cover tail after the class map.
 *
 * Native records may append serialized cached extents edges/links after the
 * class map. The map already carries every parameter the geometry builders
 * use, so an unparsed cached tail is skipped explicitly instead of refusing
 * the whole entity.
 */
function readCachedTail(
  streams: T20Streams,
  reasons: Map<string, number>,
  prefix: string,
): void {
  const main = streams.main;
  let skipped = false;
  try {
    readEdgesAndLinks(main);
  } catch (error) {
    if (!(error instanceof T20LayoutError)) throw error;
    skipped = true;
  }
  if (!skipped && main.remaining > 0) {
    try {
      const version = main.readBitShort();
      if (version < 1 || version > 2 || main.remaining !== 0) skipped = true;
    } catch {
      skipped = true;
    }
  }
  if (skipped) {
    bump(reasons, `${prefix}_cached_edges_ignored`);
    main.position = main.bitLength;
  }
}

function finitePoint(point: Point3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) &&
    Math.abs(point.x) <= MAX_COORD && Math.abs(point.y) <= MAX_COORD;
}

function throwOrBump(error: unknown, reasons: Map<string, number>, prefix: string): void {
  if (error instanceof T20LayoutError) {
    bump(reasons, `vendor.tch.hvac_${error.reason.replace('vendor.tch.', '')}`);
    return;
  }
  if (error instanceof Error && error.message === 'vendor.truncated') {
    bump(reasons, `${prefix}_truncated`);
    return;
  }
  bump(reasons, `${prefix}_layout`);
}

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
    const fromPoint: Point3 = { x: from.x, y: from.y, z: from.z ?? 0 };
    const toPoint: Point3 = { x: to.x, y: to.y, z: to.z ?? 0 };
    if (!Number.isFinite(fromPoint.x) || !Number.isFinite(fromPoint.y) ||
        !Number.isFinite(toPoint.x) || !Number.isFinite(toPoint.y)) {
      continue;
    }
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

function linePairs(segments: readonly (readonly [V2, V2])[]): Primitive[] {
  const points: Point3[] = [];
  for (const [from, to] of segments) {
    if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) continue;
    points.push({ x: from.x, y: from.y, z: 0 }, { x: to.x, y: to.y, z: 0 });
  }
  return points.length >= 2 ? [{ kind: 1, points }] : [];
}

/** One native plan LINE primitive in world coordinates (z=0). */
function planLine(fromX: number, fromY: number, toX: number, toY: number): Primitive {
  return {
    kind: 0,
    points: [
      { x: fromX, y: fromY, z: 0 },
      { x: toX, y: toY, z: 0 },
    ],
  };
}
