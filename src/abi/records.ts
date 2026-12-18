// Records frame (`YAND`) parsing: stream slices and skip-bit validation.

import type { VendorRecord } from './types.ts';
import { decode } from '../index.ts';


/** Read one u32 at `offset`, demanding that the frame contains it. */
export function u32(view: DataView, offset: number): number {
  if (offset + 4 > view.byteLength) throw new Error('vendor.truncated');
  return view.getUint32(offset, true);
}


/** Walk the v2 record list, validating every length before advancing. */
export function parseRecords(view: DataView, start: number, count: number): VendorRecord[] {
  const records: VendorRecord[] = [];
  let offset = start;
  for (let index = 0; index < count; index += 1) {
    if (offset + 2 > view.byteLength) throw new Error('vendor.truncated');
    const classNameLength = view.getUint16(offset, true); offset += 2;
    if (offset + classNameLength > view.byteLength) throw new Error('vendor.truncated');
    const className = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + offset, classNameLength));
    offset += classNameLength;
    if (offset + 13 > view.byteLength) throw new Error('vendor.truncated');
    const dwgVersion = view.getUint32(offset, true);
    const source = view.getUint8(offset + 4);
    offset += 5; // dwg_version u32 + source u8
    const handle = view.getBigUint64(offset, true); offset += 8;
    const main = readStream(view, offset); offset = main.offset;
    const text = readStream(view, offset); offset = text.offset;
    const handleStream = readStream(view, offset); offset = handleStream.offset;
    const mainSkipBits = u32(view, offset); offset += 4;
    const textSkipBits = u32(view, offset); offset += 4;
    const handleSkipBits = u32(view, offset); offset += 4;
    const referenceCount = u32(view, offset); offset += 4;
    if (offset + referenceCount * 8 > view.byteLength) throw new Error('vendor.truncated');
    offset += referenceCount * 8;
    if (mainSkipBits > main.bits || textSkipBits > text.bits || handleSkipBits > handleStream.bits) {
      throw new Error('vendor.truncated');
    }
    records.push({
      className, handle, dwgVersion, source, referenceCount,
      main: main.bytes, mainBits: main.bits, text: text.bytes, textBits: text.bits,
      handleStream: handleStream.bytes, handleBits: handleStream.bits,
      mainSkipBits, textSkipBits, handleSkipBits,
    });
  }
  if (offset !== view.byteLength) throw new Error('vendor.trailing_bytes');
  return records;
}


export interface StreamSlice { bytes: Uint8Array; bits: number; offset: number }


/** Read `bits, byte_length, bytes` and return the next offset. */
export function readStream(view: DataView, offset: number): StreamSlice {
  const bits = u32(view, offset);
  const byteLength = u32(view, offset + 4);
  offset += 8;
  if (offset + byteLength > view.byteLength) throw new Error('vendor.truncated');
  if (bits > byteLength * 8) throw new Error('vendor.truncated');
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, byteLength);
  return { bytes, bits, offset: offset + byteLength };
}
