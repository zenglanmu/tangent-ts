// `TCH_OPENING`: base-6 fields, owning wall, 2D block, band-window segments and
// composite (group) parts.
import { MAX_POINT_ABS, reader } from '../../core/bit-reader.ts';
import type { BitReader, Point3 } from '../../core/bit-reader.ts';
import { readBase6, ClassText, openRecord } from '../../core/base6.ts';
import { add, bump } from '../../core/diagnostics.ts';
import { bulgeArc } from '../../core/geometry.ts';
import { tchBuiltinBlock } from '../../blocks/builtin.ts';
import type { Primitive } from '../../abi/types.ts';
import type { WallData } from './wall.ts';
import type { VendorRecord } from '../../abi/types.ts';

export interface OpeningCut { x: number; y: number; width: number }

export interface OpeningSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bulge: number;
}

export interface OpeningData {
  wall: bigint;
  cut: OpeningCut;
  block2d: bigint;
  /** 3D symbol block (0 = none); not rendered here, persisted as a ref. */
  block3d: bigint;
  /** Style record (0 = none); not rendered here, persisted as a ref. */
  style: bigint;
  kind: number;
  mirror: number;
  angle: number;
  width: number;
  thickness: number;
  height: number;
  position: Point3;
  version: number;
  label: string;
  labelHeight: number;
  labelX: number;
  labelY: number;
  flags: number;
  segments: OpeningSegment[];
  /** Composite (`kind === 8`) children; empty for every other kind. */
  parts: OpeningData[];
  /** Drawing scale from the base-6 header (provenance, not applied here). */
  scale: number;
}

export interface OpeningFrameLike {
  position: Point3;
  width: number;
  height: number;
  angle: number;
  thickness: number;
  kind: number;
}

/** Shared depth-aware frame wireframe for spatial and projected fallbacks. */
export function openingFrameSegments(opening: OpeningFrameLike): Array<[Point3, Point3]> {
  const half = opening.width / 2;
  const ux = Math.cos(opening.angle);
  const uy = Math.sin(opening.angle);
  const nx = -uy;
  const ny = ux;
  const depth = opening.thickness > 0 && Number.isFinite(opening.thickness)
    ? opening.thickness : 0;
  const halfDepth = depth / 2;
  const edges = depth > 0
    ? [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ]
    : [[0, 1], [1, 2], [2, 3], [3, 0]];
  const spans = opening.kind === 7 && depth > 0
    ? [[-half, 0], [0, half]]
    : [[-half, half]];
  const segments: Array<[Point3, Point3]> = [];
  for (const [fromAlong, toAlong] of spans) {
    const corner = (along: number, side: number, up: number): Point3 => ({
      x: opening.position.x + ux * along + nx * side,
      y: opening.position.y + uy * along + ny * side,
      z: opening.position.z + up,
    });
    const corners: Point3[] = depth > 0
      ? [
          corner(fromAlong, -halfDepth, 0), corner(toAlong, -halfDepth, 0),
          corner(toAlong, halfDepth, 0), corner(fromAlong, halfDepth, 0),
          corner(fromAlong, -halfDepth, opening.height), corner(toAlong, -halfDepth, opening.height),
          corner(toAlong, halfDepth, opening.height), corner(fromAlong, halfDepth, opening.height),
        ]
      : [
          corner(fromAlong, 0, 0), corner(toAlong, 0, 0),
          corner(toAlong, 0, opening.height), corner(fromAlong, 0, opening.height),
        ];
    for (const [from, to] of edges) segments.push([corners[from], corners[to]]);
  }
  return segments;
}

export interface OpeningSourceLike extends OpeningFrameLike {
  mirror: number;
  block2d?: bigint;
  block3d?: bigint;
}

