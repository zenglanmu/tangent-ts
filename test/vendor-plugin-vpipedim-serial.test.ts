// TCH_VPIPEDIM linked-pipe serial: records-frame XDATA trailer -> label suffix
// and semantics-row round trip.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, extractSemantics } from '../src/index.ts';
import { parseRecords } from '../src/abi/records.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive, VendorRecord } from '../src/abi/types.ts';
import { decodeSemanticsFrame, encodeSemanticsFrame, SEMANTICS_REQUEST_MAGIC } from '../src/semantics/index.ts';
import type { SemanticsRow } from '../src/semantics/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';
import type { SyntheticRecord } from './vendor-plugin-fixtures.ts';

function writeInlineText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) writer.byte(value.charCodeAt(index) & 0xff);
}

function writeHandle(writer: BitWriter, value: bigint): void {
  const bytes: number[] = [];
  for (let temp = value; temp > 0n; temp >>= 8n) bytes.unshift(Number(temp & 0xffn));
  writer.byte(bytes.length);
  for (const byte of bytes) writer.byte(byte);
}

function vpipeDimRecord(handle: bigint, label: string, handleSlots: bigint[]) {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.byte(3);
  main.bitDouble(3.5); main.bitDouble(0); main.bitShort(7);
  main.byte(1);
  main.bitShort(0); main.bitShort(0);
  // start (0,0,0), turn (100,0,0), direction (1,0,0)
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(50); main.bitDouble(0);
  writeInlineText(main, label);
  const handles = new BitWriter();
  for (const slot of handleSlots) writeHandle(handles, slot);
  return makeRecord('TCH_VPIPEDIM', handle, main, { dwgVersion: 1015, handle: handles });
}

function pipeRecord(handle: bigint, serial?: string) {
  return makeRecord('TCH_PIPE', handle, new BitWriter(), {
    dwgVersion: 1015,
    ...(serial === undefined
      ? {}
      : { xdata: [{ application: 'PIPE-SERIAL', strings: [serial] }] }),
  });
}

