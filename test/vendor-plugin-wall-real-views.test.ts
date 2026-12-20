// Real-drawing geometry regressions for TCH_WALL: legacy body tail fields,
// handle slots, side widths/joins, neutral plan clipping and 3D face edges.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../src/abi/records.ts';
import { parseWall } from '../src/entities/architecture/wall.ts';
import type { VendorRecord } from '../src/abi/types.ts';

const framesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../plugins/tch/fixtures/frames',
);

interface Point { x: number; y: number; z: number }
interface Primitive {
  kind: number;
  points?: Point[];
}
interface ParsedResult {
  diagnostics: string[];
  entities: Array<{ handle: string; primitives: Primitive[] }>;
}

function frameRecord(sample: string, handle: string): VendorRecord {
  const file = path.join(framesDir, `${sample}.frames.txt`);
  const line = fs.readFileSync(file, 'utf8').split('\n').find(item =>
    item.startsWith(`SYMFRAME TCH_WALL ${handle} `));
  assert.ok(line, `missing TCH_WALL ${handle} in ${sample}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records = parseRecords(view, 28, view.getUint32(24, true));
  assert.equal(records.length, 1);
  return records[0];
}

function loadBatch(sample: string): ArrayBuffer {
  const file = path.join(framesDir, `${sample}.frames.txt`);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(line =>
    line.startsWith('SYMFRAME TCH_WALL ') || line.startsWith('SYMFRAME TCH_OPENING ') ||
    line.startsWith('SYMFRAME TCH_COLUMN '));
  assert.ok(lines.length > 0);
  const chunks: Buffer[] = [];
  let recordCount = 0;
  let token = 1n;
  let generation = 1n;
  for (let index = 0; index < lines.length; index += 1) {
    const hex = lines[index].split(' ')[3];
    const bytes = Buffer.from(hex, 'hex');
    assert.ok(bytes.length >= 28);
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

function parseResult(buffer: ArrayBuffer): ParsedResult {
  const view = new DataView(buffer);
  const diagnosticCount = view.getUint32(32, true);
  let offset = 36;
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true);
    diagnostics.push(decoder.decode(new Uint8Array(buffer, offset + 2, length)));
    offset += 2 + length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: ParsedResult['entities'] = [];
  for (let entityIndex = 0; entityIndex < entityCount; entityIndex += 1) {
    const handle = view.getBigUint64(offset, true).toString(16);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: Primitive[] = [];
    for (let index = 0; index < primitiveCount; index += 1) {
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
        offset += 48;
      } else if (kind === 3) {
        offset += 32;
      } else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) {
        offset += 64;
      } else if (kind === 6) {
        offset += 104;
      } else if (kind === 7) {
        offset += 66;
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { diagnostics, entities };
}

function key(point: Point): string {
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  return `${round(point.x)},${round(point.y)},${round(point.z)}`;
}

function uniqueSegments(entity: { primitives: Primitive[] } | undefined): Set<string> {
  const segments = new Set<string>();
  if (!entity) return segments;
  for (const primitive of entity.primitives) {
    if (primitive.kind !== 1) continue;
    const points = primitive.points ?? [];
    for (let index = 0; index + 1 < points.length; index += 2) {
      const a = key(points[index]);
      const b = key(points[index + 1]);
      if (a !== b) segments.add(a < b ? `${a}|${b}` : `${b}|${a}`);
    }
  }
  return segments;
}

function hasSegment(segments: Set<string>, a: Point, b: Point): boolean {
  const ka = key(a);
  const kb = key(b);
  return segments.has(ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`);
}

function close(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1e-3, `${label}: ${actual} != ${expected}`);
}

test('legacy real wall records keep widths, joins, kind and opening count', () => {
  const end = parseWall(frameRecord('circletext', '31a2'), new Map());
  assert.ok(end);
  close(end.left, 0, 'left');
  close(end.right, 240, 'right');
  close(end.height, 3900, 'height');
  assert.equal(end.kind, 0);
  assert.equal(end.flags, 3);
  assert.equal(end.openings, 3);
  assert.equal(end.material, 40);
  close(end.insulation, 80, 'insulation');
  assert.deepEqual(end.joins.map(value => Math.round(value)), [0, 300, 0, 300]);
  assert.equal(end.handles?.startColumn, 0x3185n);
  assert.equal(end.handles?.endColumn, 0x3184n);
  assert.equal(end.handles?.leftStart, 0x31c2n);
  assert.equal(end.handles?.rightStart, 0x31c2n);
  assert.equal(end.handles?.leftEnd, 0x31a6n);
  assert.equal(end.handles?.rightEnd, 0x31c6n);

  const corner = parseWall(frameRecord('circletext', '31aa'), new Map());
  assert.ok(corner);
  assert.equal(corner.openings, 1);
  close(corner.left, 0, 'corner left');
  close(corner.right, 240, 'corner right');
  assert.deepEqual(corner.joins.map(value => Math.round(value)), [300, 600, 300, 600]);
});

