// Real T30 frame regression: room space labels/3D faces and sheet grid/labels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../src/index.ts';

interface ParsedPrimitive {
  kind: number;
  points?: Array<{ x: number; y: number; z: number }>;
  origin?: { x: number; y: number; z: number };
  height?: number;
  attachment?: number;
  text?: string;
}

function frame(sample: string, className: string, handle: string): ArrayBuffer {
  const path = new URL(`../fixtures/frames/${sample}.frames.txt`, import.meta.url);
  const line = fs.readFileSync(path, 'utf8').split('\n').find(item =>
    item.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle} in ${sample}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function parseResult(buffer: ArrayBuffer): {
  diagnostics: string[];
  entities: Array<{ handle: string; primitives: ParsedPrimitive[] }>;
} {
  const view = new DataView(buffer);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  const diagnostics: string[] = [];
  const decoder = new TextDecoder();
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    diagnostics.push(decoder.decode(new Uint8Array(buffer, offset + 2, length)));
    offset += 2 + length;
  }
  const entityCount = view.getUint32(offset, true); offset += 4;
  const entities: Array<{ handle: string; primitives: ParsedPrimitive[] }> = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true).toString(16); offset += 8;
    const count = view.getUint32(offset, true); offset += 4;
    const primitives: ParsedPrimitive[] = [];
    for (let p = 0; p < count; p += 1) {
      const kind = view.getUint8(offset); offset += 1;
      if (kind === 0 || kind === 1) {
        const points = view.getUint32(offset, true); offset += 4;
        const list = [];
        for (let i = 0; i < points; i += 1) {
          list.push({ x: view.getFloat64(offset, true), y: view.getFloat64(offset + 8, true), z: view.getFloat64(offset + 16, true) });
          offset += 24;
        }
        primitives.push({ kind, points: list });
      } else if (kind === 2) {
        offset += 48; primitives.push({ kind });
      } else if (kind === 3) {
        offset += 32; primitives.push({ kind });
      } else if (kind === 4) {
        const origin = { x: view.getFloat64(offset, true), y: view.getFloat64(offset + 8, true), z: view.getFloat64(offset + 16, true) };
        const height = view.getFloat64(offset + 24, true);
        const attachment = view.getUint8(offset + 48);
        const length = view.getUint16(offset + 49, true);
        const text = decoder.decode(new Uint8Array(buffer, offset + 51, length));
        offset += 51 + length;
        primitives.push({ kind, origin, height, attachment, text });
      } else if (kind === 5) {
        offset += 64; primitives.push({ kind });
      } else if (kind === 6) {
        offset += 104; primitives.push({ kind });
      } else if (kind === 7) {
        offset += 66; primitives.push({ kind });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { diagnostics, entities };
}

function primitives(buffer: ArrayBuffer): ParsedPrimitive[] {
  return parseResult(buffer).entities.flatMap(entity => entity.primitives);
}

function close(actual: number | undefined, expected: number): void {
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-4, `${actual} != ${expected}`);
}

test('real circletext TCH_SPACE 3146 draws three room labels and eight 3D faces', () => {
  const source = frame('circletext', 'TCH_SPACE', '3146');
  const plan = primitives(decode(source));
  assert.deepEqual(plan.map(item => item.kind), [4, 4, 4]);
  assert.deepEqual(plan.map(item => item.text), ['房间号:5004', '房间名称:女厕所', '面积:17.87']);
  close(plan[0].origin?.x, 72967.75260929414);
  close(plan[0].origin?.y, -98059.42004607845);
  close(plan[1].origin?.y, -98419.42004607845);
  close(plan[2].origin?.y, -98779.42004607845);
  for (const item of plan) {
    close(item.height, 300);
    assert.equal(item.attachment, 5);
  }
  const spatial = primitives(decodeView(source, 'spatial'));
  assert.equal(spatial.length, 8);
  assert.ok(spatial.every(item => item.kind === 1));
  const zs = new Set(spatial.flatMap(item => (item.points ?? []).map(point => point.z)));
  assert.deepEqual([...zs].sort((a, b) => a - b), [-120, 0]);
});

test('real circletext TCH_SPACE 3147 emits fourteen 3D faces', () => {
  const spatial = primitives(decodeView(frame('circletext', 'TCH_SPACE', '3147'), 'spatial'));
  assert.equal(spatial.length, 14);
});

