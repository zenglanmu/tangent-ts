// Contract tests for the kind-6 affine block primitive (`YANR` result frame).
// The layout is fixed: kind byte + u64 block handle + origin + x/y/z axis vectors.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildResult, primitiveBytes, readResultFrame } from '../src/abi/result.ts';
import type { BlockAffinePrimitive, BlockPrimitive } from '../src/abi/types.ts';

function affine(overrides: Partial<Omit<BlockAffinePrimitive, 'kind'>> = {}): BlockAffinePrimitive {
  return {
    kind: 6,
    block: 0x3dd82n,
    origin: { x: 10, y: 20, z: 30 },
    xAxis: { x: 1, y: 0.5, z: 0 },
    yAxis: { x: 0, y: 1, z: 0 },
    zAxis: { x: 0, y: 0, z: 1 },
    ...overrides,
  };
}

function frameWith(primitive: BlockAffinePrimitive): ArrayBuffer {
  return buildResult(7n, 9n, 0, 1, [{ handle: 0x2cn, primitives: [primitive] }], []);
}

test('kind 6 has a fixed 105-byte primitive layout', () => {
  assert.equal(primitiveBytes(affine()), 105);
});

test('kind 6 round-trips through buildResult and readResultFrame', () => {
  const primitive = affine({
    block: 0xabcden,
    origin: { x: -1.25, y: 2.5, z: 7.75 },
    xAxis: { x: 1, y: 0.25, z: 0 },
    yAxis: { x: 0, y: 1, z: 0 },
    zAxis: { x: 0, y: 0, z: 2 },
  });
  const frame = frameWith(primitive);
  assert.equal(frame.byteLength, 36 + 4 + 8 + 4 + 105);
  const parsed = readResultFrame(frame);
  assert.equal(parsed.token, 7n);
  assert.equal(parsed.generation, 9n);
  assert.equal(parsed.applied, 1);
  assert.equal(parsed.primitiveCount, 1);
  assert.equal(parsed.entities.length, 1);
  assert.equal(parsed.entities[0].handle, 0x2cn);
  assert.deepEqual(parsed.entities[0].primitives[0], primitive);
});

test('a kind-5 block insert still round-trips unchanged', () => {
  const block: BlockPrimitive = {
    kind: 5,
    block: 0x3dd82n,
    origin: { x: 1, y: 2, z: 0 },
    scale: { x: 2, y: -0.5, z: 2 },
    rotation: 0.25,
  };
  const frame = buildResult(1n, 1n, 0, 1, [{ handle: 1n, primitives: [block] }], []);
  const parsed = readResultFrame(frame);
  assert.deepEqual(parsed.entities[0].primitives[0], block);
});

test('buildResult refuses a zero block handle, degenerate basis and non-finite axes', () => {
  assert.throws(() => frameWith(affine({ block: 0n })), /vendor\.invalid_block_affine/);
  assert.throws(
    () => frameWith(affine({ yAxis: { x: 0, y: 0, z: 0 } })),
    /vendor\.invalid_block_affine/,
  );
  assert.throws(
    () => frameWith(affine({ zAxis: { x: 2, y: 1, z: 0 } })),
    /vendor\.invalid_block_affine/,
    'coplanar axes have a zero determinant',
  );
  assert.throws(
    () => frameWith(affine({ xAxis: { x: Number.NaN, y: 0, z: 0 } })),
    /vendor\.invalid_block_affine/,
  );
  assert.throws(
    () => frameWith(affine({ xAxis: { x: 2e6, y: 0, z: 0 } })),
    /vendor\.invalid_block_affine/,
    'an unbounded axis is refused',
  );
});

test('readResultFrame rejects corrupted kind-6 payloads', () => {
  // Primitive payload starts at byte 53: kind at 52, block 53..61, origin 61..85,
  // xAxis 85..109, yAxis 109..133, zAxis 133..157.
  const zeroBlock = new Uint8Array(frameWith(affine()));
  new DataView(zeroBlock.buffer).setBigUint64(53, 0n, true);
  assert.throws(
    () => readResultFrame(zeroBlock.buffer),
    /vendor\.invalid_block_affine/,
  );
  const nanAxis = new Uint8Array(frameWith(affine()));
  new DataView(nanAxis.buffer).setFloat64(85, Number.NaN, true);
  assert.throws(() => readResultFrame(nanAxis.buffer), /vendor\.invalid_block_affine/);
  const degenerate = new Uint8Array(frameWith(affine()));
  const view = new DataView(degenerate.buffer);
  view.setFloat64(109, 0, true);
  view.setFloat64(117, 0, true);
  view.setFloat64(125, 0, true);
  assert.throws(
    () => readResultFrame(degenerate.buffer),
    /vendor\.invalid_block_affine/,
  );
  const frame = frameWith(affine());
  assert.throws(() => readResultFrame(frame.slice(0, frame.byteLength - 1)), /vendor\.truncated/);
});
