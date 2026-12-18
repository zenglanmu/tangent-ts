// Shared T20 base-6…8 header and Tianzheng `TDBXDATAMAP` reader.
//
// The HVAC classes carry almost all of their geometry in the xdata map, not in
// positional class fields, so they cannot reuse the older base-6 helpers: the
// map values live in the main stream and its keys in the text stream (or, for
// R2004 and older, inline in the main stream). This module ports MiniCAD's
// `ReadTchBase` / `ReadXDataMap` / `TextStream` for the plain (non-cipher)
// layouts. Base 9…14 is refused explicitly here: protected base 9…13 bodies
// are handled by `cipher.ts`, and the T30 V1.0 save-version-21 layout (base 14)
// is handled by `base14.ts`.
import { reader, readText } from './bit-reader.ts';
import type { BitReader, Point3 } from './bit-reader.ts';
import type { VendorRecord } from '../abi/types.ts';

export const DATAMAP_BEGIN = 'TDBXDATAMAP_BLOCK_BEGIN_';
export const DATAMAP_END = 'TDBXDATAMAP_BLOCK_END_';

const MAX_BAG_ITEMS = 4096;
const MAX_XDATA_ITEMS = 4096;
const MAX_GUARD = 4096;

/** AC1021 (DWG 2007) is where the separate UTF-16 text stream starts. */
const INLINE_TEXT_BELOW = 1021;

export class T20LayoutError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.name = 'T20LayoutError';
    this.reason = reason;
  }
}

function layout(reason: string): never {
  throw new T20LayoutError(reason);
}

/** `true` when the class body starts with a T30 cipher base version. */
export function isCipherBase(version: number): boolean {
  return version >= 9 && version <= 14;
}

/**
 * Text source for one record.
 *
 * `inline` records (R2004 and older) interleave strings with binary values in
 * the main stream, so this cursor reads from the same `BitReader`. R2007+
 * records use the separate text stream.
 */
export class TextCursor {
  readonly reader: BitReader;
  readonly inline: boolean;
  readonly dwgVersion: number;

  constructor(reader: BitReader, inline: boolean, dwgVersion: number) {
    this.reader = reader;
    this.inline = inline;
    this.dwgVersion = dwgVersion;
  }

  next(): string {
    return this.inline
      ? readVariableText(this.reader, this.dwgVersion)
      : readText(this.reader);
  }
}

/** DWG `ReadVariableText`: BitShort length, then UTF-16 or code-page bytes. */
export function readVariableText(source: BitReader, dwgVersion: number): string {
  const length = source.readBitShort();
  if (length <= 0) return '';
  if (dwgVersion >= INLINE_TEXT_BELOW) {
    let value = '';
    for (let index = 0; index < length; index += 1) {
      const low = source.readByte();
      const high = source.readByte();
      value += String.fromCharCode(low | (high << 8));
    }
    return value;
  }
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) bytes[index] = source.readByte();
  // Tianzheng R2004 objects use the drawing code page; MiniCAD passes GBK.
  return new TextDecoder('gbk').decode(bytes).replace(/\0/g, '');
}

export interface T20Streams {
  main: BitReader;
  text: TextCursor;
  inline: boolean;
  dwgVersion: number;
}

/** Open the main/text streams at the class body. */
export function openT20Streams(record: VendorRecord): T20Streams {
  const main = reader(record.main, record.mainBits, record.mainSkipBits);
  return openT20StreamsAt(record, main);
}

/** Wrap an already-positioned main reader (e.g. after an inherited prefix). */
export function openT20StreamsAt(record: VendorRecord, main: BitReader): T20Streams {
  if (record.dwgVersion < 1015) {
    layout('vendor.tch.version_unsupported');
  }
  const inline = record.dwgVersion < INLINE_TEXT_BELOW;
  const text = inline
    ? new TextCursor(main, true, record.dwgVersion)
    : new TextCursor(reader(record.text, record.textBits, record.textSkipBits), false, record.dwgVersion);
  return { main, text, inline, dwgVersion: record.dwgVersion };
}

/** Value stored by one property-table item (`TDBXDATAMAP` or the base bag). */
export type TchAttributeValue =
  | boolean
  | number
  | string
  | number[]
  | Point3
  | TchAttributeEntry[];

/** One decoded property-table item. */
export interface TchAttributeEntry {
  name: string;
  /** Raw table type code (see `attributeTypeName`). */
  type: number;
  value?: TchAttributeValue;
  /** `bag` = base field bag, `map` = class `TDBXDATAMAP` block. */
  source: 'bag' | 'map';
  /** Set for handle-valued items; order is the handle-stream slot order. */
  handleSlot?: number;
}

/**
 * Collector for the shared property table.
 *
 * `entry` receives decoded values, `handle` receives handle-valued items in
 * handle-stream order. Both are optional: decoders that only need the counts
 * pass no sink at all.
 */
