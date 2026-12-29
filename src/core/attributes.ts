// Universal TCH property-table decode.
//
// Every TCH object carries a shared, class-independent property table: the
// base field bag plus the `TDBXDATAMAP` block. That table is where the real
// parameters live — wall material, room name, equipment model, symbol block
// handle, geometry points — including the values the display builders do not
// need. Older decoders only **skipped** the table to reach their class fields,
// so the property panel could not show device models and the persisted
// semantics had an always-empty `attributes` array.
//
// This module reads the same table for **every** class:
//
// * base 6…8 bodies are read directly;
// * base 9…13 protected bodies are unprotected by `cipher.ts` first;
// * base 14 (T30 V1.0 save version 21) bodies expose their `TEntityFields`
//   and `TDBXDATAMAP` entries through `base14.ts`;
// * handle-valued items are paired with the record's handle stream in slot
//   order (lead handles, field bag, map), exactly like the equipment decoder.
//
// Nothing here derives geometry. It only exposes what the file actually says,
// so a class without a geometry decoder still has a truthful property row set.

import { reader } from './bit-reader.ts';
import type { Point3 } from './bit-reader.ts';
import { isCipherBase, readCipherBody } from './cipher.ts';
import { openBase14 } from './base14.ts';
import type { Base14Field, Base14MapEntry } from './base14.ts';
import { openT20StreamsAt, readT20Base } from './t20.ts';
import type { AttributeSink, T20Base, TchAttributeEntry, TextCursor } from './t20.ts';
import type { VendorRecord } from '../abi/types.ts';

/** Upper bound on decoded table items for one record. */
const MAX_ATTRIBUTE_ITEMS = 8192;

export interface AttributeBase {
  /** Plain or protected base version as stored (6…8 or 9…14). */
  version: number;
  /** Plain base version after unprotection (6…8). */
  plainVersion: number;
  scale: number;
  handles: number;
  mapHandles: number;
  leadHandles: number;
  protectedBody: boolean;
}

export interface AttributeProbe {
  base: AttributeBase;
  entries: TchAttributeEntry[];
}

/**
 * Human-readable type name used by the property panel and semantics rows.
 *
 * Type codes are namespaced by table: the field bag stores 3 as a char and 5 as
 * a short, while the `TDBXDATAMAP` block stores 3 as a long and 5 as a double.
 */
export function attributeTypeName(type: number, source: 'bag' | 'map' = 'map'): string {
  if (source === 'bag') {
    switch (type) {
      case 0: return 'bool';
      case 1:
      case 2:
      case 3: return 'char';
      case 4:
      case 5: return 'short';
      case 6:
      case 7: return 'long';
      case 0x65: return 'text';
      case 100: return 'bag';
      case 200: return 'double';
      case 0xc9:
      case 0xcb: return 'point2d';
      case 0xca:
      case 0xcc:
      case 0xcd: return 'point3d';
      case 0xce:
      case 0xcf:
      case 0xd0:
      case 0xd1:
      case 0xd2: return 'handle';
      default: return `type_${type}`;
    }
  }
  switch (type) {
    case 3: return 'long';
    case 5: return 'double';
    case 8:
    case 0x4009: return 'text';
    case 0x13:
    case 0x15: return 'handle';
    case 0x4005:
    case 0x4006:
    case 0x4007:
    case 0x4008: return 'point3d';
    default: return `type_${type}`;
  }
}

/** `true` when the class body starts with a protected base version. */
export function isProtectedRecord(record: VendorRecord): boolean {
  try {
    const main = reader(record.main, record.mainBits, record.mainSkipBits);
    return isCipherBase(main.readByte());
  } catch {
    return false;
  }
}

/** Convert one TEntityFields entry (type codes match the base field bag). */
function base14FieldEntry(field: Base14Field): TchAttributeEntry {
  const entry: TchAttributeEntry = {
    name: field.name,
    type: field.type,
    source: 'bag',
  };
  if (field.type === 100) {
    const nested = Array.isArray(field.value) ? (field.value as Base14Field[]) : [];
    entry.value = nested.map(base14FieldEntry);
  } else if (field.value !== undefined) {
    entry.value = base14FieldValue(field);
  }
  return entry;
}

