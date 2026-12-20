import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, decodeView } from '../../../plugins/tch/src/index.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../plugins/tch/fixtures/frames');

type Point = { x: number; y: number; z: number };
interface ParsedPrimitive {
  kind: number;
  points?: Point[];
  block?: string;
  origin?: Point;
  scale?: Point;
  rotation?: number;
  height?: number;
  attachment?: number;
  text?: string;
}
interface ParsedEntity { handle: string; primitives: ParsedPrimitive[] }

function parseResult(frame: ArrayBuffer): ParsedEntity[] {
  const view = new DataView(frame);
  const decoder = new TextDecoder();
  let offset = 24;
  offset += 4; // status
  offset += 4; // applied
  const diagnostics = view.getUint32(offset, true);
  offset += 4;
  for (let index = 0; index < diagnostics; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2 + length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: ParsedEntity[] = [];
  for (let index = 0; index < entityCount; index += 1) {
    const handle = view.getBigUint64(offset, true).toString(16);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedPrimitive[] = [];
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points: Point[] = [];
        for (let point = 0; point < pointCount; point += 1) {
          points.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else if (kind === 2) {
        offset += 48;
      } else if (kind === 3) {
        offset += 32;
      } else if (kind === 4) {
        const origin = {
          x: view.getFloat64(offset, true),
          y: view.getFloat64(offset + 8, true),
          z: view.getFloat64(offset + 16, true),
        };
        const height = view.getFloat64(offset + 24, true);
        const rotation = view.getFloat64(offset + 32, true);
        offset += 48;
        const attachment = view.getUint8(offset);
        const length = view.getUint16(offset + 1, true);
        const text = decoder.decode(new Uint8Array(frame, offset + 3, length));
        offset += 3 + length;
        primitives.push({ kind, origin, height, rotation, attachment, text });
      } else if (kind === 5) {
        const block = view.getBigUint64(offset, true).toString(16);
        const origin = {
          x: view.getFloat64(offset + 8, true),
          y: view.getFloat64(offset + 16, true),
          z: view.getFloat64(offset + 24, true),
        };
        const scale = {
          x: view.getFloat64(offset + 32, true),
          y: view.getFloat64(offset + 40, true),
          z: view.getFloat64(offset + 48, true),
        };
        const rotation = view.getFloat64(offset + 56, true);
        offset += 64;
        primitives.push({ kind, block, origin, scale, rotation });
      } else {
        throw new Error('unsupported primitive kind ' + String(kind));
      }
    }
    entities.push({ handle, primitives });
  }
  return entities;
}

function readFrame(file: string, className: string, handle: string): ArrayBuffer {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const prefix = 'SYMFRAME ' + className + ' ' + handle + ' ';
  const line = lines.find(entry => entry.startsWith(prefix));
  assert.ok(line, 'missing ' + className + ' ' + handle + ' in ' + file);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function batchFrame(file: string, records: ReadonlyArray<readonly [string, string]>): ArrayBuffer {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const chunks = records.map(([className, handle]) => {
    const prefix = 'SYMFRAME ' + className + ' ' + handle + ' ';
    const line = lines.find(entry => entry.startsWith(prefix));
    assert.ok(line, 'missing ' + className + ' ' + handle + ' in ' + file);
    return Buffer.from(line.split(' ')[3], 'hex');
  });
  const totalLength = 28 + chunks.reduce((sum, chunk) => sum + chunk.length - 28, 0);
  const batch = Buffer.alloc(totalLength);
  chunks[0].copy(batch, 0, 0, 28);
  batch.writeUInt32LE(chunks.length, 24);
  let offset = 28;
  for (const chunk of chunks) {
    chunk.copy(batch, offset, 28);
    offset += chunk.length - 28;
  }
  return batch.buffer.slice(batch.byteOffset, batch.byteOffset + batch.byteLength);
}

function close(actual: number | undefined, expected: number, tolerance = 1e-6): void {
  assert.ok(actual !== undefined && Math.abs(actual - expected) <= tolerance,
    'expected ' + String(expected) + ', got ' + String(actual));
}

function findEntity(frame: ArrayBuffer, viewKind: 'plan' | 'spatial', handle: string): ParsedEntity | undefined {
  const result = viewKind === 'plan' ? decode(frame) : decodeView(frame, 'spatial');
  return parseResult(result).find(entity => entity.handle === handle);
}

test('TCH_WELL real frame draws the plan block, label and 8-sided shaft', () => {
  const well = findEntity(readFrame('water-well.frames.txt', 'TCH_WELL', '12da'), 'plan', '12da');
  assert.ok(well);
  assert.equal(well.primitives.length, 2);
  const block = well.primitives[0];
  assert.equal(block.kind, 5);
  assert.equal(block.block, '165');
  close(block.origin?.x, 1885234.1666990502, 1e-6);
  close(block.origin?.y, 1845404.4519324354, 1e-6);
  close(block.origin?.z, 0);
  close(block.scale?.x, 6400, 1e-9);
  close(block.scale?.y, 6400, 1e-9);
  close(block.rotation, 5.141195266735879, 1e-10);
  const label = well.primitives[1];
  assert.equal(label.kind, 4);
  assert.equal(label.text, 'W1');
  close(label.origin?.x, 1877386.1781992002, 1e-6);
  close(label.origin?.y, 1828317.7494408363, 1e-6);
  close(label.height, 4, 1e-9);
  assert.equal(label.attachment, 5);

  const spatial = findEntity(readFrame('water-well.frames.txt', 'TCH_WELL', '12da'), 'spatial', '12da');
  assert.ok(spatial);
  assert.equal(spatial.primitives.length, 1);
  const shaft = spatial.primitives[0];
  assert.equal(shaft.kind, 1);
  assert.equal(shaft.points?.length, 48);
  close(shaft.points?.[0].x, 1882034.1666990502, 1e-4);
  close(shaft.points?.[0].y, 1845404.4519324354, 1e-4);
  close(shaft.points?.[0].z, 353120, 1e-3);
  close(shaft.points?.[1].x, 1882971.4249992534, 1e-4);
  close(shaft.points?.[1].y, 1843141.7102326385, 1e-4);
  close(shaft.points?.[1].z, 353120, 1e-3);
  close(shaft.points?.[2].x, 1882034.1666990502, 1e-4);
  close(shaft.points?.[2].y, 1845404.4519324354, 1e-4);
  close(shaft.points?.[2].z, 358120, 1e-3);
});

test('TCH_WELL meter-unit real frame keeps raw elevations and scaled radius', () => {
  const well = findEntity(readFrame('vertical-section.frames.txt', 'TCH_WELL', '40f31'), 'plan', '40f31');
  assert.ok(well);
  const block = well.primitives[0];
  assert.equal(block.kind, 5);
  assert.equal(block.block, '1dc8');
  close(block.scale?.x, 1.8, 1e-9);
  close(block.origin?.x, 1110642.8563143197, 1e-6);
  close(block.origin?.y, 2406157.989408847, 1e-6);
  const label = well.primitives[1];
  assert.equal(label.text, 'W35');
  close(label.origin?.x, 1110639.9255407993, 1e-6);
  close(label.origin?.y, 2406160.471377338, 1e-6);
  close(label.height, 2, 1e-9);

  const spatial = findEntity(readFrame('vertical-section.frames.txt', 'TCH_WELL', '40f31'), 'spatial', '40f31');
  assert.ok(spatial);
  assert.equal(spatial.primitives[0].points?.length, 48);
  close(spatial.primitives[0].points?.[0].x, 1110641.9563143197, 1e-6);
  close(spatial.primitives[0].points?.[0].y, 2406157.989408847, 1e-6);
  close(spatial.primitives[0].points?.[0].z, 300.0744003264473, 1e-6);
  close(spatial.primitives[0].points?.[2].z, 302.83, 1e-6);
});

test('TCH_WELL community frames suppress zero-elevation 3D shafts but keep plan symbols', () => {
  const well = findEntity(
    readFrame('community-wastewater.frames.txt', 'TCH_WELL', '82f'), 'plan', '82f');
  assert.ok(well);
  assert.equal(well.primitives.length, 2);
  const block = well.primitives[0];
  assert.equal(block.kind, 5);
  assert.equal(block.block, '724');
  close(block.origin?.x, 78613.231058597186, 1e-6);
  close(block.origin?.y, -129186.28211472288, 1e-6);
  close(block.scale?.x, 800, 1e-9);
  close(block.scale?.y, 800, 1e-9);
  close(block.rotation, 0, 1e-9);
  const label = well.primitives[1];
  assert.equal(label.text, 'W23');
  close(label.origin?.x, 78613.231058597186, 1e-6);
  close(label.origin?.y, -128746.28211472288, 1e-6);
  close(label.height, 3.5, 1e-9);
  assert.equal(label.attachment, 5);

  for (const handle of ['82f', '830', '831', '832', '833', '834', '835', '836', '837', '838']) {
    const frame = readFrame('community-wastewater.frames.txt', 'TCH_WELL', handle);
    assert.equal(findEntity(frame, 'spatial', handle), undefined, handle);
  }
});

test('TCH_WELLDIM real frames draw two lines and attached-well elevation texts', () => {
  const municipal = batchFrame('water-well.frames.txt', [
    ['TCH_WELL', '1362'], ['TCH_WELLDIM', '156d'],
  ]);
  const dim = findEntity(municipal, 'plan', '156d');
  assert.ok(dim);
  assert.equal(dim.primitives.length, 4);
  assert.equal(dim.primitives[0].kind, 0);
  close(dim.primitives[0].points?.[0].x, 2189590.2673423053, 1e-6);
  close(dim.primitives[0].points?.[1].x, 2156062.447301565, 1e-6);
  assert.equal(dim.primitives[1].kind, 0);
  close(dim.primitives[1].points?.[1].x, 2109249.2335719489, 1e-6);
  const top = dim.primitives[2];
  assert.equal(top.text, '340.250');
  close(top.origin?.x, 2111249.2335719489, 1e-2);
  close(top.origin?.y, 1169132.514667096, 1e-2);
  assert.equal(top.attachment, 7);
  const bottom = dim.primitives[3];
  assert.equal(bottom.text, '338.050');
  close(bottom.origin?.x, 2111249.233571949, 1e-2);
  close(bottom.origin?.y, 1149232.514667096, 1e-2);
  assert.equal(bottom.attachment, 7);
  assert.equal(findEntity(municipal, 'spatial', '156d'), undefined);

  const vertical = batchFrame('vertical-section.frames.txt', [
    ['TCH_WELL', '4147d'], ['TCH_WELLDIM', '41527'],
  ]);
  const verticalDim = findEntity(vertical, 'plan', '41527');
  assert.ok(verticalDim);
  assert.equal(verticalDim.primitives.length, 4);
  const verticalTop = verticalDim.primitives[2];
  assert.equal(verticalTop.text, '316.05');
  close(verticalTop.origin?.x, 1111140.9855808867, 1e-2);
  close(verticalTop.origin?.y, 2406148.618117711, 1e-2);
  assert.equal(verticalTop.attachment, 9);
  const verticalBottom = verticalDim.primitives[3];
  assert.equal(verticalBottom.text, '313.56');
  close(verticalBottom.origin?.x, 1111140.9855808867, 1e-2);
  close(verticalBottom.origin?.y, 2406143.930617711, 1e-2);
  assert.equal(verticalBottom.attachment, 9);
  assert.equal(findEntity(vertical, 'spatial', '41527'), undefined);
});
