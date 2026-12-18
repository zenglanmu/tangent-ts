// Regression for the TCH_IDENTITY chart drawing (frame, curves, scales,
// title texts and auxiliary heat-moisture protractor).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import { identityPrimitives } from '../src/entities/hvac/identity.ts';
import type { IdentityData } from '../src/entities/hvac/identity.ts';
import type { Primitive } from '../src/abi/types.ts';

const FIXTURE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/generated/base14_missing.frames.txt',
);

function identityFrame(): ArrayBuffer {
  const text = fs.readFileSync(FIXTURE, 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_IDENTITY ')) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error('missing TCH_IDENTITY fixture frame');
}

function close(actual: number, expected: number, tolerance = 1e-4): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

function rounded(value: number, digits: number): number {
  const scale = 10 ** digits;
  const result = Math.round(value * scale) / scale;
  return Object.is(result, -0) ? 0 : result;
}

function compareVector(a: number[], b: number[]): number {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function segmentFingerprint(primitives: Primitive[]): { count: number; hash: string } {
  const segments = new Map<string, [number[], number[]]>();
  for (const primitive of primitives) {
    if (primitive.kind !== 0) continue;
    for (let index = 0; index + 1 < primitive.points.length; index += 1) {
      const a = primitive.points[index];
      const b = primitive.points[index + 1];
      const va = [rounded(a.x, 4), rounded(a.y, 4), rounded(a.z, 4)];
      const vb = [rounded(b.x, 4), rounded(b.y, 4), rounded(b.z, 4)];
      const ordered = compareVector(va, vb) <= 0 ? [va, vb] : [vb, va];
      const key = ordered.map(point => point.map(value => value.toFixed(4)).join(',')).join('|');
      if (!segments.has(key)) segments.set(key, [ordered[0], ordered[1]] as [number[], number[]]);
    }
  }
  const sorted = [...segments.values()].sort((left, right) =>
    compareVector(left[0], right[0]) || compareVector(left[1], right[1]));
  const blob = sorted
    .map(([a, b]) => `${a.map(value => value.toFixed(4)).join(',')}|${b.map(value => value.toFixed(4)).join(',')}`)
    .join(';');
  return {
    count: sorted.length,
    hash: createHash('sha256').update(blob).digest('hex'),
  };
}

function textFingerprint(primitives: Primitive[]): { count: number; hash: string } {
  const entries: Array<{ text: string; point: number[] }> = [];
  for (const primitive of primitives) {
    if (primitive.kind !== 4) continue;
    entries.push({
      text: primitive.text,
      point: [
        rounded(primitive.origin.x, 3),
        rounded(primitive.origin.y, 3),
        rounded(primitive.origin.z, 3),
      ],
    });
  }
  entries.sort((left, right) => {
    if (left.text !== right.text) return left.text < right.text ? -1 : 1;
    return compareVector(left.point, right.point);
  });
  const blob = entries
    .map(entry => `${entry.text}|${entry.point.map(value => value.toFixed(3)).join(',')}`)
    .join(';');
  return {
    count: entries.length,
    hash: createHash('sha256').update(blob).digest('hex'),
  };
}

test('TCH_IDENTITY matches the full chart primitive and text regression', () => {
  const result = readResultFrame(decode(identityFrame()));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 694);
  assert.equal(result.diagnostics.some(line =>
    line.startsWith('vendor.tch.identity_frame_approx')), false);
  assert.equal(result.diagnostics.some(line =>
    line.startsWith('vendor.tch.identity_parameters_pending')), false);
  const entity = result.entities[0];
  assert.equal(entity.primitives.length, 694);
  const kinds = new Map<number, number>();
  for (const primitive of entity.primitives) {
    kinds.set(primitive.kind, (kinds.get(primitive.kind) ?? 0) + 1);
  }
  assert.equal(kinds.get(0), 567);
  assert.equal(kinds.get(2), 3);
  assert.equal(kinds.get(3), 1);
  assert.equal(kinds.get(4), 123);

  const segments = segmentFingerprint(entity.primitives);
  assert.equal(segments.count, 797);
  assert.equal(segments.hash, '6c1c9e5638c0a50f4004f4a929f34d708417e75ef90e382983dce473d126e6ce');
  const texts = textFingerprint(entity.primitives);
  assert.equal(texts.count, 123);
  assert.equal(texts.hash, '0de93e6229c0ddd2ae278943964c08e0e5d14346a75f9f1794693872122b0013');
});

test('TCH_IDENTITY emits the frame, axes, curves, title and protractor details', () => {
  const result = readResultFrame(decode(identityFrame()));
  const entity = result.entities[0];
  const primitives = entity.primitives;
  const lines = primitives.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  const texts = primitives.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  const arcs = primitives.filter((p): p is Extract<Primitive, { kind: 2 }> => p.kind === 2);
  const circles = primitives.filter((p): p is Extract<Primitive, { kind: 3 }> => p.kind === 3);

  assert.equal(lines[0].points.length, 5);
  assert.deepEqual(lines[0].points.map(point => [point.x, point.y, point.z]), [
    [0, 0, 0], [0, 24250, 0], [24000, 24250, 0], [24000, 0, 0], [0, 0, 0],
  ]);
  const saturation = lines[1].points;
  assert.equal(saturation.length, 26);
  close(saturation[0].x, 1613.6598967638486);
  close(saturation[0].y, 1496.3898915958578);
  close(saturation[25].x, 22500);
  close(saturation[25].y, 15325.448527015185);
  assert.equal(lines[2].points.length, 2);
  close(lines[2].points[0].x, 1500);
  close(lines[2].points[0].y, 1500);
  close(lines[2].points[1].x, 1500);
  close(lines[2].points[1].y, 20500);

  const findText = (value: string, x: number, y: number): Extract<Primitive, { kind: 4 }> => {
    const match = texts.find(text => text.text === value &&
      Math.abs(text.origin.x - x) < 1e-3 && Math.abs(text.origin.y - y) < 1e-3);
    assert.ok(match, `missing text ${value} at ${x},${y}`);
    return match;
  };
  const title = findText('湿空气焓湿图', 12000, 2250);
  close(title.height, 600);
  assert.equal(title.attachment, 8);
  const pressure = findText('大气压力:101000Pa', 12000, 1650);
  close(pressure.height, 360);
  findText('含  湿  量 d,  g/kg 干空气', 12000, 21103);
  findText('温  度 t,  ℃', 750, 11000);
  const rh90 = findText('90%', 13692.661805255899, 13635.211913435018);
  assert.equal(rh90.attachment, 5);
  findText('30%', 13647.414053903689, 17925.431769129915);
  const ratioLabel = findText('热湿比ε', 19050, 5300);
  close(ratioLabel.rotation, Math.PI / 2);
  findText('比 焓 h,kJ/kg', 4881.512881000208, 8078.883158603752);
  findText(' -∞', 19350, 1730);
  findText('kJ/kg', 19275, 8795);
  findText('kcal/kg', 19275, 8455);
  findText('2500', 20283.19602809257, 8235.224893113345);

  assert.equal(arcs.length, 3);
  close(arcs[0].cx, 19350);
  close(arcs[0].cy, 5300);
  close(arcs[0].radius, 3420);
  close(arcs[0].startAngle, 3 * Math.PI / 2);
  close(arcs[0].sweep, Math.PI);
  close(arcs[1].radius, 3230);
  close(arcs[2].radius, 180);
  assert.equal(circles.length, 1);
  close(circles[0].cx, 19350);
  close(circles[0].cy, 5300);
  close(circles[0].radius, 150);
});

test('TCH_IDENTITY scales geometry and text about the insertion point and gates pending intervals', () => {
  const data: IdentityData = {
    version: 4,
    dataVersion: 21,
    position: { x: 10, y: 20, z: 0 },
    double1: 101000,
    ushorts: [5, 1, 4, 3, 2, 1, 65382, 26163],
    doubles: [5, 5, 5, 10],
    flags: [true, true, true, true, true, true],
    label: '',
    scaleFactor: 2,
    scale: 1,
    base: 14,
  };
  const reasons = new Map<string, number>();
  const primitives = identityPrimitives(data, reasons);
  assert.equal(primitives.length, 694);
  assert.equal(reasons.size, 0);
  const frameLine = primitives[0];
  assert.equal(frameLine.kind, 0);
  if (frameLine.kind === 0) {
    const points = frameLine.points;
    assert.deepEqual(points[1], { x: 10, y: 20 + 24250 * 2, z: 0 });
    assert.deepEqual(points[3], { x: 10 + 24000 * 2, y: 20, z: 0 });
  }
  const title = primitives.find((primitive): primitive is Extract<Primitive, { kind: 4 }> =>
    primitive.kind === 4 && primitive.text === '湿空气焓湿图');
  assert.ok(title);
  assert.deepEqual(title.origin, { x: 10 + 12000 * 2, y: 20 + 2250 * 2, z: 0 });
  close(title.height, 1200);

  const pendingReasons = new Map<string, number>();
  const pending = identityPrimitives({ ...data, doubles: [0, 5, 5, 10] }, pendingReasons);
  assert.equal(pending.length, 0);
  assert.equal(pendingReasons.get('vendor.tch.identity_parameters_pending'), 1);
});
