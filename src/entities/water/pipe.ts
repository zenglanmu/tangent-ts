// `TCH_PIPE` / `TCH_PIPEFITTING` / `TCH_EQUIPMENT` / `TCH_PIPEVALVE`.
//
// Ported from MiniCAD `TchPipe.h`. Plain base 6…8, R2004 inline strings and
// R2007+ text streams are handled by the shared `base6.ts` / `t20.ts` layer.
// Pipes draw a line/arc (or a riser circle); pipe fittings are valid but draw
// nothing (the connected pipes own the visible geometry); equipment and valves
// emit a block reference by source handle, which the host resolves against the
// imported block table.
//
// `TCH_DBHEQUIPMENT` is **not** decoded by the upstream reference either, so it
// stays explicitly unsupported instead of being guessed.
import type { BitReader, Point3 } from '../../core/bit-reader.ts';
import { reader } from '../../core/bit-reader.ts';
import { ClassText, openRecord, readBase6 } from '../../core/base6.ts';
import { add, bump } from '../../core/diagnostics.ts';
import { tchBuiltinBlock } from '../../blocks/builtin.ts';
import { text } from '../../core/geometry.ts';
import { T20LayoutError } from '../../core/t20.ts';
import type { T20Streams } from '../../core/t20.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const MAX_POINT = 1e12;

export interface PipeData {
  start: Point3;
  end: Point3;
  /** Centre angle in radians (positive counter-clockwise), 0 for a straight run. */
  sweep: number;
  riserRadius: number;
  diameter: number;
  scale: number;
  label: boolean;
  labelX: number;
  labelY: number;
  labelHeight: number;
  labelPrefix: string;
  labelSuffix: string;
  visibleMiddle: number;
  visibleLength: number;
  width: number;
  bendRatio: number;
  doubleLine: boolean;
}

export function parsePipe(record: VendorRecord, reasons: Map<string, number>): PipeData | null {
  try {
    const streams = openRecord(record);
    const base = readBase6(streams);
    const main = streams.main;
    const doubleLine = record.className === 'TCH_DOUBLELINEPIPE';
    if (main.readByte() >= 2) {
      bump(reasons, 'vendor.tch.pipe_unsupported_prototype');
      return null;
    }
    main.readByte();
    main.readByte();
    main.readByte();
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const sweep = main.readBitDouble();
    if (streams.inline) readInline(streams);
    main.readByte();
    main.readByte();
    main.readByte();
    main.readByte();
    main.readByte();
    const labelHeight = main.readBitDouble();
    const label = main.read3BitDouble();
    const showLabel = main.readBit() !== 0;
    const version = main.readByte();
    if (version >= 3) {
      bump(reasons, 'vendor.tch.pipe_unsupported_version');
      return null;
    }
    const riserRadius = main.readBitDouble();
    main.readBitDouble();
    const diameter = main.readBitDouble();
    main.readBitDouble();
    main.readBitShort();
    let prefix = '';
    if (streams.inline) prefix = readInline(streams);
    const visibleMiddle = main.readBitDouble();
    const visibleLength = main.readBitDouble();
    let suffix = '';
    if (version > 1) {
      main.readBitDouble();
      if (streams.inline) suffix = readInline(streams);
    }
    let width = 0;
    let bendRatio = 1;
    if (doubleLine) {
      const doubleVersion = main.readByte();
      if (doubleVersion >= 3) {
        bump(reasons, 'vendor.tch.pipe_unsupported_double_version');
        return null;
      }
      width = main.readBitDouble();
      bendRatio = main.readBitDouble();
      main.readBitShort();
      main.readBitDouble();
      main.readBitDouble();
      main.readBitDouble();
    }
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipe_layout');
      return null;
    }
    if (!streams.inline) {
      // The base strings were already consumed; the prototype string comes
      // first, then the prefix (and suffix for version > 1).
      const classText = new ClassText(streams.text);
      classText.next();
      prefix = classText.next();
      if (version > 1) suffix = classText.next();
    }
    const values = [start.x, start.y, start.z, end.x, end.y, end.z, sweep, riserRadius, diameter, labelHeight, label.x, label.y];
    if (!values.every(finite) || !(base.scale > 0)) {
      bump(reasons, 'vendor.tch.pipe_geometry');
      return null;
    }
    if (showLabel && !(labelHeight > 0)) {
      bump(reasons, 'vendor.tch.pipe_geometry');
      return null;
    }
    if (doubleLine && (!(width > 0) || !finite(width))) {
      bump(reasons, 'vendor.tch.pipe_geometry');
      return null;
    }
    return {
      start,
      end,
      sweep,
      riserRadius,
      diameter,
      scale: base.scale,
      label: showLabel,
      labelX: label.x,
      labelY: label.y,
      labelHeight,
      labelPrefix: prefix,
      labelSuffix: suffix,
      visibleMiddle,
      visibleLength,
      width,
      bendRatio,
      doubleLine,
    };
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.pipe');
    return null;
  }
}

