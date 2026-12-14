// Semantics frames (`YANE` / `YANS`): the DWG-version-independent `TCH_*`
// semantic model (ADR 0030 D7/D8, docs/abi-v1.md "Semantics frames").
//
// `extractSemantics` runs once at import and returns one row per record that
// carries **source parameters**, not display primitives. The host persists
// those rows in `tables/vendor.json`; on reopen it builds a `YANS` frame from
// the table and `decode` renders the existing `YANR` primitives from it.
//
// Two rules keep this honest:
// - only the P0 classes below are extracted; every other class is
//   `status: "unsupported"` with `vendor.tch.semantics_not_implemented`, never
//   a guessed parameter set;
// - cut wall polygons are never persisted. `renderSemantics` rebuilds the
//   wall/opening cuts from the opening rows so deleting an opening updates the
//   wall (docs/vendor-plugin.md §5.4).

import type { Point3 } from './bit-reader.ts';
import { parseBlockInsert } from './block-insert.ts';
import { buildCurveMesh, parseCurveMesh } from './curve-mesh.ts';
import type { CurveMeshData } from './curve-mesh.ts';
import { bump, formatCounts } from './diagnostics.ts';
import { buildHvacDimension, buildHvacDuct, buildHvacEquipment, buildHvacFitting, parseHvacDimension, parseHvacDuct, parseHvacEquipment, parseHvacFitting } from './hvac.ts';
import { buildPipe, parsePipe } from './pipe.ts';
import type { BlockPlacement, PipeData } from './pipe.ts';
import type { HvacDimension, HvacEquipment, HvacFitting, HvacFittingKind } from './hvac.ts';
import { parseEquipment, parsePipeValve } from './pipe.ts';
import { replaceRecordCache } from './properties.ts';
import { decodeOpening, openingPrimitives } from './opening.ts';
import type { OpeningCut, OpeningData, OpeningSegment } from './opening.ts';
import { parseText } from './text.ts';
import type { DecodedEntity, Primitive, VendorRecord } from './types.ts';
import { parseWall, wallPrimitives } from './wall.ts';
import type { WallData } from './wall.ts';

/** Plugin → host semantics frame magic (`"YANE"`), little-endian. */
export const SEMANTICS_MAGIC = 0x59414e45;
/** Host → plugin semantics frame magic (`"YANS"`), little-endian. */
export const SEMANTICS_REQUEST_MAGIC = 0x59414e53;
export const SEMANTICS_ABI = 1;
/** Highest row schema this plugin renders; a higher major is refused. */
export const SEMANTICS_SCHEMA_MAX = 1;
/** Provenance value written to `source.decoder`. */
export const SEMANTICS_DECODER = 1;

export const MAX_SEMANTICS_BYTES = 32 * 1024 * 1024;
export const MAX_SEMANTICS_ROWS = 200_000;
export const MAX_SEMANTICS_ROW_BYTES = 1024 * 1024;

/** Per-row overhead: `u64 key`, `u64 source_handle`, `u32 row_len`. */
const ROW_HEADER_BYTES = 20;
const FRAME_HEADER_BYTES = 28;
const UNSUPPORTED_CLASS_DIAGNOSTIC = 'vendor.tch.semantics_not_implemented';

export type SemanticsStatus = 'ok' | 'partial' | 'unsupported';

export interface SemanticsSource {
  /** Display handle of the record (uppercase hex). */
  handle: string;
  dwg_version: number;
  /** `TchBase` version when the class body verified it (always 6 today). */
  tch_base?: number;
  /** Class body version when the decoder exposes one. */
  class_version?: number;
  decoder: number;
}

export interface SemanticsUnits {
  /** Base-6 drawing scale, when the record carries one. */
  scale?: number;
  /** Measurement unit, only set when the decoder actually knows it. */
  unit?: string;
  note?: string;
}

export interface SemanticsAttribute {
  name: string;
  type: string;
  value: unknown;
}

export interface SemanticsRef {
  role: string;
  /** Source handle (uppercase hex); the host resolves it to a persistent id. */
  handle: string;
  kind: 'entity' | 'block';
}

/** One `tables/vendor.json` row: the object the host persists verbatim. */
export interface SemanticsRow {
  kind: 'tch';
  class: string;
  schema: number;
  status: SemanticsStatus;
  diagnostics: string[];
  source: SemanticsSource;
  units: SemanticsUnits;
  attributes: SemanticsAttribute[];
  params: Record<string, unknown>;
  refs: SemanticsRef[];
}

/** One frame row: the pass-local key plus the persisted JSON object. */
export interface SemanticsFrameRow {
  key: bigint;
  sourceHandle: bigint;
  row: SemanticsRow;
}

