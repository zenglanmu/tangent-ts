// Real-fixture regressions for TCH_STEP plan and 3D wireframe geometry.
// Frames come from plugins/tch/fixtures/frames/mep.frames.txt (handles
// 49A1/4A1B/4B5F); expected coordinates and segment counts follow the
// reference drawing geometry for those fixtures.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { parseStep, stepPrimitives, stepViewGeometry } from '../../../plugins/tch/src/entities/architecture/step.ts';
import type { StepData } from '../../../plugins/tch/src/entities/architecture/step.ts';
import { parseResult } from './vendor-plugin-building-helpers.ts';

interface FrameMap {
  frames: Map<string, ArrayBuffer>;
}

function mepSteps(): FrameMap {
  const text = fs.readFileSync(new URL('../fixtures/frames/mep.frames.txt', import.meta.url), 'utf8');
  const frames = new Map<string, ArrayBuffer>();
  for (const line of text.split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_STEP ')) continue;
    const parts = line.split(' ');
    const handle = parts[2].toLowerCase();
    const bytes = Buffer.from(parts[3], 'hex');
    frames.set(handle, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }
  return { frames };
}

function stepFromFrame(frame: ArrayBuffer): StepData {
  const view = new DataView(frame);
  const records = parseRecords(view, 28, view.getUint32(24, true));
  assert.equal(records.length, 1);
  const data = parseStep(records[0], new Map());
  assert.ok(data);
  return data;
}

function round3(point: { x: number; y: number; z: number }): [number, number, number] {
  return [Math.round(point.x * 1e3) / 1e3, Math.round(point.y * 1e3) / 1e3, Math.round(point.z * 1e3) / 1e3];
}

function segmentKey(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): string {
  const a = round3(from);
  const b = round3(to);
  const first = a.join(',') <= b.join(',') ? a : b;
  const second = a.join(',') <= b.join(',') ? b : a;
  return first.join(',') + '|' + second.join(',');
}

function segmentSet(data: StepData): Set<string> {
  const segments = new Set<string>();
  for (const [from, to] of stepViewGeometry(data).segments) {
    segments.add(segmentKey(from, to));
  }
  return segments;
}

function hasSegment(
  segments: Set<string>,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
): boolean {
  return segments.has(segmentKey(from, to));
}

test('TCH_STEP 49A1 decodes flags, riser count and nosing dimensions', () => {
  const { frames } = mepSteps();
  const data = stepFromFrame(frames.get('49a1')!);
  assert.equal(data.version, 1);
  assert.equal(data.flags, 9);
  assert.equal(data.elevation, 0);
  assert.equal(data.stepCount, 2);
  assert.equal(data.offset, 300);
  assert.equal(data.height, 150);
  assert.deepEqual(data.parameters.map(value => Math.round(value)), [300, 150]);
  assert.equal(data.boundary.vertices.length, 4);
});

test('TCH_STEP 49A1 plan emits only stepped edges at z=0 for each level', () => {
  const { frames } = mepSteps();
  const data = stepFromFrame(frames.get('49a1')!);
  const primitives = stepPrimitives(data, new Map());
  assert.equal(primitives.length, 4);
  assert.ok(primitives.every(primitive => primitive.kind === 0));
  const lines = primitives.map(primitive => primitive.kind === 0
    ? [primitive.points[0], primitive.points[primitive.points.length - 1]]
    : null);
  assert.deepEqual(lines[0]!.map(point => [Math.round(point.x * 1e3) / 1e3, Math.round(point.y * 1e3) / 1e3, point.z]),
    [[68651.131, -43714.107, 0], [71151.131, -43714.107, 0]]);
  assert.deepEqual(lines[3]!.map(point => [Math.round(point.x * 1e3) / 1e3, Math.round(point.y * 1e3) / 1e3, point.z]),
    [[71451.131, -44014.107, 0], [71451.131, -42714.107, 0]]);
});

test('TCH_STEP 49A1 3D stacks side walls and caps at -150/-300', () => {
  const { frames } = mepSteps();
  const data = stepFromFrame(frames.get('49a1')!);
  const geometry = stepViewGeometry(data);
  const segments = segmentSet(data);
  assert.equal(segments.size, 31);
  assert.equal(geometry.pending.length, 0);
  assert.ok(hasSegment(segments, { x: 68651.1309653684, y: -42714.1071615496, z: 0 }, { x: 68651.1309653684, y: -42714.1071615496, z: -150 }));
  assert.ok(hasSegment(segments, { x: 68651.1309653684, y: -44014.1071615475, z: -150 }, { x: 71451.1309653686, y: -44014.1071615475, z: -150 }));
  assert.ok(hasSegment(segments, { x: 68651.1309653684, y: -42714.1071615496, z: 0 }, { x: 71151.1309653685, y: -42714.1071615503, z: 0 }));
  assert.ok(hasSegment(segments, { x: 68651.1309653671, y: -42714.1071615496, z: -300 }, { x: 71451.1309653686, y: -44014.1071615475, z: -300 }));
  assert.ok(hasSegment(segments, { x: 68651.1309653685, y: -43714.1071615475, z: -150 }, { x: 71451.1309653685, y: -44014.1071615475, z: -150 }));
});

test('TCH_STEP 4A1B plan emits six stepped lines and 3D has 33 unique segments', () => {
  const { frames } = mepSteps();
  const data = stepFromFrame(frames.get('4a1b')!);
  assert.equal(data.flags, 8);
  assert.equal(data.stepCount, 2);
  const primitives = stepPrimitives(data, new Map());
  assert.equal(primitives.length, 6);
  assert.ok(primitives.every(primitive => primitive.kind === 0));
  const segments = segmentSet(data);
  assert.equal(segments.size, 33);
  assert.ok(hasSegment(segments, { x: 73451.2309653671, y: -31389.1071615577, z: -300 }, { x: 74951.2309653629, y: -28289.1071615512, z: -300 }));
});

test('TCH_STEP 4B5F keeps arc sweep angles and offsets the arc radius by 300', () => {
  const { frames } = mepSteps();
  const data = stepFromFrame(frames.get('4b5f')!);
  assert.equal(data.flags, 57);
  assert.equal(data.stepCount, 2);
  assert.equal(data.boundary.vertices[2].bulge, 1.637885245914859);
  const primitives = stepPrimitives(data, new Map());
  assert.equal(primitives.length, 4);
  const arcs = primitives.filter(primitive => primitive.kind === 2);
  assert.equal(arcs.length, 2);
  assert.ok(arcs[0].kind === 2 && arcs[1].kind === 2);
  assert.ok(Math.abs(arcs[0].cx - 58402.7543419937) < 1e-3);
  assert.ok(Math.abs(arcs[0].cy - -41494.1071615508) < 1e-3);
  assert.ok(Math.abs(arcs[0].radius - 721.6233766251) < 1e-3);
  assert.ok(Math.abs(arcs[0].sweep - 1.6378852459) < 1e-6);
  assert.ok(Math.abs(arcs[1].radius - 1021.6233766251) < 1e-3);
  assert.ok(Math.abs(arcs[1].sweep - 1.618166739) < 1e-3);
  const geometry = stepViewGeometry(data);
  const segments = segmentSet(data);
  assert.equal(segments.size, 115);
  assert.equal(geometry.pending.length, 0);
  assert.ok(hasSegment(segments, { x: 57700.7948422596, y: -41661.4187224924, z: 0 }, { x: 57758.7148112680, y: -41819.6119703546, z: 0 }));
  assert.ok(hasSegment(segments, { x: 57397.5993912520, y: -41676.8032169715, z: -150 }, { x: 57446.4737314603, y: -41853.6092026921, z: -150 }));
  assert.ok(hasSegment(segments, { x: 58451.1309653840, y: -42464.1071615478, z: -150 }, { x: 58451.1309653680, y: -42214.1071615526, z: -150 }));
});

test('TCH_STEP decodeView spatial and semantics round-trip expose the stepped wireframe', () => {
  const { frames } = mepSteps();
  const frame = frames.get('49a1')!;
  const plan = parseResult(decode(frame));
  assert.equal(plan.status, 0);
  assert.equal(plan.entities.length, 1);
  assert.equal(plan.entities[0].primitives.length, 4);
  assert.equal(plan.entities[0].primitives[0].points[0].z, 0);
  const spatial = parseResult(decodeView(frame, 'spatial'));
  assert.equal(spatial.status, 0);
  assert.equal(spatial.entities.length, 1);
  assert.ok(spatial.entities[0].primitives.length > 0);
  assert.ok(!spatial.diagnostics.some(line => line.includes('step_cap_triangulation_pending')));
});
