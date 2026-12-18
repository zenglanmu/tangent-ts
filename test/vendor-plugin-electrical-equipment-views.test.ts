// Native 2D/3D checks for electrical equipment supports and fittings:
// block/polyline plan output, 3D face wireframes, and pending diagnostics for
// branches that are not yet drawn.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import { parseEEquipment, eEquipment3dPrimitives, eEquipmentPrimitives } from '../src/entities/electric/eequipment.ts';
import { parseEFitting, eFittingPrimitives } from '../src/entities/electric/efit.ts';
import { parseRecords } from '../src/abi/records.ts';
import { modelFromRecords } from '../src/view/view.ts';
import { renderSpatial } from '../src/view/spatial.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/frames');

function frameBytes(file: string, className: string, handle: string): ArrayBuffer {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const line = lines.find(entry => entry.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle} in ${file}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function allFrames(file: string, className: string): ArrayBuffer[] {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  return lines.filter(entry => entry.startsWith(`SYMFRAME ${className} `)).map(entry => {
    const bytes = Buffer.from(entry.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  });
}

function recordFromFrame(frame: ArrayBuffer, className: string) {
  const view = new DataView(frame);
  const records = parseRecords(view, 28, view.getUint32(24, true));
  const record = records.find(item => item.className === className);
  assert.ok(record);
  return record;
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

type MapItem =
  | { key: string; type: 5; number: number }
  | { key: string; type: 3; number: number }
  | { key: string; type: 0x4005; point: [number, number, number] }
  | { key: string; type: 0x4007; point: [number, number, number] }
  | { key: string; type: 0x15 }
  | { key: string; type: 8; text: string };

function writeInlineMap(writer: BitWriter, items: MapItem[]): void {
  writeInlineText(writer, 'TDBXDATAMAP_BLOCK_BEGIN_');
  for (const item of items) {
    writeInlineText(writer, item.key);
    writer.bitLong(item.type);
    if (item.type === 5) writer.bitDouble(item.number);
    else if (item.type === 3) writer.bitLong(item.number);
    else if (item.type === 0x4005 || item.type === 0x4007) {
      for (const value of item.point) writer.bitDouble(value);
    } else if (item.type === 8) writeInlineText(writer, item.text);
  }
  writeInlineText(writer, 'TDBXDATAMAP_BLOCK_END_');
}

function base5(main: BitWriter): void {
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
}

function pointKey(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): string {
  const round = (p: { x: number; y: number; z: number }) =>
    [p.x, p.y, p.z].map(value => Number(value.toFixed(4)));
  const first = JSON.stringify(round(a));
  const second = JSON.stringify(round(b));
  return first <= second ? `${first}|${second}` : `${second}|${first}`;
}

function faceSegments(primitives: readonly { kind: number; points: readonly { x: number; y: number; z: number }[] }[]): Set<string> {
  const segments = new Set<string>();
  for (const primitive of primitives) {
    if (primitive.kind !== 0) continue;
    for (let index = 0; index + 1 < primitive.points.length; index += 1) {
      segments.add(pointKey(primitive.points[index], primitive.points[index + 1]));
    }
  }
  return segments;
}

test('equipment support map emits block reference, two arm polylines and 3D boxes', () => {
  const main = new BitWriter();
  base5(main);
  writeInlineMap(main, [
    { key: 'B1', type: 5, number: 300 },
    { key: 'B2', type: 5, number: 100 },
    { key: 'L1', type: 5, number: 300 },
    { key: 'L2', type: 5, number: 100 },
    { key: 'H1', type: 5, number: 10 },
    { key: 'Block_2d', type: 0x15 },
    { key: 'Block_Roateangle', type: 5, number: Math.PI },
    { key: 'DRow_Length', type: 5, number: 650 },
    { key: 'DRow_Start1', type: 0x4005, point: [0, 75, 7000] },
    { key: 'DRow_Start2', type: 0x4005, point: [0, -75, 7000] },
    { key: 'End', type: 0x4005, point: [0, 650, 7000] },
    { key: 'FitSrv', type: 8, text: 'CabFit' },
    { key: 'H', type: 5, number: 42 },
    { key: 'Normal', type: 0x4007, point: [0, 0, 1] },
    { key: 'Pillar_End', type: 0x4005, point: [0, 0, 5378] },
    { key: 'Pillar_Start', type: 0x4005, point: [0, 0, 7000] },
    { key: 'Runtime', type: 3, number: 26 },
    { key: 'Start', type: 0x4005, point: [0, 0, 7000] },
    { key: 'Support_ptlist0', type: 0x4005, point: [0, 0, 6120] },
    { key: 'Support_ptlist1', type: 0x4005, point: [0, 0, 5770] },
    { key: 'Support_ptlist2', type: 0x4005, point: [0, 0, 5420] },
    { key: 'Thisid', type: 0x15 },
    { key: 'Type', type: 3, number: 3 },
    { key: 'W', type: 5, number: 42 },
  ]);
  const handles = new BitWriter();
  writeHandle(handles, 0x1234n); // trailing map slot: Block_2d
  writeHandle(handles, 0x5678n); // trailing map slot: Thisid
  const record = makeRecord('TCH_EEQUIPMENT', 0x5678n, main, { dwgVersion: 1015, handle: handles });
  const parsed = parseRecords(new DataView(buildRecordsFrame(1n, 2n, [record])), 28, 1)[0];
  const reasons = new Map<string, number>();
  const data = parseEEquipment(parsed, reasons);
  assert.ok(data);
  assert.equal(data.block, 0x1234n);
  assert.equal(data.rotation, Math.PI);
  const plan = eEquipmentPrimitives(data, reasons);
  assert.equal(plan.length, 3);
  assert.equal(plan[0].kind, 5);
  if (plan[0].kind === 5) {
    assert.equal(plan[0].block, 0x1234n);
    assert.deepEqual(plan[0].origin, { x: 0, y: 0, z: 7000 });
  }
  assert.ok(plan[1].kind === 0 && plan[2].kind === 0);
  if (plan[1].kind === 0 && plan[2].kind === 0) {
    assert.deepEqual(plan[1].points[1], { x: 0, y: 725, z: 7000 });
    assert.deepEqual(plan[2].points[1], { x: 0, y: -725, z: 7000 });
  }
  const faces = eEquipment3dPrimitives(data, reasons);
  assert.equal(faces.length, 30);
  assert.equal(faceSegments(faces as never).size, 60);
  assert.deepEqual([...reasons.keys()], []);
});

test('real equipment frames emit block plus two polylines and 30 wireframe faces', () => {
  for (const frame of allFrames('electrical.frames.txt', 'TCH_EEQUIPMENT')) {
    const plan = readResultFrame(decode(frame));
    assert.equal(plan.entities.length, 1);
    assert.ok(plan.entities[0].primitives.length >= 1);
    const spatial = readResultFrame(decodeView(frame, 'spatial'));
    assert.ok(spatial.entities.length <= 1);
  }
  const frame = frameBytes('electrical.frames.txt', 'TCH_EEQUIPMENT', '8442');
  const plan = readResultFrame(decode(frame));
  assert.equal(plan.entities[0].primitives.length, 3);
  assert.equal(plan.entities[0].primitives[0].kind, 5);
  assert.equal(plan.entities[0].primitives[1].kind, 0);
  assert.equal(plan.entities[0].primitives[2].kind, 0);
  const spatialPinned = readResultFrame(decodeView(frame, 'spatial'));
  assert.equal(spatialPinned.entities[0].primitives.length, 30);
  assert.equal(faceSegments(spatialPinned.entities[0].primitives as never).size, 60);
  const block = plan.entities[0].primitives[0];
  assert.equal(block.kind, 5);
  if (block.kind === 5) {
    assert.equal(block.block, 0x6e11n);
    assert.equal(block.rotation, 3.1415926535888987);
  }
  const arm = plan.entities[0].primitives[1];
  assert.equal(arm.kind, 0);
  if (arm.kind === 0) {
    assert.ok(Math.abs(arm.points[1].y - 117492.603025) < 1e-5);
  }
});

test('real elbow fittings emit native plan vertices and style 2 3D prisms', () => {
  const elbow = readResultFrame(decode(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '28cb')));
  assert.equal(elbow.entities[0].primitives.length, 8);
  const endpoints = elbow.entities[0].primitives.map(primitive => {
    assert.equal(primitive.kind, 0);
    return primitive.kind === 0 ? primitive.points[1] : undefined;
  });
  assert.ok(Math.abs((endpoints[0]?.x ?? 0) - 14166.527120) < 1e-5);
  assert.ok(Math.abs((endpoints[0]?.y ?? 0) - 113813.840088) < 1e-5);
  assert.ok(Math.abs((endpoints[7]?.x ?? 0) - 14565.055258) < 1e-5);
  for (const endpoint of endpoints) {
    assert.equal(endpoint?.z, 0);
    assert.deepEqual(endpoint && { x: endpoint.x, y: endpoint.y, z: endpoint.z }, endpoint);
  }
  const firstNeutral = elbow.entities[0].primitives[0];
  assert.equal(firstNeutral.kind, 0);
  if (firstNeutral.kind === 0) {
    assert.ok(Math.abs(firstNeutral.points[0].x - 14565.055258) < 1e-5);
    assert.ok(Math.abs(firstNeutral.points[0].y - 113813.840088) < 1e-5);
  }
  const spatial = readResultFrame(decodeView(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '28cb'), 'spatial'));
  assert.equal(spatial.entities[0].primitives.length, 48);
  assert.ok(!spatial.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_elbow_pending')));

  const mepElbow = readResultFrame(decode(frameBytes('mep.frames.txt', 'TCH_EFITTING', '5eef')));
  assert.equal(mepElbow.entities[0].primitives.length, 7);
  const mepFirst = mepElbow.entities[0].primitives[0];
  assert.equal(mepFirst.kind, 0);
  if (mepFirst.kind === 0) {
    assert.ok(Math.abs(mepFirst.points[0].x - 212550.454014) < 1e-5);
    assert.ok(Math.abs(mepFirst.points[0].y - 19799.189422) < 1e-5);
    assert.ok(Math.abs(mepFirst.points[1].x - 211850.454014) < 1e-5);
  }
  const mepEnd = mepElbow.entities[0].primitives[6];
  assert.equal(mepEnd.kind, 0);
  if (mepEnd.kind === 0) {
    assert.ok(Math.abs(mepEnd.points[1].x - 212550.454014) < 1e-5);
    assert.ok(Math.abs(mepEnd.points[1].y - 19799.189422) < 1e-5);
  }
});

test('real tee fittings emit native plan and 3D geometry for style 0/1/2', () => {
  const tee = readResultFrame(decode(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296a')));
  assert.equal(tee.entities[0].primitives.length, 10);
  assert.ok(!tee.diagnostics.some(line => line.startsWith('vendor.tch.efitting_2d_tee_pending')));
  const teeSpatial = readResultFrame(decodeView(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296a'), 'spatial'));
  assert.equal(teeSpatial.entities[0].primitives.length, 15);
  assert.ok(!teeSpatial.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_tee_pending')));
  const styleTee = readResultFrame(decodeView(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296b'), 'spatial'));
  assert.equal(styleTee.entities[0].primitives.length, 78);
  assert.ok(!styleTee.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_tee_pending')));
});

test('synthetic fitting records without native map markers keep the legacy rectangle', () => {
  const main = new BitWriter();
  base5(main);
  writeInlineMap(main, [
    { key: 'Mid', type: 0x4005, point: [10, 20, 0] },
    { key: 'L', type: 5, number: 400 },
    { key: 'H', type: 5, number: 200 },
    { key: 'MajBr', type: 0x4007, point: [1, 0, 0] },
    { key: 'Normal', type: 0x4005, point: [0, 0, 1] },
  ]);
  const record = makeRecord('TCH_EFITTING', 0xbc31n, main, { dwgVersion: 1015 });
  const parsed = parseRecords(new DataView(buildRecordsFrame(3n, 4n, [record])), 28, 1)[0];
  const reasons = new Map<string, number>();
  const data = parseEFitting(parsed, reasons);
  assert.ok(data);
  assert.equal(data.native, false);
  const primitives = eFittingPrimitives(data, reasons);
  assert.equal(primitives.length, 1);
  assert.equal(primitives[0].kind, 0);
});

test('fitting model records participate in spatial replacement', () => {
  const frame = frameBytes('electrical.frames.txt', 'TCH_EFITTING', '28cb');
  const record = recordFromFrame(frame, 'TCH_EFITTING');
  const model = modelFromRecords([record]);
  assert.equal(model.eFittings.length, 1);
  const spatial = renderSpatial(model);
  assert.ok(spatial.entities.length >= 1);
  assert.ok(!spatial.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_elbow_pending')));
});
