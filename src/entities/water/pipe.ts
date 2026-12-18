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
  /** Second riser circle radius field (0 when unused). */
  riserRadius2?: number;
  /** Horizontal 2D line width field. */
  wallWidth?: number;
  /** Handle of the adjacent start node, when serialized. */
  startNode?: bigint;
  /** Handle of the adjacent end node, when serialized. */
  endNode?: bigint;
  /** Attached symbols reported by the record, when serialized. */
  attachments?: bigint[];
  /** Linked crossing-pipe handles reported by the record, when serialized. */
  linkedPipes?: bigint[];
  /** Outer diameter override carried by entity fields, when present. */
  outerDiameter?: number;
  /** Global unit-scale flag: divide the 3D diameter by 1000. */
  configScaleMeter?: boolean;
  /** Global 3D tube snap count (default 8). */
  showGrade?: number;
  /** Double-line pipe flange outer diameter field (outer diameter of the flange disc). */
  flangeOuter?: number;
  /** Double-line pipe flange thickness field (one flange disc thickness). */
  flangeThickness?: number;
}

export interface PipeNativeConfig {
  scaleMeter?: boolean;
  showGrade?: number;
}

export interface PipeViewContext {
  /** Resolved adjacent fitting locations keyed by handle. */
  fittings?: ReadonlyMap<bigint, Point3>;
  /** Record handles known to the model, used to tell missing nodes from non-fittings. */
  knownHandles?: ReadonlySet<bigint>;
  /** Document-level pipe config, when available. */
  config?: PipeNativeConfig;
  /** Adjacent corner/elbow flange anchors and arm lengths for double-line trimming. */
  flangeNodes?: ReadonlyMap<bigint, { anchor: Point3; armLength: number }>;
}

/** Attachment symbol resolved for plan-view break gaps. */
export interface PipePlanValve {
  handle: bigint;
  point: Point3;
  hideHalfWidth: number;
}

/** Drawing context used by native plan pipes (break gaps and opened risers). */
export interface PipePlanContext {
  valves?: ReadonlyMap<bigint, PipePlanValve>;
  fittings?: ReadonlyMap<bigint, PipeFittingData>;
  pipes?: ReadonlyMap<bigint, PipeData>;
  pipeHandle?: bigint;
}

export interface PipeViewGeometry {
  segments: Array<[Point3, Point3]>;
  unresolvedFittings: number;
  configFallback: number;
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
    const attachmentCount = main.readByte();
    main.readByte();
    const extraListCount = main.readByte();
    const labelHeight = main.readBitDouble();
    const label = main.read3BitDouble();
    const showLabel = main.readBit() !== 0;
    const version = main.readByte();
    if (version >= 3) {
      bump(reasons, 'vendor.tch.pipe_unsupported_version');
      return null;
    }
    const riserRadius = main.readBitDouble();
    const riserRadius2 = main.readBitDouble();
    const diameter = main.readBitDouble();
    const wallWidth = main.readBitDouble();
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
    let flangeOuter = 0;
    let flangeThickness = 0;
    if (doubleLine) {
      const doubleVersion = main.readByte();
      if (doubleVersion >= 3) {
        bump(reasons, 'vendor.tch.pipe_unsupported_double_version');
        return null;
      }
      width = main.readBitDouble();
      bendRatio = main.readBitDouble();
      main.readBitShort();
      flangeOuter = main.readBitDouble();
      flangeThickness = main.readBitDouble();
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
    const outerDiameter = base.map.number('PIPE_OUTER_DN');
    const nodes = readPipeNodeReferences(record, attachmentCount, extraListCount);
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
      riserRadius2,
      wallWidth,
      startNode: nodes.startNode,
      endNode: nodes.endNode,
      attachments: nodes.attachments,
      ...(nodes.linkedPipes.length > 0 ? { linkedPipes: nodes.linkedPipes } : {}),
      ...(doubleLine && Number.isFinite(flangeOuter) && flangeOuter > 0
        ? { flangeOuter } : {}),
      ...(doubleLine && Number.isFinite(flangeThickness) && flangeThickness > 0
        ? { flangeThickness } : {}),
      ...(outerDiameter !== undefined && Number.isFinite(outerDiameter) ? { outerDiameter } : {}),
    };
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.pipe');
    return null;
  }
}

export function decodePipe(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const pipe = parsePipe(record, reasons);
  return pipe ? buildPipe(pipe, reasons) : null;
}

export function buildPipe(pipe: PipeData, reasons?: Map<string, number>, context?: PipePlanContext): Primitive[] {
  const out: Primitive[] = [];
  const isVertical = pipeIsVertical(pipe);
  if (isVertical) {
    buildVerticalPlan(out, pipe, reasons, context);
  } else if (pipe.doubleLine) {
    buildDoubleLinePlan(out, pipe, reasons, context);
  } else {
    buildHorizontalPlan(out, pipe, reasons, context);
  }
  if (pipe.label && !isVertical) {
    const diameter = formatG(pipe.diameter);
    const value = `${pipe.labelPrefix}${diameter}${pipe.labelSuffix}`;
    if (value.length > 0) {
      let rotation = 0;
      rotation = Math.atan2(pipe.end.y - pipe.start.y, pipe.end.x - pipe.start.x);
      if (rotation > Math.PI / 2 + 1e-9) rotation -= Math.PI;
      else if (rotation <= -Math.PI / 2 + 1e-9) rotation += Math.PI;
      out.push(text(pipe.labelX, pipe.labelY, 0, pipe.labelHeight * pipe.scale, rotation, value, 5));
    }
  }
  return out;
}

function pipeIsVertical(pipe: PipeData): boolean {
  if (Math.abs(pipe.sweep) > 1e-9) return false;
  return Math.abs(pipe.end.x - pipe.start.x) < 0.1 &&
    Math.abs(pipe.end.y - pipe.start.y) < 0.1;
}

