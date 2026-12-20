// Native 3D geometry checks for HVAC fittings (elbow station layout) and
// electrical cable-tray fittings (elbow/tee styles) against real T30 frames.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/frames');

function frameBytes(file: string, className: string, handle: string): ArrayBuffer {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const line = lines.find(entry => entry.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle} in ${file}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function uniqueSegments(primitives: readonly { kind: number; points?: readonly { x: number; y: number; z: number }[] }[]): Set<string> {
  const key = (p: { x: number; y: number; z: number }) =>
    `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`;
  const segments = new Set<string>();
  for (const primitive of primitives) {
    if (primitive.kind !== 0 && primitive.kind !== 1) continue;
    const points = primitive.points ?? [];
    const step = primitive.kind === 0 ? 1 : 2;
    for (let index = 0; index + 1 < points.length; index += step) {
      const a = key(points[index]);
      const b = key(points[index + 1]);
      segments.add(a <= b ? `${a}|${b}` : `${b}|${a}`);
    }
  }
  return segments;
}

function pointKeys(primitives: readonly { kind: number; points?: readonly { x: number; y: number; z: number }[] }[]): Set<string> {
  const keys = new Set<string>();
  for (const primitive of primitives) {
    for (const point of primitive.points ?? []) {
      keys.add(`${point.x.toFixed(3)},${point.y.toFixed(3)},${point.z.toFixed(3)}`);
    }
  }
  return keys;
}

test('hvac elbow 3D stations use the native tangent-arc ring layout', () => {
  const bytes = frameBytes('mep.frames.txt', 'TCH_DBHFITTING', '6174');
  const spatial = readResultFrame(decodeView(bytes, 'spatial'));
  const primitives = spatial.entities[0].primitives;
  assert.equal(primitives.length, 1);
  assert.equal(primitives[0].kind, 1);
  assert.equal(uniqueSegments(primitives).size, 68);
  const points = pointKeys(primitives);
  // Native ring stations observed in the real mep-demo 3D dump.
  for (const expected of [
    '71050.992,391.236,3200.000',
    '70845.703,-8.764,3179.556',
    '70949.230,-8.764,2793.186',
    '70401.002,-8.764,2600.010',
  ]) assert.ok(points.has(expected), expected);
});

test('real electrical elbow style 0/1 corner 0 emits native 3D faces', () => {
  for (const [file, handle, faces] of [
    ['mep.frames.txt', '5eef', 10],
    ['mep.frames.txt', '5ef5', 10],
  ] as const) {
    const spatial = readResultFrame(decodeView(frameBytes(file, 'TCH_EFITTING', handle), 'spatial'));
    assert.equal(spatial.entities[0].primitives.length, faces, handle);
    assert.equal(uniqueSegments(spatial.entities[0].primitives).size, 23, handle);
    assert.ok(!spatial.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_elbow_pending')));
  }
});

test('real electrical tee frames emit native 2D endpoints and style 0/1 3D faces', () => {
  const tee = readResultFrame(decode(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296a')));
  assert.equal(tee.entities[0].primitives.length, 10);
  const first = tee.entities[0].primitives[0];
  assert.equal(first.kind, 0);
  if (first.kind === 0) {
    assert.ok(Math.abs(first.points[0].x - 28595.055) < 1e-3);
    assert.ok(Math.abs(first.points[0].y - 85063.840) < 1e-3);
    assert.ok(Math.abs(first.points[1].x - 28595.055) < 1e-3);
    assert.ok(Math.abs(first.points[1].y - 86263.840) < 1e-3);
  }
  const teeSpatial = readResultFrame(decodeView(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296a'), 'spatial'));
  assert.equal(teeSpatial.entities[0].primitives.length, 15);
  assert.equal(uniqueSegments(teeSpatial.entities[0].primitives).size, 34);

  const mepTee = readResultFrame(decode(frameBytes('mep.frames.txt', 'TCH_EFITTING', '5ef3')));
  assert.equal(mepTee.entities[0].primitives.length, 10);
  const mepTeeSpatial = readResultFrame(decodeView(frameBytes('mep.frames.txt', 'TCH_EFITTING', '5ef3'), 'spatial'));
  assert.equal(mepTeeSpatial.entities[0].primitives.length, 15);
  assert.equal(uniqueSegments(mepTeeSpatial.entities[0].primitives).size, 34);
  assert.ok(!mepTeeSpatial.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_tee_pending')));

  const styleTee = readResultFrame(decode(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296b')));
  assert.equal(styleTee.entities[0].primitives.length, 13);
  const styleFirst = styleTee.entities[0].primitives[0];
  assert.equal(styleFirst.kind, 0);
  if (styleFirst.kind === 0) {
    assert.ok(Math.abs(styleFirst.points[0].x - 27695.055) < 1e-3);
    assert.ok(Math.abs(styleFirst.points[0].y - 85963.840) < 1e-3);
    assert.ok(Math.abs(styleFirst.points[1].x - 27695.055) < 1e-3);
    assert.ok(Math.abs(styleFirst.points[1].y - 85363.840) < 1e-3);
  }
  const bevel = styleTee.entities[0].primitives[9];
  assert.equal(bevel.kind, 0);
  if (bevel.kind === 0) {
    assert.ok(Math.abs(bevel.points[1].x - 28595.055) < 1e-3);
    assert.ok(Math.abs(bevel.points[1].y - 85865.312) < 1e-3);
  }
});

test('style 2 electrical elbow and tee branches emit native prism faces', () => {
  const elbow = readResultFrame(decodeView(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '28cb'), 'spatial'));
  assert.equal(elbow.entities[0].primitives.length, 48);
  assert.equal(uniqueSegments(elbow.entities[0].primitives).size, 84);
  assert.ok(pointKeys(elbow.entities[0].primitives).has('13700.411,113813.840,6300.000'));
  assert.ok(!elbow.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_elbow_pending')));
  const tee = readResultFrame(decodeView(frameBytes('electrical.frames.txt', 'TCH_EFITTING', '296b'), 'spatial'));
  assert.equal(tee.entities[0].primitives.length, 78);
  assert.equal(uniqueSegments(tee.entities[0].primitives).size, 139);
  assert.ok(!tee.diagnostics.some(line => line.startsWith('vendor.tch.efitting_spatial_tee_pending')));
});
