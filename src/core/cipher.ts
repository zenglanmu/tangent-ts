// T30 protected ("cipher") class bodies, base versions 9…14.
//
// A plain T20 object starts with base 6…8 and stores its fields directly. T30
// can additionally protect the whole class body: the wall record in the real
// fixtures already shows the primitive this module generalises — an 84-byte
// geometry block preceded by a **mark** byte and a **key** byte, decoded with
// the same two steps the official writer applies:
//
//   mark 7: swap the two nibbles of every byte, then XOR with the key
//   mark 8: XOR with the key
//   mark 9: XOR with the key
//
// The cipher form wraps the same transformation around the class body. The
// plaintext inside is an ordinary base-6…8 body, so the rest of the decoder
// stack (base header, property table, class readers) is unchanged once the
// body is unprotected.
//
// Two framings are accepted because both are observed shapes in T30 streams:
//
//   version(byte) mark(byte) key(byte) length(BitLong, bytes)  protected…
//   version(byte) mark(byte) key(byte) length(BitLong, bits)   protected…
//
// A candidate framing is only accepted when the unprotected body starts with a
// valid base header (version 6…8 and a finite scale). Anything else is refused
// with `vendor.tch.cipher_layout` — the body is never rendered from partially
// decoded bytes.

import { reader } from './bit-reader.ts';
import type { BitReader } from './bit-reader.ts';

/** First and last protected base versions. */
export const CIPHER_BASE_MIN = 9;
export const CIPHER_BASE_MAX = 14;

/** Largest protected body accepted from one record (matches the stream cap). */
const MAX_PROTECTED_BYTES = 16 * 1024 * 1024;

/** `true` for a base version that marks a protected body. */
export function isCipherBase(version: number): boolean {
  return version >= CIPHER_BASE_MIN && version <= CIPHER_BASE_MAX;
}

/** `true` for the protection marks used by the official writer. */
export function isProtectionMark(mark: number): boolean {
  return mark === 7 || mark === 8 || mark === 9;
}

/**
 * Unprotect `bytes` in place with the official mark/key transformation.
 *
 * The same routine decodes the 84-byte wall geometry block and a full cipher
 * body, so the two paths can never drift.
 */
export function unprotectBytes(bytes: Uint8Array, mark: number, key: number): void {
  if (!isProtectionMark(mark)) throw new Error('vendor.tch.cipher_protection');
  for (let index = 0; index < bytes.length; index += 1) {
    let value = bytes[index];
    if (mark === 7) value = ((value << 4) | (value >>> 4)) & 0xff;
    bytes[index] = value ^ key;
  }
}

/** One accepted protected body: the plaintext reader plus its provenance. */
export interface CipherBody {
  /** Protected base version (9…14). */
  version: number;
  mark: number;
  key: number;
  /** Plaintext bytes (a copy; the record streams are never mutated). */
  bytes: Uint8Array;
  bits: number;
  framing: 'bytes' | 'bits' | 'remaining';
}

/**
 * Read a protected class body from a positioned main-stream reader.
 *
 * The reader is left just past the protected payload of the accepted framing.
 * On refusal the reader position is unspecified; callers treat the record as
 * unsupported.
 */
export function readCipherBody(main: BitReader): CipherBody {
  const version = main.readByte();
  if (!isCipherBase(version)) throw new Error('vendor.tch.cipher_layout');
  const mark = main.readByte();
  if (!isProtectionMark(mark)) throw new Error('vendor.tch.cipher_protection');
  const key = main.readByte();

  const attempt = (framing: CipherBody['framing'], bits: number): CipherBody | null => {
    if (bits <= 0 || bits > MAX_PROTECTED_BYTES * 8 || bits > main.remaining) return null;
    const length = Math.floor(bits / 8);
    if (length <= 0) return null;
    const bytes = new Uint8Array(length);
    for (let index = 0; index < length; index += 1) bytes[index] = main.readByte();
    unprotectBytes(bytes, mark, key);
    const bodyBits = length * 8;
    if (!looksLikePlainBase(bytes, bodyBits)) return null;
    return { version, mark, key, bytes, bits: bodyBits, framing };
  };

  // Framing 1: BitLong byte length.
  const firstStart = main.position;
  const bytesLength = main.readBitLong();
  const byBytes = attempt('bytes', bytesLength * 8);
  if (byBytes) return byBytes;

  // Framing 2: BitLong bit length.
  main.position = firstStart;
  const bitLength = main.readBitLong();
  const byBits = attempt('bits', bitLength);
  if (byBits) return byBits;

  // Framing 3: the rest of the main stream is the protected payload.
  main.position = firstStart;
  const remainingBits = Math.floor(main.remaining / 8) * 8;
  const byRest = attempt('remaining', remainingBits);
  if (byRest) return byRest;

  throw new Error('vendor.tch.cipher_layout');
}

/** `true` when the plaintext starts with a plausible base 6…8 header. */
export function looksLikePlainBase(bytes: Uint8Array, bits: number): boolean {
  if (bits < 8 || bytes.length === 0) return false;
  try {
    const body = reader(bytes, bits, 0);
    const version = body.readByte();
    if (version < 6 || version > 8) return false;
    const scale = body.readBitDouble();
    return Number.isFinite(scale) && Math.abs(scale) <= 1e9;
  } catch {
    return false;
  }
}