function buildVerticalPlan(
  out: Primitive[],
  pipe: PipeData,
  reasons?: Map<string, number>,
  context?: PipePlanContext,
): void {
  const scale = pipe.scale > 0 && Number.isFinite(pipe.scale) ? pipe.scale : 1;
  const radius2Field = Number.isFinite(pipe.riserRadius2) ? (pipe.riserRadius2 ?? 0) : 0;
  const radius1 = pipe.doubleLine ? pipe.width / 2 : pipe.riserRadius * scale;
  const radius2 = radius2Field * scale;
  const cx = pipe.start.x;
  const cy = pipe.end.y;
  if (Math.abs(radius2Field) <= 0.001) {
    const opened = openedRiserArc(pipe, radius1, context);
    if (opened) {
      out.push(opened);
      return;
    }
    if (reasons && !context?.fittings &&
        ((pipe.startNode ?? 0n) !== 0n || (pipe.endNode ?? 0n) !== 0n)) {
      bump(reasons, 'vendor.tch.pipe_vertical_opened_pending');
    }
    if (radius1 > 0 && Number.isFinite(radius1)) {
      out.push({ kind: 3, cx, cy, cz: 0, radius: radius1 });
    }
  } else if (radius2 > 0.001) {
    if (radius1 > 0 && Number.isFinite(radius1)) {
      out.push({ kind: 3, cx, cy, cz: 0, radius: radius1 });
    }
    if (radius2 > 0 && Number.isFinite(radius2)) {
      out.push({ kind: 3, cx, cy, cz: 0, radius: radius2 });
    }
  } else if (Math.abs(radius2Field + 1) <= 0.001 || Math.abs(radius2Field + 3) <= 0.001) {
    if (reasons) bump(reasons, 'vendor.tch.pipe_vertical_ring_pending');
    if (radius1 > 0 && Number.isFinite(radius1)) {
      out.push({ kind: 3, cx, cy, cz: 0, radius: radius1 });
    }
  } else if (radius1 > 0 && Number.isFinite(radius1)) {
    out.push({ kind: 3, cx, cy, cz: 0, radius: radius1 });
  }
}

function openedRiserArc(
  pipe: PipeData,
  radius: number,
  context?: PipePlanContext,
): Primitive | null {
  if (!(radius > 0) || !Number.isFinite(radius)) return null;
  const nodeHandle = pipe.end.z >= pipe.start.z ? pipe.endNode : pipe.startNode;
  if (nodeHandle === undefined || nodeHandle === 0n) return null;
  const fitting = context?.fittings?.get(nodeHandle);
  if (!fitting || fitting.interfaces.length !== 2) return null;
  const others = fitting.interfaces.filter(item =>
    item.handle !== context?.pipeHandle && Math.hypot(item.direction.x, item.direction.y) > 1e-9);
  const reference = others[0] ?? fitting.interfaces.find(item =>
    Math.hypot(item.direction.x, item.direction.y) > 1e-9);
  if (!reference) return null;
  const angle = Math.atan2(reference.direction.y, reference.direction.x);
  let startAngle = angle + Math.PI / 4;
  while (startAngle < 0) startAngle += Math.PI * 2;
  while (startAngle >= Math.PI * 2) startAngle -= Math.PI * 2;
  return {
    kind: 2,
    cx: pipe.start.x,
    cy: pipe.end.y,
    cz: 0,
    radius,
    startAngle,
    sweep: (Math.PI * 3) / 2,
  };
}

function buildHorizontalPlan(
  out: Primitive[],
  pipe: PipeData,
  reasons?: Map<string, number>,
  context?: PipePlanContext,
): void {
  if (reasons) {
    if ((pipe.attachments?.length ?? 0) > 0 && !context?.valves) {
      bump(reasons, 'vendor.tch.pipe_broken_curve_pending');
    }
    if ((pipe.startNode ?? 0n) !== 0n || (pipe.endNode ?? 0n) !== 0n) {
      bump(reasons, 'vendor.tch.pipe_psconfig_leader_pending');
    }
  }
  emitPlanCurvePieces(out, pipe, context, false, reasons);
}

function visibleCurveWindow(pipe: PipeData, totalLength: number): [number, number] | null {
  if (!(totalLength > 1e-9)) return null;
  const middle = pipe.visibleMiddle;
  const length = pipe.visibleLength;
  if (Number.isFinite(middle) && Number.isFinite(length) &&
      Math.abs(middle) > 0.001 && Math.abs(length) > 0.001) {
    const half = Math.abs(length) / 2;
    const t0 = Math.max(0, Math.min(totalLength, middle - half));
    const t1 = Math.max(0, Math.min(totalLength, middle + half));
    if (!(t1 - t0 > 1e-9)) return null;
    return [t0, t1];
  }
  return [0, totalLength];
}

interface PipeArcGeometry {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  sweep: number;
}

function pipeArcGeometry(start: Point3, end: Point3, sweep: number): PipeArcGeometry | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  const half = Math.abs(sweep) / 2;
  if (!(chord >= 1e-9) || !(half > 1e-9) || !Number.isFinite(sweep)) return null;
  const radius = chord / 2 / Math.sin(half);
  const toCentre = (chord / 2 / Math.tan(half)) * (sweep > 0 ? 1 : -1);
  const cx = (start.x + end.x) / 2 - (dy / chord) * toCentre;
  const cy = (start.y + end.y) / 2 + (dx / chord) * toCentre;
  const startAngle = Math.atan2(start.y - cy, start.x - cx);
  if (![cx, cy, radius, startAngle, sweep].every(Number.isFinite) || !(radius > 0)) return null;
  return { cx, cy, radius, startAngle, sweep };
}

interface PipeNodeReferences {
  startNode: bigint;
  endNode: bigint;
  attachments: bigint[];
  linkedPipes: bigint[];
}

