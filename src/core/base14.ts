// T30 format version 21 ("base version 14") TCH class bodies.
//
// Serialization layout (fixtures) the T30 T30 V1.0 serializer:
//
//  * byte 0x0e maps to T30 save versions > 20 (base version 14); the second
//    byte is the actual save format version (0x15 = 21 on T30 V1.0);
//  * the first text-stream string is the Layout2Wcs GUID: pairs of code units
//    offset by 0x3f encode each GUID byte in base 26 (highest digit first).
//    Three GUID digits (15, 19 and 2) carry the per-object field mode byte;
//  * every scalar/point field is a text string formatted by the TCH writer and
//    encrypted by `TgDataEncrypt`: each character is XORed with a mode-derived
//    key, split into two base-26 digits offset by a mode-derived base, and for
//    save version >= 21 two random decimal digits are inserted and the whole
//    string is reversed. Decoding reverses those steps exactly;
//  * the class text map (`TDBXDATAMAP_BLOCK_BEGIN_` … `_END_`) and the TEntity
//    field list use the same filer primitives as the plain base-6 format.
//
// This module only reads the shared header. Class readers continue with the
// returned streams and the `nextString` / `nextDouble` / `nextInt` helpers.

import { reader } from './bit-reader.ts';
import type { BitReader, Point3 } from './bit-reader.ts';
import { openT20Streams } from './t20.ts';
import type { TextCursor } from './t20.ts';
import type { VendorRecord } from '../abi/types.ts';

/** Layout2Wcs GUID codec: each byte is two base-26 digits offset by 0x3f. */
const GUID_BASE = 0x3f;
const GUID_XOR = 0;

export interface Base14Encryption {
  /** Additive offset of the two base-26 digits. */
  base: number;
  /** XOR key applied to the source byte before splitting. */
  key: number;
}

/**
 * TgDataEncrypt context for save version >= 21.
 *
 * `TgDataEncrypt::Init` derives the base and seed from the version/mode pair;
 * the key is the high byte of the 16-bit seed. The table below is the version
 * 21 branch (version byte 0x15).
 */
export function base14Encryption(mode: number): Base14Encryption {
  let base: number;
  let seed: number;
  if (mode < 20) {
    base = 5 * mode + 0xcb;
    seed = 10 * mode + 0x6e;
  } else if (mode < 40) {
    base = 6 * mode + 0xd0;
    seed = 11 * mode + 0x27;
  } else if (mode < 55) {
    base = 7 * mode + 0x76;
    seed = 13 * mode + 0xcc;
  } else if (mode < 90) {
    base = 8 * mode + 0x134;
    seed = 15 * mode + 0xe3;
  } else {
    base = 3 * mode + 0x80;
    seed = 8 * mode + 0x71;
  }
  return { base, key: (seed >> 8) & 0xff };
}

/** `true` when the record body starts with the base-14 version byte. */
export function isBase14Record(record: VendorRecord): boolean {
  try {
    return reader(record.main, record.mainBits, record.mainSkipBits).readByte() === 14;
  } catch {
    return false;
  }
}

/** Decode the Layout2Wcs GUID stored as offset base-26 code-unit pairs. */
export function decodeBase14Guid(encoded: string): string {
  if (encoded.length % 2 !== 0 || encoded.length === 0) {
    throw new Error('vendor.tch.base14_guid');
  }
  let guid = '';
  for (let index = 0; index < encoded.length; index += 2) {
    const high = encoded.charCodeAt(index) - GUID_BASE;
    const low = encoded.charCodeAt(index + 1) - GUID_BASE;
    if (high < 0 || high > 25 || low < 0 || low > 25) {
      throw new Error('vendor.tch.base14_guid');
    }
    guid += String.fromCharCode(((high * 26 + low) ^ GUID_XOR) & 0xffff);
  }
  return guid;
}

