// Contract tests for the universal TCH property table, T30 protected bodies
// and the multi-view pass. Synthetic records only.

import assert from 'node:assert/strict';
import test from 'node:test';

import { decode, decodeView, extractSemantics } from '../../../plugins/tch/src/index.ts';
import {
  SEMANTICS_REQUEST_MAGIC,
  decodeSemanticsFrame,
  encodeSemanticsFrame,
} from '../../../plugins/tch/src/semantics/index.ts';
import type { SemanticsRow } from '../../../plugins/tch/src/semantics/index.ts';
import {
  BitWriter,
  buildRecordsFrame,
  makeRecord,
  wallWriter,
} from './vendor-plugin-fixtures.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface Row {
  key: bigint;
  sourceHandle: bigint;
  row: SemanticsRow;
}

function rows(frame: ArrayBuffer): Row[] {
  const decoded = decodeSemanticsFrame(setMagic(frame, SEMANTICS_REQUEST_MAGIC));
  return decoded.rows.map(entry => ({
    key: entry.key,
    sourceHandle: entry.sourceHandle,
    row: entry.row,
  }));
}

function setMagic(frame: ArrayBuffer, magic: number): ArrayBuffer {
  const copy = frame.slice(0);
  new DataView(copy).setUint32(0, magic, true);
  return copy;
}

function yansFrom(rowsIn: readonly Row[]): ArrayBuffer {
  return setMagic(encodeSemanticsFrame(11n, 12n, rowsIn.map(entry => ({
    key: entry.key,
    sourceHandle: entry.sourceHandle,
    row: entry.row,
  }))), SEMANTICS_REQUEST_MAGIC);
}

interface TextEntry {
  name: string;
  type: number;
  text?: string;
  number?: number;
  point?: [number, number, number];
}

/** Plain base 6 header with a two-item field bag (name → value). */
function baseWithBag(entries: readonly TextEntry[]): { main: BitWriter; text: BitWriter } {
  const main = new BitWriter();
  const text = new BitWriter();
  main.byte(6);
  main.bitDouble(100);
  main.bitDouble(0);
  main.byte(0);
  main.bitLong(entries.length);
  for (const entry of entries) {
    writeText(text, entry.name);
    main.bitLong(entry.type);
    if (entry.type === 0x65) writeText(text, entry.text ?? '');
    else if (entry.type === 200) main.bitDouble(entry.number ?? 0);
    else if (entry.type === 0xcc) {
      for (const value of entry.point ?? [0, 0, 0]) main.bitDouble(value);
    } else throw new Error(`unsupported synthetic type ${entry.type}`);
  }
  return { main, text };
}

function writeText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    writer.byte(code & 0xff);
    writer.byte((code >>> 8) & 0xff);
  }
}

interface ParsedResult {
  status: number;
  applied: number;
  diagnostics: string[];
  entities: Array<{ handle: bigint; primitives: Array<{ kind: number; points: Array<{ x: number; y: number; z: number }> }> }>;
}

function parseResult(frame: ArrayBuffer): ParsedResult {
  const view = new DataView(frame);
  const status = view.getUint32(24, true);
  const applied = view.getUint32(28, true);
  const diagnosticCount = view.getUint32(32, true);
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  let offset = 36;
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true);
    diagnostics.push(decoder.decode(new Uint8Array(frame, offset + 2, length)));
    offset += 2 + length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: ParsedResult['entities'] = [];
  for (let index = 0; index < entityCount; index += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedResult['entities'][number]['primitives'] = [];
    for (let p = 0; p < primitiveCount; p += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const count = view.getUint32(offset, true);
        offset += 4;
        const points: Array<{ x: number; y: number; z: number }> = [];
        for (let i = 0; i < count; i += 1) {
          points.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else if (kind === 2) {
        offset += 48;
        primitives.push({ kind, points: [] });
      } else if (kind === 3) {
        offset += 32;
        primitives.push({ kind, points: [] });
      } else if (kind === 4) {
        offset += 49;
        const length = view.getUint16(offset, true);
        offset += 2 + length;
        primitives.push({ kind, points: [] });
      } else {
        offset += 64;
        primitives.push({ kind, points: [] });
      }
    }
    entities.push({ handle, primitives });
  }
  return { status, applied, diagnostics, entities };
}

// ---------------------------------------------------------------------------
// Universal attribute table
// ---------------------------------------------------------------------------