function readPipeNodeReferences(
  record: VendorRecord,
  attachmentCount: number,
  extraCount: number,
): PipeNodeReferences {
  const handles: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8) {
      const before = stream.position;
      try {
        handles.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    return { startNode: 0n, endNode: 0n, attachments: [], linkedPipes: [] };
  }
  const needed = 4 + attachmentCount + extraCount;
  if (handles.length < needed) return { startNode: 0n, endNode: 0n, attachments: [], linkedPipes: [] };
  const offset = handles.length - needed;
  return {
    startNode: handles[offset],
    endNode: handles[offset + 1],
    attachments: handles.slice(offset + 2, offset + 2 + attachmentCount),
    linkedPipes: handles.slice(offset + 2 + attachmentCount, offset + 2 + attachmentCount + extraCount),
  };
}

function buildDoubleLinePlan(
  out: Primitive[],
  pipe: PipeData,
  reasons?: Map<string, number>,
  context?: PipePlanContext,
): void {
  if (reasons) {
    if ((pipe.attachments?.length ?? 0) > 0 && !context?.valves) {
      bump(reasons, 'vendor.tch.pipe_broken_curve_pending');
    }
    if ((pipe.startNode ?? 0n) !== 0n || (pipe.endNode ?? 0n) !== 0n) {
      bump(reasons, 'vendor.tch.pipe_psconfig_leader_pending');
    }
  }
  emitPlanCurvePieces(out, pipe, context, true, reasons);
}

interface PlanPieceProjection {
  totalLength: number;
  project: (point: Point3) => number;
}

function planAttachmentGaps(
  pipe: PipeData,
  context: PipePlanContext | undefined,
  projection: PlanPieceProjection,
): Array<[number, number]> {
  const gaps: Array<[number, number]> = [];
  const seen = new Set<bigint>();
  const handles = [pipe.startNode ?? 0n, pipe.endNode ?? 0n, ...(pipe.attachments ?? [])];
  for (const handle of handles) {
    if (handle === 0n || seen.has(handle)) continue;
    seen.add(handle);
    const valve = context?.valves?.get(handle);
    if (!valve || !(valve.hideHalfWidth > 1e-9) || !Number.isFinite(valve.hideHalfWidth)) continue;
    const position = projection.project(valve.point);
    if (!Number.isFinite(position)) continue;
    const clamped = Math.max(0, Math.min(projection.totalLength, position));
    const low = Math.max(0, clamped - valve.hideHalfWidth);
    const high = Math.min(projection.totalLength, clamped + valve.hideHalfWidth);
    if (high - low > 1e-9) gaps.push([low, high]);
  }
  return gaps;
}

function visiblePlanPieces(
  window: [number, number],
  gaps: ReadonlyArray<[number, number]>,
): Array<[number, number]> {
  const sorted = gaps
    .map(([low, high]): [number, number] => [
      Math.max(window[0], low),
      Math.min(window[1], high),
    ])
    .filter(([low, high]) => high - low > 1e-9)
    .sort((a, b) => a[0] - b[0]);
  let pieces: Array<[number, number]> = [[window[0], window[1]]];
  for (const [gapLow, gapHigh] of sorted) {
    const next: Array<[number, number]> = [];
    for (const [start, end] of pieces) {
      if (gapHigh <= start + 1e-9 || gapLow >= end - 1e-9) {
        next.push([start, end]);
        continue;
      }
      if (gapLow > start + 1e-9) next.push([start, gapLow]);
      if (gapHigh < end - 1e-9) next.push([gapHigh, end]);
    }
    pieces = next;
  }
  return pieces.filter(([start, end]) => end - start > 1e-9);
}

function planIntersectionGaps(
  pipe: PipeData,
  context: PipePlanContext | undefined,
  window: [number, number],
  projection: PlanPieceProjection,
  reasons?: Map<string, number>,
): Array<[number, number]> {
  const gaps: Array<[number, number]> = [];
  const linked = pipe.linkedPipes ?? [];
  if (linked.length === 0) return gaps;
  if (!context?.pipes) {
    if (reasons) bump(reasons, 'vendor.tch.pipe_intersection_break_pending');
    return gaps;
  }
  if (pipe.doubleLine && reasons) bump(reasons, 'vendor.tch.pipe_intersection_offset_pending');
  const curDir = pipeNormalize(pipeVector(pipe.start, pipe.end));
  const r = { x: pipe.end.x - pipe.start.x, y: pipe.end.y - pipe.start.y };
  for (const handle of linked) {
    if (handle === 0n || handle === context?.pipeHandle) continue;
    const other = context?.pipes?.get(handle);
    if (!other) {
      if (reasons) bump(reasons, 'vendor.tch.pipe_intersection_break_pending');
      continue;
    }
    if (Math.abs(other.sweep) > 1e-9) {
      if (reasons) bump(reasons, 'vendor.tch.pipe_intersection_break_pending');
      continue;
    }
    const s2 = { x: other.end.x - other.start.x, y: other.end.y - other.start.y };
    const denom = r.x * s2.y - r.y * s2.x;
    if (!(Math.abs(denom) > 1e-12)) continue;
    const qp = { x: other.start.x - pipe.start.x, y: other.start.y - pipe.start.y };
    const t = (qp.x * s2.y - qp.y * s2.x) / denom;
    const u = (qp.x * r.y - qp.y * r.x) / denom;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const point = {
      x: pipe.start.x + t * r.x,
      y: pipe.start.y + t * r.y,
      z: 0,
    };
    const position = projection.project(point);
    if (!(position >= window[0] - 1e-6 && position <= window[1] + 1e-6)) continue;
    let hide: number;
    if (other.doubleLine) {
      const otherDir = pipeNormalize(pipeVector(other.start, other.end));
      if (!otherDir || !curDir) continue;
      const dot = Math.max(-1, Math.min(1,
        curDir.x * otherDir.x + curDir.y * otherDir.y + curDir.z * otherDir.z));
      const sinA = Math.sqrt(Math.max(0, 1 - dot * dot));
      if (!(sinA > 1e-9)) continue;
      const diameter = Number.isFinite(other.diameter) ? other.diameter : 0;
      if (!(diameter > 0)) continue;
      hide = (diameter / sinA) * 0.5;
    } else {
      const wall = Number.isFinite(other.wallWidth) ? (other.wallWidth ?? 0) : 0;
      const scale = other.scale > 0 && Number.isFinite(other.scale) ? other.scale : 1;
      hide = scale * (2 + wall) * 0.5;
    }
    if (!(hide > 1e-9) || !Number.isFinite(hide)) continue;
    const low = Math.max(0, Math.min(projection.totalLength, position - hide));
    const high = Math.max(0, Math.min(projection.totalLength, position + hide));
    if (high - low > 1e-9) gaps.push([low, high]);
  }
  return gaps;
}