export interface DecodedSemanticsFrame {
  token: bigint;
  generation: bigint;
  rows: SemanticsFrameRow[];
}

export interface SemanticsExpectation {
  token?: bigint;
  generation?: bigint;
}

export interface RenderedSemantics {
  entities: DecodedEntity[];
  diagnostics: string[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

// ---------------------------------------------------------------------------
// Extraction: records → rows
// ---------------------------------------------------------------------------

/** One row per record, in record order. Unknown classes stay unsupported. */
export function extractSemanticsFromRecords(
  records: readonly VendorRecord[],
): SemanticsFrameRow[] {
  if (records.length > MAX_SEMANTICS_ROWS) {
    throw new Error('vendor.semantics.too_many_rows');
  }
  // Equipment decoding rejects a map slot that names another TCH entity; the
  // cache makes the same rule available to the import-time semantics pass.
  replaceRecordCache(records);
  return records.map(record => extractRecord(record));
}

function extractRecord(record: VendorRecord): SemanticsFrameRow {
  const reasons = new Map<string, number>();
  let parsed: ExtractedParams | null = null;
  try {
    parsed = extractParams(record, reasons);
  } catch (error) {
    // One malformed record must not abort the whole import pass.
    bump(
      reasons,
      error instanceof Error && error.message === 'vendor.truncated'
        ? 'vendor.tch.semantics_truncated'
        : 'vendor.tch.semantics_layout',
    );
  }
  let diagnostics = [...reasons.keys()].sort();
  const source: SemanticsSource = {
    handle: handleHex(record.handle),
    dwg_version: record.dwgVersion,
    decoder: SEMANTICS_DECODER,
  };
  if (parsed?.base !== undefined) source.tch_base = parsed.base;
  if (parsed?.classVersion !== undefined) source.class_version = parsed.classVersion;

  let status: SemanticsStatus = parsed?.status ?? 'unsupported';
  let params: Record<string, unknown> = parsed?.params ?? {};
  let refs: SemanticsRef[] = parsed?.refs ?? [];
  let units: SemanticsUnits = parsed?.units ?? {};
  if (parsed === null && diagnostics.length === 0) {
    // No decoder ran: this class is simply outside the P0 set.
    diagnostics = [UNSUPPORTED_CLASS_DIAGNOSTIC];
  }
  if (parsed !== null && hasNonFinite(params)) {
    // Non-finite values are refused, never repaired into `null` on the wire.
    status = 'unsupported';
    diagnostics = ['vendor.semantics.non_finite'];
    params = {};
    refs = [];
    units = {};
  }

  let row: SemanticsRow = {
    kind: 'tch',
    class: record.className,
    schema: SEMANTICS_SCHEMA_MAX,
    status,
    diagnostics,
    source,
    units,
    attributes: [],
    params,
    refs,
  };
  if (encoder.encode(JSON.stringify(row)).byteLength > MAX_SEMANTICS_ROW_BYTES) {
    row = {
      kind: 'tch',
      class: record.className,
      schema: SEMANTICS_SCHEMA_MAX,
      status: 'unsupported',
      diagnostics: ['vendor.semantics.row_too_large'],
      source,
      units: {},
      attributes: [],
      params: {},
      refs: [],
    };
  }
  return { key: record.handle, sourceHandle: record.handle, row };
}

interface ExtractedParams {
  status: SemanticsStatus;
  params: Record<string, unknown>;
  refs: SemanticsRef[];
  units: SemanticsUnits;
  base?: number;
  classVersion?: number;
}

/** P0 coverage. Everything else returns `null` without touching `reasons`. */
function extractParams(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  switch (record.className) {
    case 'TCH_WALL':
      return wallSemantics(record, reasons);
    case 'TCH_OPENING':
      return openingSemantics(record, reasons);
    case 'TCH_TEXT':
    case 'TCH_MTEXT':
      return textSemantics(record, reasons);
    case 'TCH_BLOCK_INSERT':
      return blockInsertSemantics(record, reasons);
    case 'TCH_DBHVACDUCT':
      return hvacDuctSemantics(record, reasons);
    case 'TCH_DBHFITTING':
      return hvacFittingSemantics(record, reasons);
    case 'TCH_HVACDIMENSION':
      return hvacDimensionSemantics(record, reasons);
    case 'TCH_CURVEMESH2':
      return curveMeshSemantics(record, reasons);
    case 'TCH_PIPE':
    case 'TCH_DOUBLELINEPIPE':
      return pipeSemantics(record, reasons);
    case 'TCH_EQUIPMENT':
      return blockPlacementSemantics(record, reasons, parseEquipment);
    case 'TCH_PIPEVALVE':
      return blockPlacementSemantics(record, reasons, parsePipeValve);
    case 'TCH_DBHEQUIPMENT':
      return hvacEquipmentSemantics(record, reasons);
    default:
      return null;
  }
}

function wallSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWall(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      angle: data.angle,
      left: data.left,
      right: data.right,
      height: data.height,
      joins: data.joins.slice(),
      material: data.material,
      insulation: data.insulation,
      openings: data.openings,
    },
    refs: [],
    base: 6,
  };
}

function openingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = decodeOpening(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: openingParams(data),
    refs: openingRefs(data),
    base: 6,
    classVersion: data.version,
  };
}

function openingParams(data: OpeningData): Record<string, unknown> {
  const params: Record<string, unknown> = {
    position: pointJson(data.position),
    width: data.width,
    thickness: data.thickness,
    height: data.height,
    angle: data.angle,
    mirror: data.mirror,
    kind: data.kind,
    flags: data.flags,
    segments: data.segments.map(segmentJson),
    label: data.label,
    labelHeight: data.labelHeight,
  };
  if (data.parts.length > 0) {
    params.parts = data.parts.map(part => ({
      params: openingParams(part),
      refs: openingRefs(part),
    }));
  }
  return params;
}

function openingRefs(data: OpeningData): SemanticsRef[] {
  const refs: SemanticsRef[] = [];
  if (data.wall !== 0n) refs.push({ role: 'wall', handle: handleHex(data.wall), kind: 'entity' });
  if (data.block2d !== 0n) refs.push({ role: 'block2d', handle: handleHex(data.block2d), kind: 'block' });
  if (data.block3d !== 0n) refs.push({ role: 'block3d', handle: handleHex(data.block3d), kind: 'block' });
  if (data.style !== 0n) refs.push({ role: 'style', handle: handleHex(data.style), kind: 'entity' });
  return refs;
}

function textSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseText(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      text: data.text,
      origin: pointJson(data.origin),
      height: data.height,
      rotation: data.rotation,
      attachment: data.attachment,
      wrapWidth: data.wrapWidth,
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}

function blockInsertSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseBlockInsert(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.baseScale),
    params: {
      origin: pointJson(data.origin),
      scale: pointJson(data.scale),
      rotation: data.rotation,
      normal: pointJson(data.normal),
    },
    refs: [{ role: 'block', handle: handleHex(data.block), kind: 'block' }],
    base: data.baseScale === undefined ? undefined : 6,
    classVersion: data.version,
  };
}

// ---------------------------------------------------------------------------
// HVAC rows
// ---------------------------------------------------------------------------

function hvacDuctSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacDuct(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      width: data.width,
    },
    refs: [],
  };
}

function hvacFittingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacFitting(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      kind: data.type,
      pt0: pointJson(data.pt0),
      pt1: pointJson(data.pt1),
      pt2: pointJson(data.pt2),
      pt3: pointJson(data.pt3),
      pt5: pointJson(data.pt5),
      width0: data.width0,
      width2: data.width2,
      width3: data.width3,
      width5: data.width5,
      teeStyle: data.teeStyle,
      straight: data.straight,
      bend: data.bend,
      rise: data.rise,
      extra: data.extra,
      ratio: data.ratio,
      pieces: data.pieces,
      roundStart: data.roundStart,
      roundEnd: data.roundEnd,
      axis: pointJson(data.axis),
      planar: data.planar,
    },
    refs: [],
  };
}

function hvacDimensionSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacDimension(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      anchor: pointJson(data.anchor),
      corner: pointJson(data.corner),
      angle: data.angle,
      height: data.height,
      scale: data.scale,
      style: data.style,
      values: data.values.slice(),
    },
    refs: [],
  };
}

function hvacEquipmentSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHvacEquipment(record, reasons);
  if (!data || data.blocks.length === 0) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      origin: pointJson(data.origin),
      rotation: data.rotation,
      scale: data.scale,
      blocks: data.blocks.map(handleHex),
    },
    refs: data.blocks.map(handle => ({ role: 'block', handle: handleHex(handle), kind: 'block' })),
  };
}

function blockPlacementSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
  parse: (record: VendorRecord, reasons: Map<string, number>) => BlockPlacement | null,
): ExtractedParams | null {
  const data = parse(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      origin: pointJson(data.origin),
      scale: [data.scaleX, data.scaleY, 1],
      rotation: data.rotation,
    },
    refs: [{ role: 'block', handle: handleHex(data.block), kind: 'block' }],
  };
}

function pipeSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parsePipe(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      sweep: data.sweep,
      riserRadius: data.riserRadius,
      diameter: data.diameter,
      label: data.label,
      labelX: data.labelX,
      labelY: data.labelY,
      labelHeight: data.labelHeight,
      labelPrefix: data.labelPrefix,
      labelSuffix: data.labelSuffix,
      visibleMiddle: data.visibleMiddle,
      visibleLength: data.visibleLength,
      width: data.width,
      bendRatio: data.bendRatio,
      doubleLine: data.doubleLine,
    },
    refs: [],
  };
}