test('real wall spatial unique edges match the reference face edge sets', () => {
  const circle = parseResult(decodeView(loadBatch('circletext'), 'spatial'));
  const circleExpected: Array<[string, number]> = [['31a2', 80], ['31a6', 80], ['31aa', 40]];
  for (const [handle, count] of circleExpected) {
    const segments = uniqueSegments(circle.entities.find(entity => entity.handle === handle));
    assert.equal(segments.size, count, `circletext ${handle}`);
  }
  const circleWall = uniqueSegments(circle.entities.find(entity => entity.handle === '31a2'));
  assert.ok(hasSegment(circleWall,
    { x: 96042.7526, y: -110988.2803, z: 0 },
    { x: 95440.9501, y: -110988.2803, z: 2300 }));
  assert.ok(hasSegment(circleWall,
    { x: 93640.9501, y: -111228.2803, z: 2300 },
    { x: 92741.674, y: -111228.2803, z: 800 }));

  const mep = parseResult(decodeView(loadBatch('mep'), 'spatial'));
  for (const [handle, count] of [['18a9', 62], ['18ab', 14], ['18ac', 62]] as const) {
    const segments = uniqueSegments(mep.entities.find(entity => entity.handle === handle));
    assert.equal(segments.size, count, `mep ${handle}`);
  }
  const mepWall = uniqueSegments(mep.entities.find(entity => entity.handle === '18a9'));
  assert.ok(hasSegment(mepWall,
    { x: 67701.4643, y: -27214.1072, z: 2300 },
    { x: 68700.7976, y: -27214.1072, z: 800 }));

  const electrical = parseResult(decodeView(loadBatch('electrical'), 'spatial'));
  for (const [handle, count] of [['854a', 40], ['854b', 14], ['854c', 14], ['854d', 14]] as const) {
    const segments = uniqueSegments(electrical.entities.find(entity => entity.handle === handle));
    assert.equal(segments.size, count, `electrical ${handle}`);
  }
  const electricalWall = uniqueSegments(electrical.entities.find(entity => entity.handle === '854a'));
  assert.ok(hasSegment(electricalWall,
    { x: 129919.0474, y: 123062.5607, z: 0 },
    { x: 131560.9631, y: 123062.5607, z: 2400 }));
});