export function openingSourceBlockPrimitives(opening: OpeningSourceLike): Primitive[] {
  if (opening.kind !== 0 && opening.kind !== 1 && opening.kind !== 6 && opening.kind !== 7) return [];
  if (!(opening.width > 0) || !(opening.height > 0) || !(opening.thickness > 0)) return [];
  if (![opening.width, opening.height, opening.thickness, opening.angle].every(Number.isFinite)) return [];
  const block3d = opening.block3d ?? 0n;
  const block2d = opening.block2d ?? 0n;
  if (opening.kind === 7) {
    if (block3d === 0n && block2d === 0n) return [];
  }
  const xSign = opening.mirror === 1 || opening.mirror === 2 ? -1 : 1;
  const sy = opening.mirror === 2 || opening.mirror === 3 ? -opening.thickness : opening.thickness;
  const make = (origin: Point3, sx: number, block: bigint): Primitive => ({
    kind: 5,
    block,
    origin,
    scale: { x: sx, y: sy, z: opening.height },
    rotation: opening.angle,
  });
  if (opening.kind === 7) {
    const ux = Math.cos(opening.angle);
    const uy = Math.sin(opening.angle);
    const firstBlock = block3d !== 0n ? block3d : block2d;
    const secondBlock = block2d !== 0n ? block2d : block3d;
    return [-opening.width / 4, opening.width / 4].map((offset, index) => make(
      {
        x: opening.position.x + ux * offset,
        y: opening.position.y + uy * offset,
        z: opening.position.z,
      },
      xSign * (index === 0 ? 1 : -1) * opening.width / 2,
      index === 0 ? firstBlock : secondBlock,
    ));
  }
  const block = block3d !== 0n ? block3d : block2d;
  if (block === 0n) return [];
  return [make(opening.position, xSign * opening.width, block)];
}

/**
 * Parse one `TCH_OPENING` and expose the parsed data (owning wall handle,
 * width/thickness/height, position, segments, composite parts). Display
 * primitives are a separate step in `openingPrimitives`.
 */
export function decodeOpening(
  record: VendorRecord,
  reasons: Map<string, number>,
): OpeningData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let base;
  try {
    base = readBase6(streams);
  } catch {
    bump(reasons, 'vendor.tch.opening_header_mismatch');
    return null;
  }
  const scale = base.scale;
  let handleCount = base.handles;
  const classText = new ClassText(streams.text);

  const fields = readOpeningFields(main, classText, reasons);
  if (fields === null || !validOpening(fields, reasons)) return null;

  const partFields: Array<{ fields: OpeningFields; handles: number; scale: number }> = [];
  if (fields.kind === 8) {
    if (main.readByte() !== 0) {
      bump(reasons, 'vendor.tch.opening_group_version');
      return null;
    }
    const count = main.readBitLong();
    if (count < 1 || count > 64) {
      bump(reasons, 'vendor.tch.opening_group_count');
      return null;
    }
    for (let index = 0; index < count; index += 1) {
      // Embedded AcDbEntity common fields: exactly one known layout.
      const headerStart = main.position;
      let header = false;
      for (const prefix of GROUP_PART_PREFIXES) {
        main.position = headerStart;
        header = prefix.every(bit => main.readBit() === bit);
        if (header) break;
      }
      if (!header) {
        main.position = headerStart;
        bump(reasons, 'vendor.tch.opening_group_header');
        return null;
      }
      let partBase;
      try {
        partBase = readBase6(streams);
      } catch {
        bump(reasons, 'vendor.tch.opening_group_part_base');
        return null;
      }
      const part = readOpeningFields(main, classText, reasons);
      if (part === null || !validOpening(part, reasons)) return null;
      if (part.kind !== 0 && part.kind !== 1) {
        bump(reasons, 'vendor.tch.opening_group_part_kind');
        return null;
      }
      partFields.push({ fields: part, handles: partBase.handles, scale: partBase.scale });
    }
  }

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.opening_layout_mismatch');
    return null;
  }

  // Handle stream order: base handles, 2D block, 3D block, owning wall, style,
  // then four more. Empty handles still occupy a slot.
  const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  for (let index = 0; index < handleCount; index += 1) handles.readHandle(record.handle);
  const block2d = handles.readHandle(record.handle);
  const block3d = handles.readHandle(record.handle);
  const wall = handles.readHandle(record.handle);
  if (wall === 0n) {
    // The owning wall may have been erased while the opening stayed. The 2D
    // symbol and the thickness are stored on the opening itself, so the record
    // still draws; only the wall cut is unavailable (there is no wall).
    bump(reasons, 'vendor.tch.opening_no_wall');
  }
  const style = handles.readHandle(record.handle); // style
  for (let index = 0; index < 4; index += 1) handles.readHandle(record.handle);

  // Group parts: `4 + partBase.handleCount` slots, then the part's own handles.
  const parts: OpeningData[] = [];
  for (const part of partFields) {
    for (let index = 0; index < 4 + part.handles; index += 1) handles.readHandle(record.handle);
    const partBlock2d = handles.readHandle(record.handle);
    const partBlock3d = handles.readHandle(record.handle);
    const partWall = handles.readHandle(record.handle);
    const partStyle = handles.readHandle(record.handle); // style
    for (let index = 0; index < 4; index += 1) handles.readHandle(record.handle);
    // A missing child block handle is not fatal: openingPrimitives falls back
    // to the embedded TCHSYS door/window symbol for kind 0/1 parts, so a
    // composite opening whose source DWG lacks the child block definition
    // still draws from the built-in library.
    if (partBlock2d === 0n) bump(reasons, 'vendor.tch.opening_group_part_block_missing');
    parts.push(buildOpening(
      part.fields, partBlock2d, partBlock3d, partWall, partStyle, [], part.scale,
    ));
  }

  return buildOpening(fields, block2d, block3d, wall, style, parts, scale);
}