function emitPlanCurvePieces(
  out: Primitive[],
  pipe: PipeData,
  context: PipePlanContext | undefined,
  doubleLine: boolean,
  reasons?: Map<string, number>,
): void {
  if (Math.abs(pipe.sweep) > 1e-9) {
    if ((pipe.linkedPipes?.length ?? 0) > 0 && reasons) {
      bump(reasons, 'vendor.tch.pipe_intersection_break_pending');
    }
    const geometry = pipeArcGeometry(pipe.start, pipe.end, pipe.sweep);
    if (!geometry) return;
    const arcLength = geometry.radius * Math.abs(pipe.sweep);
    const window = visibleCurveWindow(pipe, arcLength);
    if (!window) return;
    const direction = geometry.sweep >= 0 ? 1 : -1;
    const projection: PlanPieceProjection = {
      totalLength: arcLength,
      project: (point) => {
        let delta = direction * (Math.atan2(point.y - geometry.cy, point.x - geometry.cx) - geometry.startAngle);
        const turn = Math.PI * 2;
        delta = ((delta % turn) + turn) % turn;
        const fraction = Math.min(1, delta / Math.abs(pipe.sweep));
        return fraction * arcLength;
      },
    };
    const pieces = visiblePlanPieces(window, planAttachmentGaps(pipe, context, projection));
    for (const [start, end] of pieces) {
      const startAngle = geometry.startAngle + geometry.sweep * (start / arcLength);
      const sweep = geometry.sweep * ((end - start) / arcLength);
      if (Math.abs(sweep) <= 1e-12) continue;
      const offsets = doubleLine ? [0, pipe.width / 2, -pipe.width / 2] : [0];
      for (const offset of offsets) {
        const radius = geometry.radius + offset;
        if (!(radius > 0) || ![geometry.cx, geometry.cy, radius, startAngle, sweep].every(finite)) continue;
        out.push({ kind: 2, cx: geometry.cx, cy: geometry.cy, cz: 0, radius, startAngle, sweep });
      }
    }
    return;
  }
  const dx = pipe.end.x - pipe.start.x;
  const dy = pipe.end.y - pipe.start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) return;
  const window = visibleCurveWindow(pipe, length);
  if (!window) return;
  const ux = dx / length;
  const uy = dy / length;
  const projection: PlanPieceProjection = {
    totalLength: length,
    project: (point) => (point.x - pipe.start.x) * ux + (point.y - pipe.start.y) * uy,
  };
  const gaps = planAttachmentGaps(pipe, context, projection)
    .concat(planIntersectionGaps(pipe, context, window, projection, reasons));
  const pieces = visiblePlanPieces(window, gaps);
  const half = pipe.width / 2;
  for (const [start, end] of pieces) {
    const offsets = doubleLine ? [0, half, -half] : [0];
    for (const offset of offsets) {
      out.push({
        kind: 0,
        points: [
          {
            x: pipe.start.x + ux * start - uy * offset,
            y: pipe.start.y + uy * start + ux * offset,
            z: 0,
          },
          {
            x: pipe.start.x + ux * end - uy * offset,
            y: pipe.start.y + uy * end + ux * offset,
            z: 0,
          },
        ],
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Pipe fittings (valid, no display)
// ---------------------------------------------------------------------------

export interface PipeFittingInterface {
  handle: bigint;
  point: Point3;
  /** Direction vector from the fitting point to the other endpoint of the adjacent pipe. */
  direction: Point3;
}

export interface PipeFittingData {
  point: Point3;
  version: number;
  scale: number;
  interfaces: PipeFittingInterface[];
}

/** Read the shared fitting-node interface list while keeping each node's two points. */
export function readPipeInterfaceNodes(streams: T20Streams): Array<{ point: Point3; direction: Point3 }> {
  const main = streams.main;
  if (main.readByte() >= 2) throw new T20LayoutError('vendor.tch.pipe_node_version');
  main.readByte();
  const count = main.readByte();
  const nodes: Array<{ point: Point3; direction: Point3 }> = [];
  for (let index = 0; index < count; index += 1) {
    const version = main.readByte();
    if (version > 2) throw new T20LayoutError('vendor.tch.pipe_node_version');
    for (let k = 0; k < 4; k += 1) main.readByte();
    streams.text.next();
    const point = main.read3BitDouble();
    const direction = main.read3BitDouble();
    if (version >= 2) streams.text.next();
    nodes.push({ point, direction });
  }
  streams.text.next();
  return nodes;
}

function pipeHandleReferences(record: VendorRecord, count: number): bigint[] {
  if (count <= 0) return [];
  const handles: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8) {
      const before = stream.position;
      try {
        handles.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    return new Array<bigint>(count).fill(0n);
  }
  const out = new Array<bigint>(count).fill(0n);
  const offset = Math.max(0, handles.length - count);
  for (let index = 0; index < Math.min(count, handles.length); index += 1) {
    out[index] = handles[offset + index];
  }
  return out;
}

export function parsePipeFitting(record: VendorRecord, reasons: Map<string, number>): PipeFittingData | null {
  try {
    const streams = openRecord(record);
    const base = readBase6(streams);
    const nodes = readPipeInterfaceNodes(streams);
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
    const handles = pipeHandleReferences(record, nodes.length);
    return {
      point,
      version: 1,
      scale: base.scale,
      interfaces: nodes.map((node, index) => ({
        handle: handles[index] ?? 0n,
        point: node.point,
        direction: node.direction,
      })),
    };
  } catch (error) {
    throwOrBump(error, reasons, 'vendor.tch.pipefitting');
    return null;
  }
}

export function parsePipeFittingPoint(record: VendorRecord, reasons: Map<string, number>): Point3 | null {
  return parsePipeFitting(record, reasons)?.point ?? null;
}

export function decodePipeFitting(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  // The native 2D drawing branch emits nothing for a pipe fitting; only the
  // 3D branch draws its tube, so plan keeps the record as valid no-display.
  const fitting = parsePipeFitting(record, reasons);
  return fitting ? [] : null;
}

export interface PipeFittingPipeInfo {
  start: Point3;
  end: Point3;
  /** Raw adjacent pipe diameter before the drawing meter-unit divisor. */
  diameter: number;
}

export interface PipeFittingContext {
  /** Adjacent pipe endpoints and raw diameters keyed by pipe handle. */
  pipes?: ReadonlyMap<bigint, PipeFittingPipeInfo>;
  /** Legacy/scaled-diameter-only context for synthetic callers. */
  diameters?: ReadonlyMap<bigint, number>;
  /** Document meter-unit drawing flag: diameters divide by 1000. */
  scaleMeter?: boolean;
  /** 3D tube sides (default 8). */
  showGrade?: number;
}

function fittingUnit(value: Point3): Point3 | null {
  const length = Math.hypot(value.x, value.y, value.z);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  return { x: value.x / length, y: value.y / length, z: value.z / length };
}

function octagonRing(center: Point3, side: Point3, top: Point3, radius: number): Point3[] {
  const ring: Point3[] = [];
  for (let index = 0; index < 8; index += 1) {
    const angle = index * (Math.PI / 4);
    const cosine = Math.cos(angle) * radius;
    const sine = Math.sin(angle) * radius;
    ring.push({
      x: center.x + side.x * cosine + top.x * sine,
      y: center.y + side.y * cosine + top.y * sine,
      z: center.z + side.z * cosine + top.z * sine,
    });
  }
  return ring;
}

function ringSegments(ring: Point3[], output: Array<[Point3, Point3]>): void {
  for (let index = 0; index < 8; index += 1) output.push([ring[index], ring[(index + 1) % 8]]);
}

function tubeBandSegments(ringA: Point3[], ringB: Point3[], output: Array<[Point3, Point3]>): void {
  ringSegments(ringA, output);
  ringSegments(ringB, output);
  for (let index = 0; index < 8; index += 1) output.push([ringA[index], ringB[index]]);
}

function fittingDot(a: Point3, b: Point3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function fittingSub(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function fittingAdd(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function fittingScale(a: Point3, factor: number): Point3 {
  return { x: a.x * factor, y: a.y * factor, z: a.z * factor };
}

function fittingDistance(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function rotateAround(value: Point3, angle: number, axis: Point3): Point3 {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const cross = pipeCross(axis, value);
  const dot = fittingDot(axis, value);
  return {
    x: value.x * cosine + cross.x * sine + axis.x * dot * (1 - cosine),
    y: value.y * cosine + cross.y * sine + axis.y * dot * (1 - cosine),
    z: value.z * cosine + cross.z * sine + axis.z * dot * (1 - cosine),
  };
}

function lineTubeBetween(
  start: Point3,
  end: Point3,
  radiusStart: number,
  radiusEnd: number,
  capStart: boolean,
  capEnd: boolean,
  sides: number,
): Array<[Point3, Point3]> {
  const delta = fittingSub(end, start);
  const direction = pipeNormalize(delta);
  if (!direction) return [];
  const basis = lineTubeRingBasis(direction);
  if (!basis) return [];
  const ringStart = octagonRing(start, basis.side, basis.top, radiusStart);
  const ringEnd = octagonRing(end, basis.side, basis.top, radiusEnd);
  const segments: Array<[Point3, Point3]> = [];
  tubeBandSegments(ringStart, ringEnd, segments);
  if (capStart) {
    for (let index = 0; index < sides; index += 1) segments.push([start, ringStart[index]]);
  }
  if (capEnd) {
    for (let index = 0; index < sides; index += 1) segments.push([end, ringEnd[index]]);
  }
  return segments;
}

/** Native curve point at distance `dist` from the fitting anchor along a straight pipe. */
function fittingFarPoint(anchor: Point3, pipe: PipeFittingPipeInfo, dist: number): Point3 | null {
  const delta = fittingSub(pipe.end, pipe.start);
  const length = Math.hypot(delta.x, delta.y, delta.z);
  if (!(length > 1e-9) || !Number.isFinite(length)) return null;
  const unit = fittingScale(delta, 1 / length);
  const offset = fittingSub(anchor, pipe.start);
  const t = fittingDot(offset, unit);
  const projection = fittingAdd(pipe.start, fittingScale(unit, t));
  const fromStart = fittingDistance(anchor, pipe.start) <= fittingDistance(anchor, pipe.end);
  return fittingAdd(projection, fittingScale(unit, fromStart ? dist : -dist));
}

interface ResolvedFittingPipe {
  start: Point3;
  end: Point3;
  /** Scaled diameter used for tube length, radius and cap geometry. */
  diameter: number;
  radius: number;
}

function resolveFittingPipe(
  anchor: Point3,
  handle: bigint,
  fallbackDirection: Point3,
  context: PipeFittingContext,
): ResolvedFittingPipe | null {
  const divisor = context.scaleMeter ? 1000 : 1;
  const info = handle !== 0n ? context.pipes?.get(handle) : undefined;
  if (info && Number.isFinite(info.diameter) && info.diameter > 0) {
    const diameter = info.diameter / divisor;
    if (!(diameter > 0) || !Number.isFinite(diameter)) return null;
    return { start: info.start, end: info.end, diameter, radius: diameter / 2 };
  }
  const legacy = handle !== 0n ? context.diameters?.get(handle) : undefined;
  if (legacy === undefined || !Number.isFinite(legacy) || !(legacy > 0)) return null;
  const unit = fittingUnit(fallbackDirection);
  if (!unit) return null;
  const diameter = legacy / divisor;
  if (!(diameter > 0) || !Number.isFinite(diameter)) return null;
  const end = fittingAdd(anchor, fittingScale(unit, diameter));
  return { start: anchor, end, diameter, radius: diameter / 2 };
}

interface CircleArc3 {
  center: Point3;
  radius: number;
  normal: Point3;
  start: Point3;
  mid: Point3;
  end: Point3;
}

function circleArcThrough(start: Point3, mid: Point3, end: Point3): CircleArc3 | null {
  const u = fittingSub(end, start);
  const v = fittingSub(mid, start);
  const crossUV = pipeCross(u, v);
  const normal = pipeNormalize(crossUV);
  if (!normal) return null;
  const uu = fittingDot(u, u);
  const vv = fittingDot(v, v);
  const uv = fittingDot(u, v);
  const det = 2 * (uu * vv - uv * uv);
  if (!(Math.abs(det) > 1e-18)) return null;
  const alpha = (vv * (uu - uv)) / det;
  const beta = (uu * (vv - uv)) / det;
  const center = fittingAdd(start, fittingAdd(fittingScale(u, alpha), fittingScale(v, beta)));
  const radius = fittingDistance(center, start);
  if (!(radius > 1e-9) || !Number.isFinite(radius)) return null;
  return { center, radius, normal, start, mid, end };
}

function elbowArcSegments(
  arc: CircleArc3,
  radius: number,
  sides: number,
): Array<[Point3, Point3]> {
  const { center, normal } = arc;
  const startRadial = pipeNormalize(fittingSub(arc.start, center));
  const midRadial = pipeNormalize(fittingSub(arc.mid, center));
  const endRadial = pipeNormalize(fittingSub(arc.end, center));
  if (!startRadial || !midRadial || !endRadial) return [];
  const sweepAxis = pipeCross(normal, startRadial);
  const endAngle = Math.atan2(fittingDot(endRadial, sweepAxis), fittingDot(endRadial, startRadial));
  const midAngle = Math.atan2(fittingDot(midRadial, sweepAxis), fittingDot(midRadial, startRadial));
  const between = (value: number, limit: number): boolean =>
    Math.sign(value) === Math.sign(limit) && Math.abs(value) <= Math.abs(limit) + 1e-9;
  let sweep = endAngle;
  if (!between(midAngle, sweep)) {
    sweep = endAngle > 0 ? endAngle - Math.PI * 2 : endAngle + Math.PI * 2;
  }
  const rings: Point3[][] = [];
  for (let station = 0; station < 4; station += 1) {
    const fraction = station / 3;
    const radial = pipeNormalize(rotateAround(startRadial, sweep * fraction, normal));
    if (!radial) return [];
    const ringCenter = fittingAdd(center, fittingScale(radial, arc.radius));
    rings.push(octagonRing(ringCenter, normal, radial, radius));
  }
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < rings.length; index += 1) {
    tubeBandSegments(rings[index], rings[index + 1], segments);
  }
  return segments;
}

/** Native T30 3D fitting tube: straight, 90-degree elbow or (pending) multi-branch. */
export function pipeFittingSpatialSegments(
  data: PipeFittingData,
  context: PipeFittingContext = {},
  reasons?: Map<string, number>,
): Array<[Point3, Point3]> {
  const interfaces = data.interfaces;
  if (interfaces.length === 0) return [];
  const anchor = data.point;
  const sides = pipeShowGrade(context.showGrade);
  const resolved = interfaces.map(item => resolveFittingPipe(anchor, item.handle, item.direction, context));
  if (resolved.some(item => item === null)) {
    if (reasons) bump(reasons, 'vendor.tch.pipefitting_context_unresolved');
    return [];
  }
  const pipes = resolved as ResolvedFittingPipe[];
  const farPoints = interfaces.map((item, index) => {
    const pipe = pipes[index];
    return fittingFarPoint(anchor, pipe, pipe.diameter);
  });
  if (farPoints.some(item => item === null)) {
    if (reasons) bump(reasons, 'vendor.tch.pipefitting_geometry_invalid');
    return [];
  }
  const fars = farPoints as Point3[];
  if (interfaces.length === 1) {
    const pipe = pipes[0];
    if (!(pipe.radius > 0)) {
      if (reasons) bump(reasons, 'vendor.tch.pipefitting_context_unresolved');
      return [];
    }
    return lineTubeBetween(anchor, fars[0], pipe.radius, pipe.radius, true, false, sides);
  }
  if (interfaces.length === 2) {
    const segments: Array<[Point3, Point3]> = [];
    const pipe0 = pipes[0];
    const pipe1 = pipes[1];
    let far0 = fars[0];
    let far1 = fars[1];
    const d0 = pipe0.diameter;
    const d1 = pipe1.diameter;
    const vec0 = fittingSub(far0, anchor);
    const vec1 = fittingSub(far1, anchor);
    const unit0 = pipeNormalize(vec0);
    const unit1 = pipeNormalize(vec1);
    if (!unit0 || !unit1) return [];
    const crossStart = pipeCross(unit0, unit1);
    const crossSize = Math.hypot(crossStart.x, crossStart.y, crossStart.z);
    if (crossSize <= 1e-3) {
      segments.push(...lineTubeBetween(far0, far1, pipe0.radius, pipe1.radius, false, false, sides));
      return segments;
    }
    if (d0 > d1 + 1e-3) {
      const narrowerFar = fittingFarPoint(anchor, pipe1, d0);
      if (narrowerFar) {
        segments.push(...lineTubeBetween(far1, narrowerFar, pipe1.radius, pipe1.radius, false, false, sides));
        far1 = narrowerFar;
      }
    } else if (d1 > d0 + 1e-3) {
      const narrowerFar = fittingFarPoint(anchor, pipe0, d1);
      if (narrowerFar) {
        segments.push(...lineTubeBetween(far0, narrowerFar, pipe0.radius, pipe0.radius, false, false, sides));
        far0 = narrowerFar;
      }
    }
    const out0 = fittingSub(far0, anchor);
    const out1 = fittingSub(far1, anchor);
    const outUnit0 = pipeNormalize(out0);
    const outUnit1 = pipeNormalize(out1);
    if (!outUnit0 || !outUnit1) return segments;
    const normal = pipeNormalize(pipeCross(outUnit0, outUnit1));
    if (!normal) return segments;
    const angle = Math.acos(Math.max(-1, Math.min(1, fittingDot(outUnit0, outUnit1))));
    if (!(angle > 1e-6) || Math.abs(angle - Math.PI) < 1e-6) {
      segments.push(...lineTubeBetween(far0, far1, pipe0.radius, pipe1.radius, false, false, sides));
      return segments;
    }
    const half = angle / 2;
    const distance = fittingDistance(far0, anchor);
    const cosine = Math.cos(half);
    const tangent = Math.tan(half);
    if (Math.abs(cosine) < 1e-9) return segments;
    const offset = distance / cosine - distance * tangent;
    const rotated = rotateAround(outUnit0, half, normal);
    const mid = fittingAdd(anchor, fittingScale(rotated, offset));
    const arc = circleArcThrough(far0, mid, far1);
    if (!arc) return segments;
    // The native elbow tube radius comes from the first interface diameter.
    segments.push(...elbowArcSegments(arc, pipe0.radius, sides));
    return segments;
  }
  // Three or more interfaces: one open-ended straight tube per interface.
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index < interfaces.length; index += 1) {
    const pipe = pipes[index];
    segments.push(...lineTubeBetween(anchor, fars[index], pipe.radius, pipe.radius, false, false, sides));
  }
  return segments;
}

// ---------------------------------------------------------------------------
// Shared 3D tube geometry (spatial and projected views)
// ---------------------------------------------------------------------------

/** Native 3D radius/diameter selection: entity outer diameter wins when valid. */
function effectivePipeDiameter(data: PipeData): number {
  const internal = Number.isFinite(data.diameter) ? data.diameter : 0;
  const outer = data.outerDiameter;
  if (outer !== undefined && Number.isFinite(outer) && outer >= 0.001 && outer + 0.001 >= internal) {
    return outer;
  }
  return internal;
}

function pipeShowGrade(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw) || raw < 3) return 8;
  return Math.floor(raw);
}

function pipeVector(from: Point3, to: Point3): Point3 {
  return { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
}

function pipeCross(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function pipeNormalize(value: Point3): Point3 | null {
  const magnitude = Math.hypot(value.x, value.y, value.z);
  if (!(magnitude > 1e-12) || !Number.isFinite(magnitude)) return null;
  return { x: value.x / magnitude, y: value.y / magnitude, z: value.z / magnitude };
}

function pipeAdd(a: Point3, b: Point3): Point3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function pipeSub(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function pipeScale(value: Point3, factor: number): Point3 {
  return { x: value.x * factor, y: value.y * factor, z: value.z * factor };
}

function pipePointClose(a: Point3, b: Point3): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= 1e-3;
}

function lineTubeRingBasis(direction: Point3): { side: Point3; top: Point3 } | null {
  const up = Math.abs(direction.z) < 0.9
    ? { x: 0, y: 0, z: 1 }
    : { x: 1, y: 0, z: 0 };
  const side = pipeNormalize(pipeCross(direction, up));
  if (!side) return null;
  const top = pipeNormalize(pipeCross(direction, side));
  if (!top) return null;
  return { side, top };
}

function lineTubeSegments(
  start: Point3,
  end: Point3,
  radius: number,
  sides: number,
): Array<[Point3, Point3]> {
  const delta = pipeVector(start, end);
  const direction = pipeNormalize(delta);
  if (!direction) return [];
  if (!(radius > 0) || !Number.isFinite(radius)) return [[{ ...start }, { ...end }]];
  const basis = lineTubeRingBasis(direction);
  if (!basis) return [[{ ...start }, { ...end }]];
  const offsets: Point3[] = [];
  for (let index = 0; index < sides; index += 1) {
    const angle = index * (Math.PI * 2 / sides);
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    offsets.push({
      x: basis.side.x * cosine + basis.top.x * sine,
      y: basis.side.y * cosine + basis.top.y * sine,
      z: basis.side.z * cosine + basis.top.z * sine,
    });
  }
  const startRing = offsets.map(offset => pipeAdd(start, pipeScale(offset, radius)));
  const endRing = offsets.map(offset => pipeAdd(end, pipeScale(offset, radius)));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    segments.push(
      [startRing[index], endRing[index]],
      [startRing[index], startRing[next]],
      [endRing[index], endRing[next]],
    );
  }
  return segments;
}

function arcTubeSegments(
  data: PipeData,
  diameter: number,
  sides: number,
): Array<[Point3, Point3]> {
  const geometry = pipeArcGeometry(data.start, data.end, data.sweep);
  if (!geometry) return [];
  const arcLength = geometry.radius * Math.abs(data.sweep);
  if (!(arcLength > 1e-9)) return [];
  const trimRequest = diameter > 0 && Number.isFinite(diameter) ? diameter : 0;
  const trim = Math.min(trimRequest, arcLength * 0.499999);
  const t0 = trim / arcLength;
  const t1 = 1 - t0;
  if (!(t1 - t0 > 1e-9)) return [];
  const startAngle = geometry.startAngle + geometry.sweep * t0;
  const sweep = geometry.sweep * (t1 - t0);
  const zStart = data.start.z + (data.end.z - data.start.z) * t0;
  const zEnd = data.start.z + (data.end.z - data.start.z) * t1;
  const radius = diameter > 0 && Number.isFinite(diameter) ? diameter * 0.5 : 0;
  if (!(radius > 0)) {
    const points: Point3[] = [];
    const samples = 90;
    for (let index = 0; index <= samples; index += 1) {
      const ratio = index / samples;
      const angle = startAngle + sweep * ratio;
      points.push({
        x: geometry.cx + Math.cos(angle) * geometry.radius,
        y: geometry.cy + Math.sin(angle) * geometry.radius,
        z: zStart + (zEnd - zStart) * ratio,
      });
    }
    const segments: Array<[Point3, Point3]> = [];
    for (let index = 0; index + 1 < points.length; index += 1) {
      segments.push([points[index], points[index + 1]]);
    }
    return segments;
  }
  const samples = 90;
  const rows: Point3[][] = [];
  for (let station = 0; station <= samples; station += 1) {
    const ratio = station / samples;
    const angle = startAngle + sweep * ratio;
    const radial = { x: Math.cos(angle), y: Math.sin(angle), z: 0 };
    const normal = { x: 0, y: 0, z: 1 };
    const center = {
      x: geometry.cx + radial.x * geometry.radius,
      y: geometry.cy + radial.y * geometry.radius,
      z: zStart + (zEnd - zStart) * ratio,
    };
    const ring: Point3[] = [];
    for (let side = 0; side < sides; side += 1) {
      const phi = side * (Math.PI * 2 / sides);
      const cosine = Math.cos(phi) * radius;
      const sine = Math.sin(phi) * radius;
      ring.push({
        x: center.x + radial.x * cosine + normal.x * sine,
        y: center.y + radial.y * cosine + normal.y * sine,
        z: center.z + radial.z * cosine + normal.z * sine,
      });
    }
    rows.push(ring);
  }
  const segments: Array<[Point3, Point3]> = [];
  for (const ring of rows) {
    for (let side = 0; side < sides; side += 1) {
      segments.push([ring[side], ring[(side + 1) % sides]]);
    }
  }
  for (let row = 0; row + 1 < rows.length; row += 1) {
    for (let side = 0; side < sides; side += 1) {
      segments.push([rows[row][side], rows[row + 1][side]]);
    }
  }
  return segments;
}

/** Build the native-faithful 3D tube wireframe for one pipe run. */
export function pipe3dSegments(data: PipeData, context: PipeViewContext = {}): PipeViewGeometry {
  const hasConfig = context.config !== undefined ||
    data.configScaleMeter !== undefined || data.showGrade !== undefined;
  const scaleMeter = context.config?.scaleMeter ?? data.configScaleMeter ?? false;
  const sides = pipeShowGrade(context.config?.showGrade ?? data.showGrade);
  let unresolvedFittings = 0;
  const fitHandle = (handle: bigint): Point3 | undefined => {
    if (handle === 0n) return undefined;
    const point = context.fittings?.get(handle);
    if (point) return point;
    if (!context.knownHandles?.has(handle)) unresolvedFittings += 1;
    return undefined;
  };
  const rawDiameter = effectivePipeDiameter(data);
  const diameter = scaleMeter ? rawDiameter / 1000 : rawDiameter;
  const isArc = Math.abs(data.sweep) > 1e-9;
  if (isArc) {
    const segments = arcTubeSegments(data, diameter, sides);
    return { segments, unresolvedFittings, configFallback: hasConfig ? 0 : 1 };
  }
  const originalStart = { ...data.start };
  const originalEnd = { ...data.end };
  let start = { ...data.start };
  let end = { ...data.end };
  const delta = pipeVector(start, end);
  const direction = pipeNormalize(delta);
  if (!direction) {
    return { segments: [], unresolvedFittings, configFallback: hasConfig ? 0 : 1 };
  }
  if (data.doubleLine) {
    const thickness = Number.isFinite(data.flangeThickness) ? (data.flangeThickness ?? 0) : 0;
    for (const handle of [data.startNode ?? 0n, data.endNode ?? 0n]) {
      if (handle === 0n) continue;
      const node = context.flangeNodes?.get(handle);
      if (!node) continue;
      const trim = node.armLength + 2 * thickness;
      if (!(trim > 0) || !Number.isFinite(trim)) continue;
      const offset = pipeScale(direction, trim);
      if (pipePointClose(node.anchor, originalStart)) start = pipeAdd(start, offset);
      else end = pipeSub(end, offset);
    }
  } else if (diameter > 0 && Number.isFinite(diameter)) {
    const offset = pipeScale(direction, diameter);
    for (const handle of [data.startNode ?? 0n, data.endNode ?? 0n]) {
      const fittingPoint = fitHandle(handle);
      if (!fittingPoint) continue;
      if (pipePointClose(fittingPoint, originalStart)) start = pipeAdd(start, offset);
      else end = pipeSub(end, offset);
    }
  } else {
    fitHandle(data.startNode ?? 0n);
    fitHandle(data.endNode ?? 0n);
  }
  let radius = diameter > 0 && Number.isFinite(diameter) ? diameter * 0.5 : 0;
  if (!(radius > 0) && data.doubleLine && data.width > 0 && Number.isFinite(data.width)) {
    radius = data.width * 0.5;
  }
  if (!(radius > 0) && data.riserRadius > 0 && Number.isFinite(data.riserRadius)) {
    const scale = data.scale > 0 && Number.isFinite(data.scale) ? data.scale : 1;
    radius = data.riserRadius * scale;
  }
  const segments = lineTubeSegments(start, end, radius, sides);
  return { segments, unresolvedFittings, configFallback: hasConfig ? 0 : 1 };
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
  /** Half-length along the pipe of the native plan break gap around a valve. */
  hideHalfWidth?: number;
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
    const widthFactor = main.readBitDouble();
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
    if (placement) {
      const hideHalfWidth = widthFactor * scale * 0.5;
      if (Number.isFinite(hideHalfWidth) && hideHalfWidth > 0) {
        placement.hideHalfWidth = hideHalfWidth;
      }
    }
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