// ---------------------------------------------------------------------------
// Curve mesh rows
// ---------------------------------------------------------------------------

function curveMeshSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCurveMesh(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      points: data.points.map(pointJson),
      bulges: data.bulges.slice(),
      closed: data.closed,
    },
    refs: [],
    classVersion: data.version,
  };
}

// ---------------------------------------------------------------------------
// Frame encode / decode
// ---------------------------------------------------------------------------
/** Encode a `YANE` frame (plugin → host). */
export function encodeSemanticsFrame(
  token: bigint,
  generation: bigint,
  rows: readonly SemanticsFrameRow[],
): ArrayBuffer {
  if (rows.length > MAX_SEMANTICS_ROWS) {
    throw new Error('vendor.semantics.too_many_rows');
  }
  const encoded = rows.map(entry => {
    const json = encoder.encode(JSON.stringify(entry.row));
    if (json.byteLength > MAX_SEMANTICS_ROW_BYTES) {
      throw new Error('vendor.semantics.row_too_large');
    }
    return { key: entry.key, sourceHandle: entry.sourceHandle, json };
  });
  let length = FRAME_HEADER_BYTES;
  for (const entry of encoded) length += ROW_HEADER_BYTES + entry.json.byteLength;
  if (length > MAX_SEMANTICS_BYTES) {
    throw new Error('vendor.semantics.frame_too_large');
  }

  const buffer = new ArrayBuffer(length);
  const view = new DataView(buffer);
  view.setUint32(0, SEMANTICS_MAGIC, true);
  view.setUint32(4, SEMANTICS_ABI, true);
  view.setBigUint64(8, token, true);
  view.setBigUint64(16, generation, true);
  view.setUint32(24, encoded.length, true);
  let offset = FRAME_HEADER_BYTES;
  for (const entry of encoded) {
    view.setBigUint64(offset, entry.key, true);
    offset += 8;
    view.setBigUint64(offset, entry.sourceHandle, true);
    offset += 8;
    view.setUint32(offset, entry.json.byteLength, true);
    offset += 4;
    new Uint8Array(buffer, offset, entry.json.byteLength).set(entry.json);
    offset += entry.json.byteLength;
  }
  return buffer;
}

/**
 * Decode a `YANS` frame (host → plugin). Every length, magic and row is
 * validated; `expected` rejects a token/generation mismatch explicitly.
 */
export function decodeSemanticsFrame(
  frame: ArrayBuffer,
  expected?: SemanticsExpectation,
): DecodedSemanticsFrame {
  if (frame.byteLength > MAX_SEMANTICS_BYTES) {
    throw new Error('vendor.semantics.frame_too_large');
  }
  if (frame.byteLength < FRAME_HEADER_BYTES) {
    throw new Error('vendor.semantics.truncated');
  }
  const view = new DataView(frame);
  if (view.getUint32(0, true) !== SEMANTICS_REQUEST_MAGIC) {
    throw new Error('vendor.semantics.bad_magic');
  }
  const abi = view.getUint32(4, true);
  if (abi !== SEMANTICS_ABI) {
    throw new Error(`vendor.semantics.unsupported_abi: ${abi}`);
  }
  const token = view.getBigUint64(8, true);
  const generation = view.getBigUint64(16, true);
  if (expected?.token !== undefined && expected.token !== token) {
    throw new Error('vendor.semantics.token_mismatch');
  }
  if (expected?.generation !== undefined && expected.generation !== generation) {
    throw new Error('vendor.semantics.generation_mismatch');
  }
  const rowCount = view.getUint32(24, true);
  if (rowCount > MAX_SEMANTICS_ROWS) {
    throw new Error('vendor.semantics.too_many_rows');
  }

  const rows: SemanticsFrameRow[] = [];
  let offset = FRAME_HEADER_BYTES;
  for (let index = 0; index < rowCount; index += 1) {
    if (offset + ROW_HEADER_BYTES > frame.byteLength) {
      throw new Error('vendor.semantics.truncated');
    }
    const key = view.getBigUint64(offset, true);
    const sourceHandle = view.getBigUint64(offset + 8, true);
    const rowLength = view.getUint32(offset + 16, true);
    offset += ROW_HEADER_BYTES;
    if (rowLength > MAX_SEMANTICS_ROW_BYTES) {
      throw new Error('vendor.semantics.row_too_large');
    }
    if (offset + rowLength > frame.byteLength) {
      throw new Error('vendor.semantics.truncated');
    }
    const row = parseRow(new Uint8Array(frame, offset, rowLength));
    offset += rowLength;
    rows.push({ key, sourceHandle, row });
  }
  if (offset !== frame.byteLength) {
    throw new Error('vendor.semantics.trailing_bytes');
  }
  return { token, generation, rows };
}