export function decodePipe(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const pipe = parsePipe(record, reasons);
  return pipe ? buildPipe(pipe) : null;
}

export function buildPipe(pipe: PipeData): Primitive[] {
  const out: Primitive[] = [];
  if (pipe.doubleLine) {
    buildDoubleLine(out, pipe);
    return out;
  }
  const isRiser = Math.abs(pipe.start.x - pipe.end.x) < 1e-6 && Math.abs(pipe.start.y - pipe.end.y) < 1e-6;
  if (isRiser) {
    if (pipe.riserRadius > 0) {
      out.push({
        kind: 3,
        cx: pipe.start.x,
        cy: pipe.start.y,
        cz: pipe.start.z,
        radius: pipe.riserRadius * pipe.scale,
      });
    }
  } else if (Math.abs(pipe.sweep) > 1e-9) {
    const arc = pipeArc(pipe, 0);
    if (arc) out.push(arc);
  } else {
    out.push({ kind: 0, points: [{ ...pipe.start }, { ...pipe.end }] });
  }
  if (pipe.label) {
    const diameter = formatG(pipe.diameter);
    const value = `${pipe.labelPrefix}${diameter}${pipe.labelSuffix}`;
    if (value.length > 0) {
      let rotation = 0;
      if (!isRiser) {
        rotation = Math.atan2(pipe.end.y - pipe.start.y, pipe.end.x - pipe.start.x);
        if (rotation > Math.PI / 2 + 1e-9) rotation -= Math.PI;
        else if (rotation <= -Math.PI / 2 + 1e-9) rotation += Math.PI;
      }
      out.push(text(pipe.labelX, pipe.labelY, 0, pipe.labelHeight * pipe.scale, rotation, value, 5));
    }
  }
  return out;
}

function buildDoubleLine(out: Primitive[], pipe: PipeData): void {
  const half = pipe.width / 2;
  const dx = pipe.end.x - pipe.start.x;
  const dy = pipe.end.y - pipe.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length >= 1e-9)) return;
  if (Math.abs(pipe.sweep) > 1e-9) {
    for (const offset of [-half, half]) {
      const arc = pipeArc(pipe, offset);
      if (arc) out.push(arc);
    }
    const centre = pipeArc(pipe, 0);
    if (centre) out.push(centre);
    return;
  }
  const ux = dx / length;
  const uy = dy / length;
  let t0 = 0;
  let t1 = length;
  if (pipe.visibleLength > 1e-9 && Number.isFinite(pipe.visibleMiddle)) {
    t0 = Math.max(0, pipe.visibleMiddle - pipe.visibleLength / 2);
    t1 = Math.min(length, pipe.visibleMiddle + pipe.visibleLength / 2);
  }
  if (t1 - t0 < 1e-9) return;
  const at = (t: number, offset: number): Point3 => ({
    x: pipe.start.x + ux * t - uy * offset,
    y: pipe.start.y + uy * t + ux * offset,
    z: pipe.start.z,
  });
  out.push({ kind: 0, points: [at(t0, 0), at(t1, 0)] });
  out.push({ kind: 0, points: [at(t0, half), at(t1, half)] });
  out.push({ kind: 0, points: [at(t0, -half), at(t1, -half)] });
}

function pipeArc(pipe: PipeData, offset: number): Primitive | null {
  const dx = pipe.end.x - pipe.start.x;
  const dy = pipe.end.y - pipe.start.y;
  const chord = Math.hypot(dx, dy);
  const half = Math.abs(pipe.sweep) / 2;
  if (!(chord >= 1e-9) || !(half > 1e-9)) return null;
  const radius = chord / 2 / Math.sin(half);
  const toCentre = (chord / 2 / Math.tan(half)) * (pipe.sweep > 0 ? 1 : -1);
  const cx = (pipe.start.x + pipe.end.x) / 2 - (dy / chord) * toCentre;
  const cy = (pipe.start.y + pipe.end.y) / 2 + (dx / chord) * toCentre;
  const startAngle = Math.atan2(pipe.start.y - cy, pipe.start.x - cx);
  const target = radius + offset;
  if (!(target > 0) || ![cx, cy, target, startAngle, pipe.sweep].every(finite)) return null;
  return {
    kind: 2,
    cx,
    cy,
    cz: pipe.start.z,
    radius: target,
    startAngle,
    sweep: pipe.sweep,
  };
}

// ---------------------------------------------------------------------------
// Pipe fittings (valid, no display)
// ---------------------------------------------------------------------------