test('real wall plan matches neutral native outlines, joins and caps', () => {
  const circlePlan = parseResult(decode(loadBatch('circletext')));
  const plan = circlePlan.entities.find(entity => entity.handle === '31a2');
  assert.ok(plan);
  assert.equal(plan.primitives.length, 1);
  assert.equal(plan.primitives[0].kind, 1);
  const planSegments = uniqueSegments(plan);
  assert.equal(planSegments.size, 14);
  assert.ok(hasSegment(planSegments,
    { x: 96042.7526, y: -111228.2803, z: 0 },
    { x: 95440.9501, y: -111228.2803, z: 0 }));
  assert.ok(hasSegment(planSegments,
    { x: 96042.7526, y: -110988.2803, z: 0 },
    { x: 95440.9501, y: -110988.2803, z: 0 }));
  assert.ok(!hasSegment(planSegments,
    { x: 96042.7526, y: -111228.2803, z: 0 },
    { x: 96042.7526, y: -110988.2803, z: 0 }));
  assert.ok(!circlePlan.diagnostics.some(
    line => line.includes('wall_plan_native_side_pending')));
  for (const [handle, count] of [['31a2', 14], ['31a6', 14], ['31aa', 6]] as const) {
    assert.equal(
      uniqueSegments(circlePlan.entities.find(entity => entity.handle === handle)).size,
      count, `circletext plan ${handle}`);
  }

  const mepPlan = parseResult(decode(loadBatch('mep')));
  for (const [handle, count] of [['18a9', 10], ['18ab', 2], ['18ac', 10]] as const) {
    assert.equal(
      uniqueSegments(mepPlan.entities.find(entity => entity.handle === handle)).size,
      count, `mep plan ${handle}`);
  }
  const electricalPlan = parseResult(decode(loadBatch('electrical')));
  for (const [handle, count] of [['854a', 6], ['854b', 2], ['854c', 3], ['854d', 2]] as const) {
    assert.equal(
      uniqueSegments(electricalPlan.entities.find(entity => entity.handle === handle)).size,
      count, `electrical plan ${handle}`);
  }
  const wall854c = uniqueSegments(
    electricalPlan.entities.find(entity => entity.handle === '854c'));
  assert.ok(hasSegment(wall854c,
    { x: 193979.0474, y: 70312.5607, z: 0 },
    { x: 193859.0474, y: 70312.5607, z: 0 }));
  assert.ok(hasSegment(wall854c,
    { x: 193259.0474, y: 70312.5607, z: 0 },
    { x: 189859.0474, y: 70312.5607, z: 0 }));
  assert.ok(!hasSegment(wall854c,
    { x: 193259.0474, y: 70312.5607, z: 0 },
    { x: 193259.0474, y: 70552.5607, z: 0 }));

  const circle = parseResult(decodeView(loadBatch('circletext'), 'spatial'));
  assert.ok(circle.diagnostics.includes(
    'vendor.tch.wall_spatial: wall_face_triangulation_pending=2'));
  const electrical = parseResult(decodeView(loadBatch('electrical'), 'spatial'));
  assert.ok(electrical.diagnostics.includes(
    'vendor.tch.wall_spatial: wall_face_triangulation_pending=2'));
  const mep = parseResult(decodeView(loadBatch('mep'), 'spatial'));
  assert.ok(mep.diagnostics.includes(
    'vendor.tch.wall_spatial: wall_face_triangulation_pending=24'));
});

test('radiator real walls keep neutral plan joins and flag-gated top wedges', () => {
  const b24 = parseWall(frameRecord('radiator', 'b24'), new Map());
  assert.ok(b24);
  assert.equal(b24.flags, 1025);
  assert.equal(b24.handles?.leftStart, 0xb66n);
  assert.equal(b24.handles?.rightStart, 0xaf5n);
  assert.equal(b24.handles?.leftEnd, 0xc1en);
  assert.equal(b24.handles?.rightEnd, 0xbb2n);

  const plan = parseResult(decode(loadBatch('radiator')));
  for (const [handle, count] of [['af5', 2], ['b24', 10], ['b26', 6], ['b55', 2]] as const) {
    assert.equal(
      uniqueSegments(plan.entities.find(entity => entity.handle === handle)).size,
      count, `radiator plan ${handle}`);
  }
  const b24Plan = uniqueSegments(plan.entities.find(entity => entity.handle === 'b24'));
  assert.ok(hasSegment(b24Plan,
    { x: 72430.1008, y: 36371.2122, z: 0 },
    { x: 71920.1008, y: 36371.2122, z: 0 }));
  assert.ok(!hasSegment(b24Plan,
    { x: 72670.1008, y: 36371.2122, z: 0 },
    { x: 71920.1008, y: 36371.2122, z: 0 }));

  const spatial = parseResult(decodeView(loadBatch('radiator'), 'spatial'));
  for (const [handle, count] of [['af5', 16], ['b24', 66], ['b26', 40], ['b55', 14]] as const) {
    assert.equal(
      uniqueSegments(spatial.entities.find(entity => entity.handle === handle)).size,
      count, `radiator spatial ${handle}`);
  }
  const b24Spatial = uniqueSegments(
    spatial.entities.find(entity => entity.handle === 'b24'));
  assert.ok(hasSegment(b24Spatial,
    { x: 72550.1008, y: 36491.2122, z: 3000 },
    { x: 72430.1008, y: 36371.2122, z: 3000 }));
  assert.ok(hasSegment(b24Spatial,
    { x: 67750.1008, y: 36491.2122, z: 3000 },
    { x: 67870.1008, y: 36371.2122, z: 3000 }));
  const af5Spatial = uniqueSegments(
    spatial.entities.find(entity => entity.handle === 'af5'));
  assert.ok(hasSegment(af5Spatial,
    { x: 72550.1008, y: 36491.2122, z: 3000 },
    { x: 72670.1008, y: 36491.2122, z: 3000 }));
});
