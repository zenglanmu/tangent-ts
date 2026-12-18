// Real-drawing 2D/3D geometry regressions for TCH_SLAB and TCH_WALL_PATCH.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';

const framesFile = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/frames/mep.frames.txt',
);

interface Point { x: number; y: number; z: number }
interface ParsedArc { cx: number; cy: number; cz: number; radius: number; startAngle: number; sweep: number }
interface ParsedPrimitive { kind: number; points: Point[]; arc?: ParsedArc }
interface ParsedEntity { handle: string; primitives: ParsedPrimitive[] }
interface ParsedResult { diagnostics: string[]; entities: ParsedEntity[] }

function loadBatch(): ArrayBuffer {
  const lines = fs.readFileSync(framesFile, 'utf8').split('\n').filter(line =>
    line.startsWith('SYMFRAME TCH_SLAB ') || line.startsWith('SYMFRAME TCH_WALL_PATCH ') ||
    line.startsWith('SYMFRAME TCH_HANDRAIL '));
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
  const entities: ParsedEntity[] = [];
  for (let entityIndex = 0; entityIndex < entityCount; entityIndex += 1) {
    const handle = view.getBigUint64(offset, true).toString(16);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedPrimitive[] = [];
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
        const arc: ParsedArc = {
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
          startAngle: view.getFloat64(offset + 32, true),
          sweep: view.getFloat64(offset + 40, true),
        };
        offset += 48;
        primitives.push({ kind, points: [], arc });
      } else if (kind === 3) {
        offset += 32;
        primitives.push({ kind, points: [] });
      } else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
        primitives.push({ kind, points: [] });
      } else if (kind === 5) {
        offset += 64;
        primitives.push({ kind, points: [] });
      } else if (kind === 6) {
        offset += 104;
        primitives.push({ kind, points: [] });
      } else if (kind === 7) {
        offset += 66;
        primitives.push({ kind, points: [] });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { diagnostics, entities };
}

function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function pointKey(point: Point): string {
  return `${round(point.x)},${round(point.y)},${round(point.z)}`;
}

function segmentKey(a: Point, b: Point): string {
  const ka = pointKey(a);
  const kb = pointKey(b);
  return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function uniqueSegments(entity: ParsedEntity | undefined): Set<string> {
  assert.ok(entity);
  const segments = new Set<string>();
  for (const primitive of entity.primitives) {
    if (primitive.kind === 0) {
      for (let index = 0; index + 1 < primitive.points.length; index += 1) {
        const a = primitive.points[index];
        const b = primitive.points[index + 1];
        if (pointKey(a) !== pointKey(b)) segments.add(segmentKey(a, b));
      }
    } else if (primitive.kind === 1) {
      for (let index = 0; index + 1 < primitive.points.length; index += 2) {
        const a = primitive.points[index];
        const b = primitive.points[index + 1];
        if (pointKey(a) !== pointKey(b)) segments.add(segmentKey(a, b));
      }
    }
  }
  return segments;
}

const p = (x: number, y: number, z: number): Point => ({ x, y, z });
const nearPoint = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.z - b.z) < 1e-4;

function hasSegment(segments: Set<string>, from: Point, to: Point): boolean {
  return segments.has(segmentKey(from, to));
}

