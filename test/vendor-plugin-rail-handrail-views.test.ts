// Real-frame regressions for TCH_RAIL, TCH_HANDRAIL and TCH_CURVEMESH
// geometry against mep-demo frames (exact plan/mesh counts and coordinates).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { parseRail } from '../../../plugins/tch/src/entities/architecture/rail.ts';

interface Point { x: number; y: number; z: number }
interface Primitive {
  kind: number;
  points?: Point[];
  block?: bigint;
  origin?: Point;
  xAxis?: Point;
  scale?: Point;
  rotation?: number;
}
interface Entity { handle: bigint; primitives: Primitive[] }
interface Frame { diagnostics: string[]; entities: Entity[] }

const FRAMES = fs.readFileSync(new URL('../fixtures/frames/mep.frames.txt', import.meta.url), 'utf8');

function frameBytes(className: string, handle: string): ArrayBuffer {
  for (const line of FRAMES.split('\n')) {
    if (!line.startsWith('SYMFRAME ')) continue;
    const parts = line.split(' ');
    if (parts[1] === className && parts[2] === handle) {
      const bytes = Buffer.from(parts[3], 'hex');
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
  }
  throw new Error(`missing frame ${className} ${handle}`);
}

function batchFrame(entries: ReadonlyArray<readonly [string, string]>): ArrayBuffer {
  const frames = entries.map(([className, handle]) =>
    new Uint8Array(frameBytes(className, handle)));
  const first = new DataView(frames[0].buffer, frames[0].byteOffset, frames[0].byteLength);
  const token = first.getBigUint64(8, true);
  const generation = first.getBigUint64(16, true);
  let totalRecords = 0;
  let totalBytes = 28;
  for (const frame of frames) {
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    totalRecords += view.getUint32(24, true);
    totalBytes += frame.byteLength - 28;
  }
  const output = Buffer.alloc(totalBytes);
  output.writeUInt32LE(0x59414e44, 0);
  output.writeUInt32LE(1, 4);
  output.writeBigUInt64LE(token, 8);
  output.writeBigUInt64LE(generation, 16);
  output.writeUInt32LE(totalRecords, 24);
  let offset = 28;
  for (const frame of frames) {
    Buffer.from(frame.buffer, frame.byteOffset + 28, frame.byteLength - 28).copy(output, offset);
    offset += frame.byteLength - 28;
  }
  return output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
}

function parseFrame(frame: ArrayBuffer): Frame {
  const view = new DataView(frame);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    diagnostics.push(decoder.decode(new Uint8Array(frame, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: Entity[] = [];
  for (let entityIndex = 0; entityIndex < entityCount; entityIndex += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: Primitive[] = [];
    for (let index = 0; index < primitiveCount; index += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const count = view.getUint32(offset, true);
        offset += 4;
        const points: Point[] = [];
        for (let point = 0; point < count; point += 1) {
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
        primitives.push({ kind });
      } else if (kind === 3) {
        offset += 32;
        primitives.push({ kind });
      } else if (kind === 4) {
        const length = view.getUint16(offset + 49, true);
        offset += 51 + length;
        primitives.push({ kind });
      } else if (kind === 5) {
        primitives.push({
          kind,
          block: view.getBigUint64(offset, true),
          origin: {
            x: view.getFloat64(offset + 8, true),
            y: view.getFloat64(offset + 16, true),
            z: view.getFloat64(offset + 24, true),
          },
          scale: {
            x: view.getFloat64(offset + 32, true),
            y: view.getFloat64(offset + 40, true),
            z: view.getFloat64(offset + 48, true),
          },
          rotation: view.getFloat64(offset + 56, true),
        });
        offset += 64;
      } else if (kind === 6) {
        const point = (base: number): Point => ({
          x: view.getFloat64(offset + base, true),
          y: view.getFloat64(offset + base + 8, true),
          z: view.getFloat64(offset + base + 16, true),
        });
        primitives.push({
          kind,
          block: view.getBigUint64(offset, true),
          origin: point(8),
          xAxis: point(32),
        });
        offset += 104;
      } else if (kind === 7) {
        offset += 66;
        primitives.push({ kind });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { diagnostics, entities };
}

function entityOf(frame: Frame, handle: bigint): Entity | undefined {
  return frame.entities.find(entity => entity.handle === handle);
}

function near(actual: number, expected: number, tolerance = 1e-6): void {
  assert.ok(Math.abs(actual - expected) < tolerance,
    `${actual} != ${expected} (tol ${tolerance})`);
}

test('mep TCH_CURVEMESH plan and swept mesh match native geometry', () => {
  const plan = parseFrame(decode(frameBytes('TCH_CURVEMESH', '4553')));
  assert.equal(plan.entities.length, 1);
  assert.deepEqual(plan.entities[0].primitives.map(item => item.kind), [0, 0, 1, 1]);
  const firstPoly = plan.entities[0].primitives[0].points!;
  near(firstPoly[0].x, 80451.1309653687);
  near(firstPoly[0].y, -42654.10716155032);
  near(firstPoly[1].x, 86951.13096536836);
  const secondPoly = plan.entities[0].primitives[1].points!;
  near(secondPoly[0].y, -42714.10716155032);
  const spatial = parseFrame(decodeView(frameBytes('TCH_CURVEMESH', '4553'), 'spatial'));
  const mesh = entityOf(spatial, 0x4553n);
  assert.ok(mesh);
  assert.equal(mesh.primitives.length, 8);
  assert.equal(mesh.primitives.filter(item => item.points!.length === 8).length, 4);
  assert.equal(mesh.primitives.filter(item => item.points!.length === 6).length, 4);
  near(mesh.primitives[0].points![0].z, 840);
  near(mesh.primitives[0].points![1].y, -42714.10716155032);

  const spatial456 = parseFrame(decodeView(frameBytes('TCH_CURVEMESH', '4556'), 'spatial'));
  const mesh456 = entityOf(spatial456, 0x4556n);
  assert.ok(mesh456);
  assert.equal(mesh456.primitives.length, 16);
  assert.equal(mesh456.primitives.filter(item => item.points!.length === 8).length, 12);
  assert.equal(mesh456.primitives.filter(item => item.points!.length === 6).length, 4);
  const plan456 = parseFrame(decode(frameBytes('TCH_CURVEMESH', '4556')));
  assert.equal(plan456.entities[0].primitives.length, 4);
  assert.equal(plan456.entities[0].primitives[0].points!.length, 4);
  assert.equal(plan456.entities[0].primitives[0].points![0].y, -42654.10716152238);
});

test('mep TCH_HANDRAIL plan sides and swept profile match native counts', () => {
  const plan = parseFrame(decode(frameBytes('TCH_HANDRAIL', '446f')));
  assert.equal(plan.entities.length, 1);
  assert.deepEqual(plan.entities[0].primitives.map(item => item.kind), [0, 0, 1, 1]);
  const sides = plan.entities[0].primitives.slice(0, 2).map(item => item.points!);
  assert.equal(sides[0].length, 3);
  assert.equal(sides[1].length, 3);
  near(sides[0][0].x, 59251.13096536862);
  near(sides[0][0].y, -60420.26639844454);
  near(sides[1][0].x, 59311.13096536862);
  assert.ok(plan.diagnostics.some(line => line.includes('handrail_stair_clip_pending: 1')));

  const spatial = parseFrame(decodeView(frameBytes('TCH_HANDRAIL', '446f'), 'spatial'));
  const handrail = entityOf(spatial, 0x446fn);
  assert.ok(handrail);
  assert.equal(handrail.primitives.length, 16);
  assert.ok(handrail.primitives.every(item => item.kind === 1));
  const face = handrail.primitives[0].points!;
  assert.equal(face.length, 8);
  near(face[0].x, 59311.13096536862);
  near(face[0].y, -60420.266398444546);
  near(face[0].z, 780);
  near(face[2].z, 900);
  near(face[4].z, 2550);
  near(face[6].z, 2430);

  assert.equal(entityOf(parseFrame(decodeView(frameBytes('TCH_HANDRAIL', '44cd'), 'spatial')), 0x44cdn)?.primitives.length, 20);
  assert.equal(entityOf(parseFrame(decodeView(frameBytes('TCH_HANDRAIL', '44ce'), 'spatial')), 0x44cen)?.primitives.length, 12);
});

test('mep TCH_HANDRAIL plan sides clip to the overlapping stair break chord', () => {
  const batch = batchFrame([
    ['TCH_LINESTAIR', '43f1'], ['TCH_HANDRAIL', '446f'],
    ['TCH_LINESTAIR', '28a8'], ['TCH_HANDRAIL', '44cd'], ['TCH_HANDRAIL', '44ce'],
  ]);
  const result = parseFrame(decode(batch));
  assert.equal(result.entities.length, 5);
  assert.ok(!result.diagnostics.some(line => line.includes('handrail_stair_clip_pending')));
  const handrail = entityOf(result, 0x446fn);
  assert.ok(handrail);
  assert.deepEqual(handrail.primitives.map(item => item.kind), [0, 0, 1]);
  const sides = handrail.primitives.slice(0, 2).map(item => item.points!);
  near(sides[0][0].x, 59251.13096536862);
  near(sides[0][0].y, -60420.266398444539);
  near(sides[0][1].x, 59251.130965368713, 1e-5);
  near(sides[0][1].y, -59258.107161578992, 1e-5);
  near(sides[1][0].x, 59311.130965368618);
  near(sides[1][1].x, 59311.130965368611, 1e-5);
  near(sides[1][1].y, -59225.707161579056, 1e-5);
  const cap = handrail.primitives[2].points!;
  near(cap[0].y, -60420.266398444539);
  near(cap[1].y, -60420.266398444539);
  near(Math.abs(cap[0].x - cap[1].x), 60, 1e-5);

  const handrail44cd = entityOf(result, 0x44cdn);
  assert.ok(handrail44cd);
  assert.equal(handrail44cd.primitives.length, 3);
  near(handrail44cd.primitives[0].points![1].x, 85392.73096536823, 1e-5);
  near(handrail44cd.primitives[1].points![1].x, 85425.13096536823, 1e-5);
  const handrail44ce = entityOf(result, 0x44cen);
  assert.ok(handrail44ce);
  assert.equal(handrail44ce.primitives.length, 3);
  near(handrail44ce.primitives[0].points![1].x, 84777.1309653687, 1e-5);
  near(handrail44ce.primitives[1].points![1].x, 84809.53096536862, 1e-5);
});

test('mep TCH_RAIL hides plan geometry and decodes block handles on both 3D branches', () => {
  for (const handle of ['448f', '44d4', '44d9']) {
    const frame = frameBytes('TCH_RAIL', handle);
    const plan = parseFrame(decode(frame));
    assert.equal(plan.entities.reduce((sum, entity) => sum + entity.primitives.length, 0), 0);
  }
  const expectedUnits: Record<string, bigint> = { '448f': 0x448bn, '44d4': 0x44d0n, '44d9': 0x44d5n };
  for (const [handle, expected] of Object.entries(expectedUnits)) {
    const data = frameBytes('TCH_RAIL', handle);
    const view = new DataView(data);
    const record = parseRecords(view, 28, view.getUint32(24, true))[0];
    assert.equal(parseRail(record, new Map())?.unitId, expected);
  }
  // The unit block definition itself is a block-table record outside the TCH
  // entity frames; only the handle is carried, so the affine block reference
  // stays the documented pending branch for slope units.
  const frameHandles = new Set(FRAMES.split('\n')
    .filter(line => line.startsWith('SYMFRAME '))
    .map(line => line.split(' ')[2]));
  for (const handle of ['448b', '44d0', '44d5', '44ef', '4557', '455c', '45b1', '45ba']) {
    assert.ok(!frameHandles.has(handle), `block handle ${handle} should not be a TCH frame`);
  }
  const spatial = parseFrame(decodeView(frameBytes('TCH_RAIL', '448f'), 'spatial'));
  const rail = entityOf(spatial, 0x448fn);
  assert.ok(rail);
  assert.equal(rail.primitives.length, 21);
  assert.equal(rail.primitives.filter(item => item.kind === 6).length, 11);
  assert.equal(rail.primitives.filter(item => item.kind === 5).length, 10);
  assert.ok(rail.primitives.every(item => item.block === 0x448bn));
  const sloped = rail.primitives[0];
  near(sloped.origin!.y, -60285.26639844454);
  near(sloped.origin!.z, 71.7123552306238);
  near(sloped.xAxis!.y, 1);
  near(sloped.xAxis!.z, 0.531202631337954);
  const flat = rail.primitives.find(item => item.kind === 5)!;
  near(flat.origin!.y, -57179.10708623612);
  near(flat.origin!.z, 1650);
  assert.ok(spatial.diagnostics.some(line => line.includes('rail_spatial: slope_unit_faces_pending=11')));

  const spatial44d4 = entityOf(parseFrame(decodeView(frameBytes('TCH_RAIL', '44d4'), 'spatial')), 0x44d4n);
  assert.ok(spatial44d4);
  assert.equal(spatial44d4.primitives.length, 32);
  assert.equal(spatial44d4.primitives.filter(item => item.kind === 5).length, 11);
  assert.equal(spatial44d4.primitives.filter(item => item.kind === 6).length, 21);
  const spatial44d9 = entityOf(parseFrame(decodeView(frameBytes('TCH_RAIL', '44d9'), 'spatial')), 0x44d9n);
  assert.ok(spatial44d9);
  assert.equal(spatial44d9.primitives.length, 11);
  assert.ok(spatial44d9.primitives.every(item => item.kind === 6));
});
