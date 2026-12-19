// Real-frame regressions for TCH_MTEXT, TCH_TEXT and TCH_AXIS_LABEL geometry.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function frameBytes(relative: string, className: string, handle: string): ArrayBuffer {
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME ${className} ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing frame ${className} ${handle}`);
}

function planPrimitives(frame: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decode(frame));
  const entity = result.entities.find(item => item.handle === handle);
  assert.ok(entity, `missing plan entity ${handle.toString(16)}`);
  return entity.primitives;
}

function spatialPrimitives(frame: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decodeView(frame, 'spatial'));
  const entity = result.entities.find(item => item.handle === handle);
  return entity ? entity.primitives : [];
}

function close(actual: number, expected: number, tolerance = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

function texts(primitives: readonly Primitive[]): Extract<Primitive, { kind: 4 }>[] {
  return primitives.filter((primitive): primitive is Extract<Primitive, { kind: 4 }> => primitive.kind === 4);
}

test('circletext TCH_MTEXT splits into the 92 reference fragments with exact positions', () => {
  const frame = frameBytes('fixtures/frames/circletext.frames.txt', 'TCH_MTEXT', '2312');
  const primitives = planPrimitives(frame, 0x2312n);
  assert.equal(primitives.length, 92);
  const items = texts(primitives);
  assert.equal(items.length, 92);
  assert.deepEqual(items[0].text, '采暖设计说明');
  close(items[0].origin.x, -129021.15998610016);
  close(items[0].origin.y, -80212.26345469616);
  close(items[0].height, 700);
  const ascii = items.find(item => item.text === '2794.1m');
  assert.ok(ascii);
  close(ascii.origin.x, -116141.15998610016);
  close(ascii.origin.y, -83152.26345469616);
  close(ascii.height, 595);
  const superscript = items.find(item => item.text === '2');
  assert.ok(superscript);
  close(superscript.origin.x, -113965.15998610016);
  close(superscript.origin.y, -82802.26345469616);
  close(superscript.height, 297.5);
  assert.ok(items.some(item => item.text === '，底' && Math.abs(item.origin.x + 95261.15998610016) < 1e-6));
  assert.ok(items.some(item => item.text === '部与楼板底部相平。管道之间应填实油麻。'));
  assert.equal(items[items.length - 1].text, '的相关内容进行施工。');
  // 3D output for MTEXT is empty; spatial must not leak the plan fragments.
  assert.deepEqual(spatialPrimitives(frame, 0x2312n), []);
});

test('real TCH_TEXT splits word runs and emits the extent cross', () => {
  const mep = frameBytes('fixtures/frames/mep.frames.txt', 'TCH_TEXT', '4a15');
  const pr = planPrimitives(mep, 0x4a15n);
  assert.equal(pr.length, 4);
  assert.equal(pr[0].kind, 0);
  assert.equal(pr[1].kind, 0);
  assert.deepEqual(texts(pr).map(item => item.text), ['1#', '楼梯间']);
  close(texts(pr)[0].origin.x, 59765.26680562561);
  close(texts(pr)[1].origin.x, 60045.26680562561);
  assert.deepEqual(spatialPrimitives(mep, 0x4a15n), []);

  const circle = frameBytes('fixtures/frames/circletext.frames.txt', 'TCH_TEXT', '308b');
  const circlePrimitives = planPrimitives(circle, 0x308bn);
  assert.equal(circlePrimitives.length, 3);
  assert.deepEqual(texts(circlePrimitives).map(item => item.text), ['11.700']);
  close(texts(circlePrimitives)[0].origin.x, 22737.0780707784);
  assert.deepEqual(spatialPrimitives(circle, 0x308bn), []);
});

test('electrical TCH_TEXT matches native extent lines and real word positions', () => {
  const wide = frameBytes('fixtures/frames/electrical.frames.txt', 'TCH_TEXT', '4f9a');
  const pr = planPrimitives(wide, 0x4f9an);
  assert.equal(pr.length, 3);
  const lines = pr.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  close(lines[0].points[1].x - lines[0].points[0].x, 930.8510638297867, 1e-6);
  close(lines[0].points[1].y - lines[0].points[0].y, 350, 1e-6);
  const items = texts(pr);
  assert.deepEqual(items.map(item => item.text), ['变压器室']);
  close(items[0].origin.x, 14907.215116194704);
  close(items[0].height, 337.5886524822695, 1e-6);

  const ascii = frameBytes('fixtures/frames/electrical.frames.txt', 'TCH_TEXT', '4f9c');
  const asciiPr = planPrimitives(ascii, 0x4f9cn);
  const asciiLines = asciiPr.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  close(asciiLines[0].points[1].x - asciiLines[0].points[0].x, 302.5, 1e-6);
  close(texts(asciiPr)[0].height, 550, 1e-6);
});

test('municipal empty TCH_TEXT keeps the native zero-length extent cross', () => {
  const frame = frameBytes('fixtures/frames/water-well.frames.txt', 'TCH_TEXT', '1a0e');
  const pr = planPrimitives(frame, 0x1a0en);
  assert.equal(pr.length, 2);
  assert.ok(pr.every(primitive => primitive.kind === 0));
  for (const primitive of pr) {
    if (primitive.kind !== 0) continue;
    close(primitive.points[0].x, -7023147.941497445);
    close(primitive.points[0].y, -3272600.012913566);
    close(primitive.points[1].x, -7023147.941497445);
    close(primitive.points[1].y, -3272600.012913566);
  }
  assert.deepEqual(spatialPrimitives(frame, 0x1a0en), []);
});

test('full radiator TCH_TEXT decodes Unicode dashes into one whole-line primitive with matching extent cross', () => {
  const cases = [
    {
      handle: '32bf', token: 0x32bfn,
      text: '双管下供下回同程系统—平面图—系统图—原里图',
      origin: [74660.90860629774, 8280.081592505048], width: 34859.842519685044,
    },
    {
      handle: '3e5a', token: 0x3e5an,
      text: '双管上供下回异程系统—平面图—系统图—原里图',
      origin: [76406.97357262117, -44092.05464111839], width: 34859.842519685044,
    },
    {
      handle: '44f6', token: 0x44f6n,
      text: '单管异程—平面图—系统图—原理图',
      origin: [8823.100389772284, 19730.670104750006], width: 25247.244094488196,
    },
  ];
  for (const item of cases) {
    const frame = frameBytes('fixtures/frames/radiator.frames.txt', 'TCH_TEXT', item.handle);
    const pr = planPrimitives(frame, item.token);
    assert.equal(pr.length, 3);
    const lines = pr.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
    assert.equal(lines.length, 2);
    close(lines[0].points[1].x - lines[0].points[0].x, item.width, 1e-4);
    close(lines[0].points[1].y - lines[0].points[0].y, 2000, 1e-6);
    close(lines[0].points[1].z, 2000, 1e-6);
    const items = texts(pr);
    assert.deepEqual(items.map(entry => entry.text), [item.text]);
    close(items[0].origin.x, item.origin[0], 1e-6);
    close(items[0].origin.y, item.origin[1], 1e-6);
    close(items[0].height, 2000, 1e-6);
    assert.deepEqual(spatialPrimitives(frame, item.token), []);
  }
});

test('generated base-14 TCH_TEXT matches the expected words and extent lines', () => {
  const frame = frameBytes('fixtures/generated/base14_text.frames.txt', 'TCH_TEXT', '1a0');
  const primitives = planPrimitives(frame, 0x1a0n);
  assert.equal(primitives.length, 5);
  const lines = primitives.filter((primitive): primitive is Extract<Primitive, { kind: 0 }> => primitive.kind === 0);
  assert.equal(lines.length, 2);
  close(lines[0].points[0].x, 0);
  close(lines[0].points[0].y, 4000);
  close(lines[0].points[1].x, 6333.333333333334, 1e-6);
  close(lines[0].points[1].y, 4500);
  close(lines[0].points[1].z, 500);
  const items = texts(primitives);
  assert.deepEqual(items.map(item => item.text), ['YACR', 'TCH', 'TEXT']);
  close(items[0].origin.x, -3166.666666666667, 1e-6);
  close(items[1].origin.x, -642.8571428571431, 1e-6);
  close(items[2].origin.x, 1380.9523809523807, 1e-6);
  assert.ok(items.every(item => item.height === 500 && item.origin.y === 3750));
  assert.deepEqual(spatialPrimitives(frame, 0x1a0n), []);
});

test('axis label bubbles use the fitted bubble text baseline, with spatial suppressed', () => {
  const generated = frameBytes('fixtures/generated/base14_3ents.frames.txt', 'TCH_AXIS_LABEL', '156');
  const gen = planPrimitives(generated, 0x156n);
  assert.equal(gen.length, 6);
  const genTexts = texts(gen);
  assert.deepEqual(genTexts.map(item => item.text), ['1', '2']);
  close(genTexts[0].origin.x, -110.29740360216694, 1e-6);
  close(genTexts[0].origin.y, -657.3606084050562, 1e-6);
  close(genTexts[0].height, 514.7212168101124, 1e-6);
  close(genTexts[1].origin.x, 5844.683945056936, 1e-6);
  close(genTexts[1].origin.y, -632.9740824145963, 1e-6);
  close(genTexts[1].height, 465.9481648291925, 1e-6);
  assert.deepEqual(spatialPrimitives(generated, 0x156n), []);

  const circle = frameBytes('fixtures/frames/circletext.frames.txt', 'TCH_AXIS_LABEL', '317c');
  const pr = planPrimitives(circle, 0x317cn);
  assert.equal(pr.length, 27);
  assert.equal(pr.filter(primitive => primitive.kind === 0).length, 9);
  assert.equal(pr.filter(primitive => primitive.kind === 3).length, 9);
  const circleTexts = texts(pr);
  assert.equal(circleTexts.length, 9);
  assert.deepEqual(circleTexts.map(item => item.text), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  close(circleTexts[0].origin.x, 70892.45520569198, 1e-6);
  close(circleTexts[0].origin.y, -116885.64087134416, 1e-6);
  close(circleTexts[0].height, 514.7212168101124, 1e-6);
  assert.deepEqual(spatialPrimitives(circle, 0x317cn), []);

  const mep = frameBytes('fixtures/frames/mep.frames.txt', 'TCH_AXIS_LABEL', '18d2');
  const mepPr = planPrimitives(mep, 0x18d2n);
  const mepTexts = texts(mepPr);
  assert.equal(mepTexts.length, 5);
  assert.deepEqual(mepTexts.map(item => item.text), ['3', '5', '7', '8', '9']);
  close(mepTexts[0].origin.x, 58974.85679538932, 1e-6);
  close(mepTexts[0].origin.y, -21598.739639056694, 1e-6);
  close(mepTexts[0].height, 452.54833995939043, 1e-6);
});