export interface AttributeSink {
  entry(entry: TchAttributeEntry): void;
  handle(entry: TchAttributeEntry): void;
}

export interface T20Base {
  version: number;
  scale: number;
  /** Handle-stream slots consumed by the base (count only). */
  handles: number;
  /** Of `handles`, the slots the map block referenced. */
  mapHandles: number;
  /** Slots consumed before the field bag (flag-driven optional handles). */
  leadHandles: number;
  /** Text slots consumed by the base (count only). */
  texts: number;
  /**
   * The map immediately after the field bag.
   *
   * For most AC1027/AC1018 classes this is the shared (usually empty) base map.
   * In the real R2004 HVAC/equipment records it is the class map itself; the
   * class readers then use this map and parse only the short tail.
   */
  map: XDataMap;
}

/**
 * `ReadTchBase` for plain base versions 6…8.
 *
 * Base 6 is the real T20 fixture layout; 7/8 add handle-count biases, the
 * shared xdata map and (8) one inline GUID string. A cipher base (9…14) and the
 * legacy 1…5 layouts are refused, never guessed.
 */
export function readT20Base(streams: T20Streams, sink?: AttributeSink): T20Base {
  const { main, text, dwgVersion } = streams;
  const version = main.readByte();
  if (isCipherBase(version)) layout('vendor.tch.cipher_unsupported');
  if (version < 4 || version > 8) layout('vendor.tch.base_unsupported');
  const scale = main.readBitDouble();
  main.readBitDouble(); // angle
  const flags = main.readByte();
  const bias = version >= 7 ? 5 : 0;
  let handles = 0;
  if ((flags & 1) !== 0) handles += main.readByte() - bias;
  if ((flags & 2) !== 0) handles += main.readByte() - (bias ? 3 : 0);
  if (handles < 0) layout('vendor.tch.base_unsupported');

  const leadHandles = handles;
  let texts = 0;
  if (version >= 5) {
    const bag = readBag(main, text, 0, sink);
    handles += bag.handles;
    texts = bag.texts;
  }

  // Synthetic records and some old objects omit the block entirely; the real
  // AC1018/AC1027 records always carry one (empty for non-HVAC classes).
  let map = new XDataMap();
  let mapHandles = 0;
  // Base version 5 (R2000-era records) has the bag but not the TDBXDATAMAP block.
  if (version >= 6 && peekIsMapStart(text)) {
    const parsed = readXDataMap(main, text, sink);
    handles += parsed.handles;
    mapHandles = parsed.handles;
    texts += parsed.texts;
    map = parsed.map;
  }

  if (version === 8) {
    // Inline GUID after the map, in the main stream even on R2007+.
    readVariableText(main, dwgVersion);
  }
  // `TchBase.Scale` may legitimately be 0; callers fall back to 100 explicitly.
  return {
    version,
    scale: Number.isFinite(scale) ? scale : 0,
    handles,
    mapHandles,
    leadHandles,
    texts,
    map,
  };
}

/**
 * Skip the base's own field bag (`ReadTchBase` version ≥ 5) while counting the
 * text/handle slots it referenced. Names and string values are consumed from
 * `text` so the class cursor lands exactly after them.
 */
function readBag(
  main: BitReader,
  text: TextCursor,
  depth = 0,
  sink?: AttributeSink,
  prefix = '',
): { handles: number; texts: number; entries: TchAttributeEntry[] } {
  if (depth > 8) layout('vendor.tch.base_layout');
  const count = main.readBitLong();
  if (count < 0 || count > MAX_BAG_ITEMS) layout('vendor.tch.base_layout');
  let handles = 0;
  let texts = 0;
  const entries: TchAttributeEntry[] = [];
  const push = (entry: TchAttributeEntry): void => {
    entries.push(entry);
    sink?.entry(entry);
  };
  for (let index = 0; index < count; index += 1) {
    const name = text.next();
    texts += 1;
    const type = main.readBitLong();
    const itemName = prefix + name;
    switch (type) {
      case 0:
        push({ name: itemName, type, value: main.readBit() !== 0, source: 'bag' });
        break;
      case 1:
      case 2:
      case 3:
        push({ name: itemName, type, value: main.readByte(), source: 'bag' });
        break;
      case 4:
      case 5:
        push({ name: itemName, type, value: main.readBitShort(), source: 'bag' });
        break;
      case 6:
      case 7:
        push({ name: itemName, type, value: main.readBitLong(), source: 'bag' });
        break;
      case 100: {
        // Nested items are reported inside the parent entry; only their
        // handle slots must reach the sink, because handle order is global.
        const nestedSink: AttributeSink | undefined = sink
          ? { entry: () => undefined, handle: entry => sink.handle(entry) }
          : undefined;
        const nested = readBag(main, text, depth + 1, nestedSink, `${itemName}.`);
        handles += nested.handles;
        texts += nested.texts;
        push({ name: itemName, type, value: nested.entries, source: 'bag' });
        break;
      }
      case 0x65:
        push({ name: itemName, type, value: text.next(), source: 'bag' });
        texts += 1;
        break;
      case 200:
        push({ name: itemName, type, value: main.readBitDouble(), source: 'bag' });
        break;
      case 0xc9:
      case 0xcb:
        push({
          name: itemName, type,
          value: [main.readRawDouble(), main.readRawDouble()],
          source: 'bag',
        });
        break;
      case 0xca:
      case 0xcc:
      case 0xcd:
        push({ name: itemName, type, value: main.read3BitDouble(), source: 'bag' });
        break;
      case 0xd0:
      case 0xd1: {
        const entry: TchAttributeEntry = { name: itemName, type, source: 'bag', handleSlot: handles };
        push(entry);
        sink?.handle(entry);
        handles += 1;
        break;
      }
      default:
        layout('vendor.tch.base_layout');
    }
  }
  return { handles, texts, entries };
}

