// Contract tests for the kind-7 fit-scaled block primitive and its helpers.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildResult, primitiveBytes, readResultFrame } from '../src/abi/result.ts';
import type { BlockFitPrimitive } from '../src/abi/types.ts';
import {
  BLOCK_FIT_ANCHOR_BOTTOM_CENTER,
  BLOCK_FIT_ANCHOR_CENTER_XY,
  BLOCK_FIT_ANCHOR_ORIGIN,
  BLOCK_FIT_FLAG_Y_FOLLOW_X,
  blockFitPrimitive,
  doorWinBlockFit,
} from '../src/view/block-fit.ts';

function fit(overrides: Partial<Omit<BlockFitPrimitive, 'kind'>> = {}): BlockFitPrimitive {
  return {
    kind: 7,
    block: 0x3dd82n,
    origin: { x: 10, y: 20, z: 30 },
    targetSize: { x: 400, y: 300, z: -1 },
    rotation: 0.25,
    anchor: BLOCK_FIT_ANCHOR_CENTER_XY,
    flags: 0,
    ...overrides,
  };
}

function frameWith(primitive: BlockFitPrimitive): ArrayBuffer {
  return buildResult(7n, 9n, 0, 1, [{ handle: 0x2cn, primitives: [primitive] }], []);
}

test('kind 7 has a fixed 67-byte primitive layout', () => {
  assert.equal(primitiveBytes(fit()), 67);
});

test('kind 7 round-trips through buildResult and readResultFrame', () => {
  const primitive = fit({
    block: 0xabcden,
    origin: { x: -1.25, y: 2.5, z: 7.75 },
    targetSize: { x: 100, y: 200, z: -1 },
    rotation: -0.5,
    anchor: BLOCK_FIT_ANCHOR_BOTTOM_CENTER,
    flags: BLOCK_FIT_FLAG_Y_FOLLOW_X,
  });
  const frame = frameWith(primitive);
  assert.equal(frame.byteLength, 36 + 4 + 8 + 4 + 67);
  const parsed = readResultFrame(frame);
  assert.equal(parsed.token, 7n);
  assert.equal(parsed.generation, 9n);
  assert.equal(parsed.applied, 1);
  assert.equal(parsed.primitiveCount, 1);
  assert.equal(parsed.entities.length, 1);
  assert.equal(parsed.entities[0].handle, 0x2cn);
  assert.deepEqual(parsed.entities[0].primitives[0], primitive);
});

test('buildResult refuses invalid kind-7 handles, anchors, flags and values', () => {
  assert.throws(() => frameWith(fit({ block: 0n })), /vendor\.invalid_block_fit/);
  assert.throws(() => frameWith(fit({ anchor: 3 })), /vendor\.invalid_block_fit/);
  assert.throws(() => frameWith(fit({ anchor: 1.5 })), /vendor\.invalid_block_fit/);
  assert.throws(() => frameWith(fit({ flags: 2 })), /vendor\.invalid_block_fit/);
  assert.throws(() => frameWith(fit({ rotation: Number.POSITIVE_INFINITY })), /vendor\.invalid_block_fit/);
  assert.throws(
    () => frameWith(fit({ targetSize: { x: Number.NaN, y: 1, z: 1 } })),
    /vendor\.invalid_block_fit/,
  );
  assert.throws(
    () => frameWith(fit({ origin: { x: 0, y: 0, z: 2e12 } })),
    /vendor\.invalid_block_fit/,
  );
});

test('readResultFrame rejects corrupted kind-7 payloads', () => {
  // Primitive payload starts at byte 53: kind at 52, block 53..61,
  // origin 61..85, target 85..109, rotation 109..117, anchor 117, flags 118.
  const zeroBlock = new Uint8Array(frameWith(fit()));
  new DataView(zeroBlock.buffer).setBigUint64(53, 0n, true);
  assert.throws(() => readResultFrame(zeroBlock.buffer), /vendor\.invalid_block_fit/);

  const badAnchor = new Uint8Array(frameWith(fit()));
  badAnchor[117] = 9;
  assert.throws(() => readResultFrame(badAnchor.buffer), /vendor\.invalid_block_fit/);

  const badFlags = new Uint8Array(frameWith(fit()));
  badFlags[118] = 4;
  assert.throws(() => readResultFrame(badFlags.buffer), /vendor\.invalid_block_fit/);

  const nanTarget = new Uint8Array(frameWith(fit()));
  new DataView(nanTarget.buffer).setFloat64(85, Number.NaN, true);
  assert.throws(() => readResultFrame(nanTarget.buffer), /vendor\.invalid_block_fit/);

  const frame = frameWith(fit());
  assert.throws(() => readResultFrame(frame.slice(0, frame.byteLength - 1)), /vendor\.truncated/);
});

test('blockFitPrimitive applies defaults and rejects invalid specs', () => {
  const primitive = blockFitPrimitive({
    block: 0x15cn,
    origin: { x: 1, y: 2, z: 0 },
    targetSize: { x: 100, y: 100, z: -1 },
  });
  assert.deepEqual(primitive, {
    kind: 7,
    block: 0x15cn,
    origin: { x: 1, y: 2, z: 0 },
    targetSize: { x: 100, y: 100, z: -1 },
    rotation: 0,
    anchor: BLOCK_FIT_ANCHOR_ORIGIN,
    flags: 0,
  });
  assert.equal(blockFitPrimitive({
    block: 0n,
    origin: { x: 0, y: 0, z: 0 },
    targetSize: { x: 1, y: 1, z: 1 },
  }), null);
  assert.equal(blockFitPrimitive({
    block: 1n,
    origin: { x: 0, y: 0, z: 0 },
    targetSize: { x: 1, y: 1, z: 1 },
    anchor: 4,
  }), null);
  assert.equal(blockFitPrimitive({
    block: 1n,
    origin: { x: Number.NaN, y: 0, z: 0 },
    targetSize: { x: 1, y: 1, z: 1 },
  }), null);
});

test('doorWinBlockFit fits X/Z and enables the Y-follow-X rule', () => {
  const primitive = doorWinBlockFit({
    block: 0x55n,
    origin: { x: 3, y: 4, z: 5 },
    lineLength: 120,
    thickness: 40,
    rotation: Math.PI / 6,
  });
  assert.deepEqual(primitive, {
    kind: 7,
    block: 0x55n,
    origin: { x: 3, y: 4, z: 5 },
    targetSize: { x: 120, y: 0, z: 40 },
    rotation: Math.PI / 6,
    anchor: BLOCK_FIT_ANCHOR_ORIGIN,
    flags: BLOCK_FIT_FLAG_Y_FOLLOW_X,
  });
});