export function decodePipeFitting(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  try {
    const streams = openRecord(record);
    readBase6(streams);
    readPipeNode(streams);
    if (streams.main.readByte() >= 2) {
      bump(reasons, 'vendor.tch.pipefitting_unsupported_version');
      return null;
    }
    const point = streams.main.read3BitDouble();
    if (streams.main.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipefitting_layout');
      return null;
    }
    if (![point.x, point.y, point.z].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.pipefitting_geometry_invalid');
      return null;
    }
    const size = 50;
    return [
      { kind: 0, points: [{ x: point.x - size, y: point.y, z: point.z }, { x: point.x + size, y: point.y, z: point.z }] },
      { kind: 0, points: [{ x: point.x, y: point.y - size, z: point.z }, { x: point.x, y: point.y + size, z: point.z }] },
    ];
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.pipefitting');
    return null;
  }
}

// ---------------------------------------------------------------------------
// Equipment / valves (block references)
// ---------------------------------------------------------------------------

export interface BlockPlacement {
  block: bigint;
  origin: Point3;
  scaleX: number;
  scaleY: number;
  rotation: number;
  builtinName?: string;
}

export function parseEquipment(record: VendorRecord, reasons: Map<string, number>): BlockPlacement | null {
  try {
    const streams = openRecord(record);
    const base = readBase6(streams);
    const main = streams.main;
    const node = readPipeNode(streams);
    const version = main.readByte();
    if (version >= 4) {
      bump(reasons, 'vendor.tch.equipment_unsupported_version');
      return null;
    }
    // The class name lives in a string slot after the version; R2004 records
    // keep it inline in the main stream, R2007+ in the text stream.
    const className = streams.text.next();
    const at = main.read3BitDouble();
    main.read3BitDouble();
    const dir = main.read3BitDouble();
    const scale = main.readBitDouble();
    main.readBit();
    const mirror = main.readByte();
    main.readBitDouble();
    main.readBitDouble();
    let scaleY = 0;
    if (version > 1) {
      for (let index = 0; index < 4; index += 1) {
        const value = main.readBitDouble();
        if (index === 1) scaleY = value;
      }
    }
    if (version > 2) main.readBit();
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.equipment_layout');
      return null;
    }
    const k = base.scale / 100;
    let block = firstBlockHandle(record, base.handles + node.handles, 2, reasons, 'vendor.tch.equipment_handles');
    if (block === null && tchBuiltinBlock(className) !== null) block = 0n;
    if (block === null) return null;
    const placement = placeBlock(block, at, dir, scale * k, scaleY * k, mirror, reasons, 'vendor.tch.equipment_geometry');
    if (placement && className) placement.builtinName = className;
    return placement;
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.equipment');
    return null;
  }
}

export function decodeEquipment(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const placement = parseEquipment(record, reasons);
  if (!placement) return null;
  const primitive = placement.block !== 0n
    ? blockPrimitive(placement)
    : builtinBlockPrimitive(placement, reasons, 'vendor.tch.equipment');
  return primitive ? [primitive] : null;
}

export function parsePipeValve(record: VendorRecord, reasons: Map<string, number>): BlockPlacement | null {
  try {
    const streams = openRecord(record);
    const base = readBase6(streams);
    const main = streams.main;
    if (main.readByte() >= 2) {
      bump(reasons, 'vendor.tch.pipevalve_unsupported_version');
      return null;
    }
    main.readByte();
    const at = main.read3BitDouble();
    const dir = main.read3BitDouble();
    const version = main.readByte();
    if (version >= 3) {
      bump(reasons, 'vendor.tch.pipevalve_unsupported_version');
      return null;
    }
    // Same inline/threaded name slot as equipment (empty in the real sample).
    const className = streams.text.next();
    const scale = main.readBitDouble();
    main.readBitDouble();
    main.readBit();
    const quadrant = main.readByte();
    let scaleY = 0;
    if (version >= 2) {
      scaleY = main.readBitDouble();
      for (let index = 0; index < 3; index += 1) main.readBitDouble();
      main.readBit();
    }
    if (main.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipevalve_layout');
      return null;
    }
    if (!(Math.abs(scaleY) >= 1e-3) || !finite(scaleY)) scaleY = scale;
    let block = firstBlockHandle(record, base.handles + 1, 2, reasons, 'vendor.tch.pipevalve_handles');
    if (block === null && tchBuiltinBlock(className) !== null) block = 0n;
    if (block === null) return null;
    const s = (scale * base.scale) / 100;
    const placement = placeBlock(
      block,
      at,
      dir,
      quadrant === 1 || quadrant === 2 ? -s : s,
      (quadrant === 2 || quadrant === 3 ? -scaleY : scaleY) * base.scale / 100,
      0,
      reasons,
      'vendor.tch.pipevalve_geometry',
    );
    if (placement && className) placement.builtinName = className;
    return placement;
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.pipevalve');
    return null;
  }
}