function parseRow(bytes: Uint8Array): SemanticsRow {
  let text: string;
  try {
    text = decoder.decode(bytes);
  } catch {
    throw new Error('vendor.semantics.invalid_utf8');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('vendor.semantics.invalid_row');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('vendor.semantics.invalid_row');
  }
  const row = parsed as Record<string, unknown>;
  if (row.kind !== 'tch' || typeof row.class !== 'string') {
    throw new Error('vendor.semantics.invalid_row');
  }
  const schema = row.schema;
  if (typeof schema !== 'number' || !Number.isInteger(schema) || schema < 1) {
    throw new Error('vendor.semantics.invalid_row');
  }
  if (schema > SEMANTICS_SCHEMA_MAX) {
    throw new Error('vendor.semantics.unsupported_schema');
  }
  return parsed as SemanticsRow;
}

// ---------------------------------------------------------------------------
// Rendering: rows → primitives
// ---------------------------------------------------------------------------

/**
 * Rebuild the primitives for the rows whose `status` is `ok`, in row order.
 * Unsupported rows add their import-time diagnostics and contribute nothing;
 * wall cuts come from the opening rows, not from persisted polygons.
 */
export function renderSemantics(frame: DecodedSemanticsFrame): RenderedSemantics {
  const decoded = new Map<string, number>();
  const unsupported = new Map<string, number>();
  const noDisplay = new Map<string, number>();
  const reasons = new Map<string, number>();
  const declaredWalls = new Set<bigint>();
  const walls = new Map<bigint, WallData>();
  const wallByIndex = new Map<number, WallData>();
  const openingByIndex = new Map<number, OpeningData>();
  const primitivesByIndex = new Map<number, Primitive[]>();

  // Diagnostics from unsupported/partial rows are preserved verbatim (counted,
  // so 200k identical codes still produce one bounded line).
  for (const entry of frame.rows) {
    for (const code of entry.row.diagnostics ?? []) bump(reasons, code);
    if (entry.row.class === 'TCH_WALL') declaredWalls.add(entry.sourceHandle);
  }

  frame.rows.forEach((entry, index) => {
    const row = entry.row;
    if (row.status !== 'ok') {
      bump(unsupported, row.class);
      return;
    }
    switch (row.class) {
      case 'TCH_WALL': {
        const wall = wallFromRow(row);
        if (!wall) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        wallByIndex.set(index, wall);
        walls.set(entry.sourceHandle, wall);
        return;
      }
      case 'TCH_OPENING': {
        const opening = openingFromRow(row);
        if (!opening) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        openingByIndex.set(index, opening);
        return;
      }
      case 'TCH_TEXT':
      case 'TCH_MTEXT': {
        const primitives = textPrimitives(row);
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_BLOCK_INSERT': {
        const primitives = blockPrimitives(row);
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_DBHVACDUCT': {
        const duct = hvacDuctFromRow(row);
        const primitives = duct ? buildHvacDuct(duct) : null;
        if (primitives === null) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_DBHFITTING': {
        const fitting = hvacFittingFromRow(row);
        if (!fitting) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildHvacFitting(fitting));
        return;
      }
      case 'TCH_HVACDIMENSION': {
        const dimension = hvacDimensionFromRow(row);
        if (!dimension) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildHvacDimension(dimension));
        return;
      }
      case 'TCH_PIPE':
      case 'TCH_DOUBLELINEPIPE': {
        const pipe = pipeFromRow(row);
        const primitives = pipe ? buildPipe(pipe) : null;
        if (primitives === null) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_EQUIPMENT':
      case 'TCH_PIPEVALVE': {
        const primitives = blockPrimitives(row);
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_DBHEQUIPMENT': {
        const equipment = hvacEquipmentFromRow(row);
        if (!equipment) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildHvacEquipment(equipment));
        return;
      }
      case 'TCH_CURVEMESH2': {
        const mesh = curveMeshFromRow(row);
        const primitives = mesh ? buildCurveMesh(mesh) : null;
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      default:
        bump(reasons, 'vendor.semantics.unsupported_class');
        bump(unsupported, row.class);
    }
  });

  // Wall/opening relationship is recomputed here (never persisted).
  const cuts = new Map<bigint, OpeningCut[]>();
  for (const opening of openingByIndex.values()) {
    if (!declaredWalls.has(opening.wall)) {
      bump(reasons, 'vendor.tch.opening_wall_missing');
      continue;
    }
    if (!walls.has(opening.wall)) {
      bump(reasons, 'vendor.tch.opening_wall_undecoded');
      continue;
    }
    const list = cuts.get(opening.wall);
    if (list) list.push(opening.cut);
    else cuts.set(opening.wall, [opening.cut]);
  }

  const entities: DecodedEntity[] = [];
  frame.rows.forEach((entry, index) => {
    const row = entry.row;
    if (row.status !== 'ok') return;
    let primitives: Primitive[] | null = null;
    const wall = wallByIndex.get(index);
    const opening = openingByIndex.get(index);
    if (wall) {
      primitives = wallPrimitives(wall, cuts.get(entry.sourceHandle) ?? [], reasons);
    } else if (opening) {
      primitives = openingPrimitives(opening, walls, reasons);
    } else {
      primitives = primitivesByIndex.get(index) ?? null;
    }
    if (primitives === null) return; // rejected above; already accounted for
    if (primitives.length === 0) {
      bump(noDisplay, row.class);
      return;
    }
    entities.push({ handle: entry.key, primitives });
    bump(decoded, row.class);
  });

  const messages: string[] = [];
  if (entities.length === 0) messages.push('vendor.decoder_no_supported_entities');
  if (decoded.size > 0) messages.push(`vendor.tch.decoded: ${formatCounts(decoded)}`);
  if (unsupported.size > 0) messages.push(`vendor.tch.unsupported: ${formatCounts(unsupported)}`);
  if (noDisplay.size > 0) messages.push(`vendor.tch.no_display: ${formatCounts(noDisplay)}`);
  const accounted = sumCounts(decoded) + sumCounts(unsupported) + sumCounts(noDisplay);
  if (accounted !== frame.rows.length) {
    messages.push(`vendor.tch.unaccounted: ${frame.rows.length - accounted}`);
  }
  for (const reason of [...reasons.keys()].sort()) {
    messages.push(`${reason}: ${reasons.get(reason) ?? 0}`);
  }
  return { entities, diagnostics: messages };
}

