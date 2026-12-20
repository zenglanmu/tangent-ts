// Native line-stair 2D/3D geometry regression tests against real fixture
// frames. Coordinates come from the checked-in mep/circletext frames.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';

interface Point { x: number; y: number; z: number }
interface ParsedPrimitive {
  kind: number; points: Point[];
  origin?: Point; text?: string; height?: number;
}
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
      } else if (kind === 2) {
        offset += 48; primitives.push({ kind, points: [] });
      } else if (kind === 3 || kind === 7) {
        offset += kind === 3 ? 32 : 66; primitives.push({ kind, points: [] });
      } else if (kind === 4) {
        const origin = {
          x: view.getFloat64(offset, true),
          y: view.getFloat64(offset + 8, true),
          z: view.getFloat64(offset + 16, true),
        };
        const height = view.getFloat64(offset + 24, true);
        offset += 49;
        const length = view.getUint16(offset, true);
        offset += 2;
        const value = decoder.decode(new Uint8Array(frame, offset, length));
        offset += length;
        primitives.push({ kind, points: [], origin, text: value, height });
      } else if (kind === 5) {
        offset += 64; primitives.push({ kind, points: [] });
      } else if (kind === 6) {
        offset += 104; primitives.push({ kind, points: [] });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { status, applied, diagnostics, entities };
}