export function decodePipeValve(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const placement = parsePipeValve(record, reasons);
  if (!placement) return null;
  const primitive = placement.block !== 0n
    ? blockPrimitive(placement)
    : builtinBlockPrimitive(placement, reasons, 'vendor.tch.pipevalve');
  return primitive ? [primitive] : null;
}

function blockPrimitive(placement: BlockPlacement): Primitive {
  return {
    kind: 5,
    block: placement.block,
    origin: placement.origin,
    scale: { x: placement.scaleX, y: placement.scaleY, z: 1 },
    rotation: placement.rotation,
  };
}

function builtinBlockPrimitive(
  placement: BlockPlacement,
  reasons: Map<string, number>,
  prefix: string,
): Primitive | null {
  const name = placement.builtinName;
  if (!name) return null;
  const block = tchBuiltinBlock(name);
  if (!block || block.segments.length < 4) return null;
  const cosine = Math.cos(placement.rotation);
  const sine = Math.sin(placement.rotation);
  const points: Point3[] = [];
  for (let index = 0; index + 3 < block.segments.length; index += 4) {
    for (const [x, y] of [
      [block.segments[index], block.segments[index + 1]],
      [block.segments[index + 2], block.segments[index + 3]],
    ]) {
      const sx = x * placement.scaleX;
      const sy = y * placement.scaleY;
      points.push({
        x: placement.origin.x + cosine * sx - sine * sy,
        y: placement.origin.y + sine * sx + cosine * sy,
        z: placement.origin.z,
      });
    }
  }
  if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  add(reasons, `${prefix}_builtin_symbol`, 1);
  if (block.partial) add(reasons, 'vendor.tch.builtin_block_partial', 1);
  return { kind: 1, points };
}

function placeBlock(
  block: bigint,
  at: Point3,
  dir: Point3,
  scaleX: number,
  scaleY: number,
  mirror: number,
  reasons: Map<string, number>,
  reason: string,
): BlockPlacement | null {
  const k = Math.abs(scaleY) >= 1e-3 && finite(scaleY) ? scaleY : scaleX;
  const sx = (mirror & 2) !== 0 ? -scaleX : scaleX;
  const sy = (mirror & 1) !== 0 ? -k : k;
  const rotation = Math.atan2(dir.y, dir.x);
  if (![at.x, at.y, sx, sy, rotation].every(finite) || Math.abs(scaleX) < 1e-9) {
    bump(reasons, reason);
    return null;
  }
  return { block, origin: { x: at.x, y: at.y, z: at.z }, scaleX: sx, scaleY: sy, rotation };
}

function firstBlockHandle(
  record: VendorRecord,
  skip: number,
  count: number,
  reasons: Map<string, number>,
  reason: string,
): bigint | null {
  const handles = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  for (let index = 0; index < skip; index += 1) handles.readHandle(record.handle);
  for (let index = 0; index < count; index += 1) {
    const candidate = handles.readHandle(record.handle);
    if (candidate !== 0n) return candidate;
  }
  bump(reasons, reason);
  return null;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

interface PipeNodeCounts { handles: number }

/** MiniCAD `Detail::ReadPipeNode`: interface node shared by equipment/fittings. */
export function readPipeNode(streams: T20Streams): PipeNodeCounts {
  const main = streams.main;
  if (main.readByte() >= 2) throw new T20LayoutError('vendor.tch.pipe_node_version');
  main.readByte();
  const count = main.readByte();
  let handles = 0;
  for (let index = 0; index < count; index += 1) {
    // R2004 equipment/fittings use node version 2: the version-1 fields plus a
    // per-node system-name string after the two 3D points.
    const version = main.readByte();
    if (version > 2) throw new T20LayoutError('vendor.tch.pipe_node_version');
    for (let k = 0; k < 4; k += 1) main.readByte();
    streams.text.next();
    handles += 1;
    main.read3BitDouble();
    main.read3BitDouble();
    if (version >= 2) streams.text.next();
  }
  streams.text.next();
  return { handles };
}

function readInline(streams: T20Streams): string {
  return streams.text.next();
}

function formatG(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(value);
}

function finite(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= MAX_POINT;
}

function throwOrBump(error: unknown, reasons: Map<string, number>, prefix: string): void {
  if (error instanceof T20LayoutError) {
    bump(reasons, `${prefix}_${error.reason.replace('vendor.tch.', '')}`);
    return;
  }
  if (error instanceof Error && error.message === 'vendor.truncated') {
    bump(reasons, `${prefix}_truncated`);
    return;
  }
  bump(reasons, `${prefix}_layout`);
}
