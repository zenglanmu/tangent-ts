// Native TCH_RADIATOR geometry regression: centre + rotation + length/width/height.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';

function frame(handle: string): ArrayBuffer {
  const text = fs.readFileSync(new URL('../fixtures/frames/radiator.frames.txt', import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME TCH_RADIATOR ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing radiator frame ${handle}`);
}

function bounds(points: Array<{ x: number; y: number; z: number }>) {
  return {
    xmin: Math.min(...points.map(point => point.x)),
    xmax: Math.max(...points.map(point => point.x)),
    ymin: Math.min(...points.map(point => point.y)),
    ymax: Math.max(...points.map(point => point.y)),
    zmin: Math.min(...points.map(point => point.z)),
    zmax: Math.max(...points.map(point => point.z)),
  };
}

test('TCH_RADIATOR plan rectangle and spatial box match native geometry', () => {
  const result = readResultFrame(decode(frame('1b4c')));
  const primitive = result.entities[0]?.primitives[0];
  assert.ok(primitive && primitive.kind === 0);
  assert.equal(primitive.points.length, 5);
  const box = bounds(primitive.points);
  assert.ok(Math.abs(box.xmin - 73323.55988242557) < 1e-6);
  assert.ok(Math.abs(box.xmax - 74123.55988242557) < 1e-6);
  assert.ok(Math.abs(box.ymin - 23141.21223807607) < 1e-6);
  assert.ok(Math.abs(box.ymax - 23341.21223807607) < 1e-6);
  assert.equal(box.zmin, 0);
  assert.equal(box.zmax, 0);

  const spatial = readResultFrame(decodeView(frame('1b4c'), 'spatial'));
  const segments = spatial.entities[0]?.primitives;
  assert.ok(segments && segments.length === 1 && segments[0].kind === 1);
  const points = segments[0].points;
  assert.equal(points.length, 24);
  const spatialBox = bounds(points);
  assert.equal(spatialBox.zmin, 250);
  assert.equal(spatialBox.zmax, 850);
});

test('rotated TCH_RADIATOR swaps the long axis according to stored rotation', () => {
  const result = readResultFrame(decode(frame('1b4d')));
  const primitive = result.entities[0]?.primitives[0];
  assert.ok(primitive && primitive.kind === 0);
  const box = bounds(primitive.points);
  assert.ok(Math.abs(box.xmin - 75780.100814374237) < 1e-6);
  assert.ok(Math.abs(box.xmax - 75980.100814374237) < 1e-6);
  assert.ok(Math.abs(box.ymin - 25131.312251005293) < 1e-6);
  assert.ok(Math.abs(box.ymax - 25931.312251005293) < 1e-6);
});