function base14FieldValue(field: Base14Field): TchAttributeEntry['value'] {
  const value = field.value;
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === 'number') return value as number[];
    return [];
  }
  if (value && typeof value === 'object' && 'x' in value && 'y' in value) {
    const point = value as { x: number; y: number; z?: number };
    return { x: point.x, y: point.y, z: point.z ?? 0 };
  }
  return undefined;
}

function base14MapEntry(item: Base14MapEntry): TchAttributeEntry {
  const entry: TchAttributeEntry = { name: item.key, type: item.type, source: 'map' };
  if (item.value === undefined) return entry;
  if (typeof item.value === 'boolean' || typeof item.value === 'number' || typeof item.value === 'string') {
    entry.value = item.value;
  } else if (Array.isArray(item.value) && item.value.every(part => typeof part === 'number')) {
    entry.value = item.value as number[];
  } else if (item.value && typeof item.value === 'object' && 'x' in item.value && 'y' in item.value) {
    const point = item.value as { x: number; y: number; z?: number };
    entry.value = { x: point.x, y: point.y, z: point.z ?? 0 };
  }
  return entry;
}

/**
 * Read the base header and every property-table item of one record.
 *
 * Throws a stable reason (`vendor.tch.cipher_*`, `vendor.tch.base_*`,
 * `vendor.tch.xdata_layout`, `vendor.truncated`) when the body cannot be read.
 * Callers turn that into an `unsupported` row; the function never returns a
 * partial table dressed up as complete.
 */
export function probeAttributes(record: VendorRecord): AttributeProbe {
  const entries: TchAttributeEntry[] = [];
  const handles: TchAttributeEntry[] = [];
  const sink: AttributeSink = {
    entry(entry) {
      if (entries.length >= MAX_ATTRIBUTE_ITEMS) throw new Error('vendor.tch.attributes_too_many');
      entries.push(entry);
    },
    handle(entry) {
      // The entry itself is already emitted by `entry`; only its handle slot
      // order matters here.
      if (handles.length >= MAX_ATTRIBUTE_ITEMS) throw new Error('vendor.tch.attributes_too_many');
      handles.push(entry);
    },
  };

  const head = reader(record.main, record.mainBits, record.mainSkipBits);
  const storedVersion = head.readByte();
  let base: T20Base;
  if (storedVersion === 14) {
    // T30 V1.0 save version 21 (base 14): the property table lives in the
    // TEntityFields entries and the TDBXDATAMAP block read by base14.ts.
    const stream = openBase14(record);
    for (const field of stream.fields) {
      if (entries.length >= MAX_ATTRIBUTE_ITEMS) {
        throw new Error('vendor.tch.attributes_too_many');
      }
      entries.push(base14FieldEntry(field));
    }
    for (const item of stream.map) {
      if (entries.length >= MAX_ATTRIBUTE_ITEMS) {
        throw new Error('vendor.tch.attributes_too_many');
      }
      entries.push(base14MapEntry(item));
    }
    return {
      base: {
        version: 14,
        plainVersion: 14,
        scale: stream.scale,
        handles: 0,
        mapHandles: 0,
        leadHandles: 0,
        protectedBody: false,
      },
      entries,
    };
  }
  if (isCipherBase(storedVersion)) {
    const body = readCipherBody(reader(record.main, record.mainBits, record.mainSkipBits));
    const plain = reader(body.bytes, body.bits, 0);
    const streams = openT20StreamsAt(record, plain);
    base = readT20Base(streams, sink);
    drainClassStrings(streams.text, sink);
  } else {
    const streams = openT20StreamsAt(
      record,
      reader(record.main, record.mainBits, record.mainSkipBits),
    );
    base = readT20Base(streams, sink);
    drainClassStrings(streams.text, sink);
  }

  resolveHandleSlots(record, base, handles);

  return {
    base: {
      version: storedVersion,
      plainVersion: base.version,
      scale: base.scale,
      handles: base.handles,
      mapHandles: base.mapHandles,
      leadHandles: base.leadHandles,
      protectedBody: isCipherBase(storedVersion),
    },
    entries,
  };
}