/** `_wtoi` on a single-character GUID field: a non-digit yields 0. */
function guidDigit(guid: string, index: number): number {
  const code = guid.charCodeAt(index);
  return code >= 48 && code <= 57 ? code - 48 : 0;
}

/**
 * Recover the per-object field mode from the Layout2Wcs GUID.
 *
 * `Layout2Wcs` (save version >= 21) parses GUID characters 15, 19 and 2 as
 * decimal digits: `mode = d15 * 100 + d19 * 10 + d2`.
 */
export function base14ModeFromGuid(guid: string): number {
  if (guid.length <= 30) throw new Error('vendor.tch.base14_guid');
  return guidDigit(guid, 15) * 100 + guidDigit(guid, 19) * 10 + guidDigit(guid, 2);
}

/** TEntityFields / XDataMap sentinels used by the base-14 common header. */
const MAP_BEGIN = 'tdbxdatamap_block_begin_';
const MAP_END = 'tdbxdatamap_block_end_';

export interface Base14Field {
  name: string;
  /** Raw TEntityField type code. */
  type: number;
  /** Decoded value; handle types keep no value (the handle stream is not read). */
  value?: unknown;
}

export interface Base14MapEntry {
  key: string;
  /** Raw XDataMap type code (3 long, 5 double, 8 text, handle, point3d…). */
  type: number;
  value?: unknown;
}

export interface Base14Base {
  main: BitReader;
  text: TextCursor;
  /** Mapped TCH base version (14). */
  baseVersion: number;
  /** T30 save format version (21 for T30 V1.0). */
  saveVersion: number;
  /** Mode recovered from the Layout2Wcs GUID. */
  mode: number;
  scale: number;
  angle: number;
  flags: number;
  /** TEntityFields table entries in stream order. */
  fields: readonly Base14Field[];
  /** `TDBXDATAMAP` entries in stream order. */
  map: readonly Base14MapEntry[];
}

/**
 * Reader for one base-14 record, positioned after the shared TEntityBase
 * header. Class readers use `main`/`text` directly and the decryption helpers
 * for the writer's encrypted text fields.
 */
export class Base14Reader implements Base14Base {
  readonly main: BitReader;
  readonly text: TextCursor;
  readonly baseVersion: number;
  readonly saveVersion: number;
  readonly mode: number;
  readonly scale: number;
  readonly angle: number;
  readonly flags: number;
  readonly fields: readonly Base14Field[];
  readonly map: readonly Base14MapEntry[];
  private readonly base: number;
  private readonly key: number;

  constructor(
    main: BitReader,
    text: TextCursor,
    baseVersion: number,
    saveVersion: number,
    mode: number,
    encryption: Base14Encryption,
    scale: number,
    angle: number,
    flags: number,
    fields: readonly Base14Field[] = [],
    mapEntries: readonly Base14MapEntry[] = [],
  ) {
    this.main = main;
    this.text = text;
    this.baseVersion = baseVersion;
    this.saveVersion = saveVersion;
    this.mode = mode;
    this.scale = scale;
    this.angle = angle;
    this.flags = flags;
    this.fields = fields;
    this.map = mapEntries;
    this.base = encryption.base;
    this.key = encryption.key;
  }

  /** Read one plain text-stream string (field labels, GUIDs, soft mode). */
  nextPlain(): string {
    return this.text.next();
  }

  /**
   * Read and decrypt one TgDataEncrypt string.
   *
   * Save version 21 transforms each input string by inserting two decimal
   * digits (at positions 1 and 0) and reversing it into the encrypted character
   * stream. The inverse drops the two inserted digits after un-reversing.
   */
  nextString(): string {
    return this.decodeString(this.text.next(), this.base, this.key);
  }

  /**
   * Read and decrypt one TgDataEncrypt string with an explicit encryption mode.
   *
   * Nested shared bases (for example `TLabelStyle` inside `THDbEquipment`)
   * pass mode 0 to `TDReadItem<TgDataEncrypt>`, not the enclosing record mode.
   */
  nextStringForMode(mode: number): string {
    const encryption = base14Encryption(mode);
    return this.decodeString(this.text.next(), encryption.base, encryption.key);
  }

