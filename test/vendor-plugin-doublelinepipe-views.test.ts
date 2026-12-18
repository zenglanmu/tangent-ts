// Native T30 double-line and regular pipe view alignment: broken 2D curves,
// opened risers and flange-trimmed 3D tubes. Expected counts/coordinates are
// taken from the real water-pump-demo dump and mep-demo pipe cases.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import { parseRecords } from '../src/abi/records.ts';
import type { Primitive, VendorRecord } from '../src/abi/types.ts';
import type { Point3 } from '../src/core/bit-reader.ts';
import { parsePipe, pipe3dSegments } from '../src/entities/water/pipe.ts';
import { modelFromRecords, pipeViewContext } from '../src/view/view.ts';
import { buildRecordsFrame } from './vendor-plugin-fixtures.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/frames');

function approx(actual: number, expected: number, label: string, eps = 1e-4): void {
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: ${actual} != ${expected}`);
}

function point(actual: Point3, x: number, y: number, z: number, eps = 1e-4): void {
  approx(actual.x, x, 'x', eps);
  approx(actual.y, y, 'y', eps);
  approx(actual.z, z, 'z', eps);
}

function parseFrameRecords(line: string): VendorRecord[] {
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return parseRecords(view, 28, view.getUint32(24, true));
}

function frameLines(file: string): string[] {
  return fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n')
    .filter(line => line.startsWith('SYMFRAME '));
}

function sampleRecords(file = 'water-pump.frames.txt', className?: string): VendorRecord[] {
  const out: VendorRecord[] = [];
  for (const line of frameLines(file)) {
    const parts = line.split(' ');
    if (className && parts[1] !== className) continue;
    out.push(...parseFrameRecords(line));
  }
  return out;
}

function combinedFrame(records: readonly VendorRecord[]): ArrayBuffer {
  return buildRecordsFrame(1n, 2n, records.map(record => ({ ...record, references: [] })) as never);
}

function recordsForHandles(file: string, handles: readonly string[]): VendorRecord[] {
  const wanted = new Set(handles);
  const out: VendorRecord[] = [];
  for (const line of frameLines(file)) {
    const parts = line.split(' ');
    if (!wanted.has(parts[2]?.toLowerCase())) continue;
    out.push(...parseFrameRecords(line));
  }
  return out;
}

function planEntities(frame: ArrayBuffer): Map<bigint, Primitive[]> {
  const result = readResultFrame(decode(frame));
  return new Map(result.entities.map(entity => [entity.handle, entity.primitives]));
}

function findRecord(records: readonly VendorRecord[], className: string, handle: bigint): VendorRecord {
  const record = records.find(item => item.className === className && item.handle === handle);
  assert.ok(record, `record ${className} ${handle.toString(16)}`);
  return record;
}

function sortedLineIntervals(primitives: readonly Primitive[], x: number): Array<[number, number]> {
  const intervals: Array<[number, number]> = [];
  for (const primitive of primitives) {
    if (primitive.kind !== 0 || primitive.points.length !== 2) continue;
    const [a, b] = primitive.points;
    if (Math.abs(a.x - x) > 1e-3 || Math.abs(b.x - x) > 1e-3) continue;
    intervals.push(a.y <= b.y ? [a.y, b.y] : [b.y, a.y]);
  }
  intervals.sort((first, second) => first[0] - second[0]);
  return intervals;
}

test('real double-line pipe plan matches native broken pieces and labels', () => {
  const frame = combinedFrame(sampleRecords());
  const plan = planEntities(frame);
  const f7b = plan.get(0xf7bn);
  assert.ok(f7b);
  assert.equal(f7b.filter(item => item.kind === 0).length, 9);
  const f7bText = f7b.find(item => item.kind === 4);
  assert.ok(f7bText && f7bText.kind === 4);
  assert.equal(f7bText.text, 'DN80');
  point(f7bText.origin, 30719.390625919903, 6010.9117315762405, 0);
  approx(f7bText.height, 100, 'label height');
  approx(f7bText.rotation, Math.PI / 2, 'label rotation');
  for (const x of [30819.390625919903, 30859.390625919903, 30899.390625919903]) {
    const intervals = sortedLineIntervals(f7b, x);
    assert.equal(intervals.length, 3, `f7b intervals x=${x}`);
    approx(intervals[0][0], 5373.70485574437, 'f7b piece0 start');
    approx(intervals[0][1], 5530.0547082474677, 'f7b piece0 end');
    approx(intervals[1][0], 5621.012260822158, 'f7b piece1 start');
    approx(intervals[1][1], 5802.27659831038, 'f7b piece1 end');
    approx(intervals[2][0], 5940.840686466514, 'f7b piece2 start');
    approx(intervals[2][1], 6448.945672313681, 'f7b piece2 end');
  }

  const pipe100c = plan.get(0x100cn);
  assert.ok(pipe100c);
  assert.equal(pipe100c.filter(item => item.kind === 0).length, 12);
  const text100c = pipe100c.find(item => item.kind === 4);
  assert.ok(text100c && text100c.kind === 4);
  assert.equal(text100c.text, 'DN80');
  const centre = sortedLineIntervals(pipe100c, 30859.390625919903);
  assert.equal(centre.length, 4);
  approx(centre[0][0], 3885.0341800548226, '100c piece0 start');
  approx(centre[0][1], 4104.422823441603, '100c piece0 end');
  approx(centre[1][0], 4242.9868880471258, '100c piece1 start');
  approx(centre[1][1], 4407.03817417914, '100c piece1 end');
  approx(centre[2][0], 4540.3715224109401, '100c piece2 start');
  approx(centre[2][1], 4728.226139051797, '100c piece2 end');
  approx(centre[3][0], 4819.1836520591305, '100c piece3 start');
  approx(centre[3][1], 4973.704855744396, '100c piece3 end');
});

test('real double-line pipe 3D tubes trim at adjacent flange arms', () => {
  const records = sampleRecords();
  const model = modelFromRecords(records);
  const context = pipeViewContext(model);
  const pipes = sampleRecords('water-pump.frames.txt', 'TCH_DOUBLELINEPIPE');
  const yRange = (handle: bigint): [number, number] => {
    const data = parsePipe(findRecord(pipes, 'TCH_DOUBLELINEPIPE', handle), new Map());
    assert.ok(data);
    const geometry = pipe3dSegments(data, context);
    assert.equal(geometry.segments.length, 24);
    const idSet = new Set<string>();
    let min = Infinity;
    let max = -Infinity;
    for (const [a, b] of geometry.segments) {
      min = Math.min(min, a.y, b.y);
      max = Math.max(max, a.y, b.y);
      const key = (p: Point3): string => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
      const ka = key(a);
      const kb = key(b);
      idSet.add(ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`);
    }
    assert.equal(idSet.size, 24, `unique segments ${handle.toString(16)}`);
    return [min, max];
  };
  const f7b = yRange(0xf7bn);
  approx(f7b[0], 5173.70485574437, 'terminal flange keeps start');
  approx(f7b[1], 6448.945672313681, 'terminal flange keeps end');
  const corner1057 = yRange(0x100cn);
  approx(corner1057[0], 3885.0341800548226, 'corner 1057 trims by 178');
  approx(corner1057[1], 5173.70485574437, 'corner pipe start');
  const corner1058 = yRange(0x1020n);
  approx(corner1058[0], 3855.0341800548226, 'corner 1058 trims by 148');
  approx(corner1058[1], 5173.70485574437, 'corner pipe start');
});

