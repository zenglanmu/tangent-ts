// Native T30 pipe display checks: vertical/horizontal plan branches and the
// line/arc 3D tube geometry used by spatial and projected views.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import { parseRecords } from '../src/abi/records.ts';
import type { Primitive } from '../src/abi/types.ts';
import { buildPipe, parsePipe, pipe3dSegments } from '../src/entities/water/pipe.ts';
import type { PipeData } from '../src/entities/water/pipe.ts';
import { modelFromRecords, renderView } from '../src/view/view.ts';
import { renderSpatial } from '../src/view/spatial.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

const DATAMAP_BEGIN = 'TDBXDATAMAP_BLOCK_BEGIN_';
const DATAMAP_END = 'TDBXDATAMAP_BLOCK_END_';

function approx(actual: number, expected: number, message?: string, eps = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= eps,
    `${message ?? 'value'}: expected ${expected}, got ${actual}`);
}

function point(actual: { x: number; y: number; z: number }, x: number, y: number, z: number): void {
  approx(actual.x, x, 'x');
  approx(actual.y, y, 'y');
  approx(actual.z, z, 'z');
}

function writeInlineText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) writer.byte(value.charCodeAt(index) & 0xff);
}

function writeHandle(writer: BitWriter, value: bigint): void {
  const bytes: number[] = [];
  for (let temp = value; temp > 0n; temp >>= 8n) bytes.unshift(Number(temp & 0xffn));
  writer.byte(bytes.length);
  for (const byte of bytes) writer.byte(byte);
}

