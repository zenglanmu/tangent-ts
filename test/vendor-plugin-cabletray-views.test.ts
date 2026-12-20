// Cable tray plan and spatial geometry regressions from real fixture frames.
// Coordinates pin the world-space tray body and true neutralized plan segments.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/frames');

function frameFor(file: string, className: string, handle: string): ArrayBuffer {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const line = lines.find(entry => entry.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle} in ${file}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

interface Point { x: number; y: number; z: number }
interface Primitive { kind: number; points?: Point[] }
interface Decoded { diagnostics: string[]; primitives: Primitive[] }

function readResult(frame: ArrayBuffer): Decoded {
  const view = new DataView(frame);
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  let offset = 24;
  offset += 4; // status
  offset += 4; // applied
  const diagnosticCount = view.getUint32(offset, true); offset += 4;
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true); offset += 2;
    diagnostics.push(decoder.decode(new Uint8Array(frame, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true); offset += 4;
  const primitives: Primitive[] = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    offset += 8;
    const count = view.getUint32(offset, true); offset += 4;
    for (let index = 0; index < count; index += 1) {
      const kind = view.getUint8(offset); offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true); offset += 4;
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
      } else if (kind === 2) {
        offset += 48;
      } else if (kind === 3) {
        offset += 32;
      } else if (kind === 4) {
        const length = view.getUint16(offset + 49, true);
        offset += 51 + length;
      } else if (kind === 5) {
        offset += 64;
      } else if (kind === 6) {
        offset += 104;
      } else if (kind === 7) {
        offset += 66;
      } else {
        throw new Error(`unexpected primitive kind ${kind}`);
      }
    }
  }
  return { diagnostics, primitives };
}

function keyPoint(point: Point): string {
  return `${Math.round(point.x * 1e4)},${Math.round(point.y * 1e4)},${Math.round(point.z * 1e4)}`;
}

function segmentKeys(primitives: readonly Primitive[]): Set<string> {
  const segments = new Set<string>();
  for (const primitive of primitives) {
    const points = primitive.points ?? [];
    if (primitive.kind === 1) {
      for (let index = 0; index + 1 < points.length; index += 2) addSegment(segments, points[index], points[index + 1]);
    } else if (primitive.kind === 0) {
      for (let index = 0; index + 1 < points.length; index += 1) addSegment(segments, points[index], points[index + 1]);
    }
  }
  return segments;
}

