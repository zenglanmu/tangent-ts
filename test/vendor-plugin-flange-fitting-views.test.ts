// Native Tianzheng T30 V1.0 flange/fitting 2D/3D geometry alignment tests.
// Expected primitive counts and coordinates are taken from the real
// water-pump-demo exploded dump (TCH_FLANGE 1057/1058/1059/105A/105D/105E and
// TCH_PIPEFITTING 1050/1051/1072/13F1/13F5/1403).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import { parseRecords } from '../src/abi/records.ts';
import type { Primitive, VendorRecord } from '../src/abi/types.ts';
import type { Point3 } from '../src/core/bit-reader.ts';
import { parseFlange, flangePlanPrimitives, flangeSpatialSegments } from '../src/entities/water/flange.ts';
import {
  parsePipe, parsePipeFitting, pipeFittingSpatialSegments,
} from '../src/entities/water/pipe.ts';
import {
  flangeViewContext, modelFromRecords, pipeFittingViewContext,
} from '../src/view/view.ts';
import { buildRecordsFrame } from './vendor-plugin-fixtures.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/frames');

function approx(actual: number, expected: number, label: string, eps = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: ${actual} != ${expected}`);
}

function parseFrameRecords(line: string): VendorRecord[] {
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return parseRecords(view, 28, view.getUint32(24, true));
}

function frameRecords(file: string, className?: string): VendorRecord[] {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const out: VendorRecord[] = [];
  for (const line of lines) {
    if (!line.startsWith('SYMFRAME ')) continue;
    if (className && line.split(' ')[1] !== className) continue;
    out.push(...parseFrameRecords(line));
  }
  return out;
}

function sampleRecords(className?: string): VendorRecord[] {
  return frameRecords('water-pump.frames.txt', className);
}

function combinedFrame(records: readonly VendorRecord[]): ArrayBuffer {
  return buildRecordsFrame(1n, 2n, records.map(record => ({ ...record, references: [] })) as never);
}

function segKey(a: Point3, b: Point3): string {
  const ka = [a.x, a.y, a.z].map(value => value.toFixed(4)).join(',');
  const kb = [b.x, b.y, b.z].map(value => value.toFixed(4)).join(',');
  return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function uniqueSegmentCount(segments: ReadonlyArray<[Point3, Point3]>): number {
  const set = new Set<string>();
  for (const [a, b] of segments) set.add(segKey(a, b));
  return set.size;
}

function hasSegment(segments: ReadonlyArray<[Point3, Point3]>, a: Point3, b: Point3, eps = 1e-3): boolean {
  const match = (p: Point3, q: Point3): boolean =>
    Math.abs(p.x - q.x) <= eps && Math.abs(p.y - q.y) <= eps && Math.abs(p.z - q.z) <= eps;
  return segments.some(([from, to]) =>
    (match(from, a) && match(to, b)) || (match(from, b) && match(to, a)));
}

function findRecord(records: readonly VendorRecord[], className: string, handle: bigint): VendorRecord {
  const record = records.find(item => item.className === className && item.handle === handle);
  assert.ok(record, `record ${className} ${handle.toString(16)}`);
  return record;
}

test('real flange and fitting records decode interface directions and pipe references', () => {
  const flanges = sampleRecords('TCH_FLANGE');
  const pipes = sampleRecords('TCH_DOUBLELINEPIPE');
  const reasons = new Map<string, number>();
  const flange = parseFlange(findRecord(flanges, 'TCH_FLANGE', 0x1057n), reasons);
  assert.ok(flange);
  assert.equal(flange.version, 2);
  assert.equal(flange.interfaces?.length, 3);
  assert.deepEqual(flange.interfaces?.map(item => item.handle), [0x100cn, 0x1061n, 0x1044n]);
  assert.deepEqual(flange.interfaces?.map(item => [item.direction.x, item.direction.y, item.direction.z]), [
    [0, 1466.6706756895478, 0],
    [1532.1608287199451, 0, 0],
    [-1620.5214486361074, 0, 0],
  ]);
  const single = parseFlange(findRecord(flanges, 'TCH_FLANGE', 0x105dn), reasons);
  assert.ok(single);
  assert.equal(single.interfaces?.length, 1);
  assert.equal(single.interfaces?.[0].handle, 0xf7bn);
  approx(single.interfaces[0].direction.y, -1275.2408165693105, '105D direction y');

  const pipe = parsePipe(findRecord(pipes, 'TCH_DOUBLELINEPIPE', 0x100cn), reasons);
  assert.ok(pipe);
  assert.equal(pipe.width, 80);
  assert.equal(pipe.flangeOuter, 190);
  assert.equal(pipe.flangeThickness, 14);
  const horizontal = parsePipe(findRecord(pipes, 'TCH_DOUBLELINEPIPE', 0x1041n), reasons);
  assert.ok(horizontal);
  assert.equal(horizontal.width, 80);
  assert.equal(horizontal.flangeOuter, 210);
  assert.equal(horizontal.flangeThickness, 14);

  const fitting = parsePipeFitting(findRecord(sampleRecords('TCH_PIPEFITTING'), 'TCH_PIPEFITTING', 0x1051n), reasons);
  assert.ok(fitting);
  assert.deepEqual(fitting.interfaces.map(item => item.handle), [0x104fn, 0x106cn]);
  assert.deepEqual(fitting.interfaces.map(item => [item.direction.x, item.direction.y, item.direction.z]), [
    [0, -2319.6678251388803, 0],
    [0, 0, -2000],
  ]);
});

test('real TCH_FLANGE 2D plan geometry matches the native dump', () => {
  const records = sampleRecords();
  const model = modelFromRecords(records);
  const context = flangeViewContext(model);
  assert.ok(context.pipes && context.pipes.size >= 12);
  const expected: Record<string, [number, number, number]> = {
    // handle: [primitive count, line count, arc count]
    '1057': [33, 32, 1],
    '1058': [33, 32, 1],
    '1059': [33, 32, 1],
    '105a': [28, 27, 1],
    '105d': [4, 4, 0],
    '105e': [4, 4, 0],
  };
  for (const [handleHex, [count, lines, arcs]] of Object.entries(expected)) {
    const handle = BigInt(`0x${handleHex}`);
    const entry = model.flanges.find(item => item.handle === handle);
    assert.ok(entry, `flange ${handleHex}`);
    const reasons = new Map<string, number>();
    const primitives = flangePlanPrimitives(entry.data, reasons, context);
    assert.equal(primitives.length, count, `${handleHex} primitive count`);
    assert.equal(primitives.filter(item => item.kind === 0).length, lines, `${handleHex} lines`);
    assert.equal(primitives.filter(item => item.kind === 2).length, arcs, `${handleHex} arcs`);
    assert.equal(reasons.size, 0, `${handleHex} diagnostics ${[...reasons.keys()].join(',')}`);
  }
  // Exact corner geometry (1057 main flange base + shared connector arc).
  const corner = model.flanges.find(item => item.handle === 0x1057n);
  assert.ok(corner);
  const cornerPrims = flangePlanPrimitives(corner.data, new Map(), context);
  const first = cornerPrims[0];
  assert.equal(first.kind, 0);
  if (first.kind === 0) {
    approx(first.points[0].x, 30764.390625919903, '1057 line0 x0', 1e-3);
    approx(first.points[0].y, 3857.0341800548226, '1057 line0 y0', 1e-3);
    approx(first.points[1].x, 30954.390625919903, '1057 line0 x1', 1e-3);
  }
  const arc = cornerPrims[32];
  assert.equal(arc.kind, 2);
  if (arc.kind === 2) {
    approx(arc.cx, 30868.107822278202, '1057 arc cx', 1e-3);
    approx(arc.cy, 3819.0742367488601, '1057 arc cy', 1e-3);
    approx(arc.radius, 69.480806258116814, '1057 arc radius', 1e-3);
    approx(arc.startAngle, 3.9353651717988298, '1057 arc start', 1e-5);
    approx(arc.sweep, 5.1794193051233481 - 3.9353651717988298, '1057 arc sweep', 1e-5);
    approx(arc.cz, 0, '1057 arc z');
  }
  // Exact elbow geometry (105A centerline arc first, then 8-line flange blocks).
  const elbow = model.flanges.find(item => item.handle === 0x105an);
  assert.ok(elbow);
  const elbowPrims = flangePlanPrimitives(elbow.data, new Map(), context);
  const elbowArc = elbowPrims[0];
  assert.equal(elbowArc.kind, 2);
  if (elbowArc.kind === 2) {
    approx(elbowArc.cx, 35350.337099714037, '105A arc cx', 1e-3);
    approx(elbowArc.cy, 3787.0341800548249, '105A arc cy', 1e-3);
    approx(elbowArc.cz, 450, '105A arc z');
    approx(elbowArc.radius, 80, '105A arc radius', 1e-3);
    approx(elbowArc.startAngle, 4.7123889803846897, '105A arc start', 1e-5);
    approx(elbowArc.sweep, Math.PI / 2, '105A arc sweep', 1e-5);
  }
  const elbowLine = elbowPrims[1];
  assert.equal(elbowLine.kind, 0);
  if (elbowLine.kind === 0) {
    approx(elbowLine.points[0].x, 35335.337099714037, '105A line x0', 1e-3);
    approx(elbowLine.points[0].y, 3787.0341800548249, '105A line y0', 1e-3);
    approx(elbowLine.points[1].x, 35525.337099714037, '105A line x1', 1e-3);
  }
  // Exact terminal geometry (105D single flange).
  const terminal = model.flanges.find(item => item.handle === 0x105dn);
  assert.ok(terminal);
  const terminalPrims = flangePlanPrimitives(terminal.data, new Map(), context);
  assert.equal(terminalPrims[0].kind, 0);
  if (terminalPrims[0].kind === 0) {
    approx(terminalPrims[0].points[0].x, 30954.390625919903, '105D line0 x0', 1e-3);
    approx(terminalPrims[0].points[0].y, 6448.9456723136809, '105D line0 y0', 1e-3);
    approx(terminalPrims[0].points[1].x, 30764.390625919903, '105D line0 x1', 1e-3);
  }
  assert.equal(terminalPrims[3].kind, 0);
  if (terminalPrims[3].kind === 0) {
    approx(terminalPrims[3].points[0].y, 6462.9456723136809, '105D far edge y', 1e-3);
  }
});

test('real TCH_FLANGE 3D wireframe matches the native face edge sets', () => {
  const records = sampleRecords();
  const model = modelFromRecords(records);
  const context = flangeViewContext(model);
  const expected: Record<string, number> = {
    '1057': 264, '1058': 256, '1059': 264, '105a': 184, '105d': 56, '105e': 56,
  };
  for (const [handleHex, count] of Object.entries(expected)) {
    const entry = model.flanges.find(item => item.handle === BigInt(`0x${handleHex}`));
    assert.ok(entry, `flange ${handleHex}`);
    const reasons = new Map<string, number>();
    const segments = flangeSpatialSegments(entry.data, context, reasons);
    assert.equal(uniqueSegmentCount(segments), count, `${handleHex} 3D segment count`);
    assert.equal(reasons.size, 0, `${handleHex} diagnostics ${[...reasons.keys()].join(',')}`);
  }
  const single = model.flanges.find(item => item.handle === 0x105dn);
  assert.ok(single);
  const singleSegments = flangeSpatialSegments(single.data, context);
  assert.ok(hasSegment(singleSegments,
    { x: 30954.390625919903, y: 6448.945672313681, z: 130 },
    { x: 30954.390625919903, y: 6462.945672313681, z: 130 }));
  const elbow = model.flanges.find(item => item.handle === 0x105an);
  assert.ok(elbow);
  const elbowSegments = flangeSpatialSegments(elbow.data, context);
  assert.ok(hasSegment(elbowSegments,
    { x: 35430.337099714037, y: 3815.0341800548263, z: 410 },
    { x: 35458.621370961497, y: 3815.0341800548254, z: 421.7157287525381 }));
});

test('real TCH_PIPEFITTING 3D tubes match native counts and coordinates', () => {
  const records = sampleRecords();
  const model = modelFromRecords(records);
  const context = pipeFittingViewContext(model);
  const expected: Record<string, number> = {
    '1050': 32, '1051': 56, '1072': 32, '13f1': 32, '13f5': 32, '1403': 72,
  };
  for (const [handleHex, count] of Object.entries(expected)) {
    const entry = model.pipeFittingData?.find(item => item.handle === BigInt(`0x${handleHex}`));
    assert.ok(entry, `fitting ${handleHex}`);
    const reasons = new Map<string, number>();
    const segments = pipeFittingSpatialSegments(entry.data, context, reasons);
    assert.equal(uniqueSegmentCount(segments), count, `${handleHex} segment count`);
    assert.equal(reasons.size, 0, `${handleHex} diagnostics ${[...reasons.keys()].join(',')}`);
  }
  const straight = model.pipeFittingData?.find(item => item.handle === 0x1050n);
  assert.ok(straight);
  const straightSegments = pipeFittingSpatialSegments(straight.data, context);
  assert.equal(straightSegments.length, 32);
  assert.ok(hasSegment(straightSegments,
    { x: 36852.769833089282, y: 7654.9810739629575, z: 2000 },
    { x: 36852.769833089282, y: 7754.9810739629575, z: 2000 }));
  const elbow = model.pipeFittingData?.find(item => item.handle === 0x1051n);
  assert.ok(elbow);
  const elbowSegments = pipeFittingSpatialSegments(elbow.data, context);
  assert.equal(elbowSegments.length, 72);
  assert.ok(hasSegment(elbowSegments,
    { x: 36752.769833089282, y: 9874.6488991018377, z: 2000 },
    { x: 36767.414494029952, y: 9874.6488991018377, z: 2035.3553390593274 }));
});

test('vertical-section meter-unit fittings use pipe curve endpoints and scaled diameter', () => {
  const records = frameRecords('vertical-section.frames.txt');
  const model = modelFromRecords(records);
  const context = pipeFittingViewContext(model);
  assert.equal(context.scaleMeter, true);
  const expected: Record<string, number> = {
    '41490': 32, '415e2': 32, '415e3': 32, '504a3': 32, '5056b': 32,
  };
  for (const [handleHex, count] of Object.entries(expected)) {
    const entry = model.pipeFittingData?.find(item => item.handle === BigInt(`0x${handleHex}`));
    assert.ok(entry, `vertical fitting ${handleHex}`);
    const reasons = new Map<string, number>();
    const segments = pipeFittingSpatialSegments(entry.data, context, reasons);
    assert.equal(uniqueSegmentCount(segments), count, `${handleHex} segment count`);
    assert.equal(reasons.size, 0, `${handleHex} diagnostics ${[...reasons.keys()].join(',')}`);
  }
  const diagonal = model.pipeFittingData?.find(item => item.handle === 0x415e2n);
  assert.ok(diagonal);
  const segments = pipeFittingSpatialSegments(diagonal.data, context);
  assert.ok(hasSegment(segments,
    { x: 1111268.5257156051, y: 2406156.5979164126, z: 319766.72691593674 },
    { x: 1111267.3260612551, y: 2406156.5979001001, z: 319766.69811593671 }, 2e-3));
});

test('fitting context takes pipe curve endpoints over raw interface directions', () => {
  const model = modelFromRecords(sampleRecords());
  const context = pipeFittingViewContext(model);
  const entry = model.pipeFittingData?.find(item => item.handle === 0x1403n);
  assert.ok(entry);
  const segments = pipeFittingSpatialSegments(entry.data, context);
  assert.equal(uniqueSegmentCount(segments), 72);
  // Far arms follow the pipe endpoint z=450, not the fitting point z=450.00001577.
  assert.ok(hasSegment(segments,
    { x: 23913.065806801405, y: -3916.714052592557, z: 450 },
    { x: 23927.710467742079, y: -3916.7140470170202, z: 414.64466094067308 }, 2e-4));
});

test('non-90, reducing and collinear two-interface fittings build native tubes', () => {
  const pipe = (start: [number, number, number], end: [number, number, number], diameter: number) => ({
    start: { x: start[0], y: start[1], z: start[2] },
    end: { x: end[0], y: end[1], z: end[2] },
    diameter,
  });
  const fitting = (interfaces: Array<[bigint, [number, number, number]]>) => ({
    point: { x: 0, y: 0, z: 0 },
    version: 1,
    scale: 100,
    interfaces: interfaces.map(([handle, direction]) => ({
      handle,
      point: { x: 0, y: 0, z: 0 },
      direction: { x: direction[0], y: direction[1], z: direction[2] },
    })),
  });
  // 60-degree elbow between +X and (cos60, sin60).
  const angled = fitting([[1n, [1000, 0, 0]], [2n, [500, 866.0254, 0]]]);
  const angledContext = {
    pipes: new Map([
      [1n, pipe([0, 0, 0], [1000, 0, 0], 100)],
      [2n, pipe([0, 0, 0], [500, 866.0254, 0], 100)],
    ]),
  };
  const angledReasons = new Map<string, number>();
  const angledSegments = pipeFittingSpatialSegments(angled, angledContext, angledReasons);
  assert.equal(angledSegments.length, 72);
  assert.equal(uniqueSegmentCount(angledSegments), 56);
  assert.equal(angledReasons.size, 0);

  // Reducing elbow: smaller pipe extends to the larger pipe distance, then elbow.
  const reducing = fitting([[1n, [1000, 0, 0]], [2n, [0, 1000, 0]]]);
  const reducingContext = {
    pipes: new Map([
      [1n, pipe([0, 0, 0], [1000, 0, 0], 100)],
      [2n, pipe([0, 0, 0], [0, 1000, 0], 50)],
    ]),
  };
  const reducingReasons = new Map<string, number>();
  const reducingSegments = pipeFittingSpatialSegments(reducing, reducingContext, reducingReasons);
  assert.equal(reducingSegments.length, 96);
  assert.equal(reducingReasons.size, 0);
  assert.ok(hasSegment(reducingSegments,
    { x: 25, y: 50, z: 0 }, { x: 25, y: 100, z: 0 }, 1e-6));

  // Collinear coupling: frustum between the two far points.
  const coupling = fitting([[1n, [1000, 0, 0]], [2n, [-1000, 0, 0]]]);
  const couplingContext = {
    pipes: new Map([
      [1n, pipe([0, 0, 0], [1000, 0, 0], 100)],
      [2n, pipe([0, 0, 0], [-1000, 0, 0], 50)],
    ]),
  };
  const couplingReasons = new Map<string, number>();
  const couplingSegments = pipeFittingSpatialSegments(coupling, couplingContext, couplingReasons);
  assert.equal(couplingSegments.length, 24);
  assert.equal(couplingReasons.size, 0);
  assert.ok(hasSegment(couplingSegments,
    { x: 100, y: 50, z: 0 }, { x: -50, y: 25, z: 0 }, 1e-6));
});

test('combined records frame emits native flange/fitting spatial geometry', () => {
  const records = sampleRecords();
  const frame = combinedFrame(records);
  const result = readResultFrame(decodeView(frame, 'spatial'));
  const flange = result.entities.find(entity => entity.handle === 0x1057n);
  assert.ok(flange, 'flange 1057 spatial entity');
  const flangePrimitives = flange.primitives.filter((item): item is Extract<Primitive, { kind: 0 | 1 }> =>
    item.kind === 0 || item.kind === 1);
  assert.ok(flangePrimitives.length > 0);
  const flangeSegments: Array<[Point3, Point3]> = [];
  for (const primitive of flangePrimitives) {
    for (let index = 0; index + 1 < primitive.points.length; index += 2) {
      flangeSegments.push([primitive.points[index], primitive.points[index + 1]]);
    }
  }
  assert.equal(uniqueSegmentCount(flangeSegments), 264, 'flange 1057 spatial segments');

  for (const handle of [0x1050n, 0x1051n, 0x1403n]) {
    const fitting = result.entities.find(entity => entity.handle === handle);
    assert.ok(fitting, `fitting ${handle.toString(16)} spatial entity`);
    assert.ok(fitting.primitives.some(item => item.kind === 1));
  }
  assert.ok(!result.diagnostics.some(line => line.includes('pipefitting_context_unresolved')));
  assert.ok(!result.diagnostics.some(line => line.includes('flange_pipe_unresolved') && line.startsWith('vendor.tch.flange_spatial')));
});

test('missing adjacent pipe context is explicit pending and keeps a drawable fallback', () => {
  const records = sampleRecords();
  const flange = parseFlange(findRecord(sampleRecords('TCH_FLANGE'), 'TCH_FLANGE', 0x1057n), new Map());
  assert.ok(flange);
  const planReasons = new Map<string, number>();
  const plan = flangePlanPrimitives(flange, planReasons);
  assert.equal(plan.length, 2);
  assert.equal(planReasons.get('vendor.tch.flange_pipe_unresolved'), 1);
  const spatialReasons = new Map<string, number>();
  const spatial = flangeSpatialSegments(flange, {}, spatialReasons);
  assert.equal(spatial.length, 3);
  assert.equal(spatialReasons.get('vendor.tch.flange_pipe_unresolved'), 1);

  const fitting = parsePipeFitting(
    findRecord(sampleRecords('TCH_PIPEFITTING'), 'TCH_PIPEFITTING', 0x1050n), new Map(),
  );
  assert.ok(fitting);
  const fittingReasons = new Map<string, number>();
  assert.deepEqual(pipeFittingSpatialSegments(fitting, {}, fittingReasons), []);
  assert.equal(fittingReasons.get('vendor.tch.pipefitting_context_unresolved'), 1);
  assert.ok(records.length > 0);
});

test('combined records plan decode resolves flange pipe context', () => {
  const result = readResultFrame(decode(combinedFrame(sampleRecords())));
  const expected: Array<[bigint, number, number]> = [
    [0x1057n, 33, 1],
    [0x105an, 28, 1],
    [0x105dn, 4, 0],
  ];
  for (const [handle, count, arcs] of expected) {
    const entity = result.entities.find(item => item.handle === handle);
    assert.ok(entity, `flange ${handle.toString(16)} plan entity`);
    assert.equal(entity.primitives.length, count);
    assert.equal(entity.primitives.filter(item => item.kind === 2).length, arcs);
  }
  assert.ok(!result.diagnostics.some(line => line.includes('flange_pipe_unresolved')));
});