function writeBase(writer: BitWriter, scale = 100): void {
  writer.byte(6);
  writer.bitDouble(scale);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

function writeInlineMap(writer: BitWriter, outerDiameter: number): void {
  writeInlineText(writer, DATAMAP_BEGIN);
  writeInlineText(writer, 'PIPE_OUTER_DN');
  writer.bitLong(5);
  writer.bitDouble(outerDiameter);
  writeInlineText(writer, DATAMAP_END);
}

interface PipeRecordOptions {
  handle?: bigint;
  start?: readonly [number, number, number];
  end?: readonly [number, number, number];
  sweep?: number;
  riserRadius?: number;
  riserRadius2?: number;
  diameter?: number;
  wallWidth?: number;
  scale?: number;
  visibleMiddle?: number;
  visibleLength?: number;
  label?: boolean;
  startNode?: bigint;
  endNode?: bigint;
  attachment?: bigint;
  extra?: bigint;
  outerDiameter?: number;
}

function pipeRecord(options: PipeRecordOptions = {}) {
  const main = new BitWriter();
  writeBase(main, options.scale ?? 100);
  if (options.outerDiameter !== undefined) writeInlineMap(main, options.outerDiameter);
  main.byte(0); // prototype version
  main.byte(0);
  main.byte(0);
  main.byte(0);
  const start = options.start ?? [0, 0, 0];
  const end = options.end ?? [100, 0, 0];
  for (const value of [...start, ...end]) main.bitDouble(value);
  main.bitDouble(options.sweep ?? 0);
  writeInlineText(main, '');
  main.byte(0);
  main.byte(0);
  main.byte(options.attachment !== undefined ? 1 : 0);
  main.byte(0);
  main.byte(options.extra !== undefined ? 1 : 0);
  main.bitDouble(3.5);
  for (const value of [50, 0, 0]) main.bitDouble(value);
  main.pushBit(options.label ? 1 : 0);
  main.byte(2); // pipe version
  main.bitDouble(options.riserRadius ?? 0.5);
  main.bitDouble(options.riserRadius2 ?? 0);
  main.bitDouble(options.diameter ?? 25);
  main.bitDouble(options.wallWidth ?? 0.35);
  main.bitShort(0);
  writeInlineText(main, 'DN');
  main.bitDouble(options.visibleMiddle ?? 0);
  main.bitDouble(options.visibleLength ?? 0);
  main.bitDouble(1);
  writeInlineText(main, '');

  const handles = new BitWriter();
  writeHandle(handles, 0x1n); // base-class slots
  writeHandle(handles, 0x2n);
  writeHandle(handles, options.startNode ?? 0n);
  writeHandle(handles, options.endNode ?? 0n);
  if (options.attachment !== undefined) writeHandle(handles, options.attachment);
  if (options.extra !== undefined) writeHandle(handles, options.extra);
  writeHandle(handles, 0n);
  writeHandle(handles, 0n);

  return makeRecord('TCH_PIPE', options.handle ?? 0x100n, main, {
    dwgVersion: 1018,
    handle: handles,
  });
}

function fittingRecord(handle: bigint, location: readonly [number, number, number]) {
  const main = new BitWriter();
  writeBase(main, 100);
  main.byte(0);
  main.byte(0);
  main.byte(0);
  writeInlineText(main, '');
  main.byte(0);
  for (const value of location) main.bitDouble(value);
  return makeRecord('TCH_PIPEFITTING', handle, main, { dwgVersion: 1018 });
}

function pipeData(overrides: Partial<PipeData> = {}): PipeData {
  return {
    start: { x: 0, y: 0, z: 0 },
    end: { x: 100, y: 0, z: 0 },
    sweep: 0,
    riserRadius: 0,
    diameter: 20,
    scale: 100,
    label: false,
    labelX: 0,
    labelY: 0,
    labelHeight: 3.5,
    labelPrefix: '',
    labelSuffix: '',
    visibleMiddle: 0,
    visibleLength: 0,
    width: 0,
    bendRatio: 1,
    doubleLine: false,
    ...overrides,
  };
}

test('TCH_PIPE parses native riser fields, outer diameter map and adjacent handles', () => {
  const record = pipeRecord({
    startNode: 0x3470n,
    endNode: 0x3494n,
    attachment: 0x27n,
    extra: 0x28n,
    outerDiameter: 40,
    riserRadius2: 0.01,
    wallWidth: 0.6,
    diameter: 25,
  });
  const reasons = new Map<string, number>();
  const pipe = parsePipe(record as never, reasons);
  assert.ok(pipe);
  assert.equal(pipe.startNode, 0x3470n);
  assert.equal(pipe.endNode, 0x3494n);
  assert.deepEqual(pipe.attachments, [0x27n]);
  assert.equal(pipe.outerDiameter, 40);
  approx(pipe.riserRadius2 ?? 0, 0.01);
  approx(pipe.wallWidth ?? 0, 0.6);
  assert.deepEqual([...reasons], []);
});

test('pipe plan uses native vertical circles, horizontal visible window and label gating', () => {
  const vertical = pipeData({
    start: { x: 10, y: 20, z: 5 },
    end: { x: 10.02, y: 20.03, z: 105 },
    riserRadius: 0.5,
    riserRadius2: 0,
    scale: 100,
    label: true,
  });
  const verticalReasons = new Map<string, number>();
  const verticalOut = buildPipe(vertical, verticalReasons);
  assert.deepEqual(verticalOut.map(item => item.kind), [3]);
  const circle = verticalOut[0];
  assert.equal(circle.kind, 3);
  assert.ok(circle.kind === 3);
  approx(circle.cx, 10);
  approx(circle.cy, 20.03);
  approx(circle.cz, 0);
  approx(circle.radius, 50);
  assert.equal(verticalReasons.get('vendor.tch.pipe_vertical_opened_pending') ?? 0, 0);

  const twoRadius = pipeData({
    start: vertical.start,
    end: vertical.end,
    riserRadius: 0.5,
    riserRadius2: 0.01,
    scale: 100,
  });
  const twoOut = buildPipe(twoRadius);
  assert.deepEqual(twoOut.map(item => item.kind), [3, 3]);
  approx((twoOut[0] as { radius: number }).radius, 50);
  approx((twoOut[1] as { radius: number }).radius, 1);

  const horizontal = pipeData({
    start: { x: 0, y: 0, z: 9 },
    end: { x: 100, y: 0, z: 9 },
    visibleMiddle: 50,
    visibleLength: 40,
    label: true,
    labelX: 10,
    labelY: 20,
    labelHeight: 3.5,
  });
  const horizontalOut = buildPipe(horizontal);
  assert.deepEqual(horizontalOut.map(item => item.kind), [0, 4]);
  assert.ok(horizontalOut[0].kind === 0);
  point(horizontalOut[0].points[0], 30, 0, 0);
  point(horizontalOut[0].points[1], 70, 0, 0);
  const label = horizontalOut[1];
  assert.ok(label.kind === 4);
  point(label.origin, 10, 20, 0);
  approx(label.height, 350);

  const arcEnd = 100;
  const arcRadius = arcEnd / (2 * Math.sin(Math.PI / 4));
  const arcLength = arcRadius * Math.PI / 2;
  const arcPipe = pipeData({
    start: { x: 0, y: 0, z: 7 },
    end: { x: 100, y: 0, z: 7 },
    sweep: Math.PI / 2,
    visibleMiddle: arcLength / 2,
    visibleLength: arcLength / 2,
  });
  const arcOut = buildPipe(arcPipe);
  assert.equal(arcOut.length, 1);
  const arc = arcOut[0];
  assert.ok(arc.kind === 2);
  approx(arc.cx, 50);
  approx(arc.cy, 50);
  approx(arc.cz, 0);
  approx(arc.radius, arcRadius);
  approx(arc.startAngle, -3 * Math.PI / 4 + Math.PI / 8);
  approx(arc.sweep, Math.PI / 4);

  const pending = pipeData({ startNode: 0x11n, attachments: [0x22n] });
  const pendingReasons = new Map<string, number>();
  buildPipe(pending, pendingReasons);
  assert.equal(pendingReasons.get('vendor.tch.pipe_broken_curve_pending') ?? 0, 1);
});

test('pipe plan reports pending PS-config/leader, opened riser and attachment branches', () => {
  const horizontalReasons = new Map<string, number>();
  buildPipe(pipeData({ startNode: 0x11n, attachments: [0x22n] }), horizontalReasons);
  assert.equal(horizontalReasons.get('vendor.tch.pipe_psconfig_leader_pending') ?? 0, 1);
  assert.equal(horizontalReasons.get('vendor.tch.pipe_broken_curve_pending') ?? 0, 1);

  const verticalReasons = new Map<string, number>();
  buildPipe(pipeData({
    start: { x: 0, y: 0, z: 0 },
    end: { x: 0.02, y: 0.02, z: 100 },
    riserRadius: 0.5,
    riserRadius2: 0,
    startNode: 0x11n,
  }), verticalReasons);
  assert.equal(verticalReasons.get('vendor.tch.pipe_vertical_opened_pending') ?? 0, 1);
});

test('pipe 3D line tube uses native diameter, grade, z and fitting trimming', () => {
  const baseline = pipeData({ start: { x: 0, y: 0, z: 10 }, end: { x: 100, y: 0, z: 10 }, diameter: 20 });
  const result = pipe3dSegments(baseline, { config: { scaleMeter: false, showGrade: 4 } });
  assert.equal(result.segments.length, 12);
  assert.equal(result.unresolvedFittings, 0);
  assert.equal(result.configFallback, 0);
  point(result.segments[0][0], 0, -10, 10);
  point(result.segments[0][1], 100, -10, 10);
  point(result.segments[1][0], 0, -10, 10);
  point(result.segments[1][1], 0, 0, 0);
  point(result.segments[2][0], 100, -10, 10);
  point(result.segments[2][1], 100, 0, 0);

  const scaled = pipe3dSegments(pipeData({
    start: { x: 0, y: 0, z: 0 },
    end: { x: 100, y: 0, z: 0 },
    diameter: 20000,
    outerDiameter: 30000,
  }), { config: { scaleMeter: true, showGrade: 4 } });
  point(scaled.segments[0][0], 0, -15, 0);
  point(scaled.segments[0][1], 100, -15, 0);

  const trimmed = pipe3dSegments(pipeData({
    start: { x: 0, y: 0, z: 0 },
    end: { x: 100, y: 0, z: 0 },
    diameter: 10,
    startNode: 0x11n,
    endNode: 0x12n,
  }), {
    config: { scaleMeter: false, showGrade: 4 },
    fittings: new Map([[0x11n, { x: 0, y: 0, z: 0 }], [0x12n, { x: 100, y: 0, z: 0 }]]),
  });
  point(trimmed.segments[0][0], 10, -5, 0);
  point(trimmed.segments[0][1], 90, -5, 0);
  assert.equal(trimmed.unresolvedFittings, 0);

  const unresolved = pipe3dSegments(pipeData({ diameter: 10, startNode: 0x99n }));
  assert.equal(unresolved.unresolvedFittings, 1);
  assert.equal(unresolved.configFallback, 1);
});

test('pipe 3D arc tube samples 90 arc segments and 8 ring sides with arc-length trim', () => {
  const sweep = Math.PI / 2;
  const radius = 100 / (2 * Math.sin(sweep / 2));
  const arcLength = radius * sweep;
  const trimRatio = 10 / arcLength;
  const startAngle = -3 * Math.PI / 4;
  const trimmedStart = startAngle + sweep * trimRatio;
  const trimmedSweep = sweep * (1 - 2 * trimRatio);
  const data = pipeData({
    start: { x: 0, y: 0, z: 0 },
    end: { x: 100, y: 0, z: 0 },
    sweep,
    diameter: 10,
  });
  const result = pipe3dSegments(data, { config: { scaleMeter: false, showGrade: 4 } });
  assert.equal(result.segments.length, 91 * 4 + 90 * 4);
  assert.equal(result.configFallback, 0);
  const center = { x: 50, y: 50 };
  const radial = { x: Math.cos(trimmedStart), y: Math.sin(trimmedStart) };
  const first = result.segments[0];
  point(first[0], center.x + radial.x * (radius + 5), center.y + radial.y * (radius + 5), 0);
  point(first[1], center.x + radial.x * radius, center.y + radial.y * radius, 5);
  approx(trimmedSweep, (1 - 2 * trimRatio) * sweep);
});

test('pipe records drive spatial/projected trimming and pending diagnostics', () => {
  const pipe = pipeRecord({
    handle: 0x200n,
    start: [0, 0, 0],
    end: [100, 0, 0],
    diameter: 10,
    startNode: 0x11n,
    endNode: 0x12n,
    attachment: 0x27n,
  });
  const frame = buildRecordsFrame(1n, 2n, [
    pipe,
    fittingRecord(0x11n, [0, 0, 0]),
    fittingRecord(0x12n, [100, 0, 0]),
  ]);
  const records = parseRecords(new DataView(frame), 28, new DataView(frame).getUint32(24, true));
  const model = modelFromRecords(records);
  assert.equal(model.pipeFittings?.length, 2);
  const spatial = renderSpatial(model);
  const entity = spatial.entities.find(item => item.handle === 0x200n);
  assert.ok(entity);
  const primitive = entity.primitives.find(item => item.kind === 1);
  assert.ok(primitive && primitive.kind === 1);
  const pairs: Array<[{ x: number; y: number; z: number }, { x: number; y: number; z: number }]> = [];
  for (let index = 0; index + 1 < primitive.points.length; index += 2) {
    pairs.push([primitive.points[index], primitive.points[index + 1]]);
  }
  const longitudinal = pairs.find(([from, to]) =>
    Math.abs(from.y + 5) < 1e-6 && Math.abs(to.y + 5) < 1e-6 && Math.abs(from.z) < 1e-6);
  assert.ok(longitudinal);
  point(longitudinal[0], 10, -5, 0);
  point(longitudinal[1], 90, -5, 0);
  assert.ok(spatial.diagnostics.some(line => line.startsWith('vendor.tch.pipe_spatial: config_fallback=1')));
  assert.ok(!spatial.diagnostics.some(line => line.includes('fitting_unresolved')));

  const elevation = renderView(model, { kind: 'elevation' });
  assert.ok(elevation.entities.some(item => item.handle === 0x200n));
  assert.ok(elevation.diagnostics.some(line => line.startsWith('vendor.tch.pipe_view: config_fallback=1')));

  const unresolvedFrame = buildRecordsFrame(3n, 4n, [
    pipeRecord({ handle: 0x210n, diameter: 10, startNode: 0x99n }),
  ]);
  const unresolvedModel = modelFromRecords(parseRecords(
    new DataView(unresolvedFrame), 28, new DataView(unresolvedFrame).getUint32(24, true),
  ));
  const unresolved = renderSpatial(unresolvedModel);
  assert.ok(unresolved.diagnostics.some(line => line.startsWith('vendor.tch.pipe_spatial: fitting_unresolved=1')));

  const plan = readResultFrame(decode(frame));
  assert.ok(plan.diagnostics.some(line => line.startsWith('vendor.tch.pipe_psconfig_leader_pending: 1')));
  assert.ok(plan.diagnostics.some(line => line.startsWith('vendor.tch.pipe_broken_curve_pending: 1')));

  const verticalFrame = buildRecordsFrame(5n, 6n, [
    pipeRecord({
      handle: 0x220n,
      start: [0, 0, 0],
      end: [0.02, 0.02, 100],
      riserRadius: 0.5,
      riserRadius2: 0,
      startNode: 0x11n,
    }),
  ]);
  const verticalPlan = readResultFrame(decode(verticalFrame));
  assert.ok(verticalPlan.diagnostics.some(line => line.startsWith('vendor.tch.pipe_vertical_opened_pending: 1')));
});

test('real TCH_PIPE fixture parses adjacent fittings and draws the 8-sided spatial tube', () => {
  const lines = fs.readFileSync(
    new URL('../fixtures/frames/circletext.frames.txt', import.meta.url), 'utf8',
  ).split('\n');
  const line = lines.find(entry => entry.startsWith('SYMFRAME TCH_PIPE '));
  assert.ok(line);
  const hex = line.split(' ')[3];
  const bytes = Buffer.from(hex, 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const records = parseRecords(new DataView(frame), 28, new DataView(frame).getUint32(24, true));
  const record = records.find(entry => entry.className === 'TCH_PIPE');
  assert.ok(record);
  const pipe = parsePipe(record, new Map());
  assert.ok(pipe);
  assert.equal(record.handle, 0x3096n);
  assert.equal(pipe.startNode, 0x3470n);
  assert.equal(pipe.endNode, 0x3494n);
  assert.deepEqual(pipe.attachments, []);
  approx(pipe.diameter, 25);
  approx(pipe.scale, 100);

  const spatial = readResultFrame(decodeView(frame, 'spatial'));
  const entity = spatial.entities.find(item => item.handle === 0x3096n);
  assert.ok(entity);
  const tube = entity.primitives.find((item: Primitive) => item.kind === 1);
  assert.ok(tube && tube.kind === 1);
  assert.equal(tube.points.length, 8 * 3 * 2);
  assert.ok(spatial.diagnostics.some(entry => entry.startsWith('vendor.tch.pipe_spatial: fitting_unresolved=2')));
});
