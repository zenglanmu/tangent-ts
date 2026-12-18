// Contract tests for the HVAC equipment classes:
// `TCH_DBHEQUIPMENT` (T20 map → symbol blocks), and the R2004 inline-string
// layouts of `TCH_EQUIPMENT` / `TCH_PIPEVALVE` (pipe node + block reference).
//
// The real AC1018 HVAC sample stores every string inline (`text_bits = 0`) and
// keeps the equipment symbol slots in the shared T20 map, so these fixtures
// pin those two shapes plus the `no_display` bucket for the pipe-only variant.

import assert from 'node:assert/strict';
import test from 'node:test';

import { decode, extractSemantics } from '../../../plugins/tch/src/index.ts';
import { encodeSemanticsFrame, SEMANTICS_REQUEST_MAGIC } from '../../../plugins/tch/src/semantics/index.ts';
import type { SemanticsFrameRow, SemanticsRow } from '../../../plugins/tch/src/semantics/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

const DATAMAP_BEGIN = 'TDBXDATAMAP_BLOCK_BEGIN_';
const DATAMAP_END = 'TDBXDATAMAP_BLOCK_END_';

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

function writeBase(writer: BitWriter): void {
  writer.byte(6);
  writer.bitDouble(100);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

type EntryType = 3 | 5 | 8 | 0x13 | 0x15 | 0x4005;

interface Entry {
  key: string;
  type: EntryType;
  number?: number;
  text?: string;
  point?: readonly [number, number, number];
}

function writeInlineMap(writer: BitWriter, entries: readonly Entry[]): void {
  writeInlineText(writer, DATAMAP_BEGIN);
  for (const entry of entries) {
    writeInlineText(writer, entry.key);
    writer.bitLong(entry.type);
    if (entry.type === 3) writer.bitLong(entry.number ?? 0);
    else if (entry.type === 5) writer.bitDouble(entry.number ?? 0);
    else if (entry.type === 8) writeInlineText(writer, entry.text ?? '');
    else if (entry.type === 0x4005) {
      for (const value of entry.point ?? [0, 0, 0]) writer.bitDouble(value);
    }
  }
  writeInlineText(writer, DATAMAP_END);
}

interface ParsedPrimitive {
  kind: number;
  points?: { x: number; y: number; z: number }[];
  block?: bigint;
  origin?: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
  rotation?: number;
}

interface ParsedResult {
  applied: number;
  primitives: ParsedPrimitive[];
  diagnostics: string[];
}

function parseResult(frame: ArrayBuffer): ParsedResult {
  const result = decode(frame);
  const view = new DataView(result);
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  let offset = 24;
  offset += 4; // status
  const applied = view.getUint32(offset, true);
  offset += 4;
  const diagnosticCount = view.getUint32(offset, true);
  offset += 4;
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    diagnostics.push(decoder.decode(new Uint8Array(result, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const primitives: ParsedPrimitive[] = [];
  for (let index = 0; index < entityCount; index += 1) {
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    for (let primitive = 0; primitive < count; primitive += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points: { x: number; y: number; z: number }[] = [];
        for (let point = 0; point < pointCount; point += 1) {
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
      } else if (kind === 3) {
        offset += 32;
      } else if (kind === 4) {
        const length = view.getUint16(offset + 49, true);
        offset += 51 + length;
      } else if (kind === 5) {
        primitives.push({
          kind,
          block: view.getBigUint64(offset, true),
          origin: {
            x: view.getFloat64(offset + 8, true),
            y: view.getFloat64(offset + 16, true),
            z: view.getFloat64(offset + 24, true),
          },
          scale: {
            x: view.getFloat64(offset + 32, true),
            y: view.getFloat64(offset + 40, true),
            z: view.getFloat64(offset + 48, true),
          },
          rotation: view.getFloat64(offset + 56, true),
        });
        offset += 64;
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
  }
  return { applied, primitives, diagnostics };
}

function yaneRows(frame: ArrayBuffer): SemanticsFrameRow[] {
  const semantics = extractSemantics(frame);
  const view = new DataView(semantics);
  const count = view.getUint32(24, true);
  const decoder = new TextDecoder();
  let offset = 28;
  const rows: SemanticsFrameRow[] = [];
  for (let index = 0; index < count; index += 1) {
    const key = view.getBigUint64(offset, true);
    const sourceHandle = view.getBigUint64(offset + 8, true);
    const length = view.getUint32(offset + 16, true);
    offset += 20;
    const row = JSON.parse(decoder.decode(new Uint8Array(semantics, offset, length))) as SemanticsRow;
    offset += length;
    rows.push({ key, sourceHandle, row });
  }
  return rows;
}

function yans(rows: readonly SemanticsFrameRow[], token = 61n, generation = 62n): ArrayBuffer {
  const frame = encodeSemanticsFrame(token, generation, rows);
  new DataView(frame).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  return frame;
}

function dbhWriter(options: {
  origin: readonly [number, number, number];
  direction: readonly [number, number, number];
  normal?: readonly [number, number, number];
  ids: Array<[string, bigint]>;
}): { main: BitWriter; handles: BitWriter } {
  const main = new BitWriter();
  writeBase(main);
  writeInlineMap(main, [
    { key: 'Normal', type: 0x4005, point: options.normal ?? [0, 0, 1] },
    { key: 'Pt0', type: 0x4005, point: options.origin },
    ...options.ids.map(([key]) => ({ key, type: 0x13 as const })),
    { key: 'Thisid', type: 0x15 },
    { key: 'Vt5', type: 0x4005, point: options.direction },
    { key: 'Vt6', type: 0x4005, point: options.normal ?? [0, 0, 1] },
  ]);
  main.bitShort(1);
  main.bitShort(2);
  main.bitShort(1);
  const handles = new BitWriter();
  for (const [, value] of options.ids) writeHandle(handles, value);
  writeHandle(handles, 0xbc20n);
  return { main, handles };
}

test('AC1018 TCH_DBHEQUIPMENT decodes unique Id3/Id4/Id5 symbol blocks', () => {
  const { main, handles } = dbhWriter({
    origin: [3128792.69, 2301115.33, 3885],
    direction: [0, 1, 0],
    ids: [['Id3', 0xad88n], ['Id4', 0xad88n], ['Id5', 0xae4dn]],
  });
  const record = makeRecord('TCH_DBHEQUIPMENT', 0xbc20n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const parsed = parseResult(buildRecordsFrame(71n, 72n, [record]));
  assert.equal(parsed.applied, 2);
  assert.equal(parsed.primitives.length, 2);
  assert.deepEqual(parsed.primitives.map(primitive => primitive.block), [0xad88n, 0xae4dn]);
  assert.deepEqual(parsed.primitives[0].origin, { x: 3128792.69, y: 2301115.33, z: 3885 });
  assert.deepEqual(parsed.primitives[0].scale, { x: 1, y: 1, z: 1 });
  assert.equal(parsed.primitives[0].rotation, Math.PI / 2);
  assert.ok(parsed.diagnostics.some(line => line.includes('TCH_DBHEQUIPMENT=1')));
});

test('AC1018 TCH_DBHEQUIPMENT with only Id0 is valid but has no display', () => {
  const main = new BitWriter();
  writeBase(main);
  writeInlineMap(main, [
    { key: 'Id0', type: 0x13 },
    { key: 'Normal', type: 0x4005, point: [0, 0, 1] },
    { key: 'Pt0', type: 0x4005, point: [10, 20, 0] },
    { key: 'Thisid', type: 0x15 },
    { key: 'Vt5', type: 0x4005, point: [1, 0, 0] },
  ]);
  main.bitShort(1);
  main.bitShort(2);
  main.bitShort(1);
  const handles = new BitWriter();
  writeHandle(handles, 0xd6a5n); // layer, not a block
  writeHandle(handles, 0x2f00n);
  const record = makeRecord('TCH_DBHEQUIPMENT', 0x2f00n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const parsed = parseResult(buildRecordsFrame(73n, 74n, [record]));
  assert.equal(parsed.applied, 0);
  assert.equal(parsed.primitives.length, 0);
  assert.ok(parsed.diagnostics.some(line => line === 'vendor.tch.no_display: TCH_DBHEQUIPMENT=1'));
  assert.ok(parsed.diagnostics.some(line => line.startsWith('vendor.tch.dbhequipment_pipe_only: 1')));
});

function equipmentWriter(
  options: { className?: string; block?: bigint } = {},
): { main: BitWriter; handles: BitWriter } {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1); // pipe node version
  main.byte(1);
  main.byte(1); // one node
  main.byte(2); // node version 2
  main.byte(0);
  main.byte(0);
  main.byte(0);
  main.byte(0);
  writeInlineText(main, ''); // node system name
  for (const value of [0, 0, 0]) main.bitDouble(value); // connection point
  for (const value of [0, 1, 0]) main.bitDouble(value); // direction
  writeInlineText(main, ''); // node version 2 trailing string
  writeInlineText(main, ''); // node list tail
  main.byte(3); // class version
  writeInlineText(main, options.className ?? ''); // class name
  for (const value of [100, 200, 0]) main.bitDouble(value); // insert point
  for (const value of [100, 200, 0]) main.bitDouble(value);
  for (const value of [0, 1, 0]) main.bitDouble(value); // direction
  main.bitDouble(1); // scale
  main.pushBit(0);
  main.byte(1); // mirror
  main.bitDouble(0);
  main.bitDouble(0.5);
  for (let index = 0; index < 4; index += 1) main.bitDouble(0);
  main.pushBit(1);
  const handles = new BitWriter();
  writeHandle(handles, 0xf1f4n); // connected TCH_PIPE
  writeHandle(handles, options.block ?? 0xd742n); // symbol block
  writeHandle(handles, 0n);
  return { main, handles };
}

test('AC1018 TCH_EQUIPMENT reads the inline name and skips the pipe handle', () => {
  const { main, handles } = equipmentWriter();
  const record = makeRecord('TCH_EQUIPMENT', 0xf2a2n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const parsed = parseResult(buildRecordsFrame(75n, 76n, [record]));
  assert.equal(parsed.applied, 1);
  assert.deepEqual(parsed.primitives[0].block, 0xd742n);
  assert.deepEqual(parsed.primitives[0].origin, { x: 100, y: 200, z: 0 });
  assert.deepEqual(parsed.primitives[0].scale, { x: 1, y: -1, z: 1 });
  assert.equal(parsed.primitives[0].rotation, Math.PI / 2);
});

test('AC1018 TCH_EQUIPMENT uses the embedded block when its handle is empty', () => {
  const { main, handles } = equipmentWriter({
    className: '$TCHSYS$EBAL', block: 0n,
  });
  const record = makeRecord('TCH_EQUIPMENT', 0xf2a3n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const parsed = parseResult(buildRecordsFrame(79n, 80n, [record]));
  assert.equal(parsed.applied, 1);
  assert.ok(parsed.primitives[0], JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.primitives[0].kind, 1);
  assert.ok((parsed.primitives[0].points ?? []).length > 100);
  assert.ok(parsed.diagnostics.some(line =>
    line.startsWith('vendor.tch.equipment_builtin_symbol')));
});

function valveWriter(): { main: BitWriter; handles: BitWriter } {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1); // node version
  main.byte(31);
  for (const value of [100, 200, 0]) main.bitDouble(value);
  for (const value of [0, 1, 0]) main.bitDouble(value);
  main.byte(2); // class version
  writeInlineText(main, ''); // class name
  main.bitDouble(1); // scale
  main.bitDouble(-1);
  main.pushBit(1);
  main.byte(0); // quadrant
  main.bitDouble(1); // scaleY
  for (let index = 0; index < 3; index += 1) main.bitDouble(0);
  main.pushBit(0);
  const handles = new BitWriter();
  writeHandle(handles, 0xf7e7n); // connected TCH_PIPE
  writeHandle(handles, 0xf7a4n); // symbol block
  writeHandle(handles, 0n);
  return { main, handles };
}

test('AC1018 TCH_PIPEVALVE reads the inline name before its scale fields', () => {
  const { main, handles } = valveWriter();
  const record = makeRecord('TCH_PIPEVALVE', 0xf7c1n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const parsed = parseResult(buildRecordsFrame(77n, 78n, [record]));
  assert.equal(parsed.applied, 1);
  assert.deepEqual(parsed.primitives[0].block, 0xf7a4n);
  assert.deepEqual(parsed.primitives[0].origin, { x: 100, y: 200, z: 0 });
  assert.deepEqual(parsed.primitives[0].scale, { x: 1, y: 1, z: 1 });
  assert.equal(parsed.primitives[0].rotation, Math.PI / 2);
});

test('AC1018 TCH_DBHEQUIPMENT rotates a vertical-plane grille along its wall', () => {
  const { main, handles } = dbhWriter({
    origin: [10, 20, 30],
    direction: [0, 0, 1],
    normal: [0, 1, 0],
    ids: [['Id3', 0x1a48dn], ['Id4', 0x1a48dn], ['Id5', 0x1a49an]],
  });
  const record = makeRecord('TCH_DBHEQUIPMENT', 0x1a4a1n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const parsed = parseResult(buildRecordsFrame(81n, 82n, [record]));
  assert.equal(parsed.applied, 2);
  assert.equal(parsed.primitives[0].rotation, Math.PI);
  assert.ok(parsed.diagnostics.some(line => line.startsWith('vendor.tch.dbhequipment_vertical_plane: 1')));
});

test('HVAC equipment semantics round-trips through YANS', () => {
  const { main, handles } = dbhWriter({
    origin: [1, 2, 3],
    direction: [1, 0, 0],
    ids: [['Id3', 0xad88n], ['Id4', 0xad88n], ['Id5', 0xae4dn]],
  });
  const record = makeRecord('TCH_DBHEQUIPMENT', 0xbc20n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
  const rows = yaneRows(buildRecordsFrame(79n, 80n, [record]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].row.status, 'ok');
  assert.deepEqual(rows[0].row.params.blocks, ['AD88', 'AE4D']);
  assert.equal(rows[0].row.refs.filter(ref => ref.kind === 'block').length, 2);
  const parsed = parseResult(yans(rows));
  assert.equal(parsed.applied, 2);
  assert.deepEqual(parsed.primitives.map(primitive => primitive.block), [0xad88n, 0xae4dn]);
  assert.equal(parsed.primitives[0].rotation, 0);
});
test('AC1015 TCH_EEQUIPMENT draws its equipment box', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
  writeInlineMap(main, [
    { key: 'Start', type: 0x4005, point: [0, 0, 0] },
    { key: 'End', type: 0x4005, point: [1000, 0, 0] },
    { key: 'W', type: 5, number: 400 },
    { key: 'H', type: 5, number: 600 },
    { key: 'Normal', type: 0x4005, point: [0, 0, 1] },
  ]);
  const record = makeRecord('TCH_EEQUIPMENT', 0xbc30n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(161n, 162n, [record]));
  assert.equal(parsed.applied, 1);
  assert.ok(parsed.diagnostics.some(line => line.includes('TCH_EEQUIPMENT=1')));
});
test('AC1015 TCH_EFITTING draws a fitting rectangle', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
  writeInlineMap(main, [
    { key: 'Mid', type: 0x4005, point: [0, 0, 0] },
    { key: 'L', type: 5, number: 400 },
    { key: 'H', type: 5, number: 200 },
    { key: 'MajBr', type: 0x4005, point: [1, 0, 0] },
    { key: 'Normal', type: 0x4005, point: [0, 0, 1] },
  ]);
  const record = makeRecord('TCH_EFITTING', 0xbc31n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(163n, 164n, [record]));
  assert.equal(parsed.applied, 1);
});
test('AC1015 TCH_EFITTING accepts Start/End and H1/H2 variants', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
  writeInlineMap(main, [
    { key: 'Start', type: 0x4005, point: [0, 0, 0] },
    { key: 'End', type: 0x4005, point: [300, 400, 0] },
    { key: 'L', type: 5, number: 500 },
    { key: 'H1', type: 5, number: 120 },
    { key: 'BrDir', type: 0x4005, point: [3, 4, 0] },
  ]);
  const record = makeRecord('TCH_EFITTING', 0xbc32n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(165n, 166n, [record]));
  assert.equal(parsed.applied, 1);
});
test('AC1015 TCH_VPIPEDIM reads its dimension line and label', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.byte(3); // TDbSymbWithText version
  main.bitDouble(3.5); main.bitDouble(0); main.bitShort(7);
  main.byte(1); // TDbVPipeDim version
  main.bitShort(1); main.bitShort(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(50);
  writeInlineText(main, 'DN100');
  const handles = new BitWriter();
  writeHandle(handles, 0xbc40n); writeHandle(handles, 0); writeHandle(handles, 0);
  const record = makeRecord('TCH_VPIPEDIM', 0xbc41n, main, { dwgVersion: 1015, handle: handles });
  const parsed = parseResult(buildRecordsFrame(167n, 168n, [record]));
  assert.equal(parsed.applied, 3);
  assert.ok(parsed.diagnostics.some(line => line.includes('TCH_VPIPEDIM=1')));
  assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.vpipedim_pipe_serial_pending')));
});
test('AC1015 TCH_RADIATOR draws its radiator rectangle', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(1000); main.bitDouble(300);
  main.bitDouble(600); main.bitDouble(0);
  main.pushBit(0); main.pushBit(0);
  main.byte(0); main.bitDouble(0); main.byte(0); main.byte(0); main.bitDouble(0);
  const record = makeRecord('TCH_RADIATOR', 0xbc50n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(169n, 170n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_FLANGE reads the fitting point and version', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.byte(1);
  const record = makeRecord('TCH_FLANGE', 0xbc60n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(171n, 172n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_PUMP emits the stored 2D block reference', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1); writeInlineText(main, 'pump');
  for (const value of [10, 20, 0, 10, 20, 0, 1, 0, 0, 300]) main.bitDouble(value);
  main.pushBit(0); main.byte(0); main.bitDouble(0); main.bitDouble(0);
  main.byte(1);
  for (let index = 0; index < 4; index += 1) writeInlineText(main, '');
  for (const value of [0, 0, 0, 400, 400, 700]) main.bitDouble(value);
  const handles = new BitWriter();
  writeHandle(handles, 0n);
  writeHandle(handles, 0x111n);
  writeHandle(handles, 0x222n);
  const record = makeRecord('TCH_PUMP', 0xbc70n, main, { dwgVersion: 1015, handle: handles });
  const parsed = parseResult(buildRecordsFrame(173n, 174n, [record]));
  assert.equal(parsed.applied, 1);
  const block = parsed.primitives[0];
  assert.ok(block && block.kind === 5);
  assert.equal(block.block, 0x111n);
  assert.deepEqual(block.origin, { x: 10, y: 20, z: 0 });
  assert.deepEqual(block.scale, { x: 400, y: 400, z: 1 });
  assert.equal(block.rotation, 0);
});
test('base-4 TCH_WATERTANK reads its seven points', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1);
  for (let index = 0; index < 7; index += 1) {
    main.bitDouble(index * 100); main.bitDouble(index * 50); main.bitDouble(0);
  }
  main.pushBit(0); main.pushBit(0);
  for (let index = 0; index < 4; index += 1) main.byte(0);
  for (let index = 0; index < 12; index += 1) main.bitDouble(0);
  const record = makeRecord('TCH_WATERTANK', 0xbc80n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(175n, 176n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_CIRCLETEXT draws a circle and label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(3); main.bitDouble(1); main.bitDouble(1); main.bitShort(7);
  main.byte(1); main.bitDouble(200); main.bitDouble(0);
  main.rawDouble(0); main.rawDouble(0); main.rawDouble(200); main.rawDouble(0);
  writeInlineText(main, 'TAG');
  const record = makeRecord('TCH_CIRCLETEXT', 0xbc90n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(177n, 178n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_PIPETEXT draws its label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1); writeInlineText(main, 'DN100');
  const record = makeRecord('TCH_PIPETEXT', 0xbd00n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(179n, 180n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_PIPELABEL draws its label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.byte(0);
  writeInlineText(main, 'L1');
  const record = makeRecord('TCH_PIPELABEL', 0xbd10n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(181n, 182n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_STAKE draws its marker and label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(3); main.bitDouble(1); main.bitDouble(1); main.bitShort(7);
  main.byte(1); main.pushBit(0); main.pushBit(0); main.bitShort(0);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  for (let index = 0; index < 5; index += 1) main.bitDouble(0);
  writeInlineText(main, 'S1'); writeInlineText(main, 'S2');
  const record = makeRecord('TCH_STAKE', 0xbd20n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(183n, 184n, [record]));
  assert.equal(parsed.applied, 3);
});
test('base-4 TCH_PIPEMULTDIM draws its definition lines and fallback label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(3); main.bitDouble(1); main.bitDouble(1); main.bitShort(7);
  main.byte(2); main.byte(0); main.bitDouble(0);
  main.rawDouble(0); main.rawDouble(0); main.rawDouble(500); main.rawDouble(0);
  main.bitShort(0); writeInlineText(main, 'D1');
  const record = makeRecord('TCH_PIPEMULTDIM', 0xbd30n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(185n, 186n, [record]));
  // Four line primitives (span, tick, zero-length end mark, dimension line)
  // plus the stored fallback label when the referenced pipe is absent.
  assert.equal(parsed.applied, 5);
});
test('base-4 TCH_WELL draws its block reference and label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1); writeInlineText(main, '');
  for (const value of [0, 0, 0, 0, 0, 0, 1, 0, 0, 10000]) main.bitDouble(value);
  main.pushBit(0); main.byte(0); main.bitDouble(0); main.bitDouble(0);
  main.byte(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1); writeInlineText(main, 'W1');
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(50); main.bitDouble(0); main.bitDouble(0); main.pushBit(0);
  const record = makeRecord('TCH_WELL', 0xbd40n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(187n, 188n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_AIRLETS draws its circle and label', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(50); main.bitDouble(0); main.bitDouble(0); main.byte(0);
  writeInlineText(main, 'A1'); main.pushBit(0); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); for (let index = 0; index < 5; index += 1) main.bitDouble(0);
  const record = makeRecord('TCH_AIRLETS', 0xbd50n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(189n, 190n, [record]));
  assert.equal(parsed.applied, 2);
});
interface DuctNodeTestOptions {
  version?: number;
  nodeType?: number;
  width?: number;
  height?: number;
  makeupVersion?: number;
  makeupCount?: number;
  interfaces?: Array<{ point: [number, number, number]; vector: [number, number, number] }>;
}

function ductNodeMain(options: DuctNodeTestOptions = {}): BitWriter {
  const version = options.version ?? 2;
  const nodeType = options.nodeType ?? 0;
  const width = options.width ?? 400;
  const height = options.height ?? 300;
  const makeupVersion = options.makeupVersion ?? 2;
  const interfaces = options.interfaces ?? [{ point: [100, 200, 2100], vector: [0, 1000, 0] }];
  const makeupCount = options.makeupCount ?? 1;
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(interfaces.length);
  for (const item of interfaces) {
    main.byte(1);
    for (let index = 0; index < 4; index += 1) main.byte(0);
    writeInlineText(main, '');
    for (const value of item.point) main.bitDouble(value);
    for (const value of item.vector) main.bitDouble(value);
  }
  writeInlineText(main, '');
  main.byte(version); main.byte(nodeType);
  main.bitDouble(100); main.bitDouble(200); main.bitDouble(2100);
  main.byte(0); main.byte(2); main.byte(4); main.byte(nodeType === 6 ? 4 : 0);
  main.bitDouble(1); main.bitDouble(1);
  main.byte(0); main.bitDouble(100); main.bitDouble(0);
  main.pushBit(0); main.byte(0); main.pushBit(0); main.byte(3);
  main.bitShort(makeupCount);
  for (let index = 0; index < makeupCount; index += 1) {
    main.byte(makeupVersion);
    main.bitDouble(width); main.bitDouble(height); main.bitDouble(0);
    if (makeupVersion >= 2) {
      main.byte(0); main.byte(2); main.byte(0);
      main.bitDouble(2100); main.bitDouble(100); main.bitDouble(0);
      main.byte(0); main.byte(0);
    }
  }
  if (version >= 2) {
    main.byte(0); main.byte(1); main.pushBit(0); main.byte(0); main.bitDouble(0);
    writeInlineText(main, '');
  }
  return main;
}
test('base-4 TCH_DUCTNODE draws its straight-node line', () => {
  const record = makeRecord('TCH_DUCTNODE', 0xbd60n, ductNodeMain(), { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(191n, 192n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-5 TCH_CABLETRY reads its extents-edge items', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
  writeInlineMap(main, []);
  main.bitLong(1); main.bitLong(1);
  for (let point = 0; point < 3; point += 1) {
    main.bitDouble(point * 100); main.bitDouble(0); main.bitDouble(0);
  }
  main.bitShort(0); main.bitLong(0); main.bitDouble(0);
  main.bitLong(0); main.bitShort(1);
  const record = makeRecord('TCH_CABLETRY', 0xbd70n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(193n, 194n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-5 TCH_CABLETRY falls back to the Start/End map segment', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
  writeInlineMap(main, [
    { key: 'Start', type: 0x4005, point: [0, 0, 0] },
    { key: 'End', type: 0x4005, point: [1000, 0, 0] },
    { key: 'B', type: 5, number: 200 },
  ]);
  main.bitLong(0); main.bitLong(0); main.bitShort(1);
  const record = makeRecord('TCH_CABLETRY', 0xbd80n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(195n, 196n, [record]));
  assert.equal(parsed.applied, 4);
});
test('base-4 TCH_POOL draws its pool rectangle', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1); main.bitDouble(0); main.bitDouble(0);
  main.byte(1);
  for (let index = 0; index < 3; index += 1) {
    main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  }
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.byte(0); writeInlineText(main, '');
  main.pushBit(0); main.bitDouble(0); main.byte(0);
  main.byte(1); main.bitDouble(500); main.bitDouble(300);
  main.bitDouble(0); main.bitDouble(0); main.bitShort(0); writeInlineText(main, 'P');
  const record = makeRecord('TCH_POOL', 0xbda0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(197n, 198n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_DUCTNODE version 2 reads the tail fields', () => {
  const record = makeRecord('TCH_DUCTNODE', 0xbdb0n, ductNodeMain({ version: 2 }), { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(199n, 200n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_DUCTNODE reads a makeup version 0 list', () => {
  const record = makeRecord('TCH_DUCTNODE', 0xbdc0n, ductNodeMain({ version: 1, makeupVersion: 0 }), { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(201n, 202n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_DUCTNODE tolerates a negative makeup count', () => {
  const record = makeRecord('TCH_DUCTNODE', 0xbdd0n, ductNodeMain({ version: 1, makeupCount: -1 }), { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(203n, 204n, [record]));
  assert.equal(parsed.applied, 0);
  assert.ok(parsed.diagnostics.some(code => code.startsWith('vendor.tch.ductnode_makeup_count')));
});
test('base-4 TCH_WELLDIM draws its dimension lines', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(3); main.bitDouble(1); main.bitDouble(1); main.bitShort(7);
  main.byte(1); main.bitShort(0); main.bitDouble(100);
  main.rawDouble(0); main.rawDouble(0); main.rawDouble(500); main.rawDouble(0);
  const record = makeRecord('TCH_WELLDIM', 0xbde0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(205n, 206n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_VENTPIPE reads the prototype and duct fields', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); writeInlineText(main, '');
  main.byte(0); main.byte(0); main.byte(0); main.byte(0); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.pushBit(0);
  main.byte(1); main.byte(0);
  main.bitDouble(200); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitShort(0); writeInlineText(main, '');
  main.bitDouble(0); main.bitDouble(0); main.byte(0);
  const record = makeRecord('TCH_VENTPIPE', 0xbdf0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(207n, 208n, [record]));
  assert.equal(parsed.applied, 3);
});
test('base-4 TCH_TRENCHFITTING is a valid no-display record', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(1); main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  const record = makeRecord('TCH_TRENCHFITTING', 0xbe00n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(209n, 210n, [record]));
  assert.equal(parsed.applied, 0);
});
test('base-4 TCH_TRENCH reads prototype/pipe/canal fields', () => {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1); main.byte(0); main.byte(0); main.byte(1);
  for (const value of [0, 0, 0, 1000, 0, 0]) main.bitDouble(value);
  main.bitDouble(0); writeInlineText(main, '');
  main.byte(0); main.byte(0); main.byte(0); main.byte(0); main.byte(0);
  main.bitDouble(3); main.bitDouble(500); main.bitDouble(500); main.bitDouble(0); main.pushBit(0);
  main.byte(2);
  for (const value of [30, 0, 0, 0.35]) main.bitDouble(value);
  main.bitShort(0); writeInlineText(main, ''); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); writeInlineText(main, '');
  main.byte(1); main.bitDouble(500); main.bitDouble(800); main.bitDouble(800);
  main.bitDouble(0); main.bitShort(0); main.bitShort(0); writeInlineText(main, '');
  main.byte(1); main.bitDouble(0.2); main.bitShort(2); main.bitDouble(250);
  main.bitDouble(800); main.bitDouble(0.35); main.bitShort(0); main.bitDouble(0);
  writeInlineText(main, ''); writeInlineText(main, '');
  const record = makeRecord('TCH_TRENCH', 0xbe10n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(211n, 212n, [record]));
  assert.equal(parsed.applied, 6);
});
test('base-4 TCH_FIRE draws its extinguisher marker', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  writeInlineText(main, 'FIRE'); writeInlineText(main, 'A');
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.pushBit(1); main.bitDouble(1); main.bitLong(2); main.bitDouble(3); main.bitLong(4);
  main.pushBit(0); main.bitLong(5); main.bitDouble(6); main.bitShort(7);
  main.bitDouble(11); main.bitDouble(21); main.bitDouble(0);
  main.bitDouble(8); main.bitDouble(0); main.bitDouble(1); main.bitDouble(0); main.byte(0);
  const record = makeRecord('TCH_FIRE', 0xbe20n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(213n, 214n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_SECTIONPATHSIGN draws its path segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.bitLong(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(1); main.bitDouble(0);
  main.bitDouble(2); main.pushBit(0);
  main.bitDouble(10); main.bitDouble(10); main.bitDouble(0);
  main.bitDouble(20); main.bitDouble(20); main.bitDouble(0);
  writeInlineText(main, 'S1');
  main.bitLong(0);
  const record = makeRecord('TCH_SECTIONPATHSIGN', 0xbe30n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(215n, 216n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_EQUIPDIM draws its dimension line', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.bitDouble(3.5);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.pushBit(1); main.bitShort(2); main.bitShort(3);
  writeInlineText(main, 'A'); writeInlineText(main, 'B'); writeInlineText(main, 'C');
  const record = makeRecord('TCH_EQUIPDIM', 0xbe40n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(217n, 218n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_KATANA draws its curve segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(50); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(5);
  const record = makeRecord('TCH_KATANA', 0xbe50n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(219n, 220n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_AXIS draws its axis line', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0);
  const record = makeRecord('TCH_AXIS', 0xbe60n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(221n, 222n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUPLAINNUMBER draws its line', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(0.5);
  writeInlineText(main, 'N1');
  main.pushBit(1); main.byte(3);
  const record = makeRecord('TCH_STRUPLAINNUMBER', 0xbe70n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(223n, 224n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUHANGER draws its direction segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(1); main.bitDouble(0);
  writeInlineText(main, 'H1');
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(30);
  main.pushBit(0); main.byte(7);
  const record = makeRecord('TCH_STRUHANGER', 0xbe80n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(225n, 226n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUBARBASE draws its bar line', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.byte(0); main.bitDouble(1); main.bitDouble(2);
  for (let i = 0; i < 5; i += 1) main.byte(0);
  main.byte(2); main.bitDouble(3); writeInlineText(main, 'B1');
  const record = makeRecord('TCH_STRUBARBASE', 0xbe90n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(227n, 228n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUBEAM draws its base-wall segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.byte(0); main.bitDouble(1); main.bitDouble(2);
  for (let i = 0; i < 5; i += 1) main.byte(0);
  main.byte(2);
  const record = makeRecord('TCH_STRUBEAM', 0xbea0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(229n, 230n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUSECTSTAIR draws its start-end segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_STRUSECTSTAIR', 0xbeb0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(231n, 232n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRU_WCOLUSECT draws its point cross', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(0.5); main.bitShort(1); main.bitShort(2);
  writeInlineText(main, 'A'); writeInlineText(main, 'B'); writeInlineText(main, 'C');
  const record = makeRecord('TCH_STRU_WCOLUSECT', 0xbec0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(233n, 234n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_STRUSYMBFOCUS draws its start-end segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(3); main.byte(0); main.bitShort(1);
  for (let i = 0; i < 9; i += 1) writeInlineText(main, 'F');
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(10); main.bitDouble(0);
  const record = makeRecord('TCH_STRUSYMBFOCUS', 0xbed0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(235n, 236n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUSYMBINSITU draws its segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(2);
  main.bitDouble(0); main.bitDouble(1); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_STRUSYMBINSITU', 0xbee0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(237n, 238n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUSELFBASE draws its point cross', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.byte(0);
  for (let i = 0; i < 6; i += 1) main.bitDouble(0);
  writeInlineText(main, 'S1'); main.bitShort(0);
  const record = makeRecord('TCH_STRUSELFBASE', 0xbef0n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(239n, 240n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_STRUSTIRRUP draws its direction segment', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1);
  main.bitDouble(1); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(1); main.bitDouble(0);
  writeInlineText(main, 'S1');
  main.bitDouble(10); main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_STRUSTIRRUP', 0xbf00n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(243n, 244n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRU_HOLE draws its boundary', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2); main.byte(0); main.byte(3);
  for (let i = 0; i < 3; i += 1) {
    main.bitDouble(i * 100); main.bitDouble(0); main.bitDouble(0);
  }
  for (let i = 0; i < 3; i += 1) main.bitDouble(0);
  main.bitShort(0);
  const record = makeRecord('TCH_STRU_HOLE', 0xbf10n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(245n, 246n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRUSLABHOLE aliases the hole boundary decoder', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2); main.byte(0); main.byte(3);
  for (let i = 0; i < 3; i += 1) {
    main.bitDouble(i * 100); main.bitDouble(0); main.bitDouble(0);
  }
  for (let i = 0; i < 3; i += 1) main.bitDouble(0);
  main.bitShort(0);
  const record = makeRecord('TCH_STRUSLABHOLE', 0xbf20n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(247n, 248n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_STRU_FLOORSLAB draws its boundary', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2); main.byte(3);
  for (let i = 0; i < 3; i += 1) {
    main.bitDouble(i * 100); main.bitDouble(0); main.bitDouble(0);
  }
  for (let i = 0; i < 3; i += 1) main.bitDouble(0);
  const record = makeRecord('TCH_STRU_FLOORSLAB', 0xbf30n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(249n, 250n, [record]));
  assert.equal(parsed.applied, 1);
});
test('base-4 TCH_REIN_INDEX_DIM draws its point cross', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  writeInlineText(main, 'R1'); writeInlineText(main, '');
  main.byte(0); main.byte(7);
  const record = makeRecord('TCH_REIN_INDEX_DIM', 0xbf40n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(251n, 252n, [record]));
  assert.equal(parsed.applied, 2);
});
test('base-4 TCH_STRUREINBAR draws its closed polyline', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(2); main.byte(0);
  for (let i = 0; i < 5; i += 1) main.bitDouble(0);
  main.bitShort(0); main.byte(0); main.byte(0);
  main.byte(1); main.bitShort(3);
  for (let i = 0; i < 3; i += 1) {
    main.rawDouble(i * 100); main.rawDouble(0); main.bitDouble(0);
  }
  const record = makeRecord('TCH_STRUREINBAR', 0xbf50n, main, { dwgVersion: 1015 });
  const parsed = parseResult(buildRecordsFrame(253n, 254n, [record]));
  assert.equal(parsed.applied, 1);
});