test('a pending class still exposes its full property table', () => {
  const { main, text } = baseWithBag([
    { name: 'Vt0', type: 0xcc, point: [1, 2, 3] },
    { name: 'S0', type: 0x65, text: 'XF-100' },
  ]);
  const record = makeRecord('TCH_SUNANA', 0x700n, main, { text });
  const frame = buildRecordsFrame(21n, 22n, [record]);

  const row = rows(extractSemantics(frame))[0].row;
  assert.equal(row.class, 'TCH_SUNANA');
  assert.equal(row.status, 'partial');
  assert.deepEqual(row.params, {});
  assert.deepEqual(row.attributes, [
    { name: 'Vt0', type: 'point3d', value: [1, 2, 3] },
    { name: 'S0', type: 'text', value: 'XF-100' },
  ]);
  assert.equal(row.source.tch_base, 6);

  const result = parseResult(decode(frame));
  assert.equal(result.status, 1);
  assert.equal(result.applied, 0);
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.no_display: TCH_SUNANA=1')));
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.geometry_pending.general')));
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.geometry_pending: TCH_SUNANA=1')));
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.classes:')));
});

test('a protected body is unprotected before the table is read', () => {
  const { main, text } = baseWithBag([{ name: 'S0', type: 0x65, text: 'R-30' }]);
  const plain = toBytes(main);
  const key = 0x5a;
  const cipher = new BitWriter();
  cipher.byte(9); // protected base version
  cipher.byte(8); // mark: XOR only
  cipher.byte(key);
  cipher.bitLong(plain.length);
  for (const byte of plain) cipher.byte(byte ^ key);
  const record = makeRecord('TCH_RADIATOR', 0x701n, cipher, { text });
  const frame = buildRecordsFrame(23n, 24n, [record]);

  const row = rows(extractSemantics(frame))[0].row;
  assert.equal(row.status, 'partial');
  assert.equal(row.source.protected, true);
  assert.deepEqual(row.attributes, [{ name: 'S0', type: 'text', value: 'R-30' }]);
});

test('a protected body with an unknown mark is refused, not guessed', () => {
  const { main, text } = baseWithBag([]);
  const plain = toBytes(main);
  const cipher = new BitWriter();
  cipher.byte(9);
  cipher.byte(3); // not a protection mark
  cipher.byte(0x11);
  cipher.bitLong(plain.length);
  for (const byte of plain) cipher.byte(byte ^ 0x11);
  const record = makeRecord('TCH_RADIATOR', 0x702n, cipher, { text });
  const row = rows(extractSemantics(buildRecordsFrame(25n, 26n, [record])))[0].row;

  assert.equal(row.status, 'unsupported');
  assert.deepEqual(row.attributes, []);
  assert.ok(row.diagnostics.includes('vendor.tch.cipher_protection'));
});

function toBytes(writer: BitWriter): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(writer.bits.length / 8));
  for (let index = 0; index < writer.bits.length; index += 1) {
    if (writer.bits[index] === 1) bytes[index >>> 3] |= 0x80 >>> (index & 7);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Multi-view pass
// ---------------------------------------------------------------------------

function wallRows(): Row[] {
  const wall = makeRecord('TCH_WALL', 0x800n, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
  }));
  const frame = buildRecordsFrame(31n, 32n, [wall]);
  const imported = extractSemantics(frame);
  // The plugin writes YANE; the host sends YANS. Same rows either way.
  return rows(imported);
}

test('elevation projects wall edges onto the vertical plane', () => {
  const frame = yansFrom(wallRows());
  const result = parseResult(decodeView(frame, 'elevation'));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
  // Box wireframe plus the projected side-face triangulation diagonals.
  assert.equal(result.entities[0].primitives[0].points.length, 28);
  // View primitives live in the view plane: the screen height is `y`.
  const heights = new Set<number>();
  for (const entity of result.entities) {
    for (const primitive of entity.primitives) {
      for (const point of primitive.points) heights.add(point.y);
    }
  }
  assert.deepEqual([...heights].sort((a, b) => a - b), [0, 3]);
});

test('section cuts the wall at the section plane', () => {
  const frame = yansFrom(wallRows());
  const result = parseResult(decodeView(frame, 'section', { sectionY: 0 }));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
  assert.equal(result.entities[0].primitives[0].points.length, 8);
  const xs = new Set<number>();
  for (const entity of result.entities) {
    for (const primitive of entity.primitives) {
      for (const point of primitive.points) xs.add(point.x);
    }
  }
  assert.deepEqual([...xs].sort((a, b) => a - b), [0, 10]);
});

test('plan view is the normal decode result', () => {
  const wall = makeRecord('TCH_WALL', 0x801n, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
  }));
  const frame = buildRecordsFrame(33n, 34n, [wall]);
  assert.deepEqual(
    new Uint8Array(decodeView(frame, 'plan')),
    new Uint8Array(decode(frame)),
  );
});

test('an unknown view kind is refused', () => {
  const wall = makeRecord('TCH_WALL', 0x802n, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
  }));
  assert.throws(() => decodeView(buildRecordsFrame(35n, 36n, [wall]), 'isometric-ish'));
});
