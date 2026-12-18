// Contract tests for the composed and symmetry annotation symbols.

import assert from 'node:assert/strict';
import test from 'node:test';

import { decode } from '../../../plugins/tch/src/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

function writeText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    writer.byte(code & 0xff);
    writer.byte((code >>> 8) & 0xff);
  }
}

function base(writer: BitWriter): void {
  writer.byte(6);
  writer.bitDouble(100);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

interface ParsedPrimitive { kind: number; points: Array<{ x: number; y: number; z: number }>; text?: string }

function primitivesOf(frame: ArrayBuffer): ParsedPrimitive[] {
  const result = decode(frame);
  const view = new DataView(result);
  const status = view.getUint32(24, true);
  assert.equal(status, 0);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2 + length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const primitives: ParsedPrimitive[] = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    for (let index = 0; index < count; index += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const points = view.getUint32(offset, true);
        offset += 4;
        const list: Array<{ x: number; y: number; z: number }> = [];
        for (let point = 0; point < points; point += 1) {
          list.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points: list });
      } else if (kind === 2) {
        offset += 48;
        primitives.push({ kind, points: [] });
      } else if (kind === 3) {
        offset += 32;
        primitives.push({ kind, points: [] });
      } else if (kind === 4) {
        offset += 49;
        const length = view.getUint16(offset, true);
        const text = new TextDecoder().decode(new Uint8Array(result, offset + 2, length));
        offset += 2 + length;
        primitives.push({ kind, points: [], text });
      } else {
        offset += 64;
        primitives.push({ kind, points: [] });
      }
    }
  }
  return primitives;
}

test('TCH_COMPOSING draws the label and its leader', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(1); // base version
  main.bitDouble(3); // text height
  main.byte(1); // class version
  main.byte(2); // type
  main.bitDouble(1);
  main.rawDouble(0); main.rawDouble(0);
  main.rawDouble(100); main.rawDouble(0);
  writeText(text, '组合标注');
  const record = makeRecord('TCH_COMPOSING', 0xA00n, main, { text });
  const primitives = primitivesOf(buildRecordsFrame(41n, 42n, [record]));
  assert.equal(primitives.length, 4);
  const label = primitives.find(item => item.kind === 4);
  assert.ok(label && label.kind === 4);
  assert.equal(label.text, '组合标注');
  const leader = primitives.find(item => item.kind === 0);
  assert.ok(leader && leader.kind === 0);
  assert.deepEqual(leader.points[1], { x: 100, y: 0, z: 0 });
});

test('TCH_SYMMETRY draws the axis between its two points', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3000); main.bitDouble(0);
  main.bitDouble(100); main.bitDouble(50); main.bitDouble(0);
  const record = makeRecord('TCH_SYMMETRY', 0xA01n, main);
  const primitives = primitivesOf(buildRecordsFrame(43n, 44n, [record]));
  assert.equal(primitives.length, 1);
  assert.equal(primitives[0].kind, 1);
  assert.deepEqual(primitives[0].points[0], { x: 0, y: 0, z: 0 });
  assert.deepEqual(primitives[0].points[1], { x: 3000, y: 0, z: 0 });
});