interface OpeningFields {
  version: number;
  position: Point3;
  width: number;
  thickness: number;
  height: number;
  angle: number;
  mirror: number;
  kind: number;
  label: string;
  labelX: number;
  labelY: number;
  flags: number;
  labelHeight: number;
  segments: OpeningSegment[];
}

// Embedded AcDbEntity common fields. MiniCAD records the 37-bit sample below;
// the real fixture also has one composite record (`0xbc731`) whose children
// carry a 50-bit extension in the middle of that header (identical on all
// three parts). Both observed layouts are accepted exactly; anything else is
// rejected rather than guessed at.
const GROUP_PART_PREFIXES = [
  '0010101101111100000000000001000011101',
  '001010000000000100100001000000000000000000000000000000001101111100000000000001000011100',
].map(bits => [...bits].map(bit => (bit === '1' ? 1 : 0)));

/** MiniCAD `Detail::ReadOpeningFields` (version 2..5). */
function readOpeningFields(
  main: BitReader,
  classText: ClassText,
  reasons: Map<string, number>,
): OpeningFields | null {
  const version = main.readByte();
  if (version < 2 || version > 5) {
    bump(reasons, 'vendor.tch.opening_unsupported_version');
    return null;
  }
  const position = main.read3BitDouble();
  const width = main.readBitDouble();
  const thickness = main.readBitDouble();
  const height = main.readBitDouble();
  const angle = main.readBitDouble();
  const mirror = main.readByte();
  const kind = main.readByte();
  main.readBitDouble(); // unused
  const label = classText.next();
  const labelX = main.readBitDouble();
  const labelY = main.readBitDouble();
  main.readBitDouble();
  const flags = main.readBitShort();
  if ((flags & 1) !== 0 || kind === 10) {
    main.readBitDouble();
    main.readBitDouble();
  }
  if (kind === 4) {
    main.readByte();
    main.readBitDouble();
    main.readBitDouble();
    main.readBitDouble();
    if (version > 4) main.readBitDouble();
  } else if (kind === 6 || kind === 7) {
    main.readBitDouble();
    if (kind === 6) main.readBitDouble();
  }
  const labelHeight = main.readBitDouble();
  main.readBitDouble();
  main.readBitDouble();
  main.readBitDouble();
  const segmentCount = main.readBitShort();
  if (segmentCount < 0 || segmentCount > 1024) {
    bump(reasons, 'vendor.tch.opening_layout_mismatch');
    return null;
  }
  const segments: OpeningSegment[] = [];
  for (let index = 0; index < segmentCount; index += 1) {
    segments.push({
      x1: main.readRawDouble(),
      y1: main.readRawDouble(),
      x2: main.readRawDouble(),
      y2: main.readRawDouble(),
      bulge: main.readBitDouble(),
    });
  }
  if (version > 2) {
    main.readBitLong();
    main.readBitShort();
    main.readBit();
    classText.next();
    for (let index = 0; index < 4; index += 1) main.readBitDouble();
  }
  if (version > 3) main.readBitDouble();
  return {
    version,
    position,
    width,
    thickness,
    height,
    angle,
    mirror,
    kind,
    label,
    labelX,
    labelY,
    flags,
    labelHeight,
    segments,
  };
}

