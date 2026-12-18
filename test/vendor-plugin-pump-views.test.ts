// Pump 2D/3D block-reference alignment tests.

import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

import { decode } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { readResultFrame } from '../../../plugins/tch/src/abi/result.ts';
import { parsePump, pumpSpatialPrimitive } from '../../../plugins/tch/src/entities/water/pump.ts';
import { modelFromRecords, renderView } from '../../../plugins/tch/src/view/view.ts';
import { renderSpatial } from '../../../plugins/tch/src/view/spatial.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

function pumpFrames(): ArrayBuffer[] {
  const file = fs.readFileSync(
    new URL('../fixtures/frames/water-pump.frames.txt', import.meta.url), 'utf8',
  );
  return file.split('\n')
    .filter(line => line.startsWith('SYMFRAME TCH_PUMP '))
    .map(line => {
      const bytes = Buffer.from(line.split(' ')[3], 'hex');
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    });
}

function recordsOf(frame: ArrayBuffer) {
  const view = new DataView(frame);
  return parseRecords(view, 28, view.getUint32(24, true));
}

function approx(actual: number, expected: number, tolerance = 1e-6): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${expected}, got ${actual}`,
  );
}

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

function pumpRecord(options: {
  handle: bigint;
  location: readonly [number, number, number];
  insert: readonly [number, number, number];
  direction: readonly [number, number, number];
  scaleX: number;
  scaleY: number;
  block2d?: bigint;
  block3d?: bigint;
  withHandles?: boolean;
}) {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.byte(0); main.byte(0); writeInlineText(main, '');
  main.byte(2); writeInlineText(main, '');
  for (const value of options.location) main.bitDouble(value);
  for (const value of options.insert) main.bitDouble(value);
  for (const value of options.direction) main.bitDouble(value);
  main.bitDouble(1);
  main.pushBit(1); main.byte(0); main.bitDouble(0); main.bitDouble(0.5);
  for (const value of [1, 2, 3, 4]) main.bitDouble(value);
  main.byte(1);
  for (const value of ['', '$pump$00000040', '$pump$00000046', '']) writeInlineText(main, value);
  for (const value of [10, 20, 30, options.scaleX, options.scaleY, 700]) main.bitDouble(value);
  let handle: BitWriter | undefined;
  if (options.withHandles !== false) {
    handle = new BitWriter();
    writeHandle(handle, 0n);
    writeHandle(handle, 0x31n);
    writeHandle(handle, 0x32n);
    writeHandle(handle, options.block2d ?? 0n);
    writeHandle(handle, options.block3d ?? 0n);
  }
  return makeRecord('TCH_PUMP', options.handle, main, { dwgVersion: 1015, handle });
}

test('real TCH_PUMP frames decode the equipment block handles and scales', () => {
  const frames = pumpFrames();
  assert.equal(frames.length, 6);
  const expected = [
    { handle: 0xf76n, rotation: 3 * Math.PI / 2 },
    { handle: 0xf77n, rotation: 3 * Math.PI / 2 },
    { handle: 0xf78n, rotation: 3 * Math.PI / 2 },
    { handle: 0xf79n, rotation: 3 * Math.PI / 2 },
    { handle: 0x13ebn, rotation: 0 },
    { handle: 0x13ecn, rotation: 0 },
  ];
  for (let index = 0; index < frames.length; index += 1) {
    const record = recordsOf(frames[index])[0];
    assert.ok(record);
    const reasons = new Map<string, number>();
    const pump = parsePump(record, reasons);
    assert.ok(pump, `frame ${index}`);
    assert.equal(reasons.size, 0, [...reasons.keys()].join(','));
    assert.equal(record.handle, expected[index].handle);
    assert.equal(pump.block2d, 0x464n);
    assert.equal(pump.block3d, 0x7c4n);
    assert.equal(pump.equipmentVersion, 2);
    assert.equal(pump.version, 1);
    assert.equal(pump.scale, 100);
    assert.equal(pump.scaleX, 400);
    assert.equal(pump.scaleY, 400);
    assert.equal(pump.scaleZ, 1);
    assert.deepEqual(pump.location, pump.start);
    assert.deepEqual(pump.insert, pump.end);
    approx(pump.start.x, pump.end.x);
    approx(pump.start.y, pump.end.y);
    approx(pump.rotation ?? Number.NaN, expected[index].rotation);
  }
});

test('real TCH_PUMP frames emit native 2D and 3D block references', () => {
  const frames = pumpFrames();
  const frame = frames[0];
  const plan = readResultFrame(decode(frame));
  assert.equal(plan.status, 0);
  assert.equal(plan.applied, 1);
  const entity = plan.entities[0];
  assert.ok(entity);
  assert.equal(entity.handle, 0xf76n);
  assert.equal(entity.primitives.length, 1);
  const block = entity.primitives[0];
  assert.ok(block && block.kind === 5);
  assert.equal(block.block, 0x464n);
  approx(block.origin.x, 30859.390625919903);
  approx(block.origin.y, 5173.70485574437);
  approx(block.origin.z, 0);
  assert.deepEqual(block.scale, { x: 400, y: 400, z: 1 });
  approx(block.rotation, 3 * Math.PI / 2);

  const records = recordsOf(frame);
  const model = modelFromRecords(records);
  const spatial = renderSpatial(model);
  const spatialEntity = spatial.entities.find(item => item.handle === 0xf76n);
  assert.ok(spatialEntity);
  assert.equal(spatialEntity.primitives.length, 1);
  const spatialBlock = spatialEntity.primitives[0];
  assert.ok(spatialBlock && spatialBlock.kind === 5);
  assert.equal(spatialBlock.block, 0x7c4n);
  approx(spatialBlock.origin.x, 30859.390625919903);
  approx(spatialBlock.origin.y, 5173.70485574437);
  approx(spatialBlock.origin.z, 0);
  assert.deepEqual(spatialBlock.scale, { x: 400, y: 400, z: 400 });
  approx(spatialBlock.rotation, 3 * Math.PI / 2);

  for (const kind of ['elevation', 'axon'] as const) {
    const projected = renderView(model, { kind });
    const pump = projected.entities.find(item => item.handle === 0xf76n);
    assert.ok(pump, kind);
    const projectedBlock = pump.primitives[0];
    assert.ok(projectedBlock && projectedBlock.kind === 5);
    assert.equal(projectedBlock.block, 0x7c4n);
    assert.deepEqual(projectedBlock.scale, { x: 400, y: 400, z: 400 });
  }
});

test('synthetic TCH_PUMP uses the last two handles and exact block transform', () => {
  const record = pumpRecord({
    handle: 0x4a0n,
    location: [100, 200, 0],
    insert: [150, 250, 5],
    direction: [0, -1, 0],
    scaleX: 400,
    scaleY: 600,
    block2d: 0x111n,
    block3d: 0x222n,
  });
  const reasons = new Map<string, number>();
  const pump = parsePump(record, reasons);
  assert.ok(pump);
  assert.equal(pump.block2d, 0x111n);
  assert.equal(pump.block3d, 0x222n);
  assert.equal(pump.equipmentVersion, 2);
  assert.deepEqual(pump.location, { x: 100, y: 200, z: 0 });
  assert.deepEqual(pump.insert, { x: 150, y: 250, z: 5 });
  assert.equal(pump.scaleX, 400);
  assert.equal(pump.scaleY, 600);
  approx(pump.rotation ?? Number.NaN, 3 * Math.PI / 2);

  const result = readResultFrame(decode(buildRecordsFrame(401n, 402n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
  const block = result.entities[0]?.primitives[0];
  assert.ok(block && block.kind === 5);
  assert.equal(block.block, 0x111n);
  assert.deepEqual(block.origin, { x: 150, y: 250, z: 5 });
  assert.deepEqual(block.scale, { x: 400, y: 600, z: 1 });
  approx(block.rotation, 3 * Math.PI / 2);

  const spatial = pumpSpatialPrimitive(pump);
  assert.equal(spatial.pending, null);
  assert.ok(spatial.primitive && spatial.primitive.kind === 5);
  assert.equal(spatial.primitive.block, 0x222n);
  assert.deepEqual(spatial.primitive.origin, { x: 100, y: 200, z: 0 });
  assert.deepEqual(spatial.primitive.scale, { x: 400, y: 600, z: 400 });
  approx(spatial.primitive.rotation, 3 * Math.PI / 2);
});

test('TCH_PUMP without block handles reports explicit pending branches', () => {
  const record = pumpRecord({
    handle: 0x4a1n,
    location: [10, 20, 0],
    insert: [10, 20, 0],
    direction: [1, 0, 0],
    scaleX: 400,
    scaleY: 400,
    withHandles: false,
  });
  const reasons = new Map<string, number>();
  const pump = parsePump(record, reasons);
  assert.ok(pump);
  assert.equal(pump.block2d, 0n);
  assert.equal(pump.block3d, 0n);
  const result = readResultFrame(decode(buildRecordsFrame(403n, 404n, [record])));
  assert.equal(result.applied, 0);
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.pump_block2d_pending')), result.diagnostics.join('\n'));
  const spatial = pumpSpatialPrimitive(pump);
  assert.equal(spatial.primitive, null);
  assert.equal(spatial.pending, 'pump_block3d_pending');
  const model = modelFromRecords([record]);
  const rendered = renderSpatial(model);
  assert.ok(rendered.diagnostics.some(line => line.startsWith('vendor.tch.pump_spatial: pump_block3d_pending=1')));
});
