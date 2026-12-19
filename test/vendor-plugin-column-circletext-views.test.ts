// Real-frame regressions for TCH_COLUMN plan marker circles and TCH_CIRCLETEXT.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView, extractSemantics } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';
import { encodeSemanticsFrame, SEMANTICS_REQUEST_MAGIC } from '../src/semantics/index.ts';
import type { SemanticsRow } from '../src/semantics/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function frame(dir: 'frames' | 'generated', file: string, cls: string, handle: string): ArrayBuffer {
  const text = fs.readFileSync(path.join(ROOT, 'fixtures', dir, file), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME ${cls} ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing ${cls} ${handle} in ${file}`);
}

function planPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decode(input));
  assert.equal(result.status, 0);
  const entity = result.entities.find(entry => entry.handle === handle);
  assert.ok(entity, `missing plan entity ${handle.toString(16)}`);
  return entity.primitives;
}

function spatialPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decodeView(input, 'spatial'));
  const entity = result.entities.find(entry => entry.handle === handle);
  return entity ? entity.primitives : [];
}

function close(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1e-6, `${label}: ${actual} != ${expected}`);
}

function circle(primitives: readonly Primitive[]): Extract<Primitive, { kind: 3 }> {
  const found = primitives.find((p): p is Extract<Primitive, { kind: 3 }> => p.kind === 3);
  assert.ok(found, 'missing circle primitive');
  return found;
}

function semanticsFrame(input: ArrayBuffer): ArrayBuffer {
  const yane = extractSemantics(input);
  const view = new DataView(yane);
  const count = view.getUint32(24, true);
  let offset = 28;
  const decoder = new TextDecoder();
  const rows: Array<{ key: bigint; sourceHandle: bigint; row: SemanticsRow }> = [];
  for (let index = 0; index < count; index += 1) {
    const key = view.getBigUint64(offset, true);
    const sourceHandle = view.getBigUint64(offset + 8, true);
    const length = view.getUint32(offset + 16, true);
    offset += 20;
    rows.push({
      key, sourceHandle,
      row: JSON.parse(decoder.decode(new Uint8Array(yane, offset, length))) as SemanticsRow,
    });
    offset += length;
  }
  const encoded = encodeSemanticsFrame(9n, 10n, rows);
  new DataView(encoded).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  return encoded;
}

test('real TCH_COLUMN plan frames emit native circles with exact centers and radii', () => {
  const expected: Array<[ 'frames' | 'generated', string, string, number, number, number ]> = [
    ['frames', 'electrical.frames.txt', '859e', 141559.11871915314, 85561.00009355924, 105],
    ['frames', 'electrical.frames.txt', '85ae', 129619.04738923142, 122702.56070542167, 138],
    ['frames', 'electrical.frames.txt', '85af', 129769.04738923142, 115552.56070542138, 118],
    ['frames', 'electrical.frames.txt', '85b0', 129769.04738923142, 108052.56070542139, 116],
    ['frames', 'mep.frames.txt', '1619', 65201.130965368095, -27464.1071615509, 148],
    ['frames', 'mep.frames.txt', '161a', 71201.1309653685, -27464.107161550433, 144],
    ['frames', 'mep.frames.txt', '161b', 71201.13096536853, -32464.107161550317, 130],
    ['frames', 'circletext.frames.txt', '3182', 74842.75260929414, -110928.28026293911, 113],
    ['frames', 'circletext.frames.txt', '3183', 78342.75260929414, -110928.28026293911, 103],
    ['frames', 'circletext.frames.txt', '3184', 87342.75260929414, -110928.28026293911, 142],
  ];
  for (const [dir, file, handle, x, y, radius] of expected) {
    const input = frame(dir, file, 'TCH_COLUMN', handle);
    const handleValue = BigInt(`0x${handle}`);
    const primitives = planPrimitives(input, handleValue);
    const circles = primitives.filter(primitive => primitive.kind === 3);
    assert.equal(circles.length, 1, `${handle} circle count`);
    const mark = circle(primitives);
    close(mark.cx, x, `${handle} cx`);
    close(mark.cy, y, `${handle} cy`);
    close(mark.cz, 0, `${handle} cz`);
    close(mark.radius, radius, `${handle} radius`);
    const outline = primitives.find(primitive => primitive.kind === 0);
    assert.ok(outline, `${handle} outline polyline`);
    const points = outline.kind === 0 ? outline.points : [];
    assert.equal(points.length, 5, `${handle} outline points`);
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    if (handle === '859e' || handle === '1619') {
      close(Math.max(...xs) - Math.min(...xs), 500, `${handle} square width`);
      close(Math.max(...ys) - Math.min(...ys), 500, `${handle} square height`);
    }
    const spatial = spatialPrimitives(input, handleValue);
    assert.ok(spatial.length > 0, `${handle} spatial edges`);
    assert.equal(spatial.filter(primitive => primitive.kind === 3).length, 0, `${handle} spatial circle`);
  }
});

test('generated base-14 TCH_COLUMN emits one plan circle and keeps the rectangle outline', () => {
  const input = frame('generated', 'base14_3ents.frames.txt', 'TCH_COLUMN', '158');
  const primitives = planPrimitives(input, 0x158n);
  assert.equal(primitives.filter(primitive => primitive.kind === 3).length, 1);
  const mark = circle(primitives);
  close(mark.cx, 5000, 'cx');
  close(mark.cy, 5000, 'cy');
  close(mark.cz, 0, 'cz');
  close(mark.radius, 141, 'radius');
  const outline = primitives.find(primitive => primitive.kind === 0);
  assert.ok(outline && outline.kind === 0);
  assert.equal(outline.points.length, 5);
  close(Math.max(...outline.points.map(point => point.x)) - Math.min(...outline.points.map(point => point.x)), 400, 'width');
  close(Math.max(...outline.points.map(point => point.y)) - Math.min(...outline.points.map(point => point.y)), 400, 'height');
  assert.equal(spatialPrimitives(input, 0x158n).filter(primitive => primitive.kind === 3).length, 0);
});

test('TCH_COLUMN semantics reopen keeps the plan marker circle', () => {
  const input = frame('frames', 'electrical.frames.txt', 'TCH_COLUMN', '859e');
  const primitives = planPrimitives(semanticsFrame(input), 0x859en);
  const mark = circle(primitives);
  close(mark.cx, 141559.11871915314, 'cx');
  close(mark.cy, 85561.00009355924, 'cy');
  close(mark.radius, 105, 'radius');
});

test('real TCH_CIRCLETEXT frames scale the circle radius and text height and have no 3D geometry', () => {
  const expected = [
    ['321d', 'RG1', 73735.59194387903, -103588.47301390578],
    ['3220', 'RG2', 73721.59249935893, -102375.50423151036],
    ['3223', 'RG3', 73746.12108654529, -101461.11814294863],
  ] as const;
  for (const [handle, label, x, y] of expected) {
    const input = frame('frames', 'circletext.frames.txt', 'TCH_CIRCLETEXT', handle);
    const handleValue = BigInt(`0x${handle}`);
    const primitives = planPrimitives(input, handleValue);
    assert.equal(primitives.length, 2, `${handle} plan primitives`);
    const mark = circle(primitives);
    close(mark.cx, x, `${handle} cx`);
    close(mark.cy, y, `${handle} cy`);
    close(mark.cz, 0, `${handle} cz`);
    close(mark.radius, 400, `${handle} radius`);
    const text = primitives.find(primitive => primitive.kind === 4);
    assert.ok(text && text.kind === 4, `${handle} label`);
    assert.equal(text.text, label);
    close(text.origin.x, x, `${handle} label x`);
    close(text.origin.y, y, `${handle} label y`);
    close(text.height, 350, `${handle} label height`);
    assert.equal(text.attachment, 5, `${handle} attachment`);
    assert.deepEqual(spatialPrimitives(input, handleValue), [], `${handle} spatial`);
    const reopened = semanticsFrame(input);
    const reopenedPrimitives = planPrimitives(reopened, handleValue);
    close(circle(reopenedPrimitives).radius, 400, `${handle} reopened radius`);
    assert.deepEqual(spatialPrimitives(reopened, handleValue), [], `${handle} reopened spatial`);
  }
});

test('all real TCH_CIRCLETEXT handles emit a 400 radius circle and no spatial primitives', () => {
  const text = fs.readFileSync(path.join(ROOT, 'fixtures/frames/circletext.frames.txt'), 'utf8');
  let count = 0;
  for (const line of text.split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_CIRCLETEXT ')) continue;
    const handle = BigInt(`0x${line.split(' ')[2]}`);
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    const input = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const primitives = planPrimitives(input, handle);
    const mark = circle(primitives);
    close(mark.radius, 400, `${handle.toString(16)} radius`);
    const label = primitives.find(primitive => primitive.kind === 4);
    assert.ok(label && label.kind === 4);
    close(label.height, 350, `${handle.toString(16)} height`);
    assert.deepEqual(spatialPrimitives(input, handle), [], `${handle.toString(16)} spatial`);
    count += 1;
  }
  assert.equal(count, 80);
});