function sumCounts(counts: Map<string, number>): number {
  let total = 0;
  for (const value of counts.values()) total += value;
  return total;
}

// ---------------------------------------------------------------------------
// Row params → decoder value types
// ---------------------------------------------------------------------------

function wallFromRow(row: SemanticsRow): WallData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const left = numberFrom(params.left);
  const right = numberFrom(params.right);
  const height = numberFrom(params.height);
  const joins = numbersFrom(params.joins, 4);
  if (!start || !end || left === null || right === null || height === null || !joins) {
    return null;
  }
  if (left < 0 || right < 0 || height <= 0) return null;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length >= 1e-6)) return null;
  return {
    start,
    end,
    left,
    right,
    height,
    joins,
    length,
    angle: numberFrom(params.angle) ?? 0,
    material: numberFrom(params.material) ?? 0,
    insulation: numberFrom(params.insulation) ?? 0,
    openings: integerFrom(params.openings) ?? 0,
    scale: unitScale(row.units),
  };
}

function openingFromRow(row: SemanticsRow): OpeningData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const width = numberFrom(params.width);
  if (!position || width === null || width <= 0) return null;
  const segments = segmentsFrom(params.segments);
  if (segments === null) return null;
  const parts = openingPartsFromRow(row, params);
  if (parts === null) return null;
  const source = row.source as SemanticsSource | undefined;
  return {
    wall: refHandle(row.refs, 'wall'),
    cut: { x: position.x, y: position.y, width },
    block2d: refHandle(row.refs, 'block2d'),
    block3d: refHandle(row.refs, 'block3d'),
    style: refHandle(row.refs, 'style'),
    kind: integerFrom(params.kind) ?? 0,
    mirror: integerFrom(params.mirror) ?? 0,
    angle: numberFrom(params.angle) ?? 0,
    width,
    thickness: numberFrom(params.thickness) ?? 0,
    height: numberFrom(params.height) ?? 0,
    position,
    version: typeof source?.class_version === 'number' ? source.class_version : 0,
    label: typeof params.label === 'string' ? params.label : '',
    labelHeight: numberFrom(params.labelHeight) ?? 0,
    labelX: 0,
    labelY: 0,
    flags: integerFrom(params.flags) ?? 0,
    segments,
    parts,
    scale: unitScale(row.units),
  };
}

/** Composite (`parts`) children reuse the same param/ref shape one level down. */
function openingPartsFromRow(
  row: SemanticsRow,
  params: Record<string, unknown>,
): OpeningData[] | null {
  if (params.parts === undefined) return [];
  if (!Array.isArray(params.parts)) return null;
  const parts: OpeningData[] = [];
  for (const raw of params.parts) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const part = raw as { params?: unknown; refs?: unknown };
    const partRow: SemanticsRow = {
      ...row,
      params: asParams(part.params),
      refs: asRefs(part.refs),
    };
    const opening = openingFromRow(partRow);
    if (!opening) return null;
    parts.push(opening);
  }
  return parts;
}