function validOpening(fields: OpeningFields, reasons: Map<string, number>): boolean {
  const { position, width } = fields;
  if (
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(position.z) ||
    !Number.isFinite(width) ||
    width <= 0 ||
    Math.abs(position.x) > MAX_POINT_ABS ||
    Math.abs(position.y) > MAX_POINT_ABS ||
    width > MAX_POINT_ABS
  ) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return false;
  }
  return true;
}

function buildOpening(
  fields: OpeningFields,
  block2d: bigint,
  block3d: bigint,
  wall: bigint,
  style: bigint,
  parts: OpeningData[],
  scale: number,
): OpeningData {
  return {
    wall,
    cut: { x: fields.position.x, y: fields.position.y, width: fields.width },
    block2d,
    block3d,
    style,
    kind: fields.kind,
    mirror: fields.mirror,
    angle: fields.angle,
    width: fields.width,
    thickness: fields.thickness,
    height: fields.height,
    position: fields.position,
    version: fields.version,
    label: fields.label,
    labelHeight: fields.labelHeight,
    labelX: fields.labelX,
    labelY: fields.labelY,
    flags: fields.flags,
    segments: fields.segments,
    parts,
    scale,
  };
}

/** Emit the real 2D symbol(s) for one opening. */
export function openingPrimitives(
  opening: OpeningData,
  walls: ReadonlyMap<bigint, WallData>,
  reasons: Map<string, number>,
): Primitive[] {
  const { block2d, kind, mirror, angle, width, thickness, position } = opening;
  const wall = walls.get(opening.wall);

  if (kind === 8) {
    const primitives: Primitive[] = [];
    for (const part of opening.parts) {
      primitives.push(...openingPrimitives(part, walls, reasons));
    }
    add(reasons, 'vendor.tch.opening_group_parts', opening.parts.length);
    return primitives;
  }

  if (kind === 5) return bandWindowPrimitives(opening, wall, reasons);
  if (kind === 3 || kind === 4 || kind === 6 || kind === 7) {
    add(reasons, 'vendor.tch.opening_native_2d_dispatch_pending', 1);
  }

  const symbolKind = kind === 0 || kind === 6 || kind === 7
    ? 0
    : kind === 1 || kind === 3 || kind === 4 ? 1 : -1;
  if (symbolKind >= 0) {
    if (kind !== 0 && kind !== 1) add(reasons, 'vendor.tch.opening_kind_symbol_approx', 1);
    let depth: number;
    if (symbolKind === 0) depth = width;
    else if (wall) depth = wall.left + wall.right;
    else if (thickness > 0) depth = thickness;
    else depth = width;
    if (
      !Number.isFinite(depth) ||
      depth <= 0 ||
      !Number.isFinite(angle) ||
      !Number.isFinite(position.x) ||
      !Number.isFinite(position.y)
    ) {
      bump(reasons, 'vendor.tch.opening_invalid');
      return [];
    }
    const sx = mirror === 1 || mirror === 2 ? -width : width;
    const sy = mirror === 2 || mirror === 3 ? -depth : depth;
    if (kind === 3 || kind === 4 || kind === 6 || kind === 7) {
      if (block2d === 0n) bump(reasons, 'vendor.tch.opening_block_missing');
      const builtin = builtinOpeningSymbol(kind, position, angle, sx, sy, width, reasons);
      if (builtin !== null) return [builtin];
    }
    if (block2d === 0n) {
      bump(reasons, 'vendor.tch.opening_block_missing');
      // The source DWG carries the door/window symbol as a block handle. When
      // that handle is empty (or the source block definition is absent), fall
      // back to the built-in Tianzheng TCHSYS 2D symbol for this opening kind.
      const builtin = builtinOpeningSymbol(kind, position, angle, sx, sy, width, reasons);
      if (builtin !== null) {
        if (kind !== 0) return [builtin];
        return [builtin, ...doorThresholds(opening, wall, sy, reasons)];
      }
      if (wall) return [];
      const ux = Math.cos(angle); const uy = Math.sin(angle);
      const nx = -uy; const ny = ux;
      const halfW = width / 2; const halfD = depth / 2;
      const corner = (along: number, side: number): Point3 => ({
        x: position.x + ux * along + nx * side,
        y: position.y + uy * along + ny * side,
        z: 0,
      });
      return [{
        kind: 0,
        points: [
          corner(-halfW, halfD), corner(halfW, halfD),
          corner(halfW, -halfD), corner(-halfW, -halfD),
          corner(-halfW, halfD),
        ],
      }];
    }
    const block: Primitive = {
      kind: 5,
      block: block2d,
      origin: { x: position.x, y: position.y, z: 0 },
      scale: { x: sx, y: sy, z: width },
      rotation: angle,
    };
    add(reasons, 'vendor.tch.opening_symbols', 1);
    if (kind !== 0) return [block];
    return [block, ...doorThresholds(opening, wall, sy, reasons)];
  }

  if (kind === 2) {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const nx = -uy;
    const ny = ux;
    const left = wall ? wall.left : thickness / 2;
    const right = wall ? wall.right : thickness / 2;
    const values = [ux, uy, nx, ny, left, right, width, position.x, position.y];
    if (!values.every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.opening_invalid');
      return [];
    }
    const points: Point3[] = [];
    for (const t of [-width / 2, width / 2]) {
      points.push({
        x: position.x + ux * t + nx * left,
        y: position.y + uy * t + ny * left,
        z: 0,
      });
      points.push({
        x: position.x + ux * t - nx * right,
        y: position.y + uy * t - ny * right,
        z: 0,
      });
    }
    add(reasons, 'vendor.tch.opening_holes', 1);
    return [{ kind: 1, points }];
  }

  bump(reasons, 'vendor.tch.opening_kind_unsupported');
  return [];
}

