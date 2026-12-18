// Native view regressions for generated stair family fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';

interface Point { x: number; y: number; z: number }
interface ParsedPrimitive { kind: number; points: Point[] }
interface ParsedEntity { handle: bigint; primitives: ParsedPrimitive[] }
interface ParsedFrame { status: number; applied: number; diagnostics: string[]; entities: ParsedEntity[] }

function parseFrame(frame: ArrayBuffer): ParsedFrame {
  const view = new DataView(frame);
  const status = view.getUint32(24, true);
  const applied = view.getUint32(28, true);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    diagnostics.push(decoder.decode(new Uint8Array(frame, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: ParsedEntity[] = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedPrimitive[] = [];
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points: Point[] = [];
        for (let point = 0; point < pointCount; point += 1) {
          points.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else {
        throw new Error(`unexpected primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { status, applied, diagnostics, entities };
}

function fixtureFrame(className: string, handle: string): ArrayBuffer {
  const path = new URL('../fixtures/generated/base14_pending.frames.txt', import.meta.url);
  const line = fs.readFileSync(path, 'utf8').split('\n')
    .find(entry => entry.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function segmentsOf(result: ParsedFrame): Array<[Point, Point]> {
  const segments: Array<[Point, Point]> = [];
  for (const entity of result.entities) {
    for (const primitive of entity.primitives) {
      if (primitive.kind === 0) {
        for (let index = 0; index + 1 < primitive.points.length; index += 1) {
          segments.push([primitive.points[index], primitive.points[index + 1]]);
        }
      } else {
        for (let index = 0; index + 1 < primitive.points.length; index += 2) {
          segments.push([primitive.points[index], primitive.points[index + 1]]);
        }
      }
    }
  }
  return segments;
}

function uniqueSegments(segments: readonly [Point, Point][]): number {
  const set = new Set<string>();
  const key = (p: Point): string => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
  for (const [a, b] of segments) {
    const left = key(a); const right = key(b);
    set.add(left <= right ? `${left}|${right}` : `${right}|${left}`);
  }
  return set.size;
}

function hasSegment(segments: readonly [Point, Point][],
  from: readonly [number, number, number], to: readonly [number, number, number]): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-3;
  const same = (p: Point, q: readonly [number, number, number]): boolean =>
    near(p.x, q[0]) && near(p.y, q[1]) && near(p.z, q[2]);
  return segments.some(([a, b]) =>
    (same(a, from) && same(b, to)) || (same(a, to) && same(b, from)));
}

test('auto stair plan matches the native 137-segment geometry and has no spatial prims', () => {
  const frame = fixtureFrame('TCH_AUTOSTAIR', '1ca');
  const plan = parseFrame(decode(frame));
  assert.equal(plan.status, 0);
  const segments = segmentsOf(plan);
  assert.equal(uniqueSegments(segments), 137);
  // Flight side, clipped tread and break symbol endpoints.
  assert.ok(hasSegment(segments, [274, -7300, 0], [274, -5234.2528, 0]));
  assert.ok(hasSegment(segments, [274, -7000, 0], [1474, -7000, 0]));
  assert.ok(hasSegment(segments, [0, -5208.0275, 0], [786.8169, -4984.848, 0]));
  assert.ok(hasSegment(segments, [785.7242, -4909.9522, 0], [943.1984, -5128.0075, 0]));
  assert.ok(hasSegment(segments, [2510.0521, -4600, 0], [2776.2553, -4600, 0]));
  assert.ok(hasSegment(segments, [1719, -8368.5, 0], [1877, -8368.5, 0]));
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  assert.equal(spatial.entities.length, 0);
});

test('double multi stair plan and spatial match the native segment sets', () => {
  const frame = fixtureFrame('TCH_DOUBLEMULSTAIR', '227');
  const plan = parseFrame(decode(frame));
  assert.equal(plan.status, 0);
  const planSegments = segmentsOf(plan);
  assert.equal(uniqueSegments(planSegments), 38);
  assert.ok(hasSegment(planSegments, [0, 0, 0], [0, -1200, 0]));
  assert.ok(hasSegment(planSegments, [900, 0, 0], [2200, 0, 0]));
  assert.ok(hasSegment(planSegments, [1010, 150, 0], [1010, -1140, 0]));
  assert.ok(hasSegment(planSegments, [2150, 150, 0], [2150, -1200, 0]));

  const spatial = parseFrame(decodeView(frame, 'spatial'));
  assert.equal(spatial.status, 0);
  const spatialSegments = segmentsOf(spatial);
  assert.equal(uniqueSegments(spatialSegments), 102);
  assert.ok(hasSegment(spatialSegments, [0, 0, 0], [1200, -1200, 0]));
  assert.ok(hasSegment(spatialSegments, [0, 0, 0], [0, 0, -120]));
  assert.ok(hasSegment(spatialSegments, [950, 150, 900], [1010, 150, 900]));
  assert.ok(hasSegment(spatialSegments, [950, -1200, -68], [1200, -1200, 812]));
  assert.ok(hasSegment(spatialSegments, [1140, -1050, 900], [1200, -1050, 780]));
});