  private decodeString(raw: string, base: number, key: number): string {
    return decodeBase14String(raw, base, key);
  }

  /** Read one encrypted formatted double. */
  nextDouble(): number {
    const value = Number(this.nextString());
    if (!Number.isFinite(value)) throw new Error('vendor.tch.base14_number');
    return value;
  }

  /** Read one encrypted formatted double with an explicit encryption mode. */
  nextDoubleForMode(mode: number): number {
    const value = Number(this.nextStringForMode(mode));
    if (!Number.isFinite(value)) throw new Error('vendor.tch.base14_number');
    return value;
  }

  /** Read one encrypted formatted integer (byte/short/long all format as text). */
  nextInt(): number {
    const text = this.nextString();
    if (!/^-?\d+$/.test(text)) throw new Error('vendor.tch.base14_number');
    const value = Number(text);
    if (!Number.isSafeInteger(value)) throw new Error('vendor.tch.base14_number');
    return value;
  }

  /** Read one encrypted formatted integer with an explicit encryption mode. */
  nextIntForMode(mode: number): number {
    const text = this.nextStringForMode(mode);
    if (!/^-?\d+$/.test(text)) throw new Error('vendor.tch.base14_number');
    const value = Number(text);
    if (!Number.isSafeInteger(value)) throw new Error('vendor.tch.base14_number');
    return value;
  }
}

function isDigit(value: number): boolean {
  return value >= 48 && value <= 57;
}

/** Decode one encrypted base-14 string with an explicit base/key pair. */
export function decodeBase14String(raw: string, base: number, key: number): string {
  if (raw.length === 0) return '';
  if (raw.length % 2 !== 0) throw new Error('vendor.tch.base14_encoding');
  const count = raw.length / 2;
  const bytes = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    const high = raw.charCodeAt(index * 2) - base;
    const low = raw.charCodeAt(index * 2 + 1) - base;
    if (high < 0 || high > 9 || low < 0 || low > 25) {
      throw new Error('vendor.tch.base14_encoding');
    }
    bytes[index] = ((high * 26 + low) ^ key) & 0xff;
  }
  // The writer inserted two decimal digits before reversing.
  const source = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) source[index] = bytes[count - 1 - index];
  if (source.length < 3) throw new Error('vendor.tch.base14_encoding');
  if (!isDigit(source[0]) || !isDigit(source[2])) {
    throw new Error('vendor.tch.base14_encoding');
  }
  let value = String.fromCharCode(source[1]);
  for (let index = 3; index < source.length; index += 1) {
    value += String.fromCharCode(source[index]);
  }
  return value;
}

/**
 * Open a base-14 record and consume the shared TEntityBase header.
 *
 * The header order mirrors `TEntityBase::dwgInFields`: two main-stream version
 * bytes, the Layout2Wcs GUID text, the random ushort, scale, angle, flags and
 * soft-pointer lists, the main-stream TEntityFields count, the XDataMap block,
 * the soft-mode UUID text and the trailing mode byte. An unknown property or
 * TEntity field payload is refused instead of guessed.
 */
export function openBase14(record: VendorRecord): Base14Reader {
  const streams = openT20Streams(record);
  const { main, text } = streams;

  const baseVersion = main.readByte();
  if (baseVersion !== 14) throw new Error('vendor.tch.base14_version');
  const saveVersion = main.readByte();
  if (saveVersion < 21) throw new Error('vendor.tch.base14_version');

  const guid = decodeBase14Guid(text.next());
  const mode = base14ModeFromGuid(guid);
  if (mode < 0 || mode > 255) throw new Error('vendor.tch.base14_mode');
  const encryption = base14Encryption(mode);

  const peek = new Base14Reader(
    main, text, baseVersion, saveVersion, mode, encryption, 0, 0, 0,
  );
  const [scale, angle, flags, fields, mapEntries] = readCommonHeader(peek, baseVersion, main);
  return new Base14Reader(
    main, text, baseVersion, saveVersion, mode, encryption, scale, angle, flags,
    fields, mapEntries,
  );
}

