// T30 elevation-symbol geometry and diagnostics for sump-pit water labels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';
import { buildElevation, parseElevation } from '../src/entities/annotation/annotation.ts';
import { BitWriter, makeRecord } from './vendor-plugin-fixtures.ts';

interface DecodedFrame {
  applied: number;
  diagnostics: string[];
  primitives: Primitive[];
}

function decodeFrame(frame: ArrayBuffer): DecodedFrame {
  const result = readResultFrame(decode(frame));
  return {
    applied: result.applied,
    diagnostics: result.diagnostics,
    primitives: result.entities.flatMap(entity => entity.primitives),
  };
}

function generatedFrames(file: string): ArrayBuffer[] {
  const text = fs.readFileSync(new URL(`../fixtures/generated/${file}`, import.meta.url), 'utf8');
  const frames: ArrayBuffer[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_SUMPPIT ')) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    frames.push(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  }
  return frames;
}

function approx(actual: number, expected: number, message: string, eps = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= eps, `${message}: expected ${expected}, got ${actual}`);
}

function writeText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    writer.byte(code & 0xff);
    writer.byte((code >>> 8) & 0xff);
  }
}

test('sumppit water elevation symbols match the T30 marker, baseline and label geometry', () => {
  const frames = generatedFrames('base14_sumppit_water.frames.txt').map(decodeFrame);
  assert.deepEqual(frames.map(frame => frame.applied), [3, 33, 32]);
  const main = frames[1];
  const side = frames[2];
  assert.ok(main.diagnostics.some(line =>
    line.includes('vendor.tch.sumppit_water_level_ele_dim_text_metrics_assumed: 1')));
  assert.ok(!main.diagnostics.some(line =>
    line.includes('vendor.tch.sumppit_water_level_ele_dim_symbol_pending')));

  // Native T30 extended dump: main labels at x=2480, side labels at x=5480;
  // points are [bottom, stop, pump, alarm] with values H-1.200 .. H-0.200.
  const labels = ['H-1.200', 'H-1.000', 'H-0.300', 'H-0.200'];
  const mainPoints: Array<[number, number]> = [[2480, -200], [2480, 0], [2480, 700], [2480, 800]];
  const sidePoints: Array<[number, number]> = [[5480, -200], [5480, 0], [5480, 700], [5480, 800]];
  const baseScale = 100;
  const textHeight = 3.5;
  const unitHeight = 3 + 0.1 * textHeight + textHeight + textHeight;
  const measuredHeight = 2 * baseScale * unitHeight + 3 * 0.1 * textHeight * baseScale;
  const scale = baseScale * (700 / measuredHeight);
  const triangle = 3 * scale;
  const baseWorld = 1.2 * 7 * 0.6 * textHeight * scale;
  const cases = [[main, mainPoints, 24], [side, sidePoints, 23]] as const;
  for (const [frame, points, firstIndex] of cases) {
    labels.forEach((value, index) => {
      const lines = frame.primitives[firstIndex + index * 2];
      const label = frame.primitives[firstIndex + 1 + index * 2];
      assert.ok(lines && lines.kind === 1);
      assert.ok(label && label.kind === 4);
      const [ox, oy] = points[index];
      const expected = [
        [ox, oy], [ox - triangle, oy + triangle],
        [ox, oy], [ox + triangle, oy + triangle],
        [ox - baseWorld, oy], [ox + triangle, oy],
        [ox - triangle, oy + triangle], [ox + 15 * scale, oy + triangle],
      ];
      assert.equal(lines.kind === 1 ? lines.points.length : 0, expected.length);
      if (lines.kind === 1) {
        expected.forEach(([x, y], pointIndex) => {
          approx(lines.points[pointIndex].x, x, `symbol ${index} line ${pointIndex} x`);
          approx(lines.points[pointIndex].y, y, `symbol ${index} line ${pointIndex} y`);
          approx(lines.points[pointIndex].z, 0, `symbol ${index} line ${pointIndex} z`);
        });
      }
      assert.equal(label.text, value);
      approx(label.height, textHeight * scale, `symbol ${index} text height`);
      approx(label.rotation, 0, `symbol ${index} text rotation`);
      assert.equal(label.attachment, 7);
      approx(label.origin.x, ox - triangle - baseWorld / 6, `symbol ${index} text x`);
      approx(
        label.origin.y,
        oy + triangle + 0.1 * textHeight * scale + textHeight * scale,
        `symbol ${index} text y`,
      );
    });
  }
});

test('TCH_ELEVATION parses and draws baseline and leader branches', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  main.byte(6);
  main.bitDouble(100);
  main.bitDouble(0);
  main.byte(0);
  main.bitLong(0);
  main.byte(1);
  main.bitDouble(3.5);
  main.byte(4); // version
  main.byte(4 | 8); // baseline + leader
  main.rawDouble(10);
  main.rawDouble(20);
  writeText(text, '1.00000');
  main.bitDouble(15);
  main.bitDouble(10); // baseLen
  main.bitDouble(4); // leaderLen
  main.bitDouble(0.1); // text-to-base ratio
  main.byte(4 | 8); // arch + up/down text
  main.rawDouble(0); main.rawDouble(0); main.rawDouble(0); main.rawDouble(0);
  writeText(text, '');
  main.byte(0);
  const record = makeRecord('TCH_ELEVATION', 0x10n, main, { text });
  const reasons = new Map<string, number>();
  const parsed = parseElevation(record, reasons);
  assert.ok(parsed);
  assert.equal(parsed.flags2, 12);
  assert.equal(parsed.baseLen, 10);
  assert.equal(parsed.leaderLen, 4);
  approx(parsed.ratio ?? NaN, 0.1, 'ratio');
  const primitives = buildElevation(parsed, reasons);
  const lines = primitives.find(item => item.kind === 1);
  assert.ok(lines && lines.kind === 1);
  assert.deepEqual(lines.points, [
    { x: 10, y: 20, z: 0 },
    { x: -290, y: 320, z: 0 },
    { x: 10, y: 20, z: 0 },
    { x: 310, y: 320, z: 0 },
    { x: -990, y: 20, z: 0 },
    { x: 310, y: 20, z: 0 },
    { x: -290, y: 320, z: 0 },
    { x: 310, y: 320, z: 0 },
    { x: 10, y: 20, z: 0 },
    { x: 10, y: 420, z: 0 },
    { x: 10, y: 420, z: 0 },
    { x: 1510, y: 420, z: 0 },
  ]);
  const label = primitives.find(item => item.kind === 4);
  assert.ok(label && label.kind === 4);
  approx(label.height, 350, 'text height');
  assert.equal(label.attachment, 7);
  assert.equal(label.text, '1.000');
});
