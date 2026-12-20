// YANE/YANS semantics frame codec and row validation.

import { decoder, encoder } from './helpers.ts';
import { FRAME_HEADER_BYTES, MAX_SEMANTICS_BYTES, MAX_SEMANTICS_ROWS, MAX_SEMANTICS_ROW_BYTES, ROW_HEADER_BYTES, SEMANTICS_ABI, SEMANTICS_MAGIC, SEMANTICS_REQUEST_MAGIC, SEMANTICS_SCHEMA_MAX } from './types.ts';
import type { DecodedSemanticsFrame, SemanticsExpectation, SemanticsFrameRow, SemanticsRow } from './types.ts';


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


export function parseRow(bytes: Uint8Array): SemanticsRow {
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