function readCommonHeader(
  readerContext: Base14Reader,
  baseVersion: number,
  main: BitReader,
): [number, number, number, Base14Field[], Base14MapEntry[]] {
  // Base version > 12 writes the random ushort before the scale.
  if (baseVersion > 0x0c) readerContext.nextInt();
  const scale = readerContext.nextDouble();
  const angle = readerContext.nextDouble();
  const flags = readerContext.nextInt();
  if ((flags & 1) !== 0) {
    let count = readerContext.nextInt();
    if (baseVersion > 6) count -= 5;
    if (count < 0 || count > 1024) throw new Error('vendor.tch.base14_layout');
    // Soft pointer ids live in the handle stream; this reader ignores them.
  }
  if ((flags & 2) !== 0) {
    let count = readerContext.nextInt();
    if (baseVersion > 6) count -= 3;
    if (count < 0 || count > 1024) throw new Error('vendor.tch.base14_layout');
  }
  let fields: Base14Field[] = [];
  if (baseVersion > 4) {
    fields = readEntityFields(main, readerContext.text);
  }
  let mapEntries: Base14MapEntry[] = [];
  if (baseVersion > 5) mapEntries = readXDataMap(readerContext, main);
  if (baseVersion > 7) readerContext.nextPlain(); // soft-mode UUID text
  if (baseVersion >= 10) readerContext.nextInt();
  return [scale, angle, flags, fields, mapEntries];
}

/**
 * Read a `TEntityFields` table (`TEntityFields::DwgIn`).
 *
 * Every entry has a plain text name, a BitShort type code and a type-specific
 * value. Boolean values (type 0) are one bit; doubles are BitDoubles; point2d
 * values are two raw doubles and point3d values are three BitDoubles. Handle
 * types 0xce…0xd2 live in the handle stream (not consumed here). Unknown
 * types are refused instead of guessed.
 */
function readEntityFields(main: BitReader, text: TextCursor): Base14Field[] {
  const count = main.readBitLong();
  if (count < 0 || count > 4096) throw new Error('vendor.tch.base14_layout');
  const fields: Base14Field[] = [];
  for (let index = 0; index < count; index += 1) {
    const name = text.next();
    const type = main.readBitShort();
    if (type < 0 || type > 0xffff) throw new Error('vendor.tch.base14_fields');
    let value: unknown;
    switch (type) {
      case 0:
        value = main.readBit() !== 0;
        break;
      case 1:
      case 2:
      case 3:
        value = main.readByte();
        break;
      case 4:
      case 5:
        value = main.readBitShort();
        break;
      case 6:
      case 7:
        value = main.readBitLong();
        break;
      case 100:
        value = readEntityFields(main, text);
        break;
      case 0x65:
        value = text.next();
        break;
      case 200:
        value = main.readBitDouble();
        break;
      case 0xc9:
        value = [main.readRawDouble(), main.readRawDouble()];
        break;
      case 0xca:
        value = main.read3BitDouble();
        break;
      case 0xce:
      case 0xcf:
      case 0xd0:
      case 0xd1:
      case 0xd2:
        // Handle-valued entry: the slot lives in the handle stream.
        break;
      default:
        throw new Error('vendor.tch.base14_fields');
    }
    fields.push({ name, type, value });
  }
  return fields;
}

