// Shared plain TCH base header helpers.
//
// Ported from MiniCAD `ReadTchBase` / `ReadSymbolBase`: base versions 6…8,
// the field bag and the shared `TDBXDATAMAP` block. Everything goes through
// `openT20Streams`, so R2004 records read their strings inline from the main
// stream and R2007+ records use the UTF-16 text stream. The map block is
// consumed here (when present); class decoders start at their own labels and
// never have to skip a sentinel.
import { openT20Streams, readT20Base } from './t20.ts';
import type { T20Streams, TextCursor, XDataMap } from './t20.ts';
import type { VendorRecord } from '../abi/types.ts';

/** Base header fields every class body shares. */
export interface TchBase6 {
  /** Base version (6…8). */
  version: number;
  /** Drawing scale (for example 100). */
  scale: number;
  /** Handle-stream slots the base already consumed. */
  handles: number;
  /** Text-stream strings the base referenced. */
  texts: number;
  /** The shared map block (usually empty; R2004 HVAC stores its class map here). */
  map: XDataMap;
}

/** Parse the base header and return the slots it referenced. */
export function readBase6(streams: T20Streams): TchBase6 {
  const base = readT20Base(streams);
  if (!Number.isFinite(base.scale) || base.scale <= 0) {
    throw new Error('vendor.tch.invalid_scale');
  }
  return base;
}

/** `ReadTchSymbolBase`: base plus the symbol text height and extra handles. */
export interface SymbolBase6 extends TchBase6 {
  symbolVersion: number;
  textHeight: number;
}

export function readSymbolBase6(streams: T20Streams): SymbolBase6 {
  const base = readBase6(streams);
  const main = streams.main;
  const symbolVersion = main.readByte();
  if (symbolVersion < 1 || symbolVersion > 3) {
    throw new Error('vendor.tch.symbol_base_version');
  }
  const textHeight = main.readBitDouble();
  let handles = base.handles + 1;
  if (symbolVersion >= 2) {
    main.readBitDouble();
    handles += 1;
  }
  if (symbolVersion > 2) main.readBitShort();
  if (!Number.isFinite(textHeight) || textHeight <= 0) {
    throw new Error('vendor.tch.invalid_text_height');
  }
  return { ...base, symbolVersion, textHeight, handles };
}

/** Record streams for one decoder run. */
export function openRecord(record: VendorRecord): T20Streams {
  return openT20Streams(record);
}

/**
 * Cursor over a class's own strings.
 *
 * The shared map block was already consumed by `readBase6`, so `next()` returns
 * the first class label directly (or `''` when the stream has no more strings).
 */
export class ClassText {
  private readonly cursor: TextCursor;

  constructor(cursor: TextCursor) {
    this.cursor = cursor;
  }

  next(): string {
    if (this.cursor.reader.remaining < 8) return '';
    return this.cursor.next();
  }
}