test('real regular pipe plan splits around valves and draws opened riser arcs', () => {
  const frame = combinedFrame(sampleRecords());
  const plan = planEntities(frame);

  const broken = plan.get(0x13een);
  assert.ok(broken);
  assert.equal(broken.filter(item => item.kind === 0).length, 3);
  const intervals: Array<[number, number]> = [];
  for (const primitive of broken) {
    if (primitive.kind !== 0 || primitive.points.length !== 2) continue;
    const [a, b] = primitive.points;
    intervals.push(a.x <= b.x ? [a.x, b.x] : [b.x, a.x]);
  }
  intervals.sort((first, second) => first[0] - second[0]);
  approx(intervals[0][0], 26404.021857311713, '13ee piece0 start');
  approx(intervals[0][1], 26522.168862980379, '13ee piece0 end');
  approx(intervals[1][0], 26685.874851643046, '13ee piece1 start');
  approx(intervals[1][1], 26779.021857311713, '13ee piece1 end');
  approx(intervals[2][0], 27029.021857311713, '13ee piece2 start');
  approx(intervals[2][1], 28297.549613207801, '13ee piece2 end');

  const riser = plan.get(0x106cn);
  assert.ok(riser);
  assert.equal(riser.length, 1);
  const arc = riser[0];
  assert.equal(arc.kind, 2);
  if (arc.kind === 2) {
    approx(arc.cx, 36802.769833089282, 'riser arc cx');
    approx(arc.cy, 9974.6488991018396, 'riser arc cy');
    approx(arc.cz, 0, 'riser arc cz');
    approx(arc.radius, 50, 'riser arc radius');
    approx(arc.startAngle, 5.497787143782138, 'riser arc start angle');
    approx(arc.sweep, (Math.PI * 3) / 2, 'riser arc sweep');
  }
});