/**
 * Built-in fallback for a missing `TCH_OPENING` 2D symbol block. The official
 * T30 libraries store the door/window as block definitions; the project embeds
 * the TCHSYS 2D definitions so a record with an empty block handle still draws
 * the same symbol. The insert transform mirrors the host's block expansion
 * (`origin` + rotation around Z with per-axis scale).
 */
function builtinOpeningSymbol(
  kind: number,
  position: Point3,
  angle: number,
  sx: number,
  sy: number,
  width: number,
  reasons: Map<string, number>,
): Primitive | null {
  const name = kind === 0 || kind === 6 || kind === 7
    ? '$TCHSYS$DOOR2D'
    : kind === 1 || kind === 3 || kind === 4 ? '$TCHSYS$WIN2D' : null;
  if (name === null) return null;
  const block = tchBuiltinBlock(name);
  if (!block || block.segments.length < 4) return null;
  if (![angle, sx, sy, width, position.x, position.y].every(Number.isFinite)) return null;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const points: Point3[] = [];
  const parts = kind === 7
    ? [
        { offset: -width / 4, sx: sx / 2, sy: sy / 2 },
        { offset: width / 4, sx: -sx / 2, sy: sy / 2 },
      ]
    : [{ offset: 0, sx, sy }];
  for (const part of parts) {
    for (let index = 0; index + 3 < block.segments.length; index += 4) {
      for (const [x, y] of [
        [block.segments[index], block.segments[index + 1]],
        [block.segments[index + 2], block.segments[index + 3]],
      ]) {
        const localX = x * part.sx + part.offset;
        const localY = y * part.sy;
        points.push({
          x: position.x + cosine * localX - sine * localY,
          y: position.y + sine * localX + cosine * localY,
          z: 0,
        });
      }
    }
  }
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  add(reasons, 'vendor.tch.opening_builtin_symbol', 1);
  if (block.partial) add(reasons, 'vendor.tch.builtin_block_partial', 1);
  return { kind: 1, points };
}

