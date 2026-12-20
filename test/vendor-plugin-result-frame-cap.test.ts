// Contract tests for the result-frame byte cap on full-drawing spatial results.

import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_RESULT_BYTES } from '../src/abi/constants.ts';
import { buildResult, readResultFrame } from '../src/abi/result.ts';
import type { Point3 } from '../src/core/bit-reader.ts';

test('result frame cap matches the 32 MiB bound', () => {
  assert.equal(MAX_RESULT_BYTES, 32 * 1024 * 1024);
});

test('a full-drawing spatial result over 4 MiB is encoded and parsed', () => {
  const point: Point3 = { x: 1, y: 2, z: 3 };
  const points = Array.from({ length: 180_000 }, () => point);
  const frame = buildResult(
    1n,
    1n,
    0,
    1,
    [{ handle: 1n, primitives: [{ kind: 0, points }] }],
    [],
  );
  assert.ok(frame.byteLength > 4 * 1024 * 1024);
  assert.ok(frame.byteLength <= MAX_RESULT_BYTES);
  const parsed = readResultFrame(frame);
  assert.equal(parsed.applied, 1);
  assert.equal(parsed.primitiveCount, 1);
  assert.equal(parsed.entities.length, 1);
  const primitive = parsed.entities[0].primitives[0];
  assert.equal(primitive.kind, 0);
  assert.equal(primitive.kind === 0 ? primitive.points.length : 0, 180_000);
});

test('buildResult still refuses a frame above the 32 MiB cap before allocating', () => {
  const oversized = {
    kind: 0 as const,
    points: { length: Math.ceil(MAX_RESULT_BYTES / 24) + 100 } as unknown as Point3[],
  };
  assert.throws(
    () => buildResult(1n, 1n, 0, 1, [{ handle: 1n, primitives: [oversized] }], []),
    /vendor\.result_too_large/,
  );
});