test('real circletext TCH_SPACE 3148 splits its complex cap into thirteen triangles', () => {
  const spatial = primitives(decodeView(frame('circletext', 'TCH_SPACE', '3148'), 'spatial'));
  assert.equal(spatial.length, 42);
  assert.equal(spatial.filter(item => item.kind === 1 && item.points?.length === 8).length, 16);
  assert.equal(spatial.filter(item => item.kind === 1 && item.points?.length === 6).length, 26);
  const hasCapDiagonal = spatial.some(item => {
    if (item.kind !== 1 || item.points?.length !== 6) return false;
    return item.points.some((point, index) => {
      const next = item.points?.[(index + 1) % item.points.length];
      return next !== undefined &&
        Math.abs(point.x - 96042.75260929414) < 1e-4 &&
        Math.abs(next.x - 96042.75260929414) < 1e-4 &&
        Math.abs(Math.abs(point.y - next.y) - 7700) < 1e-3;
    });
  });
  assert.ok(hasCapDiagonal);
});

test('real mep TCH_SPACE 3300 draws name and area with no spatial geometry', () => {
  const source = frame('mep', 'TCH_SPACE', '3300');
  const plan = primitives(decode(source));
  assert.deepEqual(plan.map(item => item.kind), [4, 4]);
  assert.deepEqual(plan.map(item => item.text), ['活动室', '60.30']);
  close(plan[0].origin?.x, 75695.73067639378);
  close(plan[0].origin?.y, -38355.773828216828);
  close(plan[1].origin?.y, -38955.773828216828);
  close(plan[0].height, 500);
  close(plan[1].height, 350);
  assert.ok(plan.every(item => item.attachment === 5));
  assert.equal(primitives(decodeView(source, 'spatial')).length, 0);
});

test('real circletext TCH_SHEET 550e matches border, dividers and cell text', () => {
  const source = frame('circletext', 'TCH_SHEET', '550e');
  const plan = primitives(decode(source));
  assert.equal(plan.length, 10);
  assert.deepEqual(plan.map(item => item.kind), [0, 1, 1, 1, 4, 4, 4, 4, 4, 4]);
  const border = plan[0].points ?? [];
  assert.equal(border.length, 5);
  close(border[0].x, -125009.04691467388);
  close(border[0].y, -94487.01684364444);
  close(border[2].x, -109150.40060466714);
  close(border[2].y, -91487.01684364444);
  const header = plan[4];
  assert.equal(header.text, '建筑面积(m2)');
  close(header.origin?.x, -122365.93919633942);
  close(header.origin?.y, -92787.016843644436);
  close(header.height, 500);
  assert.equal(header.attachment, 8);
  assert.equal(primitives(decodeView(source, 'spatial')).length, 0);
});

test('real circletext TCH_SHEET 551f includes the centered title and scaled cells', () => {
  const plan = primitives(decode(frame('circletext', 'TCH_SHEET', '551f')));
  assert.equal(plan.length, 24);
  const texts = plan.filter(item => item.kind === 4);
  assert.equal(texts.length, 15);
  assert.equal(texts[0].text, '图例');
  close(texts[0].origin?.x, -103328.93696777991);
  close(texts[0].origin?.y, -113403.52369895298);
  close(texts[0].height, 700);
  assert.equal(texts[0].attachment, 5);
  const cell = texts.find(item => item.text === '名称');
  assert.ok(cell);
  close(cell.origin?.x, -110894.31042202542);
  close(cell.origin?.y, -114503.52369895298);
});

test('real municipal TCH_SHEET 1bf4 matches all 22 dividers and 46 labels', () => {
  const source = frame('water-well', 'TCH_SHEET', '1bf4');
  const plan = primitives(decode(source));
  assert.equal(plan.length, 68);
  assert.equal(plan.filter(item => item.kind === 4).length, 46);
  assert.equal(plan.filter(item => item.kind === 0 || item.kind === 1).length, 22);
  const clipped = plan.find(item => item.kind === 1 && item.points && Math.abs((item.points[0].x ?? 0) + 6565486.8948651478) < 1e-4);
  assert.ok(clipped);
  close(clipped.points?.[0].y, -5424320.5545413569);
  close(clipped.points?.[1].y, -5512320.5545413569);
  const label = plan.find(item => item.text === '井编号');
  assert.ok(label);
  close(label.origin?.x, -6695486.8948651478);
  close(label.origin?.y, -5237320.554541357);
  close(label.height, 10000);
  assert.equal(label.attachment, 5);
  const drop = plan.find(item => item.text === '跌落3.60米');
  assert.ok(drop);
  close(drop.origin?.x, -3214034.9441667087);
  close(drop.origin?.y, -5507520.5545413569);
  close(drop.height, 12000);
  assert.equal(drop.attachment, 7);
  assert.equal(primitives(decodeView(source, 'spatial')).length, 0);
});
