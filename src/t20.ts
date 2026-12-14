// Shared T20 base-6…8 header and Tianzheng `TDBXDATAMAP` reader.
//
// The HVAC classes carry almost all of their geometry in the xdata map, not in
// positional class fields, so they cannot reuse the older base-6 helpers: the
// map values live in the main stream and its keys in the text stream (or, for
// R2004 and older, inline in the main stream). This module ports MiniCAD's
// `ReadTchBase` / `ReadXDataMap` / `TextStream` for the plain (non-cipher)
// layouts. Base 9…14 (T30 cipher) is refused explicitly: the plugin still has
// no cipher reader.
import { reader, readText } from './bit-reader.ts';
import type { BitReader, Point3 } from './bit-reader.ts';
import type { VendorRecord } from './types.ts';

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

export interface T20Base {
  version: number;
  scale: number;
  /** Handle-stream slots consumed by the base (count only). */
  handles: number;
  /** Of `handles`, the slots the map block referenced. */
  mapHandles: number;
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
export function readT20Base(streams: T20Streams): T20Base {
  const { main, text, dwgVersion } = streams;
  const version = main.readByte();
  if (isCipherBase(version)) layout('vendor.tch.cipher_unsupported');
  if (version < 6 || version > 8) layout('vendor.tch.base_unsupported');
  const scale = main.readBitDouble();
  main.readBitDouble(); // angle
  const flags = main.readByte();
  const bias = version >= 7 ? 5 : 0;
  let handles = 0;
  if ((flags & 1) !== 0) handles += main.readByte() - bias;
  if ((flags & 2) !== 0) handles += main.readByte() - (bias ? 3 : 0);
  if (handles < 0) layout('vendor.tch.base_unsupported');

  const bag = readBag(main, text);
  handles += bag.handles;
  let texts = bag.texts;

  // Synthetic records and some old objects omit the block entirely; the real
  // AC1018/AC1027 records always carry one (empty for non-HVAC classes).
  let map = new XDataMap();
  let mapHandles = 0;
  if (peekIsMapStart(text)) {
    const parsed = readXDataMap(main, text);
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
    texts,
    map,
  };
}

/**
 * Skip the base's own field bag (`ReadTchBase` version ≥ 5) while counting the
 * text/handle slots it referenced. Names and string values are consumed from
 * `text` so the class cursor lands exactly after them.
 */
function readBag(main: BitReader, text: TextCursor, depth = 0): { handles: number; texts: number } {
  if (depth > 8) layout('vendor.tch.base_layout');
  const count = main.readBitLong();
  if (count < 0 || count > MAX_BAG_ITEMS) layout('vendor.tch.base_layout');
  let handles = 0;
  let texts = 0;
  for (let index = 0; index < count; index += 1) {
    text.next(); // name
    texts += 1;
    const type = main.readBitLong();
    switch (type) {
      case 0:
        main.readBit();
        break;
      case 1:
      case 2:
      case 3:
        main.readByte();
        break;
      case 4:
      case 5:
        main.readBitShort();
        break;
      case 6:
      case 7:
        main.readBitLong();
        break;
      case 100: {
        const nested = readBag(main, text, depth + 1);
        handles += nested.handles;
        texts += nested.texts;
        break;
      }
      case 0x65:
        text.next();
        texts += 1;
        break;
      case 200:
        main.readBitDouble();
        break;
      case 0xc9:
      case 0xcb:
        main.readRawDouble();
        main.readRawDouble();
        break;
      case 0xca:
      case 0xcc:
      case 0xcd:
        main.readBitDouble();
        main.readBitDouble();
        main.readBitDouble();
        break;
      case 0xd0:
      case 0xd1:
        handles += 1;
        break;
      default:
        layout('vendor.tch.base_layout');
    }
  }
  return { handles, texts };
}

/** `true` when the next text string is the map BEGIN sentinel, without consuming it. */
function peekIsMapStart(text: TextCursor): boolean {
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
export function readXDataMap(main: BitReader, text: TextCursor): XDataResult {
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
    if (type === 0x13 || type === 0x15) map.recordHandleKey(key);
    map.set(key, value);
  }
  return { map, texts, handles };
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
