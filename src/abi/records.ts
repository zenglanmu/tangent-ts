// Records frame (`YAND`) parsing: stream slices and skip-bit validation.

import type { VendorRecord, VendorXData } from './types.ts';
import { decode } from '../index.ts';
import { XDATA_MAGIC, abiVersion } from './constants.ts';

const UTF8 = new TextDecoder();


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
  if (offset !== view.byteLength) {
    if (offset + 4 > view.byteLength || u32(view, offset) !== XDATA_MAGIC) {
      throw new Error('vendor.trailing_bytes');
    }
    parseXData(view, offset, records);
  }
  return records;
}


/**
 * Optional XDATA trailer appended after the record list.
 *
 * The record body layout is unchanged, so frames without the trailer (older
 * fixtures and hosts) parse exactly as before. A frame that carries XDATA ends
 * with this section and nothing after it.
 */
function parseXData(view: DataView, start: number, records: VendorRecord[]): void {
  let offset = start;
  if (u32(view, offset) !== XDATA_MAGIC) throw new Error('vendor.trailing_bytes');
  offset += 4;
  if (offset + 8 > view.byteLength) throw new Error('vendor.truncated');
  const abi = u32(view, offset); offset += 4;
  if (abi !== abiVersion) throw new Error(`vendor.unsupported_abi: ${abi}`);
  const entryCount = u32(view, offset); offset += 4;
  const byHandle = new Map<bigint, VendorRecord>();
  for (const record of records) {
    if (!byHandle.has(record.handle)) byHandle.set(record.handle, record);
  }
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (offset + 12 > view.byteLength) throw new Error('vendor.truncated');
    const handle = view.getBigUint64(offset, true); offset += 8;
    const groupCount = u32(view, offset); offset += 4;
    const record = byHandle.get(handle);
    if (!record) throw new Error('vendor.xdata_unknown_handle');
    if (record.xdata !== undefined) throw new Error('vendor.xdata_duplicate_handle');
    if (groupCount > 256) throw new Error('vendor.xdata_too_many_groups');
    const groups: VendorXData[] = [];
    for (let group = 0; group < groupCount; group += 1) {
      const application = readString(view, offset); offset = application.offset;
      if (offset + 4 > view.byteLength) throw new Error('vendor.truncated');
      const stringCount = u32(view, offset); offset += 4;
      if (stringCount > 4096) throw new Error('vendor.xdata_too_many_strings');
      const strings: string[] = [];
      for (let index = 0; index < stringCount; index += 1) {
        const item = readString(view, offset); offset = item.offset;
        strings.push(item.value);
      }
      groups.push({ application: application.value, strings });
    }
    record.xdata = groups;
  }
  if (offset !== view.byteLength) throw new Error('vendor.trailing_bytes');
}


function readString(view: DataView, offset: number): { value: string; offset: number } {
  const length = u32(view, offset); offset += 4;
  if (offset + length > view.byteLength) throw new Error('vendor.truncated');
  const value = UTF8.decode(new Uint8Array(view.buffer, view.byteOffset + offset, length));
  return { value, offset: offset + length };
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