function addSegment(target: Set<string>, a: Point, b: Point): void {
  const ka = keyPoint(a);
  const kb = keyPoint(b);
  target.add(ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`);
}

function segment(a: Point, b: Point): string {
  const set = new Set<string>();
  addSegment(set, a, b);
  return [...set][0];
}

function planPairs(frame: ArrayBuffer): Array<[Point, Point]> {
  const decoded = readResult(decode(frame));
  return decoded.primitives.map(primitive => {
    assert.equal(primitive.kind, 0);
    assert.equal(primitive.points?.length, 2);
    return primitive.points! as [Point, Point];
  });
}

function planKeys(frame: ArrayBuffer): Set<string> {
  const set = new Set<string>();
  for (const [from, to] of planPairs(frame)) addSegment(set, from, to);
  return set;
}

test('cable tray plan draws true outline and engine partition segments', () => {
  const mep = frameFor('mep.frames.txt', 'TCH_CABLETRY', '5ee8');
  const mepDecoded = readResult(decode(mep));
  assert.equal(mepDecoded.primitives.length, 4);
  assert.deepEqual(mepDecoded.primitives[0].points, [
    { x: 211850.45401371998, y: 19099.189422473544, z: 0 },
    { x: 212250.45401371998, y: 19099.189422473544, z: 0 },
  ]);
  assert.deepEqual(mepDecoded.primitives[1].points, [
    { x: 212250.45401371998, y: 19099.189422473544, z: 0 },
    { x: 212250.45401371998, y: 1081.7801378665426, z: 0 },
  ]);
  assert.deepEqual(mepDecoded.primitives[2].points, [
    { x: 212250.45401371998, y: 1081.7801378665426, z: 0 },
    { x: 211850.45401371998, y: 1081.7801378665426, z: 0 },
  ]);
  assert.deepEqual(mepDecoded.primitives[3].points, [
    { x: 211850.45401371998, y: 1081.7801378665426, z: 0 },
    { x: 211850.45401371998, y: 19099.189422473544, z: 0 },
  ]);

  const ladder = frameFor('electrical.frames.txt', 'TCH_CABLETRY', '28aa');
  const pairs = planPairs(ladder);
  assert.equal(pairs.length, 18);
  assert.deepEqual(pairs.slice(0, 4).map(([from, to]) => [from.x, from.y, to.x, to.y]), [
    [8743.617319582052, 106940.76888195582, 9343.617319582052, 106940.76888195582],
    [9343.617319582052, 106940.76888195582, 9343.617319582052, 92452.87626327961],
    [9343.617319582052, 92452.87626327961, 8743.617319582052, 92452.87626327961],
    [8743.617319582052, 92452.87626327961, 8743.617319582052, 106940.76888195582],
  ]);
  for (let index = 0; index < 7; index += 1) {
    const y = 94452.87626327961 + index * 2000;
    const first = pairs[4 + index];
    const second = pairs[11 + index];
    assert.deepEqual(first, [
      { x: 8743.617319582052, y, z: 0 },
      { x: 9343.617319582052, y, z: 0 },
    ]);
    assert.deepEqual(second, first);
  }
});

test('cable tray plan keeps stored edge items and trims helper curves against them', () => {
  const ladder = frameFor('electrical.frames.txt', 'TCH_CABLETRY', '28a8');
  const decoded = readResult(decode(ladder));
  assert.equal(decoded.primitives.length, 13);
  const pairs = planPairs(ladder);
  assert.deepEqual(pairs.map(([from, to]) => [
    Math.round(from.x * 1e4), Math.round(from.y * 1e4),
    Math.round(to.x * 1e4), Math.round(to.y * 1e4),
  ]), [
    [298358477, 865785258, 298358477, 868785258],
    [349150553, 868785258, 349150553, 865785258],
    [349150553, 865785258, 300103455, 865785258],
    [329150553, 865785258, 329150553, 868785258],
    [309150553, 865785258, 309150553, 868785258],
    [298358477, 868785258, 298358477, 871785258],
    [298358477, 871785258, 349150553, 871785258],
    [349150553, 871785258, 349150553, 868785258],
    [300103455, 865785258, 298358477, 865785258],
    [329150553, 868785258, 329150553, 871785258],
    [309150553, 868785258, 309150553, 871785258],
    [329150553, 868785258, 329150553, 871785258],
    [309150553, 868785258, 309150553, 871785258],
  ]);

  for (const [handle, count] of [['28a9', 11], ['28b7', 11]] as const) {
    const frame = frameFor('electrical.frames.txt', 'TCH_CABLETRY', handle);
    assert.equal(planPairs(frame).length, count);
  }
  const tray = frameFor('electrical.frames.txt', 'TCH_CABLETRY', '28a9');
  const keys = planKeys(tray);
  assert.equal(keys.size, 11);
  assert.ok(keys.has(segment(
    { x: 8743.617319582052, y: 106940.7698207178, z: 0 },
    { x: 9343.617319582052, y: 106940.7698207178, z: 0 },
  )));
  assert.ok(keys.has(segment(
    { x: 8743.617319582052, y: 106452.87626327961, z: 0 },
    { x: 9343.617319582052, y: 106452.87626327961, z: 0 },
  )));
});

test('cable tray spatial emits U-channel faces for styles 0/1', () => {
  for (const [file, handle, width] of [
    ['mep.frames.txt', '5ee8', 400],
    ['mep.frames.txt', '5ef0', 400],
    ['mep.frames.txt', '5ef2', 400],
    ['electrical.frames.txt', '28a9', 600],
    ['electrical.frames.txt', '28b7', 300],
  ] as const) {
    const frame = frameFor(file, 'TCH_CABLETRY', handle);
    const spatial = readResult(decodeView(frame, 'spatial'));
    const kind1 = spatial.primitives.filter(primitive => primitive.kind === 1);
    assert.equal(kind1.length, 1);
    const keys = segmentKeys(spatial.primitives);
    // Three quads share the two bottom edges and connect at the two cross edges.
    assert.equal(keys.size, 10, `${handle} width ${width}`);
  }
  const mep = frameFor('mep.frames.txt', 'TCH_CABLETRY', '5ee8');
  const keys = segmentKeys(readResult(decodeView(mep, 'spatial')).primitives);
  const expected = new Set<string>();
  const faces: Point[][] = [
    [
      { x: 211850.45401371998, y: 1081.7801378665426, z: 2650 },
      { x: 211850.45401371998, y: 19099.189422473544, z: 2650 },
      { x: 211850.45401371998, y: 19099.189422473544, z: 2500 },
      { x: 211850.45401371998, y: 1081.7801378665426, z: 2500 },
    ],
    [
      { x: 211850.45401371998, y: 1081.7801378665426, z: 2500 },
      { x: 211850.45401371998, y: 19099.189422473544, z: 2500 },
      { x: 212250.45401371998, y: 19099.189422473544, z: 2500 },
      { x: 212250.45401371998, y: 1081.7801378665426, z: 2500 },
    ],
    [
      { x: 212250.45401371998, y: 1081.7801378665426, z: 2500 },
      { x: 212250.45401371998, y: 19099.189422473544, z: 2500 },
      { x: 212250.45401371998, y: 19099.189422473544, z: 2650 },
      { x: 212250.45401371998, y: 1081.7801378665426, z: 2650 },
    ],
  ];
  for (const face of faces) {
    for (let index = 0; index < 4; index += 1) addSegment(expected, face[index], face[(index + 1) % 4]);
  }
  assert.deepEqual([...keys].sort(), [...expected].sort());
});

test('cable tray spatial emits ladder rails and rungs for style 2', () => {
  const frame = frameFor('electrical.frames.txt', 'TCH_CABLETRY', '28aa');
  const spatial = readResult(decodeView(frame, 'spatial'));
  const keys = segmentKeys(spatial.primitives);
  // Two full-length rails and thirty-six rungs, twelve unique edges each.
  assert.equal(keys.size, 38 * 12);
  assert.ok(keys.has(segment(
    { x: 8713.617319582052, y: 92452.87626327961, z: 6400 },
    { x: 8713.617319582052, y: 106940.76888195582, z: 6400 },
  )));
  assert.ok(keys.has(segment(
    { x: 8743.617319582052, y: 92802.87626327961, z: 6310 },
    { x: 9343.617319582052, y: 92802.87626327961, z: 6310 },
  )));
  assert.ok(keys.has(segment(
    { x: 8743.617319582052, y: 106802.87626327961, z: 6300 },
    { x: 9343.617319582052, y: 106802.87626327961, z: 6300 },
  )));

  const horizontal = frameFor('electrical.frames.txt', 'TCH_CABLETRY', '28a8');
  const horizontalKeys = segmentKeys(readResult(decodeView(horizontal, 'spatial')).primitives);
  assert.equal(horizontalKeys.size, 14 * 12);
  assert.ok(horizontalKeys.has(segment(
    { x: 29835.847716453201, y: 86548.525788146799, z: 5670 },
    { x: 34915.055257851491, y: 86548.525788146799, z: 5670 },
  )));
});

function writeInlineText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) writer.byte(value.charCodeAt(index) & 0xff);
}

function writeInlineMap(writer: BitWriter, entries: Array<{ key: string; type: number; number?: number; point?: [number, number, number] }>): void {
  writeInlineText(writer, 'TDBXDATAMAP_BLOCK_BEGIN_');
  for (const entry of entries) {
    writeInlineText(writer, entry.key);
    writer.bitLong(entry.type);
    if (entry.type === 3) writer.bitLong(entry.number ?? 0);
    else if (entry.type === 5) writer.bitDouble(entry.number ?? 0);
    else if (entry.type === 0x4005) {
      for (const value of entry.point ?? [0, 0, 0]) writer.bitDouble(value);
    }
  }
  writeInlineText(writer, 'TDBXDATAMAP_BLOCK_END_');
}

test('cable tray branch flag stays explicitly pending', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.bitShort(1); main.bitShort(1);
  writeInlineMap(main, [
    { key: 'Start', type: 0x4005, point: [0, 0, 0] },
    { key: 'End', type: 0x4005, point: [2000, 0, 0] },
    { key: 'B', type: 5, number: 400 },
    { key: 'H', type: 5, number: 100 },
    { key: 'Normal', type: 0x4005, point: [0, 0, 1] },
    { key: 'Style', type: 3, number: 1 },
    { key: 'Cover', type: 3, number: 0 },
    { key: 'TCable', type: 3, number: 2 },
  ]);
  main.bitLong(0); main.bitLong(0); main.bitShort(1);
  const record = makeRecord('TCH_CABLETRY', 0xbe10n, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(207n, 208n, [record]);
  const plan = readResult(decode(frame));
  assert.ok(plan.diagnostics.some(code => code.includes('vendor.tch.cabletray_branch_pending')));
  const spatial = readResult(decodeView(frame, 'spatial'));
  assert.ok(spatial.diagnostics.some(code => code.includes('cabletray_branch_pending')));
  assert.equal(spatial.primitives.filter(primitive => primitive.kind === 1).length, 1);
});