function fixtureFrame(file: string, className: string, handle: string): ArrayBuffer {
  const path = new URL(`../fixtures/frames/${file}`, import.meta.url);
  const line = fs.readFileSync(path, 'utf8').split('\n')
    .find(entry => entry.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle} in ${file}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function batchFrame(file: string, prefixes: readonly string[]): ArrayBuffer {
  const path = new URL(`../fixtures/frames/${file}`, import.meta.url);
  const lines = fs.readFileSync(path, 'utf8').split('\n').filter(line =>
    prefixes.some(prefix => line.startsWith(prefix)));
  assert.ok(lines.length > 0);
  const chunks: Buffer[] = [];
  let recordCount = 0;
  let token = 1n;
  let generation = 1n;
  for (let index = 0; index < lines.length; index += 1) {
    const bytes = Buffer.from(lines[index].split(' ')[3], 'hex');
    if (index === 0) {
      token = bytes.readBigUInt64LE(8);
      generation = bytes.readBigUInt64LE(16);
    }
    chunks.push(bytes.subarray(28));
    recordCount += bytes.readUInt32LE(24);
  }
  const length = 28 + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const batch = Buffer.alloc(length);
  batch.writeUInt32LE(0x59414e44, 0);
  batch.writeUInt32LE(1, 4);
  batch.writeBigUInt64LE(token, 8);
  batch.writeBigUInt64LE(generation, 16);
  batch.writeUInt32LE(recordCount, 24);
  let offset = 28;
  for (const chunk of chunks) {
    chunk.copy(batch, offset);
    offset += chunk.length;
  }
  return batch.buffer.slice(batch.byteOffset, batch.byteOffset + batch.byteLength);
}

function entitySegments(entity: ParsedEntity, unique: boolean): Array<[Point, Point]> {
  const segments: Array<[Point, Point]> = [];
  const seen = new Set<string>();
  const key = (a: Point, b: Point): string => {
    const text = (p: Point): string => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    const left = text(a); const right = text(b);
    return left <= right ? `${left}|${right}` : `${right}|${left}`;
  };
  for (const primitive of entity.primitives) {
    if (primitive.kind !== 0 && primitive.kind !== 1) continue;
    for (let index = 0; index + 1 < primitive.points.length; index += 2) {
      const a = primitive.points[index]; const b = primitive.points[index + 1];
      if (unique) {
        const id = key(a, b);
        if (seen.has(id)) continue;
        seen.add(id);
      }
      segments.push([a, b]);
    }
  }
  return segments;
}

function near(a: number, b: number, tolerance = 1e-3): boolean {
  return Math.abs(a - b) <= tolerance;
}

function hasSegment(
  segments: readonly [Point, Point][],
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  tolerance = 1e-3,
): boolean {
  const same = (p: Point, q: readonly [number, number, number]): boolean => (
    near(p.x, q[0], tolerance) && near(p.y, q[1], tolerance) && near(p.z, q[2], tolerance)
  );
  return segments.some(([a, b]) => (same(a, from) && same(b, to)) || (same(a, to) && same(b, from)));
}

test('line stair plan matches the native break cut and side-beam split', () => {
  const frame = fixtureFrame('mep.frames.txt', 'TCH_LINESTAIR', '28a8');
  const result = parseFrame(decode(frame));
  assert.equal(result.status, 0);
  const entity = result.entities.find(item => item.handle === 0x28a8n);
  assert.ok(entity);
  const segments = entitySegments(entity, false);
  assert.equal(segments.length, 21);

  // Outer side lines are split at half a tread and cut at the break ends.
  assert.ok(hasSegment(segments,
    [83481.1309653687, -46144.10716155055, 0],
    [83616.13096536795, -46144.10716155061, 0]));
  assert.ok(hasSegment(segments,
    [83616.13096536795, -46144.10716155061, 0],
    [84777.1309653682, -46144.10716155054, 0]));
  assert.ok(hasSegment(segments,
    [83481.1309653687, -47344.10716155055, 0],
    [83616.13096537149, -47344.10716155061, 0]));

  // Flight sides inset by the side beam width; treads span the inset width.
  assert.ok(hasSegment(segments,
    [83751.1309653687, -46264.10716155055, 0],
    [83751.1309653687, -47224.10716155055, 0]));
  assert.ok(hasSegment(segments,
    [83481.1309653687, -46264.10716155055, 0],
    [84841.93096536821, -46264.10716155061, 0]));

  // Cutting polyline first and last segments.
  assert.ok(hasSegment(segments,
    [85425.1309653687, -47344.10716155055, 0],
    [85134.3349142336, -46805.59595574476, 0]));
  assert.ok(hasSegment(segments,
    [85058.44479152116, -46665.05869146249, 0],
    [84777.1309653687, -46144.10716155055, 0]));
});

test('line stair spatial emits the native 3D face edges', () => {
  const frame = fixtureFrame('mep.frames.txt', 'TCH_LINESTAIR', '28a8');
  const result = parseFrame(decodeView(frame, 'spatial'));
  assert.equal(result.status, 0);
  const entity = result.entities.find(item => item.handle === 0x28a8n);
  assert.ok(entity);
  const segments = entitySegments(entity, true);
  assert.equal(segments.length, 201);

  // First tread and riser faces at the elevated start.
  assert.ok(hasSegment(segments,
    [83481.1309653687, -46264.10716155055, -300],
    [83481.1309653687, -46264.10716155055, -150]));
  assert.ok(hasSegment(segments,
    [83481.1309653687, -46264.10716155055, -420],
    [83751.1309653687, -46264.10716155055, -270]));
  // Top landing block uses the full outer width and the slab thickness.
  assert.ok(hasSegment(segments,
    [86721.1309653687, -46144.10716155055, 1500],
    [86721.1309653687, -46144.10716155055, 1650]));
  assert.ok(hasSegment(segments,
    [86721.1309653687, -46144.10716155055, 1530],
    [86991.1309653687, -46144.10716155055, 1530]));

  assert.ok(!result.diagnostics.some(item => item.includes('linestair_spatial')));
});

test('open-side line stair trims plan treads and keeps the break symbol', () => {
  const frame = fixtureFrame('mep.frames.txt', 'TCH_LINESTAIR', '43f1');
  const result = parseFrame(decode(frame));
  assert.equal(result.status, 0);
  const entity = result.entities.find(item => item.handle === 0x43f1n);
  assert.ok(entity);
  const segments = entitySegments(entity, false);
  assert.equal(segments.length, 16);
  assert.ok(hasSegment(segments,
    [59311.130965368575, -60284.10716157834, 0],
    [60451.13096536888, -60284.10716157826, 0]));
  assert.ok(hasSegment(segments,
    [60451.13096536888, -58610.10716157826, 0],
    [59912.61975956349, -58900.90321271332, 0]));
  assert.ok(hasSegment(segments,
    [59772.082495276874, -58976.79333542808, 0],
    [59251.13096536888, -59258.10716157826, 0]));

  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const spatialEntity = spatial.entities.find(item => item.handle === 0x43f1n);
  assert.ok(spatialEntity);
  assert.equal(entitySegments(spatialEntity, true).length, 171);
});

test('open-side line stair plan splits side 0 at the overlapping handrail trace', () => {
  const batch = batchFrame('mep.frames.txt', ['SYMFRAME TCH_LINESTAIR ', 'SYMFRAME TCH_HANDRAIL ']);
  const result = parseFrame(decode(batch));
  assert.equal(result.status, 0);
  const entity = result.entities.find(item => item.handle === 0x43f1n);
  assert.ok(entity);
  const segments = entitySegments(entity, false);
  assert.equal(segments.length, 17);
  assert.ok(hasSegment(segments,
    [59251.13096536888, -60554.10716157826, 0],
    [59251.13096536884, -60420.26639844577, 0]));
  assert.ok(hasSegment(segments,
    [59251.13096536884, -60420.26639844577, 0],
    [59251.13096536877, -59258.107161578955, 0]));
  // The cutting symbol line from the break endpoint is not trace-split.
  assert.ok(hasSegment(segments,
    [59772.082495276874, -58976.79333542808, 0],
    [59251.13096536888, -59258.10716157826, 0]));
});

test('ascent line stair draws the native straight flight plan', () => {
  const frame = fixtureFrame('circletext.frames.txt', 'TCH_LINESTAIR', '336e');
  const result = parseFrame(decode(frame));
  assert.equal(result.status, 0);
  const entity = result.entities.find(item => item.handle === 0x336en);
  assert.ok(entity);
  const segments = entitySegments(entity, false);
  assert.equal(segments.length, 6);
  for (const x of [-37242.72142652875, -35842.72142652875]) {
    assert.ok(hasSegment(segments,
      [x, -90737.69413181013, 0], [x, -89927.69413181013, 0]));
  }
  for (const y of [-90737.69413181013, -90467.69413181013, -90197.69413181013, -89927.69413181013]) {
    assert.ok(hasSegment(segments,
      [-37242.72142652875, y, 0], [-35842.72142652875, y, 0]));
  }

  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const ascent = spatial.entities.find(item => item.handle === 0x336en);
  assert.ok(ascent);
  const ascentSegments = entitySegments(ascent, true);
  assert.equal(ascentSegments.length, 27);
  // Ramp side triangle and end cap at the full steps*stepHeight rise.
  assert.ok(hasSegment(ascentSegments,
    [-37242.72142652875, -90737.69413181013, 0],
    [-37242.72142652875, -89927.69413181013, 500.01]));
  assert.ok(hasSegment(ascentSegments,
    [-37242.72142652875, -89927.69413181013, 500.01],
    [-35842.72142652875, -89927.69413181013, 500.01]));
  assert.ok(!spatial.diagnostics.some(item => item.includes('ascent_3d_pending')));
});

test('rect stair plan matches real native child flight and rail geometry', () => {
  const mep = parseFrame(decode(fixtureFrame('mep.frames.txt', 'TCH_RECTSTAIR', '27a8')));
  const mepEntity = mep.entities.find(item => item.handle === 0x27a8n);
  assert.ok(mepEntity);
  const mepSegments = entitySegments(mepEntity, false);
  assert.equal(mepSegments.length, 22);
  // First flight start cap and cut break endpoints.
  assert.ok(hasSegment(mepSegments,
    [61901.13096536536, -35464.10716155032, 0],
    [61901.13096536536, -34064.10716155032, 0]));
  assert.ok(hasSegment(mepSegments,
    [61901.13096536536, -34064.10716155032, 0],
    [60113.63096536536, -34064.10716155032, 0]));
  // Handrail U outline on the inner well.
  assert.ok(mepSegments.length === 22);

  const floor2 = parseFrame(decode(fixtureFrame('circletext.frames.txt', 'TCH_RECTSTAIR', '3167')));
  const e3167 = floor2.entities.find(item => item.handle === 0x3167n);
  assert.ok(e3167);
  assert.equal(entitySegments(e3167, false).length, 43);

  // Flags bit 1 marks the flight ascent (native 3169 still draws both flights).
  const ascent = parseFrame(decode(fixtureFrame('circletext.frames.txt', 'TCH_RECTSTAIR', '3169')));
  assert.equal(ascent.status, 0);
  const e3169 = ascent.entities.find(item => item.handle === 0x3169n);
  assert.ok(e3169);
  assert.equal(entitySegments(e3169, false).length, 41);

  const floor1 = parseFrame(decode(fixtureFrame('circletext.frames.txt', 'TCH_RECTSTAIR', '32b8')));
  const e32b8 = floor1.entities.find(item => item.handle === 0x32b8n);
  assert.ok(e32b8);
  assert.equal(entitySegments(e32b8, false).length, 50);
});

test('rect stair spatial matches native flight, slab and floor-2 rail edges', () => {
  const mep = parseFrame(decodeView(fixtureFrame('mep.frames.txt', 'TCH_RECTSTAIR', '27a8'), 'spatial'));
  const mepEntity = mep.entities.find(item => item.handle === 0x27a8n);
  assert.ok(mepEntity);
  assert.equal(entitySegments(mepEntity, true).length, 333);
  assert.ok(hasSegment(entitySegments(mepEntity, true),
    [57651.13096536536, -35464.10716155032, 1530],
    [59151.13096536536, -35464.10716155032, 1530]));
  // Floor-0 swept handrail tube: start cap vertical edge and mitered top run.
  assert.ok(hasSegment(entitySegments(mepEntity, true),
    [61733.63096536536, -34064.10716155032, 1046.3636363636365],
    [61733.63096536536, -34064.10716155032, 1166.3636363636365]));
  assert.ok(hasSegment(entitySegments(mepEntity, true),
    [59061.13096536489, -33864.10716155032, 2539.5454545454545],
    [59061.13096536489, -33864.10716155032, 2659.5454545454545]));

  for (const [handle, count] of [[0x3167n, 14], [0x3169n, 14]] as const) {
    const file = handle === 0x3167n ? '3167' : '3169';
    const frame = parseFrame(decodeView(fixtureFrame('circletext.frames.txt', 'TCH_RECTSTAIR', file), 'spatial'));
    const entity = frame.entities.find(item => item.handle === handle);
    assert.ok(entity);
    assert.equal(entitySegments(entity, true).length, count);
  }

  const floor1 = parseFrame(decodeView(fixtureFrame('circletext.frames.txt', 'TCH_RECTSTAIR', '32b8'), 'spatial'));
  const e32b8 = floor1.entities.find(item => item.handle === 0x32b8n);
  assert.ok(e32b8);
  assert.equal(entitySegments(e32b8, true).length, 341);
  assert.ok(hasSegment(entitySegments(e32b8, true),
    [-54112.72142652878, -99604.66025182148, 771.6666666666666],
    [-54112.72142652878, -99604.66025182148, 891.6666666666666]));

  const electrical = parseFrame(decode(fixtureFrame('electrical.frames.txt', 'TCH_RECTSTAIR', '8555')));
  const e8555 = electrical.entities.find(item => item.handle === 0x8555n);
  assert.ok(e8555);
  assert.equal(entitySegments(e8555, false).length, 22);
  const arrow = e8555.primitives.find(item => item.kind === 0);
  assert.ok(arrow && arrow.kind === 0);
  assert.ok(near(arrow.points[1].y, 84692.56070542168));
  assert.ok(near(arrow.points[2].y, 84392.56070542168));
  const text = e8555.primitives.find(item => item.kind === 4);
  assert.ok(text && text.kind === 4);
  assert.equal(text.text, '\u4e0a');
  assert.ok(text.origin);
  assert.ok(near(text.origin.x, 167034.04738923142));
  assert.ok(near(text.origin.y, 83327.56070542168));
  const spatial = parseFrame(decodeView(fixtureFrame('electrical.frames.txt', 'TCH_RECTSTAIR', '8555'), 'spatial'));
  const spatialEntity = spatial.entities.find(item => item.handle === 0x8555n);
  assert.ok(spatialEntity);
  assert.equal(entitySegments(spatialEntity, true).length, 310);
});