function textPrimitives(row: SemanticsRow): Primitive[] | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const height = numberFrom(params.height);
  const rotation = numberFrom(params.rotation);
  const attachment = integerFrom(params.attachment);
  const text = params.text;
  if (!origin || height === null || !(height > 0) || rotation === null) return null;
  if (attachment === null || attachment < 1 || attachment > 9) return null;
  if (typeof text !== 'string' || text.length === 0) return null;
  return [{
    kind: 4,
    origin,
    height,
    rotation,
    wrapWidth: numberFrom(params.wrapWidth) ?? 0,
    attachment,
    text,
  }];
}

function blockPrimitives(row: SemanticsRow): Primitive[] | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const scale = pointFrom(params.scale);
  const block = refHandle(row.refs, 'block');
  if (!origin || !scale || block === 0n) return null;
  if (scale.x === 0 || scale.y === 0 || scale.z === 0) return null;
  return [{
    kind: 5,
    block,
    origin,
    scale,
    rotation: numberFrom(params.rotation) ?? 0,
  }];
}

// ---------------------------------------------------------------------------
// HVAC rows → builder value types
// ---------------------------------------------------------------------------

const HVAC_KINDS: readonly HvacFittingKind[] = ['flange', 'reducer', 'elbow', 'tee', 'cross', 'offset'];

function hvacEquipmentFromRow(row: SemanticsRow): HvacEquipment | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const rotation = numberFrom(params.rotation);
  const scale = numberFrom(params.scale) ?? 1;
  const blocks = refHandles(row.refs, 'block');
  if (!origin || rotation === null || blocks.length === 0 || !(scale > 0)) return null;
  return { origin, rotation, scale, blocks };
}

function hvacDuctFromRow(row: SemanticsRow): { start: Point3; end: Point3; width: number } | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const width = numberFrom(params.width);
  if (!start || !end || width === null || !(width > 0)) return null;
  return { start, end, width };
}

function hvacFittingFromRow(row: SemanticsRow): HvacFitting | null {
  const params = asParams(row.params);
  const kind = params.kind;
  if (typeof kind !== 'string' || !HVAC_KINDS.includes(kind as HvacFittingKind)) return null;
  const pt0 = pointFrom(params.pt0);
  const pt1 = pointFrom(params.pt1);
  const pt2 = pointFrom(params.pt2);
  const pt3 = pointFrom(params.pt3);
  const pt5 = pointFrom(params.pt5);
  const axis = pointFrom(params.axis);
  if (!pt0 || !pt1 || !pt2 || !pt3 || !pt5 || !axis) return null;
  return {
    type: kind as HvacFittingKind,
    pt0,
    pt1,
    pt2,
    pt3,
    pt5,
    width0: numberFrom(params.width0) ?? 0,
    width2: numberFrom(params.width2) ?? 0,
    width3: numberFrom(params.width3) ?? 0,
    width5: numberFrom(params.width5) ?? 0,
    teeStyle: integerFrom(params.teeStyle) ?? 1,
    straight: numberFrom(params.straight) ?? 50,
    bend: numberFrom(params.bend) ?? 0,
    rise: numberFrom(params.rise) ?? 0,
    extra: numberFrom(params.extra) ?? 0,
    ratio: numberFrom(params.ratio) ?? 0,
    pieces: integerFrom(params.pieces) ?? 0,
    roundStart: params.roundStart === true,
    roundEnd: params.roundEnd === true,
    axis,
    planar: params.planar !== false,
  };
}

function pipeFromRow(row: SemanticsRow): PipeData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const scale = numberFrom(params.scale) ?? unitScale(row.units);
  const sweep = numberFrom(params.sweep) ?? 0;
  if (!start || !end || !(scale > 0)) return null;
  return {
    start,
    end,
    sweep,
    riserRadius: numberFrom(params.riserRadius) ?? 0,
    diameter: numberFrom(params.diameter) ?? 0,
    scale,
    label: params.label === true,
    labelX: numberFrom(params.labelX) ?? 0,
    labelY: numberFrom(params.labelY) ?? 0,
    labelHeight: numberFrom(params.labelHeight) ?? 3,
    labelPrefix: typeof params.labelPrefix === 'string' ? params.labelPrefix : '',
    labelSuffix: typeof params.labelSuffix === 'string' ? params.labelSuffix : '',
    visibleMiddle: numberFrom(params.visibleMiddle) ?? 0,
    visibleLength: numberFrom(params.visibleLength) ?? 0,
    width: numberFrom(params.width) ?? 0,
    bendRatio: numberFrom(params.bendRatio) ?? 1,
    doubleLine: params.doubleLine === true,
  };
}