/** `true` when the next text string is the map BEGIN sentinel, without consuming it. */
export function peekIsMapStart(text: TextCursor): boolean {
  const position = text.reader.position;
  try {
    return text.next() === DATAMAP_BEGIN;
  } catch {
    return false;
  } finally {
    text.reader.position = position;
  }
}

export interface XDataValue {
  type: number;
  number?: number;
  point?: Point3;
  text?: string;
}

export interface XDataResult {
  map: XDataMap;
  texts: number;
  handles: number;
}

/** Typed `TDBXDATAMAP_BLOCK_BEGIN_ … _END_` reader (MiniCAD `ReadXDataMap`). */
export function readXDataMap(main: BitReader, text: TextCursor, sink?: AttributeSink): XDataResult {
  const map = new XDataMap();
  let texts = 0;
  let handles = 0;
  let guard = 0;
  for (;;) {
    const first = text.next();
    texts += 1;
    if (first === DATAMAP_BEGIN) break;
    if (++guard > 64) layout('vendor.tch.xdata_layout');
  }
  for (;;) {
    const rawKey = text.next();
    texts += 1;
    if (rawKey === DATAMAP_END) break;
    if (++guard > MAX_GUARD) layout('vendor.tch.xdata_layout');
    const type = main.readBitLong();
    const value: XDataValue = { type };
    switch (type) {
      case 3:
        value.number = main.readBitLong();
        break;
      case 5:
        value.number = main.readBitDouble();
        break;
      case 8:
      case 0x4009:
        value.text = text.next();
        texts += 1;
        break;
      case 0x13:
      case 0x15:
        handles += 1;
        break;
      case 0x4005:
      case 0x4006:
      case 0x4007:
      case 0x4008:
        value.point = main.read3BitDouble();
        break;
      default:
        layout('vendor.tch.xdata_layout');
    }
    const suffix = rawKey.indexOf('$vector3d');
    const key = suffix >= 0 ? rawKey.slice(0, suffix) : rawKey;
    if (type === 0x13 || type === 0x15) {
      map.recordHandleKey(key);
      const entry: TchAttributeEntry = { name: key, type, source: 'map', handleSlot: handles - 1 };
      sink?.entry(entry);
      sink?.handle(entry);
    } else {
      sink?.entry({ name: key, type, value: toAttributeValue(value), source: 'map' });
    }
    map.set(key, value);
  }
  return { map, texts, handles };
}

/** Convert one decoded map value into the attribute value union. */
function toAttributeValue(value: XDataValue): TchAttributeValue {
  if (value.point) return value.point;
  if (value.text !== undefined) return value.text;
  if (value.number !== undefined) return value.number;
  return 0;
}

export class XDataMap {
  private readonly items = new Map<string, XDataValue>();
  private readonly handles: string[] = [];

  set(key: string, value: XDataValue): void {
    this.items.set(key, value);
  }

  /**
   * Record a map key whose value is a DWG handle, in text-stream order.
   *
   * The handle values themselves live in the record's handle stream; the map
   * only fixes their order. Equipment decoders pair these keys with the slots
   * the base left unconsumed (see `T20Base.mapHandles`).
   */
  recordHandleKey(key: string): void {
    this.handles.push(key);
  }

  /** Handle-valued keys in map order. */
  handleKeys(): readonly string[] {
    return this.handles;
  }

  has(key: string): boolean {
    return this.items.has(key);
  }

  number(key: string): number | undefined {
    const value = this.items.get(key);
    return value && (value.type === 3 || value.type === 5) ? value.number : undefined;
  }

  point(key: string): Point3 | undefined {
    const value = this.items.get(key);
    return value && value.type >= 0x4005 && value.type <= 0x4008 ? value.point : undefined;
  }

  text(key: string): string {
    const value = this.items.get(key);
    return value && (value.type === 8 || value.type === 0x4009) ? value.text ?? '' : '';
  }
}