// Native TCH_DBHVACDUCT / TCH_DBHFITTING frame regression tests.
//
// Pins the native 2D/3D bounding boxes from the real mep-demo dump, the
// tolerant cached-tail skip, Runtime-based fitting classification, and the
// explicit pending diagnostics for fitting services whose 3D branches are not
// ported yet.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { parseHvacFitting } from '../../../plugins/tch/src/entities/hvac/hvac.ts';

const FRAMES = new URL('../fixtures/frames/mep.frames.txt', import.meta.url);

interface Point3 { x: number; y: number; z: number }
interface Primitive { kind: number; points?: Point3[]; cx?: number; cy?: number; cz?: number; radius?: number }
interface ParsedResult {
  status: number;
  applied: number;
  diagnostics: string[];
  entities: Array<{ handle: bigint; primitives: Primitive[] }>;
}

function readResult(buffer: ArrayBuffer): ParsedResult {
  const view = new DataView(buffer);
  const result: ParsedResult = {
    status: view.getUint32(24, true),
    applied: view.getUint32(28, true),
    diagnostics: [],
    entities: [],
  };
  let offset = 36;
  const diagnosticCount = view.getUint32(32, true);
  const decoder = new TextDecoder();
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true); offset += 2;
    result.diagnostics.push(decoder.decode(new Uint8Array(buffer, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true); offset += 4;
  for (let index = 0; index < entityCount; index += 1) {
    const handle = view.getBigUint64(offset, true); offset += 8;
    const count = view.getUint32(offset, true); offset += 4;
    const primitives: Primitive[] = [];
    for (let primitive = 0; primitive < count; primitive += 1) {
      const kind = view.getUint8(offset); offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true); offset += 4;
        const points: Point3[] = [];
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
        primitives.push({
          kind,
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
        });
        offset += 48;
      } else if (kind === 3) {
        primitives.push({
          kind,
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
        });
        offset += 32;
      } else if (kind === 4) {
        offset += 48;
        const length = view.getUint16(offset + 1, true);
        offset += 3 + length;
        primitives.push({ kind });
      } else if (kind === 5) {
        offset += 64; primitives.push({ kind });
      } else if (kind === 6) {
        offset += 104; primitives.push({ kind });
      } else if (kind === 7) {
        offset += 66; primitives.push({ kind });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    result.entities.push({ handle, primitives });
  }
  return result;
}

function frameBytes(handle: string): ArrayBuffer {
  for (const line of fs.readFileSync(FRAMES, 'utf8').split('\n')) {
    if (!line.startsWith('SYMFRAME ')) continue;
    const parts = line.split(' ');
    if ((parts[2] ?? '').toLowerCase() !== handle.toLowerCase()) continue;
    const bytes = Buffer.from(parts[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  throw new Error(`frame ${handle} not found`);
}

function allFrames(className: string): Array<{ handle: string; bytes: ArrayBuffer }> {
  const frames: Array<{ handle: string; bytes: ArrayBuffer }> = [];
  for (const line of fs.readFileSync(FRAMES, 'utf8').split('\n')) {
    if (!line.startsWith('SYMFRAME ')) continue;
    const parts = line.split(' ');
    if (parts[1] !== className) continue;
    const bytes = Buffer.from(parts[3], 'hex');
    frames.push({
      handle: parts[2],
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }
  return frames;
}

function parseFitting(handle: string) {
  const view = new DataView(frameBytes(handle));
  const records = parseRecords(view, 28, view.getUint32(24, true));
  return parseHvacFitting(records[0], new Map());
}

function bounds(result: ParsedResult): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const entity of result.entities) {
    for (const primitive of entity.primitives) {
      for (const point of primitive.points ?? []) {
        const values = [point.x, point.y, point.z];
        for (let axis = 0; axis < 3; axis += 1) {
          min[axis] = Math.min(min[axis], values[axis]);
          max[axis] = Math.max(max[axis], values[axis]);
        }
      }
      if (primitive.kind === 2 || primitive.kind === 3) {
        const c = [primitive.cx ?? 0, primitive.cy ?? 0, primitive.cz ?? 0];
        const r = primitive.radius ?? 0;
        for (let axis = 0; axis < 2; axis += 1) {
          min[axis] = Math.min(min[axis], c[axis] - r);
          max[axis] = Math.max(max[axis], c[axis] + r);
        }
      }
    }
  }
  return { min, max };
}

function assertBounds(result: ParsedResult, min: number[], max: number[], tolerance = 1e-2): void {
  const actual = bounds(result);
  for (let axis = 0; axis < 3; axis += 1) {
    assert.ok(Math.abs(actual.min[axis] - min[axis]) <= tolerance,
      `min[${axis}] ${actual.min[axis]} != ${min[axis]}`);
    assert.ok(Math.abs(actual.max[axis] - max[axis]) <= tolerance,
      `max[${axis}] ${actual.max[axis]} != ${max[axis]}`);
  }
}

function segmentKey(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): string {
  const left = `${a.x.toFixed(4)},${a.y.toFixed(4)},${a.z.toFixed(4)}`;
  const right = `${b.x.toFixed(4)},${b.y.toFixed(4)},${b.z.toFixed(4)}`;
  return left <= right ? `${left}|${right}` : `${right}|${left}`;
}

function planSegments(result: ParsedResult): string[] {
  const keys = new Set<string>();
  for (const entity of result.entities) {
    for (const primitive of entity.primitives) {
      const points = primitive.points ?? [];
      if (primitive.kind === 0) {
        for (let index = 1; index < points.length; index += 1) {
          keys.add(segmentKey(points[index - 1], points[index]));
        }
      } else if (primitive.kind === 1) {
        for (let index = 0; index + 1 < points.length; index += 2) {
          keys.add(segmentKey(points[index], points[index + 1]));
        }
      }
    }
  }
  return [...keys].sort();
}

test('TCH_DBHVACDUCT horizontal frame matches native 3D duct bounds', () => {
  const bytes = frameBytes('6143');
  const plan = readResult(decode(bytes));
  assert.equal(plan.status, 0);
  assert.ok(plan.applied > 0);
  assert.equal(plan.entities[0].primitives.length, 5);
  assert.deepEqual(planSegments(plan), [
    '71482.0726,7089.6614,0.0000|71482.0727,12788.0864,0.0000',
    '71482.0726,7089.6614,0.0000|72282.0726,7089.6614,0.0000',
    '71482.0727,12788.0864,0.0000|72282.0727,12788.0864,0.0000',
    '71882.0726,7089.6614,0.0000|71882.0727,12788.0864,0.0000',
    '72282.0726,7089.6614,0.0000|72282.0727,12788.0864,0.0000',
  ]);
  const spatial = readResult(decodeView(bytes, 'spatial'));
  assert.equal(spatial.applied, 1);
  assert.equal(spatial.entities[0].primitives[0].kind, 1);
  assert.equal(spatial.entities[0].primitives[0].points?.length, 24);
  // Native T30 emits four side faces (no end caps) for this straight duct.
  assertBounds(spatial, [71482.07, 7089.66, 2750], [72282.07, 12788.09, 3250]);
});

test('TCH_DBHVACDUCT vertical frame uses cross-section plan and native 3D height', () => {
  const bytes = frameBytes('617a');
  const plan = readResult(decode(bytes));
  assert.equal(plan.status, 0);
  assert.ok(plan.applied > 0);
  assert.ok(plan.diagnostics.some(line => line.startsWith('vendor.tch.hvacduct_cached_edges_ignored')));
  assert.equal(plan.entities[0].primitives.length, 6);
  assert.deepEqual(planSegments(plan), [
    '70401.0017,-8.7635,0.0000|70401.0017,391.2365,0.0000',
    '70401.0017,-8.7635,0.0000|70801.0017,-8.7635,0.0000',
    '70401.0017,391.2365,0.0000|70701.0017,291.2365,0.0000',
    '70401.0017,391.2365,0.0000|70801.0017,391.2365,0.0000',
    '70701.0017,291.2365,0.0000|70801.0017,-8.7635,0.0000',
    '70801.0017,-8.7635,0.0000|70801.0017,391.2365,0.0000',
  ]);
  const spatial = readResult(decodeView(bytes, 'spatial'));
  assertBounds(spatial, [70401, -8.76, 2400], [70801, 391.24, 2550]);
});

test('TCH_DBHFITTING native Runtime selects fitting service and 3D geometry', () => {
  assert.equal(parseFitting('6174')?.runtime, 2);
  assert.equal(parseFitting('6174')?.type, 'elbow');
  assert.equal(parseFitting('6179')?.runtime, 9);
  assert.equal(parseFitting('6179')?.type, 'flange');
  // Runtime 9 wins even when junction keys (R21/Pt3/R9) are also present.
  assert.equal(parseFitting('6182')?.runtime, 9);
  assert.equal(parseFitting('6182')?.type, 'flange');
  assert.equal(parseFitting('619b')?.runtime, 4);
  assert.equal(parseFitting('619b')?.type, 'reducer');
});

test('TCH_DBHFITTING elbow 3D and projected plan match native sample bounds', () => {
  const bytes = frameBytes('6174');
  const plan = readResult(decode(bytes));
  assert.equal(plan.status, 0);
  assert.ok(plan.applied > 0);
  assert.equal(plan.entities[0].primitives.length, 5);
  assert.deepEqual(planSegments(plan), [
    '70401.0017,-8.7635,0.0000|70401.0017,391.2365,0.0000',
    '70401.0017,-8.7635,0.0000|71050.9917,-8.7636,0.0000',
    '70401.0017,391.2365,0.0000|71050.9917,391.2364,0.0000',
    '70601.0017,191.2365,0.0000|71050.9917,191.2364,0.0000',
    '71050.9917,-8.7636,0.0000|71050.9917,391.2364,0.0000',
  ]);
  const spatial = readResult(decodeView(bytes, 'spatial'));
  assert.ok(spatial.applied > 0);
  assertBounds(spatial, [70401, -8.76, 2550.01], [71050.99, 391.24, 3200]);
});

test('TCH_DBHFITTING flange 3D ring matches native sample bounds', () => {
  for (const [handle, min, max] of [
    ['6179', [70376, -33.76, 2550], [70826, 416.24, 2550.01]],
    ['617f', [72988.9, -33.76, 2775], [72988.92, 416.24, 3225]],
  ] as const) {
    const bytes = frameBytes(handle);
    const plan = readResult(decode(bytes));
    assert.equal(plan.status, 0, handle);
    assert.ok(plan.applied > 0, handle);
    if (handle === '6179') {
      assert.equal(plan.entities[0].primitives.length, 4);
      assert.deepEqual(planSegments(plan), [
        '70376.0017,-33.7635,0.0000|70376.0017,416.2365,0.0000',
        '70376.0017,-33.7635,0.0000|70826.0017,-33.7635,0.0000',
        '70376.0017,416.2365,0.0000|70826.0017,416.2365,0.0000',
        '70826.0017,-33.7635,0.0000|70826.0017,416.2365,0.0000',
      ]);
    } else {
      assert.equal(plan.entities[0].primitives.length, 1);
      assert.deepEqual(planSegments(plan), [
        '72988.9118,-33.7635,0.0000|72988.9118,416.2365,0.0000',
      ]);
    }
    const spatial = readResult(decodeView(bytes, 'spatial'));
    assert.ok(spatial.applied > 0, handle);
    assertBounds(spatial, [...min], [...max]);
  }
});

test('unported fitting services keep plan fallback and explicit pending 3D code', () => {
  const bytes = frameBytes('6183'); // Runtime 5 = tee service
  const spatial = readResult(decodeView(bytes, 'spatial'));
  assert.ok(spatial.entities.length > 0, 'plan fallback remains visible');
  assert.ok(spatial.diagnostics.some(line =>
    line.startsWith('vendor.tch.hvacfitting_spatial: tee_3d_pending')));
});

test('all real mep duct and fitting frames decode without refusal', () => {
  for (const className of ['TCH_DBHVACDUCT', 'TCH_DBHFITTING']) {
    const frames = allFrames(className);
    assert.ok(frames.length > 0, className);
    for (const frame of frames) {
      const result = readResult(decode(frame.bytes));
      assert.equal(result.status, 0, `${className} ${frame.handle} status`);
      assert.ok(result.applied > 0, `${className} ${frame.handle} applied`);
      assert.ok(!result.diagnostics.some(line =>
        line.includes('hvacfitting_type') ||
        line.includes('hvacfitting_layout') ||
        line.includes('hvacfitting_unsupported_version') ||
        line.includes('hvacduct_layout') ||
        line.includes('hvacduct_unsupported_version')),
      `${className} ${frame.handle}: ${result.diagnostics.join(', ')}`);
    }
  }
});