/** Consume the `TDBXDATAMAP_BLOCK_BEGIN_` … `_END_` block. */
function readXDataMap(context: Base14Reader, main: BitReader): Base14MapEntry[] {
  let guard = 0;
  for (;;) {
    if (context.nextPlain().toLowerCase() === MAP_BEGIN) break;
    if (++guard > 64) throw new Error('vendor.tch.base14_xdata');
  }
  const entries: Base14MapEntry[] = [];
  for (;;) {
    const key = context.nextPlain();
    if (key.toLowerCase() === MAP_END) break;
    if (entries.length >= 4096) throw new Error('vendor.tch.base14_xdata');
    const type = main.readBitLong();
    switch (type) {
      case 3:
        entries.push({ key, type, value: main.readBitLong() });
        break;
      case 5:
        entries.push({ key, type, value: main.readBitDouble() });
        break;
      case 8:
      case 0x4009:
        entries.push({ key, type, value: context.nextPlain() });
        break;
      case 0x13:
      case 0x15:
        // Handle-stream slots; this reader never consumes the handle stream.
        entries.push({ key, type });
        break;
      case 0x4005:
      case 0x4006:
      case 0x4007:
      case 0x4008:
        entries.push({ key, type, value: main.read3BitDouble() });
        break;
      default:
        throw new Error('vendor.tch.base14_xdata');
    }
  }
  return entries;
}

/**
 * Read the filer's `writePoint3d` payload (three BitDoubles) and undo the
 * base-14 TCH coordinate rotation.
 *
 * For save version >= 17 `TDWritePoint3d` passes `{ y, z, x }` to the filer and
 * `TDReadPoint3d` restores `{ x, y, z }`; older versions keep the original
 * order.
 */
export function readBase14Point3d(main: BitReader, saveVersion: number): Point3 {
  const first = main.readBitDouble();
  const second = main.readBitDouble();
  const third = main.readBitDouble();
  if (saveVersion >= 17) return { x: third, y: first, z: second };
  return { x: first, y: second, z: third };
}

/**
 * Read the filer's `writePoint2d` payload (two raw doubles) and undo the
 * base-14 TCH `{ y, x }` rotation added by `TDWritePoint2d`.
 */
export function readBase14Point2d(main: BitReader, saveVersion: number): { x: number; y: number } {
  const first = main.readRawDouble();
  const second = main.readRawDouble();
  if (saveVersion >= 17) return { x: second, y: first };
  return { x: first, y: second };
}

/** Common `TDbSymbWithText` fields as serialized by the T30 version 4 branch. */
export interface Base14SymbolBase {
  /** Symbol base class version (T30 writes 4). */
  symbolVersion: number;
  /** Per-class data-version byte written before the encrypted fields. */
  dataVersion: number;
  /** Text height at `TDbSymbWithText` +0x158. */
  textHeight: number;
  /** Second double at +0x160 (rotation / leader angle for the symbol classes). */
  angle: number;
  /** Text color short at +0x170. */
  textColor: number;
}

/**
 * Read the shared `TDbSymbWithText` base for a base-14 record.
 *
 * `TDbSymbWithText::dwgInFields` adds the class version (4 in the T30
 * save-version-21 branch), a data-version byte and then encrypted values:
 * two doubles (+0x158 text height, +0x160 second double) and one short
 * (+0x170 text color). The two object-id fields (+0x150 text style and
 * +0x168 text layer) live in the handle stream and are not consumed here.
 * Versions 1…3 use the plain base-6 layout handled by `readSymbolBase6`.
 */
export function readBase14SymbolBase(stream: Base14Reader): Base14SymbolBase {
  const symbolVersion = stream.main.readByte();
  if (symbolVersion !== 4) throw new Error('vendor.tch.base14_symbol_version');
  const dataVersion = stream.main.readByte();
  if (dataVersion < 17) throw new Error('vendor.tch.base14_symbol_version');
  const textHeight = stream.nextDouble();
  const angle = stream.nextDouble();
  const textColor = stream.nextInt();
  if (!Number.isFinite(textHeight) || !Number.isFinite(angle) ||
      !Number.isInteger(textColor) || textColor < 0 || textColor > 256) {
    throw new Error('vendor.tch.base14_symbol_fields');
  }
  return { symbolVersion, dataVersion, textHeight, angle, textColor };
}
