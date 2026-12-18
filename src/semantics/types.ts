// Semantics frame constants, row types, and extracted-param shape.

import type { DecodedEntity } from '../abi/types.ts';
import { decoder } from './helpers.ts';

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
export const ROW_HEADER_BYTES = 20;

export const FRAME_HEADER_BYTES = 28;

export const UNSUPPORTED_CLASS_DIAGNOSTIC = 'vendor.tch.semantics_not_implemented';

export const PENDING_GEOMETRY_DIAGNOSTIC = 'vendor.tch.geometry_not_implemented';

/** Attribute rows kept per record; the rest is reported, never silently cut. */
export const MAX_ATTRIBUTES = 512;


export type SemanticsStatus = 'ok' | 'partial' | 'unsupported';


export interface SemanticsSource {
  /** Display handle of the record (uppercase hex). */
  handle: string;
  dwg_version: number;
  /** `TchBase` version when the class body verified it (always 6 today). */
  tch_base?: number;
  /** Class body version when the decoder exposes one. */
  class_version?: number;
  /** `true` when the stored body used a T30 protected (cipher) base. */
  protected?: boolean;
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


export interface ExtractedParams {
  status: SemanticsStatus;
  params: Record<string, unknown>;
  refs: SemanticsRef[];
  units: SemanticsUnits;
  base?: number;
  classVersion?: number;
}