/**
 * Pair handle-valued items with their values.
 *
 * Handle-stream slot order is fixed by the writer: flag-driven lead slots,
 * then field-bag slots, then map slots. A short handle stream is not fatal: the
 * items stay in the table without a value, and the caller still reports the
 * class parameters.
 */
function resolveHandleSlots(
  record: VendorRecord,
  base: T20Base,
  handles: readonly TchAttributeEntry[],
): void {
  if (handles.length === 0) return;
  let stream;
  try {
    stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
  } catch {
    return;
  }
  try {
    for (let index = 0; index < base.leadHandles; index += 1) stream.readHandle(record.handle);
    for (const entry of handles) {
      entry.value = handleHex(stream.readHandle(record.handle));
    }
  } catch {
    // Keep the values resolved before the stream ran out; the rest stay unset.
  }
}

/**
 * Collect the class's remaining text-stream strings.
 *
 * R2007+ keeps every string in a dedicated stream, so after the shared table
 * the rest belong to the class itself: room names, drawing titles, labels and
 * so on. They are exposed as `text.<n>` attributes even when the class has no
 * parameter decoder, which is what makes a pending TCH_SPACE row carry the room
 * name instead of nothing.
 *
 * Inline (R2004 and older) records interleave strings with binary values, so
 * they are skipped: reading them without the class layout would treat binary
 * fields as text.
 */
function drainClassStrings(cursor: TextCursor, sink: AttributeSink): void {
  if (cursor.inline) return;
  const MAX_CLASS_STRINGS = 64;
  for (let index = 0; index < MAX_CLASS_STRINGS; index += 1) {
    if (cursor.reader.remaining < 8) return;
    const position = cursor.reader.position;
    let value: string;
    try {
      value = cursor.next();
    } catch {
      cursor.reader.position = position;
      return;
    }
    sink.entry({ name: `text.${index}`, type: 8, value, source: 'map' });
  }
}

/** Uppercase hex, the same spelling the property panel uses for handles. */
export function handleHex(handle: bigint): string {
  return handle.toString(16).toUpperCase();
}

/** Format one decoded value for the read-only panel. */
export function formatAttributeValue(value: TchAttributeEntry['value']): string | null {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const text = value.toFixed(3).replace(/\.?0+$/, '');
    return text === '' || text === '-0' ? '0' : text;
  }
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === 'number') {
      return (value as number[]).map(item => formatNumber(item)).join(', ');
    }
    return `items:${(value as TchAttributeEntry[]).length}`;
  }
  const point = value as Point3;
  if (typeof point.x === 'number' && typeof point.y === 'number') {
    const z = typeof point.z === 'number' ? point.z : 0;
    return `${formatNumber(point.x)}, ${formatNumber(point.y)}, ${formatNumber(z)}`;
  }
  return null;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const text = value.toFixed(3).replace(/\.?0+$/, '');
  return text === '' || text === '-0' ? '0' : text;
}

/**
 * Stable attribute row key (`attributes.<name>`), with duplicates suffixed.
 *
 * The row key has to survive a DOM id/title and stay distinct for names that
 * differ only outside ASCII (real drawings carry Chinese property names). The
 * stable alphabet is `[A-Za-z0-9_.$-]`; anything else is UTF-8 percent-encoded
 * (`%XX`), which the host reverses for the fallback label. Because `#` is
 * encoded as `%23`, the duplicate suffix (`#2`, ...) appended by the property
 * panel stays unambiguous.
 */
export function attributeRowKey(name: string): string {
  let encoded = '';
  for (const char of name) {
    if (/^[A-Za-z0-9_.$-]$/.test(char)) {
      encoded += char;
      continue;
    }
    for (const byte of new TextEncoder().encode(char)) {
      encoded += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return `attributes.${encoded}`;
}