/** MiniCAD `ConvertOpening` door threshold lines (`flags & 0x600`). */
function doorThresholds(
  opening: OpeningData,
  wall: WallData | undefined,
  sy: number,
  reasons: Map<string, number>,
): Primitive[] {
  const { flags, angle, width, position } = opening;
  if (!wall || (flags & 0x600) === 0) return [];
  const wl = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  if (!(wl > 0)) {
    bump(reasons, 'vendor.tch.opening_invalid');
    return [];
  }
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const wlx = -(wall.end.y - wall.start.y) / wl;
  const wly = (wall.end.x - wall.start.x) / wl;
  const half = width / 2;
  const primitives: Primitive[] = [];
  for (const [flag, leaf] of [[0x200, 1], [0x400, -1]] as const) {
    if ((flags & flag) === 0) continue;
    const side = (sy > 0 ? 1 : -1) * leaf;
    const ox = -uy * side;
    const oy = ux * side;
    const face = ox * wlx + oy * wly > 0 ? wall.left : wall.right;
    const cx = position.x + ox * face;
    const cy = position.y + oy * face;
    const points = [
      { x: cx - ux * half, y: cy - uy * half, z: 0 },
      { x: cx + ux * half, y: cy + uy * half, z: 0 },
    ];
    if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) {
      bump(reasons, 'vendor.tch.opening_invalid');
      continue;
    }
    primitives.push({ kind: 1, points });
    add(reasons, 'vendor.tch.opening_thresholds', 1);
  }
  return primitives;
}

/** MiniCAD `TchShape::BuildBandWindow`: four offsets per segment. */
function bandWindowPrimitives(
  opening: OpeningData,
  wall: WallData | undefined,
  reasons: Map<string, number>,
): Primitive[] {
  add(reasons, 'vendor.tch.opening_native_2d_dispatch_pending', 1);
  if (!wall) {
    bump(reasons, 'vendor.tch.opening_band_wall_missing');
    return [];
  }
  const wallAngle = Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x);
  const nx = -Math.sin(wallAngle);
  const ny = Math.cos(wallAngle);
  const lines: Point3[] = [];
  const arcs: Primitive[] = [];

  const offsets = (a: Point3, b: Point3, bulge: number): void => {
    for (let k = 0; k <= 3; k += 1) {
      const t = -wall.right + (wall.left + wall.right) * k / 3;
      if (Math.abs(bulge) < 1e-12) {
        lines.push(
          { x: a.x + nx * t, y: a.y + ny * t, z: 0 },
          { x: b.x + nx * t, y: b.y + ny * t, z: 0 },
        );
        continue;
      }
      const arc = bulgeArc(a, b, bulge);
      if (!arc) continue;
      const radius = arc.radius - (bulge > 0 ? t : -t);
      if (radius <= 0) continue;
      if (!Number.isFinite(radius)) {
        bump(reasons, 'vendor.tch.opening_invalid');
        continue;
      }
      arcs.push({ ...arc, radius });
    }
  };

  if (opening.segments.length === 0) {
    const ux = Math.cos(opening.angle) * opening.width / 2;
    const uy = Math.sin(opening.angle) * opening.width / 2;
    offsets(
      { x: opening.position.x - ux, y: opening.position.y - uy, z: 0 },
      { x: opening.position.x + ux, y: opening.position.y + uy, z: 0 },
      0,
    );
  } else {
    for (const segment of opening.segments) {
      offsets(
        { x: segment.x1, y: segment.y1, z: 0 },
        { x: segment.x2, y: segment.y2, z: 0 },
        segment.bulge,
      );
    }
  }

  const primitives: Primitive[] = [];
  if (lines.length > 0) primitives.push({ kind: 1, points: lines });
  primitives.push(...arcs);
  add(reasons, 'vendor.tch.opening_band_symbols', 1);
  return primitives;
}
