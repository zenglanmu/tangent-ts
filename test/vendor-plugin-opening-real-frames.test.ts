// Real T30 frame regression: opening handle alignment, 2D block scales and labels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { parseRecords } from '../src/abi/records.ts';
import { decodeOpening, openingPrimitives } from '../src/entities/architecture/opening.ts';
import { parseWall } from '../src/entities/architecture/wall.ts';
import type { VendorRecord } from '../src/abi/types.ts';

function frameRecord(sample: string, className: string, handle: string): VendorRecord {
  const path = new URL(`../fixtures/frames/${sample}.frames.txt`, import.meta.url);
  const line = fs.readFileSync(path, 'utf8').split('\n').find(item =>
    item.startsWith(`SYMFRAME ${className} ${handle} `));
  assert.ok(line, `missing ${className} ${handle} in ${sample}`);
  const hex = line.split(' ')[3];
  const buffer = Buffer.from(hex, 'hex');
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const records = parseRecords(view, 28, view.getUint32(24, true));
  assert.equal(records.length, 1);
  return records[0];
}

test('real mep opening resolves its wall/block handles, 2D block and label text', () => {
  const reasons = new Map<string, number>();
  const opening = decodeOpening(frameRecord('mep', 'TCH_OPENING', '1a06'), reasons);
  assert.ok(opening);
  assert.equal(opening.wall, 0x1c35n);
  assert.equal(opening.block2d, 0x19a0n);
  assert.equal(opening.block3d, 0x19aan);
  assert.equal(opening.style, 0x4da2n);
  assert.equal(opening.label, 'C4');
  const wallReasons = new Map<string, number>();
  const wall = parseWall(frameRecord('mep', 'TCH_WALL', '1c35'), wallReasons);
  assert.ok(wall);
  const primitives = openingPrimitives(opening, new Map([[0x1c35n, wall]]), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [5, 4]);
  const block = primitives[0];
  assert.equal(block.kind, 5);
  if (block.kind !== 5) return;
  assert.equal(block.block, 0x19a0n);
  assert.deepEqual(block.origin, { x: 59076.130965368684, y: -29289.107161540534, z: 0 });
  assert.ok(Math.abs(block.scale.x - 1150) < 1e-6);
  assert.ok(Math.abs(block.scale.y - 250) < 1e-6);
  assert.ok(Math.abs(block.scale.z - 1150) < 1e-6);
  assert.ok(Math.abs(block.rotation - Math.PI / 2) < 1e-9);
  const label = primitives[1];
  assert.equal(label.kind, 4);
  if (label.kind !== 4) return;
  assert.equal(label.text, 'C4');
  assert.deepEqual(label.origin, { x: 58476.130965381715, y: -29289.107161540538, z: 0 });
  assert.ok(Math.abs(label.height - 350) < 1e-6);
  assert.equal(label.attachment, 5);
});

test('real electrical window mirror keeps the native block scale signs', () => {
  const reasons = new Map<string, number>();
  const opening = decodeOpening(frameRecord('electrical', 'TCH_OPENING', '8550'), reasons);
  assert.ok(opening);
  assert.equal(opening.wall, 0x854an);
  assert.equal(opening.block2d, 0x6ee4n);
  assert.equal(opening.block3d, 0x6eedn);
  assert.equal(opening.mirror, 3);
  const wall = parseWall(frameRecord('electrical', 'TCH_WALL', '854a'), new Map());
  assert.ok(wall);
  const primitives = openingPrimitives(opening, new Map([[0x854an, wall]]), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [5]);
  const block = primitives[0];
  assert.equal(block.kind, 5);
  if (block.kind !== 5) return;
  assert.ok(Math.abs(block.scale.x - 4000) < 1e-6);
  assert.ok(Math.abs(block.scale.y + 240) < 1e-6);
  assert.ok(Math.abs(block.scale.z - 4000) < 1e-6);
});