test('real TCH_SLAB 4DAF plan lines and spatial loop, verticals and cap diagonal match native', () => {
  const batch = loadBatch();
  const plan = parseResult(decode(batch));
  const spatial = parseResult(decodeView(batch, 'spatial'));
  const slabPlan = plan.entities.find(entity => entity.handle === '4daf');
  assert.ok(slabPlan);
  assert.equal(slabPlan.primitives.length, 4);
  const planSegments = uniqueSegments(slabPlan);
  assert.equal(planSegments.size, 4);
  const a = p(60451.130965368604, -51714.10716155032, 0);
  const b = p(60211.130965368604, -51714.10716155032, 0);
  const c = p(60211.130965368604, -53214.10716155032, 0);
  const d = p(60451.130965368604, -53214.10716155032, 0);
  assert.ok(hasSegment(planSegments, a, b));
  assert.ok(hasSegment(planSegments, b, c));
  assert.ok(hasSegment(planSegments, c, d));
  assert.ok(hasSegment(planSegments, d, a));
  const slabSpatial = spatial.entities.find(entity => entity.handle === '4daf');
  const spatialSegments = uniqueSegments(slabSpatial);
  assert.equal(spatialSegments.size, 14);
  const bottomA = p(a.x, a.y, -300);
  const bottomB = p(b.x, b.y, -300);
  const bottomC = p(c.x, c.y, -300);
  const bottomD = p(d.x, d.y, -300);
  const topB = p(b.x, b.y, -150);
  const topD = p(d.x, d.y, -150);
  assert.ok(hasSegment(spatialSegments, bottomB, bottomD));
  assert.ok(hasSegment(spatialSegments, topB, topD));
  assert.ok(hasSegment(spatialSegments, bottomA, p(a.x, a.y, -150)));
});

test('real TCH_SLAB 4DE1 plan sweep arcs match native centers and radii', () => {
  const batch = loadBatch();
  const plan = parseResult(decode(batch));
  const slab = plan.entities.find(entity => entity.handle === '4de1');
  assert.ok(slab);
  assert.equal(slab.primitives.length, 14);
  const lines = slab.primitives.filter(primitive => primitive.kind === 0);
  const arcs = slab.primitives.filter(primitive => primitive.kind === 2).map(primitive => primitive.arc);
  assert.equal(lines.length, 12);
  assert.equal(arcs.length, 2);
  const boundaryArc = arcs[0]!;
  assert.ok(Math.abs(boundaryArc.cx - 59661.604300999701) < 1e-3);
  assert.ok(Math.abs(boundaryArc.cy - -55303.011154328044) < 1e-3);
  assert.ok(Math.abs(boundaryArc.radius - 2812.5101499442553) < 1e-3);
  assert.ok(Math.abs(boundaryArc.sweep - 2.3670075972782687) < 1e-9);
  assert.equal(boundaryArc.cz, 0);
  const holeArc = arcs[1]!;
  assert.ok(Math.abs(holeArc.cx - 59696.631229216131) < 1e-3);
  assert.ok(Math.abs(holeArc.cy - -55294.170195917155) < 1e-3);
  assert.ok(Math.abs(holeArc.radius - 2598.0572927023964) < 1e-3);
  assert.ok(Math.abs(holeArc.sweep - 2.269146103184015) < 1e-9);
  assert.equal(holeArc.cz, -300);
  assert.ok(lines.slice(0, 7).every(primitive => primitive.points.every(point => point.z === 0)));
  assert.ok(lines.slice(7).every(primitive => primitive.points.every(point => point.z === -300)));
});

test('real TCH_SLAB 4DE1 spatial side mesh has native tessellated segment count and no cap faces', () => {
  const batch = loadBatch();
  const spatial = parseResult(decodeView(batch, 'spatial'));
  const slab = spatial.entities.find(entity => entity.handle === '4de1');
  const segments = uniqueSegments(slab);
  assert.equal(segments.size, 160);
  assert.ok(spatial.diagnostics.some(line =>
    line.includes('vendor.tch.slab_spatial: cap_triangulation_pending=')));
  const bottom = p(58451.13096536862, -53014.119584873646, -300);
  const arcPoint = p(58201.00500020109, -53169.78701973486, -300);
  const arcPointTop = p(58201.00500020109, -53169.78701973486, 300);
  assert.ok(hasSegment(segments, bottom, arcPoint));
  assert.ok(hasSegment(segments, arcPoint, arcPointTop));
});