function textOf(input: ArrayBuffer, handle: bigint): { text: string; diagnostics: string[] } {
  const result = readResultFrame(decode(input));
  const entity = result.entities.find(entry => entry.handle === handle);
  const text = entity?.primitives.find((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  return { text: text?.text ?? '', diagnostics: result.diagnostics };
}

function fixtureFrame(file: string, cls: string, handle: string): ArrayBuffer {
  const text = fs.readFileSync(new URL(`../fixtures/frames/${file}.frames.txt`, import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME ${cls} ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing ${cls} ${handle} in ${file}`);
}

function asSynthetic(record: VendorRecord): SyntheticRecord {
  assert.equal(record.referenceCount ?? 0, 0);
  return {
    className: record.className,
    handle: record.handle,
    dwgVersion: record.dwgVersion,
    source: record.source ?? 0,
    main: record.main,
    mainBits: record.mainBits,
    text: record.text,
    textBits: record.textBits,
    handleStream: record.handleStream,
    handleBits: record.handleBits,
    mainSkipBits: record.mainSkipBits,
    textSkipBits: record.textSkipBits,
    handleSkipBits: record.handleSkipBits,
    references: [],
    ...(record.xdata ? {
      xdata: record.xdata.map(group => ({ application: group.application, strings: [...group.strings] })),
    } : {}),
  };
}

function combinedFrame(parts: ArrayBuffer[]): ArrayBuffer {
  const records: SyntheticRecord[] = [];
  for (const part of parts) {
    const view = new DataView(part);
    const count = view.getUint32(24, true);
    assert.equal(count, 1);
    records.push(...parseRecords(view, 28, count).map(asSynthetic));
  }
  return buildRecordsFrame(11n, 12n, records);
}

test('TCH_VPIPEDIM appends the linked pipe PIPE-SERIAL from the XDATA trailer', () => {
  const input = buildRecordsFrame(1n, 2n, [
    vpipeDimRecord(0x5704n, 'XL', [0n, 0n, 0x5703n]),
    pipeRecord(0x5703n, '1'),
  ]);
  const { text, diagnostics } = textOf(input, 0x5704n);
  assert.equal(text, 'XL-1');
  assert.ok(!diagnostics.some(line => line.includes('vendor.tch.vpipedim_pipe_serial_pending')));
});

test('TCH_VPIPEDIM mep real pairs match native XL-1 / XL-3 / XL-4 labels', () => {
  const pairs: [string, string, string][] = [
    ['5704', '5703', 'XL-1'],
    ['5795', '5794', 'XL-3'],
    ['57c1', '57c0', 'XL-4'],
  ];
  for (const [dim, pipe, expected] of pairs) {
    const input = combinedFrame([
      fixtureFrame('mep', 'TCH_VPIPEDIM', dim),
      fixtureFrame('mep', 'TCH_PIPE', pipe),
    ]);
    const { text, diagnostics } = textOf(input, BigInt(`0x${dim}`));
    assert.equal(text, expected);
    assert.ok(!diagnostics.some(line => line.includes('vendor.tch.vpipedim_pipe_serial_pending')));
  }
});

test('TCH_VPIPEDIM keeps the stored label and pending reason without serial XDATA', () => {
  const input = buildRecordsFrame(3n, 4n, [
    vpipeDimRecord(0x5704n, 'XL', [0n, 0n, 0x5703n]),
    pipeRecord(0x5703n),
  ]);
  const { text, diagnostics } = textOf(input, 0x5704n);
  assert.equal(text, 'XL');
  assert.ok(diagnostics.some(line => line.includes('vendor.tch.vpipedim_pipe_serial_pending')));
});

test('TCH_VPIPEDIM semantics row persists pipeSerial and the pipe reference', () => {
  const input = buildRecordsFrame(5n, 6n, [
    vpipeDimRecord(0x5704n, 'XL', [0n, 0n, 0x5703n]),
    pipeRecord(0x5703n, '4'),
  ]);
  const yane = extractSemantics(input);
  const request = yane.slice(0);
  new DataView(request).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  const decoded = decodeSemanticsFrame(request);
  const row = decoded.rows.find(entry => entry.row.class === 'TCH_VPIPEDIM')?.row;
  assert.ok(row);
  assert.equal(row.params.pipeSerial, '4');
  assert.deepEqual(row.refs, [{ role: 'pipe', handle: '5703', kind: 'entity' }]);
  const yans = encodeSemanticsFrame(decoded.token, decoded.generation, decoded.rows.map(entry => ({
    key: entry.key, sourceHandle: entry.sourceHandle, row: entry.row as SemanticsRow,
  })));
  new DataView(yans).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  const reopened = textOf(yans, 0x5704n);
  assert.equal(reopened.text, 'XL-4');
  assert.ok(!reopened.diagnostics.some(line => line.includes('vendor.tch.vpipedim_pipe_serial_pending')));
});

test('records frame XDATA trailer validates its entries', () => {
  const pipe = pipeRecord(0x5703n, '1');
  const frame = buildRecordsFrame(7n, 8n, [pipe]);
  assert.equal(textOf(frame, 0x5703n).text, '');
  const bytes = new Uint8Array(frame);
  const withTrailing = new Uint8Array(bytes.byteLength + 1);
  withTrailing.set(bytes);
  assert.throws(() => decode(withTrailing.buffer), /vendor\.trailing_bytes/);

  const dim = vpipeDimRecord(0x5704n, 'XL', [0n]);
  const frameWithOtherHandle = buildRecordsFrame(9n, 10n, [pipe, dim]);
  const view = new DataView(frameWithOtherHandle);
  const marker = new Uint8Array(view.buffer);
  // Locate the trailer handle and change it to a record absent from the frame.
  const magic = new Uint8Array(new Uint32Array([0x58444159]).buffer);
  let at = -1;
  for (let index = 0; index + 4 <= marker.length; index += 1) {
    if (magic.every((value, offset) => marker[index + offset] === value)) { at = index; break; }
  }
  assert.ok(at > 0);
  view.setBigUint64(at + 12, 0xdeadbeefn, true);
  assert.throws(() => decode(frameWithOtherHandle), /vendor\.xdata_unknown_handle/);
});