test('three-interface branch nodes keep vertical pipes as circles', () => {
  const mep = recordsForHandles('mep.frames.txt', ['5703', '580a']);
  const plan = planEntities(combinedFrame(mep));
  const entity = plan.get(0x5703n);
  assert.ok(entity);
  assert.equal(entity.length, 1);
  assert.equal(entity[0].kind, 3);
  if (entity[0].kind === 3) {
    approx(entity[0].cx, 128908.21902668523, 'mep circle cx');
    approx(entity[0].cy, 27300.000000000084, 'mep circle cy');
    approx(entity[0].radius, 50, 'mep circle radius');
  }
});

test('double-line plan without valve context keeps explicit pending diagnostics', () => {
  const records = recordsForHandles('water-pump.frames.txt', ['f7b']);
  const frame = combinedFrame(records);
  const result = readResultFrame(decode(frame));
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.pipe_broken_curve_pending: 1')));
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.pipe_psconfig_leader_pending: 1')));
  const entity = result.entities.find(item => item.handle === 0xf7bn);
  assert.ok(entity);
  // With no valve records the full visible window is one piece: 3 offset lines + label.
  assert.equal(entity.primitives.filter(item => item.kind === 0).length, 3);
});

test('real pipe plan splits at a linked crossing pipe', () => {
  const records = recordsForHandles('vertical-section.frames.txt', ['41471', '41470', '41489', '4146f']);
  const pipe = parsePipe(findRecord(records, 'TCH_PIPE', 0x41471n), new Map());
  assert.ok(pipe);
  assert.deepEqual(pipe.linkedPipes, [0x41470n, 0x41489n]);
  const frame = combinedFrame(records);
  const result = readResultFrame(decode(frame));
  assert.ok(!result.diagnostics.some(line => line.includes('pipe_intersection_break_pending')));
  const entity = result.entities.find(item => item.handle === 0x41471n);
  assert.ok(entity);
  const lines = entity.primitives.filter(item => item.kind === 0);
  assert.equal(lines.length, 2);
  const intervals: Array<{ from: Point3; to: Point3 }> = [];
  for (const primitive of lines) {
    if (primitive.kind !== 0 || primitive.points.length !== 2) continue;
    const [a, b] = primitive.points;
    intervals.push(a.x >= b.x ? { from: a, to: b } : { from: b, to: a });
  }
  intervals.sort((first, second) => second.from.x - first.from.x);
  point(intervals[0].from, 1111107.0814770227, 2406157.992030625, 0, 1e-3);
  point(intervals[0].to, 1111076.8087764324, 2406157.9935094831, 0, 1e-3);
  point(intervals[1].from, 1111072.9087764372, 2406157.9937000033, 0, 1e-3);
  point(intervals[1].to, 1111048.8843512922, 2406157.9948736252, 0, 1e-3);
});

test('real meter-unit pipe 3D tube uses scaled diameter and exact edges', () => {
  const records = recordsForHandles('vertical-section.frames.txt', ['41471', '41470', '41489', '4146f']);
  const model = modelFromRecords(records);
  const context = pipeViewContext(model);
  assert.equal(context.config?.scaleMeter, true);
  const pipe = parsePipe(findRecord(records, 'TCH_PIPE', 0x41471n), new Map());
  assert.ok(pipe);
  const geometry = pipe3dSegments(pipe, context);
  assert.equal(geometry.configFallback, 0);
  assert.equal(geometry.segments.length, 24);
  let minY = Infinity;
  let maxY = -Infinity;
  const unique = new Set<string>();
  for (const [a, b] of geometry.segments) {
    minY = Math.min(minY, a.y, b.y);
    maxY = Math.max(maxY, a.y, b.y);
    const key = (value: Point3): string =>
      `${value.x.toFixed(4)},${value.y.toFixed(4)},${value.z.toFixed(4)}`;
    const ka = key(a);
    const kb = key(b);
    unique.add(ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`);
  }
  assert.equal(unique.size, 24);
  approx(maxY, 2406158.394917591, 'scaled tube top', 1e-3);
  approx(minY, 2406157.5919866599, 'scaled tube bottom', 1e-3);
});