test('real TCH_SLAB 43FB visibility mask filters plan edges and cap triangulation splits the L outline', () => {
  const batch = loadBatch();
  const plan = parseResult(decode(batch));
  const spatial = parseResult(decodeView(batch, 'spatial'));
  const slabPlan = plan.entities.find(entity => entity.handle === '43fb');
  assert.ok(slabPlan);
  assert.equal(slabPlan.primitives.length, 5);
  const planSegments = uniqueSegments(slabPlan);
  assert.equal(planSegments.size, 5);
  const A = p(59251.13083388863, -55464.107086241245, 0);
  const B = p(59251.130833882286, -57314.10708623612, 0);
  const C = p(62151.130833882286, -57314.10708623612, 0);
  const D = p(62151.13083388223, -55814.10708620795, 0);
  const E = p(60451.13083388202, -55814.10708620818, 0);
  const F = p(60451.130833881994, -55464.107086241245, 0);
  const B1 = p(59311.13096536888, -57314.10708623612, 0);
  const E1 = p(60451.130833882, -55524.10708624125, 0);
  assert.ok(hasSegment(planSegments, A, B));
  assert.ok(hasSegment(planSegments, B1, C));
  assert.ok(!hasSegment(planSegments, B, B1));
  assert.ok(hasSegment(planSegments, E, E1));
  assert.ok(hasSegment(planSegments, E1, F));
  assert.ok(hasSegment(planSegments, F, A));
  assert.ok(!planSegments.has(segmentKey(C, D)));
  assert.ok(!planSegments.has(segmentKey(D, E)));
  const slabSpatial = spatial.entities.find(entity => entity.handle === '43fb');
  const spatialSegments = uniqueSegments(slabSpatial);
  assert.equal(spatialSegments.size, 24);
  const at = (point: Point, z: number): Point => p(point.x, point.y, z);
  assert.ok(hasSegment(spatialSegments, at(B, 1650), at(D, 1650)));
  assert.ok(hasSegment(spatialSegments, at(E, 1650), at(A, 1650)));
  assert.ok(hasSegment(spatialSegments, at(B, 1650), at(E, 1650)));
  assert.ok(hasSegment(spatialSegments, at(B, 1450), at(D, 1450)));
  assert.ok(hasSegment(spatialSegments, at(E, 1450), at(A, 1450)));
  assert.ok(hasSegment(spatialSegments, at(B, 1450), at(E, 1450)));
});

test('real TCH_WALL_PATCH plan open chain and spatial prism match native segment counts', () => {
  const batch = loadBatch();
  const plan = parseResult(decode(batch));
  const spatial = parseResult(decodeView(batch, 'spatial'));
  for (const handle of ['286c', '286d', '50d7']) {
    const patchPlan = plan.entities.find(entity => entity.handle === handle);
    assert.ok(patchPlan, handle);
    assert.equal(patchPlan.primitives.length, 3, handle);
    const planSegments = uniqueSegments(patchPlan);
    assert.equal(planSegments.size, 3, handle);
    const patchSpatial = spatial.entities.find(entity => entity.handle === handle);
    const spatialSegments = uniqueSegments(patchSpatial);
    assert.equal(spatialSegments.size, 14, handle);
  }
  const patch = plan.entities.find(entity => entity.handle === '286c')!;
  const A = p(57501.130965375516, -32214.10716154927, 0);
  const B = p(57401.13096536868, -32214.10716154927, 0);
  const C = p(57401.13096536868, -32714.107161550433, 0);
  const D = p(57501.1309653784, -32714.107161550433, 0);
  const patchPlanSegments = uniqueSegments(patch);
  assert.ok(hasSegment(patchPlanSegments, A, B));
  assert.ok(hasSegment(patchPlanSegments, B, C));
  assert.ok(hasSegment(patchPlanSegments, C, D));
  assert.ok(!patchPlanSegments.has(segmentKey(D, A)));
  const spatialPatch = spatial.entities.find(entity => entity.handle === '286c')!;
  const prism = uniqueSegments(spatialPatch);
  assert.ok(hasSegment(prism, p(A.x, A.y, 3300), p(B.x, B.y, 3300)));
  assert.ok(hasSegment(prism, p(A.x, A.y, 0), p(A.x, A.y, 3300)));
  assert.ok(hasSegment(prism, p(B.x, B.y, 0), p(D.x, D.y, 0)));
  assert.ok(hasSegment(prism, p(B.x, B.y, 3300), p(D.x, D.y, 3300)));
  assert.ok(nearPoint(p(D.x, D.y, 0), p(57501.1309653784, -32714.107161550433, 0)));
});