function curveMeshFromRow(row: SemanticsRow): CurveMeshData | null {
  const params = asParams(row.params);
  const rawPoints = params.points;
  const rawBulges = params.bulges;
  if (!Array.isArray(rawPoints) || !Array.isArray(rawBulges)) return null;
  if (rawPoints.length !== rawBulges.length || rawPoints.length < 3) return null;
  const points: Point3[] = [];
  const bulges: number[] = [];
  for (const raw of rawPoints) {
    const point = pointFrom(raw);
    if (!point) return null;
    points.push(point);
  }
  for (const raw of rawBulges) {
    const bulge = numberFrom(raw);
    if (bulge === null) return null;
    bulges.push(bulge);
  }
  const source = row.source as SemanticsSource | undefined;
  return {
    points,
    bulges,
    closed: params.closed === true,
    version: typeof source?.class_version === 'number' ? source.class_version : 0,
  };
}

function hvacDimensionFromRow(row: SemanticsRow): HvacDimension | null {
  const params = asParams(row.params);
  const anchor = pointFrom(params.anchor);
  const corner = pointFrom(params.corner);
  const height = numberFrom(params.height);
  const scale = numberFrom(params.scale);
  const style = integerFrom(params.style);
  if (!anchor || !corner || height === null || !(height > 0) || scale === null || !(scale > 0)) return null;
  if (style !== 0 && style !== 1 && style !== 4) return null;
  const rawValues = params.values;
  if (!Array.isArray(rawValues) || rawValues.length !== 4) return null;
  const values: string[] = [];
  for (const value of rawValues) {
    if (typeof value !== 'string') return null;
    values.push(value);
  }
  return {
    anchor,
    corner,
    angle: numberFrom(params.angle) ?? 0,
    height,
    scale,
    style,
    values,
  };
}

// ---------------------------------------------------------------------------
// JSON helpers
// ---------------------------------------------------------------------------

function pointJson(point: Point3): number[] {
  return [point.x, point.y, point.z];
}

function segmentJson(segment: OpeningSegment): Record<string, number> {
  return {
    x1: segment.x1,
    y1: segment.y1,
    x2: segment.x2,
    y2: segment.y2,
    bulge: segment.bulge,
  };
}

function scaleUnits(scale: number | undefined): SemanticsUnits {
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? { scale } : {};
}

function unitScale(units: SemanticsUnits | undefined): number {
  const scale = units?.scale;
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 0;
}

function asParams(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asRefs(value: unknown): SemanticsRef[] {
  return Array.isArray(value) ? value as SemanticsRef[] : [];
}

function refHandles(refs: SemanticsRef[] | undefined, role: string): bigint[] {
  if (!Array.isArray(refs)) return [];
  const out: bigint[] = [];
  for (const ref of refs) {
    if (ref?.role !== role || typeof ref.handle !== 'string') continue;
    if (!/^[0-9a-fA-F]{1,16}$/.test(ref.handle)) continue;
    out.push(BigInt(`0x${ref.handle}`));
  }
  return out;
}

function refHandle(refs: SemanticsRef[] | undefined, role: string): bigint {
  if (!Array.isArray(refs)) return 0n;
  const ref = refs.find(candidate => candidate?.role === role);
  if (!ref || typeof ref.handle !== 'string') return 0n;
  if (!/^[0-9a-fA-F]{1,16}$/.test(ref.handle)) return 0n;
  return BigInt(`0x${ref.handle}`);
}

function pointFrom(value: unknown): Point3 | null {
  const values = numbersFrom(value, 3);
  return values ? { x: values[0], y: values[1], z: values[2] } : null;
}

function numberFrom(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function integerFrom(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function numbersFrom(value: unknown, count: number): number[] | null {
  if (!Array.isArray(value) || value.length !== count) return null;
  const numbers: number[] = [];
  for (const entry of value) {
    const number = numberFrom(entry);
    if (number === null) return null;
    numbers.push(number);
  }
  return numbers;
}

function segmentsFrom(value: unknown): OpeningSegment[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const segments: OpeningSegment[] = [];
  for (const raw of value) {
    if (raw === null || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    const x1 = numberFrom(item.x1);
    const y1 = numberFrom(item.y1);
    const x2 = numberFrom(item.x2);
    const y2 = numberFrom(item.y2);
    const bulge = numberFrom(item.bulge) ?? 0;
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    segments.push({ x1, y1, x2, y2, bulge });
  }
  return segments;
}

/** True when any number inside `value` is NaN/Infinity (JSON would emit null). */
function hasNonFinite(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (Array.isArray(value)) return value.some(hasNonFinite);
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some(hasNonFinite);
  }
  return false;
}

function handleHex(handle: bigint): string {
  return handle.toString(16).toUpperCase();
}
