// Real-frame regressions for annotation symbol/dimension plan geometry, text
// placement and spatial (3D) suppression.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';

function frame(file: string, cls: string, handle: string): ArrayBuffer {
  const text = fs.readFileSync(new URL(`../fixtures/frames/${file}.frames.txt`, import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME ${cls} ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing ${cls} ${handle} in ${file}`);
}

function planPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decode(input));
  assert.equal(result.status, 0);
  const entity = result.entities.find(entry => entry.handle === handle);
  assert.ok(entity, `missing plan entity ${handle.toString(16)}`);
  return entity.primitives;
}

function spatialPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decodeView(input, 'spatial'));
  const entity = result.entities.find(entry => entry.handle === handle);
  return entity ? entity.primitives : [];
}

function approx(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1e-6, `${label}: ${actual} != ${expected}`);
}

function onlyText(primitives: readonly Primitive[]): Extract<Primitive, { kind: 4 }> {
  const texts = primitives.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.equal(texts.length, 1);
  return texts[0];
}

test('TCH_ARROW real frames emit the native tail+base polyline, stored/v5 text and no 3D', () => {
  // circletext 3166: v3 record stores the text location; the polyline appends
  // one base vertex 300 units back from the tip.
  const arrow = frame('circletext', 'TCH_ARROW', '3166');
  const prims = planPrimitives(arrow, 0x3166n);
  const path = prims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(path.length, 1);
  assert.equal(path[0].points.length, 5);
  approx(path[0].points[3].x, 77442.75260929414, 'arrow v3 x');
  approx(path[0].points[3].y, -98159.4302719176, 'arrow v3 y');
  approx(path[0].points[4].x, 77442.75260929414, 'arrow base x');
  approx(path[0].points[4].y, -97859.4302719176, 'arrow base y');
  const label = onlyText(prims);
  assert.equal(label.text, '下');
  assert.equal(label.height, 350);
  assert.equal(label.attachment, 2);
  approx(label.origin.x, 75742.75260929414, 'stored text x');
  approx(label.origin.y, -99964.4302719176, 'stored text y');
  assert.deepEqual(spatialPrimitives(arrow, 0x3166n), []);

  // mep 4a14: v5 record derives the text from the first segment.
  const mepArrow = frame('mep', 'TCH_ARROW', '4a14');
  const mepPrims = planPrimitives(mepArrow, 0x4a14n);
  const mepPath = mepPrims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(mepPath.length, 1);
  assert.equal(mepPath[0].points.length, 3);
  approx(mepPath[0].points[2].x, 60426.31137495089, 'mep arrow base x');
  approx(mepPath[0].points[2].y, -34823.85908182338, 'mep arrow base y');
  const mepLabel = onlyText(mepPrims);
  assert.equal(mepLabel.text, '上');
  assert.equal(mepLabel.attachment, 4);
  approx(mepLabel.origin.x, 62402.46279167943, 'mep text x');
  approx(mepLabel.origin.y, -34823.85908182338, 'mep text y');
  assert.deepEqual(spatialPrimitives(mepArrow, 0x4a14n), []);

  // vertical-section 418fa: mode-2 slope arrow keeps its stored text point.
  const slope = frame('vertical-section', 'TCH_ARROW', '418fa');
  const slopePrims = planPrimitives(slope, 0x418fan);
  const slopePath = slopePrims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(slopePath.length, 1);
  assert.equal(slopePath[0].points.length, 3);
  approx(slopePath[0].points[2].x, 1110591.2010363555, 'slope base x');
  approx(slopePath[0].points[2].y, 2406368.711775845, 'slope base y');
  const slopeLabel = onlyText(slopePrims);
  assert.equal(slopeLabel.text, 'i=0.02');
  assert.equal(slopeLabel.height, 3.75);
  assert.equal(slopeLabel.attachment, 8);
  approx(slopeLabel.origin.x, 1110586.3260363555, 'slope text x');
  approx(slopeLabel.origin.y, 2406370.1444176743, 'slope text y');
  assert.deepEqual(spatialPrimitives(slope, 0x418fan), []);
});

test('TCH_ELEVATION real frames format standard text and place right-side labels natively', () => {
  for (const [handle, value, x, y] of [
    ['49a2', '-0.300', 73596.58210928683, -45510.05012011016],
    ['4a1e', '%%P0.000', 70909.41208410569, -29744.800090124365],
    ['4a1f', '-0.300', 75855.00850262653, -29296.99584068288],
  ] as const) {
    const input = frame('mep', 'TCH_ELEVATION', handle);
    const prims = planPrimitives(input, BigInt(`0x${handle}`));
    const lines = prims.filter((p): p is Extract<Primitive, { kind: 1 }> => p.kind === 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].points.length, 6);
    const label = onlyText(prims);
    assert.equal(label.text, value);
    assert.equal(label.attachment, 9);
    approx(label.origin.x, x, `${handle} text x`);
    approx(label.origin.y, y, `${handle} text y`);
    assert.deepEqual(spatialPrimitives(input, BigInt(`0x${handle}`)), []);
  }
});

test('TCH_SYMB_SECTION real frames keep plan geometry and suppress spatial output', () => {
  for (const [file, handle, label] of [
    ['mep', '4c28', 'I'],
    ['water-pump', '1075', '1'],
  ] as const) {
    const input = frame(file, 'TCH_SYMB_SECTION', handle);
    const prims = planPrimitives(input, BigInt(`0x${handle}`));
    assert.equal(prims.length, 4);
    const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
    assert.equal(texts.length, 2);
    assert.deepEqual(texts.map(item => item.text), [label, label]);
    assert.deepEqual(spatialPrimitives(input, BigInt(`0x${handle}`)), []);
  }
});

test('TCH_DIMENSION2 plan geometry stays and spatial output is suppressed', () => {
  const input = frame('circletext', 'TCH_DIMENSION2', '317d');
  const prims = planPrimitives(input, 0x317dn);
  const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.deepEqual(texts.map(item => item.text), ['25340']);
  assert.deepEqual(spatialPrimitives(input, 0x317dn), []);
  const spatial = readResultFrame(decodeView(input, 'spatial'));
  assert.ok(spatial.diagnostics.some(line => line.startsWith('vendor.tch.dimension_spatial: plan_only=')));
});
