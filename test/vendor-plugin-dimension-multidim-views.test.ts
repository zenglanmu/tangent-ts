// Real-frame regressions for dimension and multi-pipe dimension plan geometry,
// stored text placement and spatial (3D) suppression.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView, extractSemantics } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';
import { encodeSemanticsFrame, SEMANTICS_REQUEST_MAGIC } from '../src/semantics/index.ts';
import type { SemanticsRow } from '../src/semantics/index.ts';

function frame(file: string, cls: string, handle: string): ArrayBuffer {
  const text = fs.readFileSync(new URL(`../fixtures/frames/${file}.frames.txt`, import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME ${cls} ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing ${cls} ${handle} in ${file}`);
}

function combinedFrame(file: string, wanted: readonly (readonly [string, string])[]): ArrayBuffer {
  const lines = fs.readFileSync(new URL(`../fixtures/frames/${file}.frames.txt`, import.meta.url), 'utf8').split('\n');
  const parts: Buffer[] = [];
  let token = 0n;
  let generation = 0n;
  let recordCount = 0;
  for (const [cls, handle] of wanted) {
    const line = lines.find(entry => entry.startsWith(`SYMFRAME ${cls} ${handle} `));
    assert.ok(line, `missing ${cls} ${handle} in ${file}`);
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    if (parts.length === 0) {
      token = bytes.readBigUInt64LE(8);
      generation = bytes.readBigUInt64LE(16);
    }
    recordCount += bytes.readUInt32LE(24);
    parts.push(bytes.subarray(28));
  }
  const body = Buffer.concat(parts);
  const out = Buffer.alloc(28 + body.length);
  out.writeUInt32LE(0x59414e44, 0);
  out.writeUInt32LE(1, 4);
  out.writeBigUInt64LE(token, 8);
  out.writeBigUInt64LE(generation, 16);
  out.writeUInt32LE(recordCount, 24);
  body.copy(out, 28);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

function planResult(input: ArrayBuffer): ReturnType<typeof readResultFrame> {
  const result = readResultFrame(decode(input));
  assert.equal(result.status, 0);
  return result;
}

function planPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = planResult(input);
  const entity = result.entities.find(entry => entry.handle === handle);
  assert.ok(entity, `missing plan entity ${handle.toString(16)}`);
  return entity.primitives;
}

function spatialPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decodeView(input, 'spatial'));
  const entity = result.entities.find(entry => entry.handle === handle);
  return entity ? entity.primitives : [];
}

function approx(actual: number, expected: number, label: string, tolerance = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} != ${expected}`);
}

function approxPoint(
  actual: { x: number; y: number; z: number },
  expected: readonly [number, number, number],
  label: string,
  tolerance = 1e-6,
): void {
  approx(actual.x, expected[0], `${label}.x`, tolerance);
  approx(actual.y, expected[1], `${label}.y`, tolerance);
  approx(actual.z, expected[2], `${label}.z`, tolerance);
}

function linesOf(primitives: readonly Primitive[]): Extract<Primitive, { kind: 0 | 1 }>[] {
  return primitives.filter((item): item is Extract<Primitive, { kind: 0 | 1 }> =>
    item.kind === 0 || item.kind === 1);
}

function textsOf(primitives: readonly Primitive[]): Extract<Primitive, { kind: 4 }>[] {
  return primitives.filter((item): item is Extract<Primitive, { kind: 4 }> => item.kind === 4);
}

function segmentsOf(primitives: readonly Primitive[]): Array<[number[], number[]]> {
  const out: Array<[number[], number[]]> = [];
  for (const primitive of linesOf(primitives)) {
    const points = primitive.points;
    if (primitive.kind === 0) {
      for (let index = 0; index + 1 < points.length; index += 1) {
        out.push([[points[index].x, points[index].y, points[index].z],
          [points[index + 1].x, points[index + 1].y, points[index + 1].z]]);
      }
    } else {
      for (let index = 0; index + 1 < points.length; index += 2) {
        out.push([[points[index].x, points[index].y, points[index].z],
          [points[index + 1].x, points[index + 1].y, points[index + 1].z]]);
      }
    }
  }
  return out;
}

function segmentKey(from: number[], to: number[]): string {
  const key = (point: number[]): string => point.map(value => value.toFixed(6)).join(',');
  const a = key(from);
  const b = key(to);
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

function uniqueSegmentCount(entities: readonly Primitive[][]): number {
  const keys = new Set<string>();
  for (const primitives of entities) {
    for (const [from, to] of segmentsOf(primitives)) keys.add(segmentKey(from, to));
  }
  return keys.size;
}

function semanticsFrame(input: ArrayBuffer): ArrayBuffer {
  const yane = extractSemantics(input);
  const view = new DataView(yane);
  const count = view.getUint32(24, true);
  let offset = 28;
  const decoder = new TextDecoder();
  const rows: Array<{ key: bigint; sourceHandle: bigint; row: SemanticsRow }> = [];
  for (let index = 0; index < count; index += 1) {
    const key = view.getBigUint64(offset, true);
    const sourceHandle = view.getBigUint64(offset + 8, true);
    const length = view.getUint32(offset + 16, true);
    offset += 20;
    rows.push({
      key, sourceHandle,
      row: JSON.parse(decoder.decode(new Uint8Array(yane, offset, length))) as SemanticsRow,
    });
    offset += length;
  }
  const encoded = encodeSemanticsFrame(9n, 10n, rows.map(entry => ({
    key: entry.key, sourceHandle: entry.sourceHandle, row: entry.row,
  })));
  new DataView(encoded).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  return encoded;
}

test('TCH_DIMENSION2 vertical-section frames match definition segments and stored text', () => {
  const expected: Record<string, { segments: number; text: string; textPos?: readonly [number, number] }> = {
    '414c9': { segments: 2, text: '126.07\u00b0', textPos: [1110587.5813060338, 2406144.493455937] },
    '4155c': { segments: 2, text: '119.34\u00b0', textPos: [1111007.1480592932, 2406144.9684888255] },
    '4155f': { segments: 3, text: '1.5', textPos: [1110719.0281885036, 2406161.7910658377] },
    '505ba': { segments: 3, text: '33' },
  };
  let totalSegments = 0;
  const all: Primitive[][] = [];
  for (const handle of ['414c9', '4155c', '4155f', '505ba']) {
    const input = frame('vertical-section', 'TCH_DIMENSION2', handle);
    const prims = planPrimitives(input, BigInt(`0x${handle}`));
    all.push(prims);
    const lines = linesOf(prims);
    assert.equal(lines.length, 1, `${handle} line primitives`);
    assert.equal(lines[0].kind, 1);
    assert.equal(lines[0].points.length, expected[handle].segments * 2, `${handle} points`);
    totalSegments += expected[handle].segments;
    const texts = textsOf(prims);
    assert.equal(texts.length, 1, `${handle} texts`);
    assert.equal(texts[0].text, expected[handle].text, `${handle} text`);
    if (expected[handle].textPos) {
      approx(texts[0].origin.x, expected[handle].textPos![0], `${handle} text x`);
      approx(texts[0].origin.y, expected[handle].textPos![1], `${handle} text y`);
    }
    assert.deepEqual(spatialPrimitives(input, BigInt(`0x${handle}`)), []);
  }
  assert.equal(totalSegments, 10);
  assert.equal(uniqueSegmentCount(all), 10);

  const angular = linesOf(planPrimitives(frame('vertical-section', 'TCH_DIMENSION2', '414c9'), 0x414c9n))[0];
  assert.equal(angular.points.length, 4);
  approxPoint(angular.points[0], [1110583.4681467342, 2406152.488601177, 0], 'angular center a');
  approxPoint(angular.points[1], [1110581.2438472142, 2406149.4344808427, 0], 'angular xline1');
  approxPoint(angular.points[2], [1110583.4681467342, 2406152.488601177, 0], 'angular center b');
  approxPoint(angular.points[3], [1110587.246394922, 2406152.4886502614, 0], 'angular xline2');

  const linear = linesOf(planPrimitives(frame('vertical-section', 'TCH_DIMENSION2', '4155f'), 0x4155fn))[0];
  assert.equal(linear.points.length, 6);
  approxPoint(linear.points[0], [1110724.2731242832, 2406155.9905159147, 0], 'linear xline1');
  approxPoint(linear.points[1], [1110719.8501667511, 2406155.9857910462, 0], 'linear xline1 dim');
  approxPoint(linear.points[2], [1110724.274726673, 2406154.4905159357, 0], 'linear xline2');
  approxPoint(linear.points[3], [1110719.8517691409, 2406154.4857910676, 0], 'linear xline2 dim');
  approxPoint(linear.points[4], [1110719.8501667511, 2406155.9857910462, 0], 'linear dim start');
  approxPoint(linear.points[5], [1110719.8517691409, 2406154.4857910676, 0], 'linear dim end');

  const tilted = linesOf(planPrimitives(frame('vertical-section', 'TCH_DIMENSION2', '505ba'), 0x505ban))[0];
  assert.equal(tilted.points.length, 6);
  approxPoint(tilted.points[0], [1111074.9744802099, 2406158.426256713, 0], 'tilted xline1');
  approxPoint(tilted.points[1], [1111074.0503918293, 2406140.307542918, 0], 'tilted xline1 dim');
  approxPoint(tilted.points[2], [1111108.3786761602, 2406156.7225800785, 0], 'tilted xline2');
  approxPoint(tilted.points[3], [1111107.4545877797, 2406138.6038662833, 0], 'tilted xline2 dim');
});

test('TCH_DIMENSION2 circletext frames match definition segments and fallback values', () => {
  const handles = ['317d', '317e', '3180'] as const;
  const all: Primitive[][] = [];
  const rawSegments: number[] = [];
  const textStrings: string[][] = [];
  for (const handle of handles) {
    const prims = planPrimitives(frame('circletext', 'TCH_DIMENSION2', handle), BigInt(`0x${handle}`));
    all.push(prims);
    assert.equal(linesOf(prims).length, 1);
    rawSegments.push(segmentsOf(prims).length);
    textStrings.push(textsOf(prims).map(item => item.text));
    assert.deepEqual(spatialPrimitives(frame('circletext', 'TCH_DIMENSION2', handle), BigInt(`0x${handle}`)), []);
  }
  assert.deepEqual(rawSegments, [3, 24, 3]);
  assert.equal(uniqueSegmentCount(all), 23);
  assert.deepEqual(textStrings[0], ['25340']);
  assert.deepEqual(textStrings[1], ['390', '3450', '3500', '2500', '3300', '3200', '6100', '2900']);
  assert.deepEqual(textStrings[2], ['24900']);

  const first = linesOf(all[0])[0];
  approxPoint(first.points[0], [71002.75260929414, -112228.28026293911, 0], '317d xline1');
  approxPoint(first.points[1], [71002.75260929414, -115528.28026293911, 0], '317d xline1 dim');
  approxPoint(first.points[2], [96342.75260929414, -112228.28026293911, 0], '317d xline2');
  approxPoint(first.points[3], [96342.75260929414, -115528.28026293911, 0], '317d xline2 dim');
  approxPoint(first.points[4], [71002.75260929414, -115528.28026293911, 0], '317d dim start');
  approxPoint(first.points[5], [96342.75260929414, -115528.28026293911, 0], '317d dim end');

  const vertical = linesOf(all[2])[0];
  approxPoint(vertical.points[0], [97642.75260929414, -110928.28026293911, 0], '3180 xline1');
  approxPoint(vertical.points[1], [100942.75260929414, -110928.28026293911, 0], '3180 xline1 dim');
  approxPoint(vertical.points[2], [97642.75260929414, -86028.28026293911, 0], '3180 xline2');
  approxPoint(vertical.points[3], [100942.75260929414, -86028.28026293911, 0], '3180 xline2 dim');
});

test('TCH_DIMENSION2 mep frames match definition segments and fallback values', () => {
  const handles = ['18d0', '18d1', '18d3'] as const;
  const all: Primitive[][] = [];
  const rawSegments: number[] = [];
  const textStrings: string[][] = [];
  for (const handle of handles) {
    const input = frame('mep', 'TCH_DIMENSION2', handle);
    const prims = planPrimitives(input, BigInt(`0x${handle}`));
    all.push(prims);
    assert.equal(linesOf(prims).length, 1);
    rawSegments.push(segmentsOf(prims).length);
    textStrings.push(textsOf(prims).map(item => item.text));
    assert.deepEqual(spatialPrimitives(input, BigInt(`0x${handle}`)), []);
  }
  assert.deepEqual(rawSegments, [3, 15, 3]);
  assert.equal(uniqueSegmentCount(all), 17);
  assert.deepEqual(textStrings[0], ['30050']);
  assert.deepEqual(textStrings[1], ['1800', '6000', '6000', '9000', '7000']);
  assert.deepEqual(textStrings[2], ['29000']);

  const single = linesOf(all[0])[0];
  approxPoint(single.points[0], [57401.130965368735, -25772.465469076997, 0], '18d0 xline1');
  approxPoint(single.points[1], [57401.13096536877, -22472.465469076997, 0], '18d0 xline1 dim');
  approxPoint(single.points[2], [87451.13096536836, -25772.46546907735, 0], '18d0 xline2');
  approxPoint(single.points[3], [87451.1309653684, -22472.46546907735, 0], '18d0 xline2 dim');
  approxPoint(single.points[4], [57401.13096536877, -22472.465469076997, 0], '18d0 dim start');
  approxPoint(single.points[5], [87451.1309653684, -22472.46546907735, 0], '18d0 dim end');

  const chain = linesOf(all[1])[0];
  assert.equal(chain.points.length, 30);
  approxPoint(chain.points[0], [57401.130965368735, -25772.465469076997, 0], '18d1 first xline1');
  approxPoint(chain.points[1], [57401.130965368764, -23272.465469077008, 0], '18d1 first xline1 dim');
  approxPoint(chain.points[6], [59201.130965368968, -25772.465469077018, 0], '18d1 second xline1');
  approxPoint(chain.points[29], [87201.13096536888, -23272.46546907735, 0], '18d1 last dim end');

  const lower = linesOf(all[2])[0];
  approxPoint(lower.points[0], [58451.13096536864, -64958.68140349677, 0], '18d3 xline1');
  approxPoint(lower.points[1], [58451.13096536864, -68258.68140349677, 0], '18d3 xline1 dim');
  approxPoint(lower.points[2], [87451.1309653686, -64958.68140349677, 0], '18d3 xline2');
  approxPoint(lower.points[3], [87451.1309653686, -68258.68140349677, 0], '18d3 xline2 dim');
});

const PIPE_MULT_DIM_TARGETS = [
  ['TCH_PIPEMULTDIM', '4191e'], ['TCH_PIPEMULTDIM', '4191f'],
  ['TCH_PIPEMULTDIM', '41920'], ['TCH_PIPEMULTDIM', '41921'],
  ['TCH_PIPEMULTDIM', '41922'], ['TCH_PIPE', '41479'],
  ['TCH_PIPE', '41478'], ['TCH_PIPE', '41477'],
  ['TCH_PIPE', '41476'], ['TCH_PIPE', '41475'],
] as const;

function pipeMultFrame(): ArrayBuffer {
  return combinedFrame('vertical-section', PIPE_MULT_DIM_TARGETS);
}

test('TCH_PIPEMULTDIM vertical-section frames match lines, marks and label rows', () => {
  const input = pipeMultFrame();
  const result = planResult(input);
  assert.ok(result.diagnostics.some(line => line === 'vendor.tch.pipemultdim_text_metrics_assumed: 5'));
  const table = [
    {
      handle: 0x4191en,
      p1: [1110635.9675229192, 2406157.9893151755] as const,
      p2: [1110635.9671460008, 2406185.7087082658] as const,
      tick: [1110634.6417160942, 2406156.6634761188, 1110637.2933304673, 2406159.3151626042] as const,
      end: [1110672.9146150637, 2406185.709210664] as const,
      texts: ['DN900', 'i=0.008', 'L=49.873558968125920000000000000000000000000000000000000000000000000000000000000000000000000000000000000m'],
      origins: [[1110636.9045644149, 2406191.7087210133], [1110649.8854418041, 2406191.7088975227], [1110636.9046256044, 2406187.2087210137]] as const,
    },
    {
      handle: 0x4191fn,
      p1: [1110661.0967065, 2406157.9896568265] as const,
      p2: [1110661.0964281447, 2406178.4643742666] as const,
      tick: [1110659.7708952234, 2406156.6638079477, 1110662.4225096032, 2406159.3154944261] as const,
      end: [1110698.0438972076, 2406178.4648765703] as const,
      texts: ['DN900', 'i=0.008', 'L=45.129481177735130000000000000000000000000000000000000000000000000000000000000000000000000000000000000m'],
      origins: null,
    },
    {
      handle: 0x41920n,
      p1: [1110707.7200635783, 2406157.9902907233] as const,
      p2: [1110707.7199041655, 2406169.7139409487] as const,
      tick: [1110706.3942580225, 2406156.6644516322, 1110709.0458723959, 2406159.3161381176] as const,
      end: [1110746.0388017998, 2406169.714461992] as const,
      texts: ['DN800', 'i=0.0211', 'L=60.013360761382437000000000000000000000000000000000000000000000000000000000000000000000000000000000000m'],
      origins: null,
    },
    {
      handle: 0x41921n,
      p1: [1110768.8661512097, 2406157.9911221606] as const,
      p2: [1110768.8659587116, 2406172.1479531107] as const,
      tick: [1110767.5403451368, 2406156.6652768468, 1110770.1919595101, 2406159.3169633318] as const,
      end: [1110807.1848563459, 2406172.1484741536] as const,
      texts: ['DN800', 'i=0.0211', 'L=60.013360760916875000000000000000000000000000000000000000000000000000000000000000000000000000000000000m'],
      origins: null,
    },
    {
      handle: 0x41922n,
      p1: [1110836.239353986, 2406157.9920383217] as const,
      p2: [1110836.2390286769, 2406181.913010798] as const,
      tick: [1110834.9135556866, 2406156.6662011561, 1110837.565170055, 2406159.3178876461] as const,
      end: [1110874.5579263112, 2406181.9135319092] as const,
      texts: ['DN800', 'i=0.0211', 'L=60.013360761850663000000000000000000000000000000000000000000000000000000000000000000000000000000000000m'],
      origins: null,
    },
  ];
  let totalLines = 0;
  let totalTexts = 0;
  for (const row of table) {
    const prims = planPrimitives(input, row.handle);
    assert.equal(prims.length, 7, `${row.handle.toString(16)} primitives`);
    const lines = linesOf(prims);
    assert.equal(lines.length, 4, `${row.handle.toString(16)} line primitives`);
    totalLines += lines.length;
    approxPoint(lines[0].points[0], [row.p1[0], row.p1[1], 0], 'span start');
    approxPoint(lines[0].points[1], [row.p2[0], row.p2[1], 0], 'span end');
    approxPoint(lines[1].points[0], [row.tick[0], row.tick[1], 0], 'tick start');
    approxPoint(lines[1].points[1], [row.tick[2], row.tick[3], 0], 'tick end');
    approxPoint(lines[2].points[0], [row.p2[0], row.p2[1], 0], 'end mark a');
    approxPoint(lines[2].points[1], [row.p2[0], row.p2[1], 0], 'end mark b');
    approxPoint(lines[3].points[0], [row.p2[0], row.p2[1], 0], 'dimension start');
    approxPoint(lines[3].points[1], [row.end[0], row.end[1], 0], 'dimension end');
    const texts = textsOf(prims);
    assert.equal(texts.length, 3, `${row.handle.toString(16)} texts`);
    totalTexts += texts.length;
    assert.deepEqual(texts.map(item => item.text), row.texts);
    for (const item of texts) {
      assert.equal(item.height, 3.1875);
      assert.equal(item.attachment, 7);
      assert.ok(item.rotation > 0 && item.rotation < 1e-4);
    }
    approx(texts[2].text.slice(0, -1).split('.')[1].length, 99, 'length decimals');
    if (row.origins) {
      for (let index = 0; index < 3; index += 1) {
        approxPoint(texts[index].origin,
          [row.origins[index][0], row.origins[index][1], 0], `text origin ${index}`);
      }
    }
    assert.deepEqual(spatialPrimitives(input, row.handle), []);
  }
  assert.equal(totalLines, 20);
  assert.equal(totalTexts, 15);
  const spatial = readResultFrame(decodeView(input, 'spatial'));
  assert.ok(spatial.diagnostics.some(line => line === 'vendor.tch.dimension_spatial: plan_only=5'));
});

test('TCH_PIPEMULTDIM single-record frames keep lines and report the unresolved pipe', () => {
  const input = frame('vertical-section', 'TCH_PIPEMULTDIM', '4191e');
  const result = planResult(input);
  assert.ok(result.diagnostics.some(line => line === 'vendor.tch.pipemultdim_pipe_unresolved: 1'));
  const prims = planPrimitives(input, 0x4191en);
  assert.equal(prims.length, 4);
  assert.equal(linesOf(prims).length, 4);
  assert.equal(textsOf(prims).length, 0);
  assert.deepEqual(spatialPrimitives(input, 0x4191en), []);
});

test('TCH_PIPEMULTDIM semantics round-trip preserves lines and labels', () => {
  const raw = pipeMultFrame();
  const fromSemantics = semanticsFrame(raw);
  const expected = planPrimitives(raw, 0x4191en);
  const actual = planPrimitives(fromSemantics, 0x4191en);
  assert.equal(actual.length, expected.length);
  assert.deepEqual(textsOf(actual).map(item => item.text), textsOf(expected).map(item => item.text));
  assert.deepEqual(segmentsOf(actual).length, segmentsOf(expected).length);
  const expectedTick = linesOf(expected)[1];
  const actualTick = linesOf(actual)[1];
  approxPoint(actualTick.points[0], [expectedTick.points[0].x, expectedTick.points[0].y, 0], 'semantics tick start');
  approxPoint(actualTick.points[1], [expectedTick.points[1].x, expectedTick.points[1].y, 0], 'semantics tick end');
});

test('TCH_DIMENSION water-pump variant uses definition segments and stored positions', () => {
  const input = frame('water-pump', 'TCH_DIMENSION', '1055');
  const result = planResult(input);
  assert.ok(result.diagnostics.some(line => line === 'vendor.tch.dimension_style_defaults: 1'));
  const prims = planPrimitives(input, 0x1055n);
  const lines = linesOf(prims);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].kind, 1);
  assert.equal(lines[0].points.length, 39 * 2);
  assert.equal(segmentsOf(prims).length, 39);
  assert.equal(uniqueSegmentCount([prims]), 27);

  approxPoint(lines[0].points[0], [36181.815456876975, 9438.6899521331397, 0], 'variant span start');
  approxPoint(lines[0].points[1], [36181.815456876975, 10118.376412899164, 0], 'variant span start dim');
  approxPoint(lines[0].points[2], [35981.815456876975, 9438.6899521331397, 0], 'variant span end');
  approxPoint(lines[0].points[3], [35981.815456876975, 10118.376412899164, 0], 'variant span end dim');
  approxPoint(lines[0].points[4], [36181.815456876975, 10118.376412899164, 0], 'variant dim start');
  approxPoint(lines[0].points[5], [35981.815456876975, 10118.376412899164, 0], 'variant dim end');

  const texts = textsOf(prims);
  assert.equal(texts.length, 13);
  assert.deepEqual(texts.map(item => item.text),
    ['200', '800', '200', '800', '200', '800', '200', '800', '200', '800', '200', '800', '200']);
  const stored: ReadonlyArray<readonly [number, number, number]> = [
    [0, 36395.951775774614, 10323.376412899164],
    [2, 35081.815456876975, 10475.876412899164],
    [4, 34081.815456876975, 10475.876412899164],
    [6, 33081.815456876975, 10475.876412899164],
    [8, 32081.81545687697, 10475.876412899164],
    [10, 31081.815456876975, 10475.876412899164],
    [12, 29767.679137979336, 10323.376412899164],
  ];
  for (const [index, x, y] of stored) {
    approxPoint(texts[index].origin, [x, y, 0], `variant stored text ${index}`);
  }
  assert.deepEqual(spatialPrimitives(input, 0x1055n), []);
  const spatial = readResultFrame(decodeView(input, 'spatial'));
  assert.ok(spatial.diagnostics.some(line => line === 'vendor.tch.dimension_spatial: plan_only=1'));
});
