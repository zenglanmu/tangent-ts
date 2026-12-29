// World-space 3D vendor view: spatial geometry replaces only the classes with a
// 3D parameter model and keeps every other plan primitive (text, symbols, …).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView, extractSemantics } from '../../../plugins/tch/src/index.ts';
import { renderSpatial } from '../../../plugins/tch/src/view/spatial.ts';
import { modelFromRecords, modelFromSemantics, openingModels, renderView } from '../../../plugins/tch/src/view/view.ts';
import type { Model } from '../../../plugins/tch/src/view/view.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { railPrimitives } from '../../../plugins/tch/src/entities/architecture/rail.ts';
import { openingFrameSegments } from '../../../plugins/tch/src/entities/architecture/opening.ts';
import { mvInsertPrimitives, mvInsertViewPrimitive } from '../../../plugins/tch/src/entities/architecture/mvinsert.ts';
import type { CeilingScreenData } from '../../../plugins/tch/src/entities/hvac/ceilingscreen.ts';
import { BitWriter, buildRecordsFrame, makeRecord, openingWriter, textWriter, wallWriter } from './vendor-plugin-fixtures.ts';

function points(frame: ArrayBuffer, target?: bigint): Array<{ x: number; y: number; z: number }> {
  const view = new DataView(frame);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  for (let index = 0; index < diagCount; index += 1) {
    offset += 2 + view.getUint16(offset, true);
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const keep = target === undefined || handle === target;
    const count = view.getUint32(offset, true);
    offset += 4;
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        for (let p = 0; p < pointCount; p += 1) {
          if (keep) {
            out.push({
              x: view.getFloat64(offset, true),
              y: view.getFloat64(offset + 8, true),
              z: view.getFloat64(offset + 16, true),
            });
          }
          offset += 24;
        }
      } else if (kind === 2) offset += 48;
      else if (kind === 3) offset += 32;
      else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) offset += 64;
      else if (kind === 6) offset += 104;
      else if (kind === 7) offset += 66;
      else throw new Error(`unknown primitive kind ${kind}`);
    }
  }
  return out;
}

function diagnostics(frame: ArrayBuffer): string[] {
  const view = new DataView(frame);
  const count = view.getUint32(32, true);
  const decoder = new TextDecoder();
  const out: string[] = [];
  let offset = 36;
  for (let index = 0; index < count; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    out.push(decoder.decode(new Uint8Array(frame, offset, length)));
    offset += length;
  }
  return out;
}

function entityKinds(frame: ArrayBuffer): Map<bigint, number[]> {
  const view = new DataView(frame);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  for (let index = 0; index < diagCount; index += 1) {
    offset += 2 + view.getUint16(offset, true);
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const out = new Map<bigint, number[]>();
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const kinds: number[] = [];
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      kinds.push(kind);
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4 + pointCount * 24;
      } else if (kind === 2) offset += 48;
      else if (kind === 3) offset += 32;
      else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) offset += 64;
      else if (kind === 6) offset += 104;
      else if (kind === 7) offset += 66;
      else throw new Error(`unknown primitive kind ${kind}`);
    }
    out.set(handle, kinds);
  }
  return out;
}

test('spatial view adds world-space height to a straight wall', () => {
  const wall = makeRecord('TCH_WALL', 0x901n, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
  }));
  const frame = buildRecordsFrame(901n, 902n, [wall]);
  const plan = new Uint8Array(decode(frame));
  assert.deepEqual(new Uint8Array(decodeView(frame, 'plan')), plan);
  assert.notDeepEqual(new Uint8Array(decodeView(frame, 'spatial')), plan);
  const zs = [...new Set(points(decodeView(frame, 'spatial')).map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 3]);
});

test('spatial decode accepts a YANS semantics reopen frame and keeps the wall height', () => {
  const wall = makeRecord('TCH_WALL', 0x911n, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
  }));
  const frame = buildRecordsFrame(911n, 912n, [wall]);
  // The import pass writes the `YANE` rows; a `.ymodel` reopen stages the same
  // row layout under the `YANS` request magic.
  const yane = extractSemantics(frame);
  const yans = yane.slice(0);
  new DataView(yans).setUint32(0, 0x59414e53, true);
  const plan = new DataView(decode(yans));
  assert.equal(plan.getBigUint64(8, true), 911n);
  assert.equal(plan.getBigUint64(16, true), 912n);
  const result = decodeView(yans, 'spatial');
  const view = new DataView(result);
  assert.equal(view.getBigUint64(8, true), 911n, 'token echoed');
  assert.equal(view.getBigUint64(16, true), 912n, 'generation echoed');
  const zs = [...new Set(points(result).map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 3], 'the reopened spatial wall keeps its world height');
  assert.equal(points(result, 0x911n).length > 8, true);
});

test('spatial view suppresses 2D-only text annotations', () => {
  const wall = makeRecord('TCH_WALL', 0x903n, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
  }));
  const textStream = new BitWriter();
  const text = makeRecord('TCH_TEXT', 0x904n, textWriter({
    className: 'TCH_TEXT', value: '3D LABEL', position: [0, 0, 0],
    height: 2.5, rotation: 0, attachment: 5, text: textStream,
  }), { text: textStream });
  const frame = buildRecordsFrame(903n, 904n, [wall, text]);
  const kinds = entityKinds(decodeView(frame, 'spatial'));
  assert.equal(kinds.get(0x904n), undefined);
  assert.deepEqual(kinds.get(0x903n), [1]);
});

test('spatial view emits curved-wall arcs and vertical end edges', () => {
  const wall = makeRecord('TCH_WALL', 0x905n, wallWriter({
    start: [0, 0, 0], end: [1000, 0, 0], angle: Math.PI / 2,
    left: 100, right: 100, height: 3000,
  }));
  const frame = buildRecordsFrame(905n, 906n, [wall]);
  const result = decodeView(frame, 'spatial');
  const kinds = entityKinds(result);
  assert.deepEqual(kinds.get(0x905n), [2, 2, 2, 2, 1]);
  const zs = [...new Set(points(result).map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 3000]);
});

test('spatial view includes window frames (TCH_WINDOW, not only TCH_OPENING)', () => {
  const wallHandle = 0x900n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [2000, 0, 0], left: 100, right: 100,
    height: 3000, joins: [0, 0, 0, 0], openings: 1,
  }));
  const handles = new BitWriter();
  const window = makeRecord('TCH_WINDOW', 0x907n, openingWriter({
    position: [1000, 0, 0], width: 1000, wall: wallHandle, height: 1500, kind: 2,
    block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
  const frame = buildRecordsFrame(907n, 908n, [wall, window]);
  const result = decodeView(frame, 'spatial');
  const entities = entityKinds(result);
  assert.deepEqual(entities.get(0x907n), [1]);
  const entityPoints = points(result, 0x907n);
  assert.ok(entityPoints.length >= 8);
  assert.deepEqual([...new Set(entityPoints.map(point => point.z))].sort((a, b) => a - b), [0, 1500]);
});

test('spatial view uses embedded DOOR3D/WIN3D wireframes for ordinary openings when block3d is absent', () => {
  for (const [index, kind] of [0, 1].entries()) {
    const handles = new BitWriter();
    const opening = makeRecord('TCH_OPENING', 0x910n + BigInt(index), openingWriter({
      position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
      wall: 0n, kind, block2d: 0n, block3d: 0n, handles,
    }), { handle: handles });
    const frame = buildRecordsFrame(910n + BigInt(index), 920n + BigInt(index), [opening]);
    const result = decodeView(frame, 'spatial');
    const entityPoints = points(result, 0x910n + BigInt(index));
    assert.ok(entityPoints.length > 20, `kind ${kind}`);
    const zs = [...new Set(entityPoints.map(point => point.z))].sort((a, b) => a - b);
    assert.ok(zs[0] >= -1e-6, `kind ${kind}`);
    assert.ok(zs[zs.length - 1] <= 2000 + 1e-6, `kind ${kind}`);
    assert.ok(zs.some(z => Math.abs(z - 2000) < 1e-3), `kind ${kind} reaches opening height`);
  }
});

test('spatial view dispatches dedicated opening kinds natively and marks pending branches', () => {
  for (const [index, kind] of [2, 3, 4, 5, 6, 7].entries()) {
    const handles = new BitWriter();
    const opening = makeRecord('TCH_OPENING', 0x930n + BigInt(index), openingWriter({
      position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
      wall: 0n, kind, block2d: 0n, block3d: 0n, handles,
    }), { handle: handles });
    const frame = buildRecordsFrame(930n + BigInt(index), 940n + BigInt(index), [opening]);
    const result = decodeView(frame, 'spatial');
    const framePoints = points(result, 0x930n + BigInt(index));
    if (kind === 2) {
      assert.ok(diagnostics(result).some(line =>
        line.startsWith('vendor.tch.opening_native_dispatch_pending: 1')));
      assert.ok(framePoints.some(point => Math.abs(point.y - 100) < 1e-6));
      assert.ok(framePoints.some(point => Math.abs(point.y + 100) < 1e-6));
    } else if (kind === 3) {
      assert.equal(framePoints.length, 8);
      assert.ok(framePoints.every(point => point.z === 0));
      assert.ok(framePoints.some(point => Math.abs(point.y - 100) < 1e-6));
      assert.ok(framePoints.some(point => Math.abs(point.y + 100) < 1e-6));
      assert.ok(!diagnostics(result).some(line => line.includes('opening_') && line.includes('pending')));
    } else if (kind === 4) {
      assert.equal(framePoints.length, 0);
      assert.ok(diagnostics(result).some(line =>
        line.startsWith('vendor.tch.opening_bay_wall_missing: 1')));
    } else if (kind === 5) {
      assert.equal(framePoints.length, 0);
      assert.ok(diagnostics(result).some(line =>
        line.startsWith('vendor.tch.opening_band_wall_missing: 1')));
    } else if (kind === 6) {
      assert.equal(framePoints.length, 4);
      assert.ok(framePoints.some(point => Math.abs(point.y - 200 / 6) < 1e-6));
      assert.ok(framePoints.some(point => Math.abs(point.y + 200 / 6) < 1e-6));
      assert.ok(framePoints.every(point => Math.abs(point.z - 2000) < 1e-6));
    } else {
      assert.equal(framePoints.length, 0);
      assert.ok(diagnostics(result).some(line =>
        line.startsWith('vendor.tch.opening_two_door_block_missing: 1')));
    }
  }
});

test('composite openings flatten to leaf opening models for spatial dispatch', () => {
  const leaf = (width: number, kind: number): Record<string, unknown> => ({
    position: { x: 0, y: 0, z: 0 }, width, height: 2, angle: 0,
    thickness: 0.2, mirror: 0, kind, parts: [],
  });
  const group = {
    ...leaf(4, 8),
    parts: [leaf(1.5, 0), leaf(1.5, 1)],
  };
  const models = openingModels(group as never);
  assert.equal(models.length, 2);
  assert.deepEqual(models.map(item => item.kind), [0, 1]);
  assert.deepEqual(models.map(item => item.width), [1.5, 1.5]);
});

test('spatial opening with source block handles marks block reference path pending', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 0x950n, openingWriter({
    position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 0, block2d: 0x2a0n, block3d: 0x2b0n, handles,
  }), { handle: handles });
  const frame = buildRecordsFrame(950n, 960n, [opening]);
  const result = decodeView(frame, 'spatial');
  assert.ok(entityKinds(result).get(0x950n)?.includes(7));
  assert.ok(diagnostics(result).some(line =>
    line.startsWith('vendor.tch.opening_source_block_pending: 1')));
  const projected = decodeView(frame, 'axon');
  assert.ok(entityKinds(projected).get(0x950n)?.includes(7));
  assert.ok(diagnostics(projected).some(line =>
    line.startsWith('vendor.tch.view_opening_source_block_pending: 1')));
});

test('semantics opening refs preserve source block handles for pending detection', () => {
  const model = modelFromSemantics([{
    sourceHandle: 294n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [
        { role: 'block2d', handle: '2a0', kind: 'block' },
        { role: 'block3d', handle: '2b0', kind: 'block' },
      ],
      params: {
        position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
        kind: 0, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  assert.equal(model.openings.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 294n);
  assert.ok(entity);
  const block = entity.primitives.find(item => item.kind === 7);
  assert.ok(block && block.kind === 7);
  assert.equal(block.block, 0x2b0n);
  assert.deepEqual(block.targetSize, { x: 1000, y: 200, z: 2000 });
  assert.equal(block.anchor, 1, 'the real-size 3D block is centred on the opening in XY');
  assert.equal(block.flags, 0);
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_source_block_pending: 1')));
  const projected = renderView(model, { kind: 'axon' });
  const projectedEntity = projected.entities.find(item =>
    item.handle === 294n && item.primitives.some(primitive => primitive.kind === 7));
  assert.ok(projectedEntity);
  const projectedBlock = projectedEntity.primitives.find(item => item.kind === 7);
  assert.ok(projectedBlock && projectedBlock.kind === 7);
  assert.equal(projectedBlock.block, 0x2b0n);
  assert.deepEqual(projectedBlock.targetSize, { x: 1000, y: 200, z: 2000 });
});

test('opening source block reference fits its nominal 3D block and keeps mirror handedness', () => {
  const model = modelFromSemantics([{
    sourceHandle: 302n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block3d', handle: '2b0', kind: 'block' }],
      params: {
        position: [10, 20, 30], width: 1000, thickness: 200, height: 2000,
        kind: 1, mirror: 3, angle: Math.PI / 4, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 302n);
  assert.ok(entity);
  const block = entity.primitives.find(item => item.kind === 7);
  assert.ok(block && block.kind === 7);
  assert.deepEqual(block.targetSize, { x: 1000, y: 200, z: 2000 });
  assert.deepEqual(block.origin, { x: 10, y: 20, z: 30 });
  assert.equal(block.anchor, 1);
  assert.equal(block.flags, 4, 'mirror 3 flips local Y only');
  assert.ok(Math.abs(block.rotation - Math.PI / 4) < 1e-9);
});

test('unit-sized 2D symbol block fallback keeps the affine scale and mirror signs', () => {
  const model = modelFromSemantics([{
    sourceHandle: 313n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block2d', handle: '2a0', kind: 'block' }],
      params: {
        position: [10, 20, 30], width: 1000, thickness: 200, height: 2000,
        kind: 1, mirror: 3, angle: Math.PI / 4, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 313n);
  assert.ok(entity);
  const block = entity.primitives.find(item => item.kind === 5);
  assert.ok(block && block.kind === 5);
  assert.equal(block.block, 0x2a0n);
  assert.deepEqual(block.scale, { x: 1000, y: -200, z: 2000 });
  assert.deepEqual(block.origin, { x: 10, y: 20, z: 30 });
  assert.ok(Math.abs(block.rotation - Math.PI / 4) < 1e-9);
});

test('kind6 opening with block3d emits a fit-scaled primary block', () => {
  const model = modelFromSemantics([{
    sourceHandle: 303n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block3d', handle: '2b0', kind: 'block' }],
      params: {
        position: [0, 0, 0], width: 900, thickness: 180, height: 2100,
        kind: 6, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 303n);
  assert.ok(entity);
  const fits = entity.primitives.filter(primitive => primitive.kind === 7);
  assert.equal(fits.length, 1);
  const fit = fits[0];
  if (fit.kind !== 7) return;
  assert.equal(fit.block, 0x2b0n);
  assert.ok(Math.abs(fit.origin.x) < 1e-6);
  assert.ok(Math.abs(fit.origin.y) < 1e-6);
  assert.ok(Math.abs(fit.origin.z - 2100) < 1e-6);
  assert.deepEqual(fit.targetSize, { x: 900, y: 0, z: 0 });
  assert.equal(fit.anchor, 0);
  assert.equal(fit.flags, 1);
  assert.ok(!result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_3d_block_pending: 1')));
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_source_block_pending: 1')));
});

test('kind7 opening with block3d emits the primary leaf fit and reports the missing leaf', () => {
  const model = modelFromSemantics([{
    sourceHandle: 306n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block3d', handle: '2b0', kind: 'block' }],
      params: {
        position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
        kind: 7, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 306n);
  assert.ok(entity);
  const fits = entity.primitives.filter(primitive => primitive.kind === 7);
  assert.equal(fits.length, 1);
  const fit = fits[0];
  if (fit.kind !== 7) return;
  assert.equal(fit.block, 0x2b0n);
  assert.ok(Math.abs(fit.origin.x) < 1e-6);
  assert.ok(Math.abs(fit.origin.y) < 1e-6);
  assert.ok(Math.abs(fit.origin.z) < 1e-6);
  assert.deepEqual(fit.targetSize, { x: 1000, y: 0, z: 2000 });
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_two_door_block_missing: 1')));
  assert.ok(!result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_3d_block_pending: 1')));
  const view = renderView(model, { kind: 'elevation' });
  const projected = view.entities.find(item =>
    item.handle === 306n && item.primitives.some(primitive => primitive.kind === 5));
  assert.equal(projected, undefined);
  assert.ok(!view.diagnostics.some(item =>
    item.includes('vendor.tch.opening_3d_block_pending: 1')));
});

test('kind7 opening fit block generation stays available regardless of opening angle', () => {
  const model = modelFromSemantics([{
    sourceHandle: 308n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block3d', handle: '2b0', kind: 'block' }],
      params: {
        position: [10, 20, 30], width: 1000, thickness: 200, height: 2000,
        kind: 7, mirror: 0, angle: Math.PI / 2, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 308n);
  assert.ok(entity);
  const fit = entity.primitives.find(primitive => primitive.kind === 7);
  assert.ok(fit && fit.kind === 7);
  assert.equal(fit.rotation, Math.PI / 2);
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_two_door_block_missing: 1')));
});

test('kind7 opening fit block origin follows the mirror mode', () => {
  const model = modelFromSemantics([{
    sourceHandle: 309n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block3d', handle: '2b0', kind: 'block' }],
      params: {
        position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
        kind: 7, mirror: 2, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 309n);
  assert.ok(entity);
  const fit = entity.primitives.find(primitive => primitive.kind === 7);
  assert.ok(fit && fit.kind === 7);
  assert.deepEqual(fit.origin, { x: 0, y: 0, z: 0 });
});

test('kind7 opening with block3d and block2d emits both leaf fit blocks in native order', () => {
  const model = modelFromSemantics([{
    sourceHandle: 312n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [
        { role: 'block2d', handle: '2a0', kind: 'block' },
        { role: 'block3d', handle: '2b0', kind: 'block' },
      ],
      params: {
        position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
        kind: 7, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 312n);
  assert.ok(entity);
  const fits = entity.primitives.filter(primitive => primitive.kind === 7);
  assert.equal(fits.length, 2);
  if (fits[0].kind !== 7 || fits[1].kind !== 7) return;
  assert.equal(fits[0].block, 0x2b0n);
  assert.equal(fits[1].block, 0x2a0n);
  assert.ok(!result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_3d_block_pending: 1')));
  const view = renderView(model, { kind: 'elevation' });
  const projected = view.entities.find(item =>
    item.handle === 312n && item.primitives.some(primitive => primitive.kind === 5));
  assert.equal(projected, undefined);
});

test('kind7 opening with only block2d emits the second leaf fit and reports the missing leaf', () => {
  const model = modelFromSemantics([{
    sourceHandle: 313n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block2d', handle: '2a0', kind: 'block' }],
      params: {
        position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
        kind: 7, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 313n);
  assert.ok(entity);
  const fit = entity.primitives.find(primitive => primitive.kind === 7);
  assert.ok(fit && fit.kind === 7);
  assert.equal(fit.block, 0x2a0n);
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_two_door_block_missing: 1')));
});

test('ordinary opening falls back to block2d when block3d is absent', () => {
  const model = modelFromSemantics([{
    sourceHandle: 314n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block2d', handle: '2a0', kind: 'block' }],
      params: {
        position: [0, 0, 0], width: 900, thickness: 180, height: 2100,
        kind: 0, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 314n);
  assert.ok(entity);
  const block = entity.primitives.find(item => item.kind === 5);
  assert.ok(block && block.kind === 5);
  assert.equal(block.block, 0x2a0n);
  assert.deepEqual(block.scale, { x: 900, y: 180, z: 2100 });
  const view = renderView(model, { kind: 'elevation' });
  const projected = view.entities.find(item =>
    item.handle === 314n && item.primitives.some(primitive => primitive.kind === 5));
  assert.ok(projected);
  const projectedBlock = projected.primitives.find(item => item.kind === 5);
  assert.ok(projectedBlock && projectedBlock.kind === 5);
  assert.equal(projectedBlock.block, 0x2a0n);
});

test('opening source block falls back when thickness is unavailable', () => {
  const model = modelFromSemantics([{
    sourceHandle: 304n,
    row: {
      status: 'ok', class: 'TCH_OPENING', units: { scale: 1 },
      refs: [{ role: 'block3d', handle: '2b0', kind: 'block' }],
      params: {
        position: [0, 0, 0], width: 1000, thickness: 0, height: 2000,
        kind: 0, mirror: 0, angle: 0, segments: [], parts: [],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 304n);
  assert.ok(entity);
  assert.ok(!entity.primitives.some(item => item.kind === 5));
  assert.ok(entity.primitives.some(item => item.kind === 1));
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.opening_source_block_pending: 1')));
});

test('kind7 plan emits the native two-leaf lines and swing arcs', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 316n, openingWriter({
    position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 7, block2d: 0x2a0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(316n, 317n, [opening]), 'plan');
  const kinds = entityKinds(result).get(316n) ?? [];
  assert.ok(kinds.includes(0));
  assert.ok(kinds.includes(2));
  assert.ok(!kinds.includes(5));
  assert.ok(diagnostics(result).some(item =>
    item.includes('vendor.tch.opening_twodoor_symbols: 1')));
});

test('kind6 plan emits the native door/window band and swing arc', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 317n, openingWriter({
    position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 6, block2d: 0x2a0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(317n, 318n, [opening]), 'plan');
  const kinds = entityKinds(result).get(317n) ?? [];
  assert.ok(kinds.includes(1));
  assert.ok(!kinds.includes(5));
  assert.ok(diagnostics(result).some(item =>
    item.includes('vendor.tch.opening_doorwin_symbols: 1')));
});

test('kind3 plan draws no symbol and kind4 plan is explicitly pending', () => {
  for (const kind of [3, 4]) {
    const handles = new BitWriter();
    const handle = BigInt(0x3a0 + kind);
    const opening = makeRecord('TCH_OPENING', handle, openingWriter({
      position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
      wall: 0n, kind, block2d: 0x2a0n, block3d: 0n, handles,
    }), { handle: handles });
    const result = decodeView(buildRecordsFrame(400n + BigInt(kind), 500n + BigInt(kind), [opening]), 'plan');
    const kinds = entityKinds(result).get(handle) ?? [];
    assert.equal(kinds.length, 0, `kind ${kind}`);
    assert.ok(!kinds.includes(5), `kind ${kind}`);
    if (kind === 3) {
      assert.ok(diagnostics(result).some(item =>
        item.includes('vendor.tch.opening_arc_window_2d_no_geometry: 1')), `kind ${kind}`);
    } else {
      assert.ok(diagnostics(result).some(item =>
        item.includes('vendor.tch.opening_bay_style_unsupported: 1')), `kind ${kind}`);
    }
  }
});

test('MVInsert selects 2D/3D block handles with fallback', () => {
  const data = {
    version: 1, viewKind: 1,
    block2d: 0x10n, block3d: 0x20n,
    origin: { x: 1, y: 2, z: 3 },
    scale: { x: 4, y: 5, z: 6 }, rotation: 0.5, scaleValue: 4,
  };
  const plan = mvInsertPrimitives(data);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].kind === 5 ? plan[0].block : 0n, 0x10n);
  const view = mvInsertViewPrimitive(data);
  assert.ok(view && view.kind === 5);
  assert.equal(view.block, 0x20n);
  assert.deepEqual(view.scale, { x: 4, y: 5, z: 6 });
  const no3d = { ...data, block3d: 0n };
  assert.equal(mvInsertViewPrimitive(no3d)?.kind === 5 ? mvInsertViewPrimitive(no3d)?.block : 0n, 0x10n);
  const no2d = { ...data, block2d: 0n };
  assert.equal(mvInsertPrimitives(no2d)[0].kind === 5 ? mvInsertPrimitives(no2d)[0].block : 0n, 0x20n);
  const noBlocks = { ...data, block2d: 0n, block3d: 0n };
  assert.equal(mvInsertPrimitives(noBlocks).length, 0);
  assert.equal(mvInsertViewPrimitive(noBlocks), null);
});

test('semantics MVInsert refs restore and render the 3D block in views', () => {
  const model = modelFromSemantics([{
    sourceHandle: 311n,
    row: {
      status: 'ok', class: 'TCH_MVINSERT', units: { scale: 1 },
      refs: [
        { role: 'block2d', handle: '10', kind: 'block' },
        { role: 'block3d', handle: '20', kind: 'block' },
      ],
      params: {
        viewKind: 1, origin: [1, 2, 3], scale: [4, 5, 6], rotation: 0.5,
      },
    },
  }] as never);
  assert.equal(model.mvinserts.length, 1);
  const view = renderView(model, { kind: 'elevation' });
  const entity = view.entities.find(item => item.handle === 311n);
  assert.ok(entity);
  const block = entity.primitives.find(item => item.kind === 5);
  assert.ok(block && block.kind === 5);
  assert.equal(block.block, 0x20n);
  assert.deepEqual(block.origin, { x: 1, y: 2, z: 3 });
  assert.deepEqual(block.scale, { x: 4, y: 5, z: 6 });
  const spatial = renderSpatial(model);
  const spatialEntity = spatial.entities.find(item => item.handle === 311n);
  assert.ok(spatialEntity);
  const spatialBlock = spatialEntity.primitives.find(item => item.kind === 5);
  assert.ok(spatialBlock && spatialBlock.kind === 5);
  assert.equal(spatialBlock.block, 0x20n);
});

test('projected opening frame includes thickness depth in axon', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 0x951n, openingWriter({
    position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 2, block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(951n, 961n, [opening]), 'axon');
  assert.ok(points(result, 0x951n).length >= 20);
});

test('projected kind7 opening marks missing block extents pending in axon', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 0x953n, openingWriter({
    position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 7, block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(953n, 963n, [opening]), 'axon');
  assert.equal(points(result, 0x953n).length, 0);
  assert.ok(diagnostics(result).some(item =>
    item.includes('vendor.tch.opening_two_door_block_missing: 1')));
});

test('openingFrameSegments rotates the depth frame around the opening angle', () => {
  const segments = openingFrameSegments({
    position: { x: 0, y: 0, z: 100 },
    width: 1000, height: 2000, angle: Math.PI / 2,
    thickness: 200, kind: 2,
  });
  const all = segments.flat();
  const xs = all.map(point => point.x);
  const ys = all.map(point => point.y);
  const zs = all.map(point => point.z);
  assert.equal(Math.round(Math.min(...xs)), -100);
  assert.equal(Math.round(Math.max(...xs)), 100);
  assert.equal(Math.round(Math.min(...ys)), -500);
  assert.equal(Math.round(Math.max(...ys)), 500);
  assert.equal(Math.min(...zs), 100);
  assert.equal(Math.max(...zs), 2100);
});

test('openingFrameSegments falls back to one rectangle without thickness', () => {
  const segments = openingFrameSegments({
    position: { x: 0, y: 0, z: 0 },
    width: 1000, height: 2000, angle: 0,
    thickness: 0, kind: 7,
  });
  assert.equal(segments.length, 4);
  const zs = [...new Set(segments.flat().map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 2000]);
});

test('spatial kind7 without block handles stays empty and pending', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 0x952n, openingWriter({
    position: [0, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 7, block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(952n, 962n, [opening]), 'spatial');
  assert.equal(points(result, 0x952n).length, 0);
  assert.ok(diagnostics(result).some(item =>
    item.includes('vendor.tch.opening_two_door_block_missing: 1')));
});

test('semantics reopen restores SumpPit, all WaterTank shapes and MVInsert views', () => {
  const tankDimensions = {
    highLine: 2, lowLine: 0.5, holeWidth: 0.8, sleeperWidth: 0.1,
    height: 2.5, length: 3, width: 2, rotation: 0,
    overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0.2,
  };
  const tankRow = (shapeType: number) => ({
    status: 'ok', class: 'TCH_WATERTANK',
    units: { scale: 100 }, refs: [],
    params: {
      points: Array.from({ length: 7 }, () => [0, 0, 0]),
      shapeType, showType: 0, dimensions: tankDimensions,
    },
  });
  const rows = [
    { sourceHandle: 1n, row: tankRow(0) },
    { sourceHandle: 2n, row: tankRow(2) },
    {
      sourceHandle: 3n,
      row: {
        status: 'ok', class: 'TCH_SUMPPIT', units: { scale: 100 }, refs: [],
        params: { position: [0, 0, 0], viewType: 0, length: 10, width: 20, height: 30 },
      },
    },
    {
      sourceHandle: 4n,
      row: {
        status: 'ok', class: 'TCH_MVINSERT', units: { scale: 100 }, refs: [],
        params: { viewKind: 1, origin: [0, 0, 0], scale: [1, 1, 1], rotation: 0 },
      },
    },
  ] as never;
  const model = modelFromSemantics(rows);
  assert.equal(model.watertanks.length, 2);
  assert.deepEqual(model.watertanks.map(item => item.data.shapeType), [0, 2]);
  assert.equal(model.sumppits.length, 1);
  assert.equal(model.mvinserts.length, 1);
  const elevation = renderView(model, { kind: 'elevation' });
  assert.ok(elevation.entities.some(entity => entity.handle === 1n));
  assert.ok(elevation.entities.some(entity => entity.handle === 2n));
  assert.ok(elevation.entities.some(entity => entity.handle === 3n));
});

test('elevation/axon render curved walls as projected wall bands', () => {
  const wall = {
    start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 },
    left: 10, right: 10, height: 300, angle: 0.4, length: 100,
    joins: [0, 0, 0, 0], openings: 0, material: 0, insulation: 0, scale: 100,
  };
  const model = {
    walls: [], curvedWalls: [{ handle: 7n, data: wall }],
    columns: [], openings: [], mvinserts: [], slabs: [], vertslabs: [],
    rails: [], steps: [], balconies: [], handrails: [], watertanks: [],
    sumppits: [], ceilingscreens: [], diagnostics: [],
  } as unknown as Model;
  for (const kind of ['elevation', 'axon'] as const) {
    const result = renderView(model, { kind });
    const entity = result.entities.find(item => item.handle === 7n);
    assert.ok(entity, kind);
    const primitives = entity?.primitives ?? [];
    assert.ok(primitives.some(primitive =>
      primitive.kind === 1 && primitive.points.length > 20), kind);
  }
});

test('pipes and ducts contribute tube wireframes to spatial and projected views', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], diagnostics: [],
    pipes: [{
      handle: 10n,
      data: {
        start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 0 },
        sweep: 0, riserRadius: 5, diameter: 0, scale: 1,
        label: false, labelX: 0, labelY: 0, labelHeight: 0,
        labelPrefix: '', labelSuffix: '', visibleMiddle: 0, visibleLength: 0,
        width: 0, bendRatio: 1, doubleLine: false,
      },
    }],
    ducts: [{
      handle: 11n,
      data: {
        start: { x: 0, y: 20, z: 0 }, end: { x: 100, y: 20, z: 50 },
        width: 20,
      },
    }],
  } as unknown as Model;
  const spatial = renderSpatial(model);
  for (const handle of [10n, 11n]) {
    const entity = spatial.entities.find(item => item.handle === handle);
    assert.ok(entity, `spatial ${handle}`);
    assert.ok(entity?.primitives.some(primitive =>
      primitive.kind === 1 && primitive.points.length > 8), `spatial ${handle}`);
  }
  for (const kind of ['elevation', 'axon'] as const) {
    const view = renderView(model, { kind });
    for (const handle of [10n, 11n]) {
      const entity = view.entities.find(item => item.handle === handle);
      assert.ok(entity, `${kind} ${handle}`);
      assert.ok(entity?.primitives.some(primitive =>
        primitive.kind === 1 && primitive.points.length >= 4), `${kind} ${handle}`);
    }
  }
  const reopened = modelFromSemantics([
    {
      sourceHandle: 12n,
      row: {
        status: 'ok', class: 'TCH_PIPE', units: { scale: 1 }, refs: [],
        params: { start: [0, 0, 0], end: [100, 0, 0], riserRadius: 5 },
      },
    },
    {
      sourceHandle: 13n,
      row: {
        status: 'ok', class: 'TCH_DBHVACDUCT', units: {}, refs: [],
        params: { start: [0, 20, 0], end: [100, 20, 50], width: 20 },
      },
    },
  ] as never);
  assert.equal(reopened.pipes.length, 1);
  assert.equal(reopened.ducts.length, 1);
});

test('roof edge networks and structural beams project to non-plan views', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    diagnostics: [],
    roofs: [{
      handle: 20n,
      data: {
        version: 2, slope: 0, scale: 1, roofBase: null,
        edges: [
          { point: { x: 0, y: 0, z: 0 }, slope: 0 },
          { point: { x: 100, y: 0, z: 0 }, slope: 0 },
          { point: { x: 50, y: 50, z: 0 }, slope: 0 },
        ],
      },
    }],
    beams: [{
      handle: 21n,
      data: { start: { x: 0, y: 50, z: 100 }, end: { x: 200, y: 50, z: 100 }, scale: 1 },
    }],
  } as unknown as Model;
  const spatial = renderSpatial(model);
  for (const handle of [20n, 21n]) {
    const entity = spatial.entities.find(item => item.handle === handle);
    assert.ok(entity, `spatial ${handle}`);
    const minimumPoints = handle === 21n ? 2 : 4;
    assert.ok(entity?.primitives.some(primitive =>
      primitive.kind === 1 && primitive.points.length >= minimumPoints), `spatial ${handle}`);
  }
  for (const kind of ['elevation', 'axon'] as const) {
    const view = renderView(model, { kind });
    for (const handle of [20n, 21n]) {
      assert.ok(view.entities.some(entity => entity.handle === handle), `${kind} ${handle}`);
    }
  }
  const reopened = modelFromSemantics([
    {
      sourceHandle: 22n,
      row: {
        status: 'ok', class: 'TCH_SLOPEROOF', units: { scale: 1 }, refs: [],
        params: {
          slope: 0,
          edges: [
            { point: [0, 0, 0], slope: 0 },
            { point: [100, 0, 0], slope: 0 },
            { point: [50, 50, 0], slope: 0 },
          ],
        },
      },
    },
    {
      sourceHandle: 23n,
      row: {
        status: 'ok', class: 'TCH_STRUBEAM', units: { scale: 1 }, refs: [],
        params: { start: [0, 50, 100], end: [200, 50, 100] },
      },
    },
  ] as never);
  assert.equal(reopened.roofs.length, 1);
  assert.equal(reopened.beams.length, 1);
});

test('handrail spatial uses native width/height profile and alignment', () => {
  const model = modelFromSemantics([{
    sourceHandle: 281n,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type: 1, closed: false, width: 1000, thickness: 0, height: 100,
        alignment: 0, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 3000, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  assert.equal(model.handrails.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 281n);
  assert.ok(entity);
  const points = entity.primitives.flatMap(item => item.kind === 1 ? item.points : []);
  assert.ok(points.length > 0);
  const ys = points.map(point => point.y);
  const zs = points.map(point => point.z);
  assert.ok(Math.abs(Math.min(...ys) + 500) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 500) < 1e-6);
  assert.ok(Math.abs(Math.min(...zs)) < 1e-6);
  assert.ok(Math.abs(Math.max(...zs) - 100) < 1e-6);
});

test('handrail projected view uses the profile wireframe height range', () => {
  const model = modelFromSemantics([{
    sourceHandle: 288n,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type: 1, closed: false, width: 1000, thickness: 0, height: 100,
        alignment: 0, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 3000, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const view = renderView(model, { kind: 'elevation' });
  const entity = view.entities.find(item => item.handle === 288n);
  assert.ok(entity);
  const line = entity.primitives.find(item => item.kind === 1);
  assert.ok(line && line.kind === 1);
  const ys = line.points.map(point => point.y);
  assert.ok(Math.abs(Math.min(...ys)) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 100) < 1e-6);
});

test('handrail spatial builds type2 thickness band and type3 circular profile', () => {
  const row = (type: number, handle: bigint) => ({
    sourceHandle: handle,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type, closed: false, width: 100, thickness: 20, height: 100,
        alignment: 0, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 1000, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  });
  const model = modelFromSemantics([row(2, 289n), row(3, 290n)] as never);
  const result = renderSpatial(model);
  for (const [handle, minZ, maxZ, tolerance] of
    [[289n, 80, 100, 1e-6], [290n, 0, 100, 0.5]] as const) {
    const entity = result.entities.find(item => item.handle === handle);
    assert.ok(entity);
    const zs = entity.primitives.flatMap(item => item.kind === 1 ? item.points : [])
      .map(point => point.z);
    assert.ok(zs.length > 0);
    assert.ok(Math.abs(Math.min(...zs) - minZ) < tolerance);
    assert.ok(Math.abs(Math.max(...zs) - maxZ) < tolerance);
  }
});

test('handrail spatial samples a sweep-angle arc path', () => {
  const model = modelFromSemantics([{
    sourceHandle: 291n,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type: 1, closed: false, width: 100, thickness: 0, height: 100,
        alignment: 0, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0.5 },
          { x: 200, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 291n);
  assert.ok(entity);
  assert.equal(entity.primitives.length, 12);
  const points = entity.primitives.flatMap(item => item.kind === 1 ? item.points : []);
  assert.ok(points.length >= 40);
  const zs = points.map(point => point.z);
  assert.ok(Math.abs(Math.min(...zs)) < 1e-6);
  assert.ok(Math.abs(Math.max(...zs) - 100) < 1e-6);
});

test('closed handrail path does not duplicate the seam ring', () => {
  const model = modelFromSemantics([{
    sourceHandle: 292n,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type: 1, closed: true, width: 100, thickness: 0, height: 100,
        alignment: 0, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 1000, y: 0, z: 0, sweepAngle: 0 },
          { x: 1000, y: 1000, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 292n);
  assert.ok(entity);
  assert.equal(entity.primitives.length, 12);
  assert.ok(entity.primitives.every(item => item.kind === 1 && item.points.length === 8));
});

test('handrail spatial reports a line fallback for unsupported profile type', () => {
  const model = modelFromSemantics([{
    sourceHandle: 297n,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type: 0, closed: false, width: 100, thickness: 0, height: 100,
        alignment: 0, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  assert.ok(!result.entities.some(entity => entity.handle === 297n));
  assert.ok(result.diagnostics.some(item =>
    item.includes('handrail_spatial: handrail_profile_unsupported=1')));
});

test('handrail spatial respects left and right alignment offsets', () => {
  const row = (alignment: number, handle: bigint) => ({
    sourceHandle: handle,
    row: {
      status: 'ok', class: 'TCH_HANDRAIL', units: { scale: 1 }, refs: [],
      params: {
        type: 1, closed: false, width: 100, thickness: 0, height: 100,
        alignment, flags: 2,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  });
  const result = renderSpatial(modelFromSemantics([row(1, 298n), row(2, 299n)] as never));
  const ranges = new Map<bigint, [number, number]>();
  for (const handle of [298n, 299n]) {
    const entity = result.entities.find(item => item.handle === handle);
    assert.ok(entity);
    const ys = entity.primitives.flatMap(item => item.kind === 1 ? item.points : [])
      .map(point => point.y);
    ranges.set(handle, [Math.min(...ys), Math.max(...ys)]);
  }
  assert.deepEqual(ranges.get(298n), [-100, 0]);
  assert.deepEqual(ranges.get(299n), [0, 100]);
});

test('rail spatial expands native unit block array along a straight run', () => {
  const model = modelFromSemantics([{
    sourceHandle: 283n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 },
      refs: [{ role: 'unit-id', handle: '270', kind: 'block' }],
      params: {
        closed: false, unitWidth: 100, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  assert.equal(model.rails.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 283n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 5);
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks.map(item => item.kind === 5 ? item.block : 0n), [0x270n, 0x270n, 0x270n]);
  assert.deepEqual(blocks.map(item => item.kind === 5 ? item.origin.x : 0), [50, 150, 250]);
});

test('rail spatial expands unit blocks along a closed path including the closing segment', () => {
  const model = modelFromSemantics([{
    sourceHandle: 293n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 },
      refs: [{ role: 'unit-id', handle: '270', kind: 'block' }],
      params: {
        closed: true, unitWidth: 100, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 300, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 293n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 5);
  assert.equal(blocks.length, 10);
  assert.ok(blocks.every(item => item.kind === 5 && item.block === 0x270n));
});

test('rail spatial samples native unit block array along a sweep-angle arc', () => {
  const model = modelFromSemantics([{
    sourceHandle: 284n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 },
      refs: [{ role: 'unit-id', handle: '270', kind: 'block' }],
      params: {
        closed: false, unitWidth: 50, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0.5 },
          { x: 100, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  assert.equal(model.rails.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 284n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 5);
  assert.equal(blocks.length, 2);
  assert.ok(blocks.every(item => item.kind === 5 && item.block === 0x270n));
});

test('rail spatial emits affine blocks with slope shear', () => {
  const model = modelFromSemantics([{
    sourceHandle: 286n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 },
      refs: [{ role: 'unit-id', handle: '270', kind: 'block' }],
      params: {
        closed: false, unitWidth: 100, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 100, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 286n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 6);
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks.map(item => item.kind === 6 ? item.origin.x : -1), [50, 150, 250]);
  for (const block of blocks) {
    if (block.kind !== 6) continue;
    assert.equal(block.block, 0x270n);
    assert.ok(Math.abs(block.xAxis.x - 1) < 1e-9);
    assert.ok(Math.abs(block.xAxis.y) < 1e-9);
    assert.ok(Math.abs(block.xAxis.z - 1 / 3) < 1e-9);
    assert.deepEqual(block.yAxis, { x: 0, y: 1, z: 0 });
    assert.deepEqual(block.zAxis, { x: 0, y: 0, z: 1 });
  }
  assert.ok(!result.diagnostics.some(item => item.includes('slope_shear_pending')));
});

test('rail plan and projected views emit affine blocks for sloping runs', () => {
  const reasons = new Map<string, number>();
  const primitives = railPrimitives({
    version: 1, closed: false, unitWidth: 100, initDist: 0, flags: 4,
    unitId: 0x270n, scale: 1,
    vertices: [
      { x: 0, y: 0, z: 0, sweepAngle: 0 },
      { x: 300, y: 0, z: 100, sweepAngle: 0 },
    ],
  }, reasons);
  assert.ok(!reasons.has('vendor.tch.rail_slope_pending'));
  assert.equal(primitives.length, 3);
  assert.ok(primitives.every(item => item.kind === 6));
  assert.ok(primitives.every(item => item.kind === 6 &&
    Math.abs(item.xAxis.z - 1 / 3) < 1e-9));
  const model = modelFromSemantics([{
    sourceHandle: 300n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 },
      refs: [{ role: 'unit-id', handle: '270', kind: 'block' }],
      params: {
        closed: false, unitWidth: 100, initDist: 0, flags: 4,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 100, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const view = renderView(model, { kind: 'elevation' });
  const projected = view.entities.find(item => item.handle === 300n);
  assert.ok(projected);
  assert.equal(projected.primitives.length, 3);
  assert.ok(projected.primitives.every(item => item.kind === 6));
  assert.ok(!view.diagnostics.some(item => item.includes('view_rail_slope_pending')));
});

test('generated native-view fixture inputs remain available for iteration', () => {
  const generatedDir = new URL('../fixtures/generated/', import.meta.url);
  const frameCount = fs.readdirSync(generatedDir)
    .filter(name => name.endsWith('.frames.txt')).length;
  assert.ok(frameCount >= 40, `expected at least 40 generated frames, got ${frameCount}`);
  for (const file of [
    'base14_3ents.frames.txt',
    'base6_3ents.frames.txt',
    'base14_text.frames.txt',
    'base14_sumppit.frames.txt',
    'base14_sumppit_pump.frames.txt',
    'base14_sumppit_pump_views.frames.txt',
    'base14_sumppit_cover1.frames.txt',
    'base14_sumppit_cover2.frames.txt',
    'base14_sumppit_rot.frames.txt',
    'base14_sumppit_water.frames.txt',
    'base14_watertank.frames.txt',
    'base14_watertank_shape0_sect.frames.txt',
    'base14_watertank_views.frames.txt',
    'base14_watertank_sleeper1.frames.txt',
    'base14_watertank_holerect.frames.txt',
    'base14_watertank_type2.frames.txt',
    'base14_watertank_rot.frames.txt',
    'base14_watertank_inlets.frames.txt',
    'base14_ceilingscreen.frames.txt',
    'base14_ceilingscreen_arc.frames.txt',
    'base14_pipebase.frames.txt',
    'base14_estrm.frames.txt',
  ]) {
    assert.ok(fs.existsSync(new URL(`../fixtures/generated/${file}`, import.meta.url)), file);
  }
});

test('rail plan primitives expand the native unit block array', () => {
  const primitives = railPrimitives({
    version: 1, closed: false, unitWidth: 100, initDist: 0, flags: 5,
    unitId: 0x270n, scale: 1,
    vertices: [
      { x: 0, y: 0, z: 0, sweepAngle: 0 },
      { x: 300, y: 0, z: 0, sweepAngle: 0 },
    ],
  }, new Map());
  assert.equal(primitives.length, 3);
  assert.deepEqual(
    primitives.map(item => item.kind === 5 ? item.origin.x : -1),
    [0, 100, 200],
  );
  assert.ok(primitives.every(item => item.kind === 5 && item.block === 0x270n));
});

test('rail plan fallback reports unresolved unit-id in diagnostics', () => {
  const reasons = new Map<string, number>();
  const primitives = railPrimitives({
    version: 1, closed: false, unitWidth: 100, initDist: 0, flags: 4,
    unitId: 0n, scale: 1,
    vertices: [
      { x: 0, y: 0, z: 0, sweepAngle: 0 },
      { x: 300, y: 0, z: 0, sweepAngle: 0 },
    ],
  }, reasons);
  assert.ok(primitives.length > 0);
  assert.equal(reasons.get('vendor.tch.rail_unit_unresolved'), 1);
});

test('rail plan blocks include the closing segment of a closed path', () => {
  const reasons = new Map<string, number>();
  const primitives = railPrimitives({
    version: 1, closed: true, unitWidth: 100, initDist: 0, flags: 4,
    unitId: 0x270n, scale: 1,
    vertices: [
      { x: 0, y: 0, z: 0, sweepAngle: 0 },
      { x: 300, y: 0, z: 0, sweepAngle: 0 },
      { x: 300, y: 300, z: 0, sweepAngle: 0 },
    ],
  }, reasons);
  assert.equal(primitives.length, 10);
  assert.ok(primitives.every(item => item.kind === 5 && item.block === 0x270n));
});

test('rail block array honors AutoExpand and LeftAlign together', () => {
  const primitives = railPrimitives({
    version: 1, closed: false, unitWidth: 100, initDist: 0, flags: 7,
    unitId: 0x270n, scale: 1,
    vertices: [
      { x: 0, y: 0, z: 0, sweepAngle: 0 },
      { x: 250, y: 0, z: 0, sweepAngle: 0 },
    ],
  }, new Map());
  assert.equal(primitives.length, 3);
  const xs = primitives.map(item => item.kind === 5 ? item.origin.x : -1);
  assert.ok(Math.abs(xs[0]) < 1e-6);
  assert.ok(Math.abs(xs[1] - 250 / 3) < 1e-6);
  assert.ok(Math.abs(xs[2] - 500 / 3) < 1e-6);
  assert.ok(primitives.every(item => item.kind === 5 &&
    Math.abs(item.scale.x - 250 / 300) < 1e-6));
});

test('rail projected view emits native unit block placements', () => {
  const model = modelFromSemantics([{
    sourceHandle: 287n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 },
      refs: [{ role: 'unit-id', handle: '270', kind: 'block' }],
      params: {
        closed: false, unitWidth: 100, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const view = renderView(model, { kind: 'elevation' });
  const entity = view.entities.find(item => item.handle === 287n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 5);
  assert.equal(blocks.length, 3);
  assert.ok(blocks.every(item => item.kind === 5 && item.block === 0x270n));
});

test('rail projected view reports line fallback when the unit-id is missing', () => {
  const model = modelFromSemantics([{
    sourceHandle: 296n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 }, refs: [],
      params: {
        closed: false, unitWidth: 100, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const view = renderView(model, { kind: 'elevation' });
  assert.ok(view.entities.some(item => item.handle === 296n));
  assert.ok(view.diagnostics.some(item =>
    item.includes('vendor.tch.view_rail_fallback: 1')));
});

test('rail record handle stream restores the unit block id', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1); // path version
  main.byte(0); // open
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [300, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitDouble(100); // unitWidth
  main.bitDouble(0); // initDist
  main.byte(0); // flags
  const handles = new BitWriter();
  writeAbsoluteHandle(handles, 0x54n);
  writeAbsoluteHandle(handles, 0x270n);
  const record = makeRecord('TCH_RAIL', 0x90fn, main, { dwgVersion: 1015, handle: handles });
  const frame = buildRecordsFrame(916n, 917n, [record]);
  const view = new DataView(frame);
  const model = modelFromRecords(parseRecords(view, 28, view.getUint32(24, true)));
  assert.equal(model.rails.length, 1);
  assert.equal(model.rails[0].data.unitId, 0x270n);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 0x90fn);
  assert.ok(entity);
  assert.equal(entity.primitives.filter(item => item.kind === 5).length, 3);
});

test('rail spatial marks records without a unit block id as unresolved fallback', () => {
  const model = modelFromSemantics([{
    sourceHandle: 295n,
    row: {
      status: 'ok', class: 'TCH_RAIL', units: { scale: 1 }, refs: [],
      params: {
        closed: false, unitWidth: 100, initDist: 0, flags: 0,
        vertices: [
          { x: 0, y: 0, z: 0, sweepAngle: 0 },
          { x: 300, y: 0, z: 0, sweepAngle: 0 },
        ],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  assert.ok(result.entities.some(entity => entity.handle === 295n));
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.rail_spatial: unit_id_unresolved=1')));
});

test('duct spatial uses rectangular width/height and normal orientation', () => {
  const model = modelFromSemantics([{
    sourceHandle: 280n,
    row: {
      status: 'ok', class: 'TCH_DBHVACDUCT', units: {}, refs: [],
      params: {
        start: [0, 0, 0], end: [100, 0, 0], width: 20, height: 10,
        ductType: 1, sectionType: 0, bulge: 0, normal: [0, 0, 1],
      },
    },
  }] as never);
  assert.equal(model.ducts.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 280n);
  assert.ok(entity);
  const line = entity.primitives.find(item => item.kind === 1);
  assert.ok(line && line.kind === 1);
  const ys = line.points.map(point => point.y);
  const zs = line.points.map(point => point.z);
  assert.ok(Math.abs(Math.min(...ys) + 10) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 10) < 1e-6);
  assert.ok(Math.abs(Math.min(...zs) + 5) < 1e-6);
  assert.ok(Math.abs(Math.max(...zs) - 5) < 1e-6);
});

test('duct spatial samples bulge arcs and circular sections', () => {
  const model = modelFromSemantics([{
    sourceHandle: 282n,
    row: {
      status: 'ok', class: 'TCH_DBHVACDUCT', units: {}, refs: [],
      params: {
        start: [0, 0, 0], end: [100, 0, 0], width: 20, height: 10,
        ductType: 2, sectionType: 1, bulge: 0.5, normal: [0, 0, 1],
      },
    },
  }] as never);
  assert.equal(model.ducts.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 282n);
  assert.ok(entity);
  const line = entity.primitives.find(item => item.kind === 1);
  assert.ok(line && line.kind === 1);
  assert.ok(line.points.length > 200);
});

test('structural floor slabs and section stairs project in non-plan views', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    roofs: [], beams: [], diagnostics: [],
    struSlabs: [{
      handle: 30n,
      data: {
        points: [
          { x: 0, y: 0, z: 100 }, { x: 100, y: 0, z: 100 },
          { x: 100, y: 100, z: 100 }, { x: 0, y: 100, z: 100 },
        ],
        bulges: [0, 0, 0, 0], scale: 1,
      },
    }],
    struSectStairs: [{
      handle: 31n,
      data: {
        start: { x: 0, y: 0, z: 100 }, end: { x: 100, y: 200, z: 300 },
        version: 2, scale: 1,
      },
    }],
  } as unknown as Model;
  const spatial = renderSpatial(model);
  for (const handle of [30n, 31n]) {
    assert.ok(spatial.entities.some(entity => entity.handle === handle), `spatial ${handle}`);
  }
  for (const kind of ['elevation', 'axon'] as const) {
    const view = renderView(model, { kind });
    for (const handle of [30n, 31n]) {
      assert.ok(view.entities.some(entity => entity.handle === handle), `${kind} ${handle}`);
    }
  }
  const reopened = modelFromSemantics([
    {
      sourceHandle: 32n,
      row: {
        status: 'ok', class: 'TCH_STRU_FLOORSLAB', units: { scale: 1 }, refs: [],
        params: {
          points: [[0, 0, 100], [100, 0, 100], [100, 100, 100]],
          bulges: [0, 0, 0],
        },
      },
    },
    {
      sourceHandle: 33n,
      row: {
        status: 'ok', class: 'TCH_STRUSECTSTAIR', units: { scale: 1 }, refs: [],
        params: { start: [0, 0, 100], end: [100, 200, 300] },
      },
    },
  ] as never);
  assert.equal(reopened.struSlabs.length, 1);
  assert.equal(reopened.struSectStairs.length, 1);
});

test('cable trenches contribute tube wireframes to non-plan views', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    roofs: [], beams: [], struSlabs: [], struSectStairs: [], diagnostics: [],
    trenches: [{
      handle: 40n,
      data: {
        start: { x: 0, y: 0, z: 0 }, end: { x: 200, y: 0, z: 0 },
        width: 40, version: 1, scale: 1,
      },
    }],
  } as unknown as Model;
  const spatial = renderSpatial(model);
  assert.ok(spatial.entities.some(entity => entity.handle === 40n));
  const elevation = renderView(model, { kind: 'elevation' });
  assert.ok(elevation.entities.some(entity => entity.handle === 40n));
  const reopened = modelFromSemantics([{
    sourceHandle: 41n,
    row: {
      status: 'ok', class: 'TCH_TRENCH', units: { scale: 1 }, refs: [],
      params: { start: [0, 0, 0], end: [200, 0, 0], width: 40 },
    },
  }] as never);
  assert.equal(reopened.trenches.length, 1);
});

test('equipment 3D blocks are emitted in non-plan views', () => {
  const model = modelFromSemantics([{
    sourceHandle: 50n,
    row: {
      status: 'ok', class: 'TCH_HEQUIPMENT', source: {}, units: {}, refs: [],
      params: {
        location: [0, 0, 0], point2: [0, 0, 0], point3: [0, 0, 0],
        direction: [1, 0, 0], block2d: '1', block3d: '2',
        sizeX: 10, sizeY: 20, sizeZ: 30, flags: 0,
      },
    },
  }] as never);
  assert.equal(model.equipmentViews.length, 1);
  for (const [kind, result] of [
    ['elevation', renderView(model, { kind: 'elevation' })],
    ['axon', renderView(model, { kind: 'axon' })],
  ] as const) {
    const entity = result.entities.find(item => item.handle === 50n);
    assert.ok(entity, kind);
    assert.equal(entity?.primitives[0].kind, 5);
    assert.equal(entity?.primitives[0].block, 2n);
  }
  const spatial = renderSpatial(model);
  const entity = spatial.entities.find(item => item.handle === 50n);
  assert.ok(entity);
  assert.equal(entity?.primitives[0].kind, 5);
  assert.equal(entity?.primitives[0].block, 2n);
});

test('pool, well and fire-extinguisher markers project in non-plan views', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 60n,
      row: {
        status: 'ok', class: 'TCH_POOL', units: { scale: 1 }, refs: [],
        params: { point: [0, 0, 0], width: 40, height: 20 },
      },
    },
    {
      sourceHandle: 61n,
      row: {
        status: 'ok', class: 'TCH_WELL', units: { scale: 1 }, refs: [],
        params: { point: [100, 100, 0], radius: 15, label: 'W1' },
      },
    },
    {
      sourceHandle: 62n,
      row: {
        status: 'ok', class: 'TCH_FIRE_EXTINGUISHER',
        source: { tch_base: 14 }, units: { scale: 1 }, refs: [],
        params: {
          point1: [0, 0, 0], point2: [200, 200, 0], vector: [0, 0, 1],
          double4: 12,
        },
      },
    },
  ] as never);
  assert.equal(model.pools.length, 1);
  assert.equal(model.wells.length, 1);
  assert.equal(model.extinguishers.length, 1);
  for (const handle of [60n, 61n, 62n]) {
    const spatial = renderSpatial({
      ...model,
      walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
      slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
      watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
      roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [],
      equipmentViews: [],
    });
    assert.ok(spatial.entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      const view = renderView(model, { kind });
      assert.ok(view.entities.some(entity => entity.handle === handle), `${kind} ${handle}`);
    }
  }
});

test('rectangular stairs emit a projected 3D stair volume', () => {
  const data = {
    x: 0, y: 0, rotation: 0, scale: 1,
    stepHeight: 150, treadWidth: 280, flightWidth: 1200,
    landingWidth: 1000, totalWidth: 2400, steps1: 10, steps2: 10,
    floor: 0, mirror: false, railWidth: 50, railOffset: 50,
    railExtTop: 0, railExtBottom: 0, cutHeight: 0, cutAngle: 0,
    textHeight: 3.5, showArrows: false, linkedRails: false, showLanding: false,
  };
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [],
    equipmentViews: [], pools: [], wells: [], extinguishers: [], diagnostics: [],
    rectStairs: [{ handle: 70n, data }],
  } as unknown as Model;
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 70n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === 70n), kind);
  }
});

test('landform boundaries and wall patches contribute non-plan linework', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [],
    equipmentViews: [], pools: [], wells: [], extinguishers: [], rectStairs: [],
    diagnostics: [],
    landforms: [{
      handle: 80n,
      data: {
        boundary: { vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] },
        elevation: 10, holes: [], version: 1, tail: [0, 0, 0, 0, 0], scale: 1,
      },
    }],
    wallPatches: [{
      handle: 81n,
      data: {
        curves: [{
          start: { x: 0, y: 0, z: 0 }, end: { x: 100, y: 0, z: 100 }, bulge: 0,
        }],
        outline: { vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] },
        version: 1, type: 1, value: 0, second: 3300, tail: 0, scale: 1,
      },
    }],
  } as unknown as Model;
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 80n));
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 81n));
  for (const kind of ['elevation', 'axon'] as const) {
    const view = renderView(model, { kind });
    assert.ok(view.entities.some(entity => entity.handle === 80n), kind);
    assert.ok(view.entities.some(entity => entity.handle === 81n), kind);
  }
});

test('radiators and HVAC slopes contribute non-plan geometry', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [],
    equipmentViews: [], pools: [], wells: [], extinguishers: [], rectStairs: [],
    landforms: [], wallPatches: [], diagnostics: [],
    radiators: [{
      handle: 90n,
      data: {
        start: { x: 0, y: 0, z: 0 }, end: { x: 200, y: 0, z: 0 },
        width: 60, version: 1, scale: 1,
      },
    }],
    slopes: [{
      handle: 91n,
      data: {
        version: 1, values: [0, 0, 0], flags: [false, false, false], scale: 1,
        root: {
          elevation: 20,
          boundary: { vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] },
          children: [],
        },
      },
    }],
  } as unknown as Model;
  for (const handle of [90n, 91n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('pumps and flanges contribute non-plan geometry', () => {
  const model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [],
    roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [],
    equipmentViews: [], pools: [], wells: [], extinguishers: [], rectStairs: [],
    landforms: [], wallPatches: [], radiators: [], slopes: [], diagnostics: [],
    pumps: [{
      handle: 100n,
      data: {
        start: { x: 0, y: 0, z: 0 }, end: { x: 150, y: 0, z: 0 },
        width: 50, version: 1, scale: 1,
        block2d: 0x200n, block3d: 0x201n,
        location: { x: 0, y: 0, z: 0 }, insert: { x: 150, y: 0, z: 0 },
        direction: { x: 1, y: 0, z: 0 },
        scaleX: 400, scaleY: 400, scaleZ: 1, rotation: 0,
      },
    }],
    flanges: [{
      handle: 101n,
      data: { point: { x: 150, y: 0, z: 0 }, version: 1, scale: 1 },
    }],
  } as unknown as Model;
  for (const handle of [100n, 101n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
  const reopened = modelFromSemantics([
    {
      sourceHandle: 102n,
      row: {
        status: 'ok', class: 'TCH_PUMP', units: { scale: 1 }, refs: [],
        params: { start: [0, 0, 0], end: [150, 0, 0], width: 50 },
      },
    },
    {
      sourceHandle: 103n,
      row: {
        status: 'ok', class: 'TCH_FLANGE', units: { scale: 1 }, refs: [],
        params: { point: [150, 0, 0], version: 1 },
      },
    },
  ] as never);
  assert.equal(reopened.pumps.length, 1);
  assert.equal(reopened.flanges.length, 1);
});

test('trench fittings are no-display while structural holes contribute non-plan geometry', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 110n,
      row: {
        status: 'ok', class: 'TCH_TRENCHFITTING', units: { scale: 1 }, refs: [],
        params: { point: [0, 0, 0], version: 1 },
      },
    },
    {
      sourceHandle: 111n,
      row: {
        status: 'ok', class: 'TCH_STRU_HOLE', units: { scale: 1 }, refs: [],
        params: {
          points: [[0, 0, 0], [10, 0, 0], [10, 10, 0]],
          bulges: [0, 0, 0],
        },
      },
    },
  ] as never);
  assert.equal(model.trenchFittings.length, 0);
  assert.equal(model.struHoles.length, 1);
  assert.equal(renderSpatial(model).entities.some(entity => entity.handle === 110n), false);
  for (const kind of ['elevation', 'axon'] as const) {
    assert.equal(renderView(model, { kind }).entities.some(entity => entity.handle === 110n), false, kind);
  }
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 111n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === 111n), kind);
  }
});

test('airlets and vent pipes contribute non-plan geometry', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 120n,
      row: {
        status: 'ok', class: 'TCH_AIRLETS', units: { scale: 1 }, refs: [],
        params: { point: [10, 10, 0], radius: 12, label: 'A1' },
      },
    },
    {
      sourceHandle: 121n,
      row: {
        status: 'ok', class: 'TCH_VENTPIPE', units: { scale: 1 }, refs: [],
        params: { start: [0, 0, 0], end: [0, 100, 0], width: 40 },
      },
    },
  ] as never);
  assert.equal(model.airlets.length, 1);
  assert.equal(model.ventPipes.length, 1);
  for (const handle of [120n, 121n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('section path signs contribute 3D linework in non-plan views', () => {
  const model = modelFromSemantics([{
    sourceHandle: 130n,
    row: {
      status: 'ok', class: 'TCH_SECTIONPATHSIGN', units: { scale: 1 }, refs: [],
      params: {
        start: [0, 0, 0], end: [100, 0, 100], direction: [0, 0, 1],
        value: 1, points: [[10, 0, 10], [90, 80, 10]],
      },
    },
  }] as never);
  assert.equal(model.sectionPathSigns.length, 1);
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 130n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === 130n), kind);
  }
});

test('electrical equipment boxes and fire markers contribute non-plan geometry', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 140n,
      row: {
        status: 'ok', class: 'TCH_EEQUIPMENT', units: { scale: 1 }, refs: [],
        params: {
          start: [0, 0, 0], end: [100, 0, 0], width: 40, height: 80,
        },
      },
    },
    {
      sourceHandle: 141n,
      row: {
        status: 'ok', class: 'TCH_FIRE', units: { scale: 1 }, refs: [],
        params: {
          point: [50, 0, 0], point2: [50, 0, 0], direction: [0, 0, 1],
        },
      },
    },
  ] as never);
  assert.equal(model.eEquipments.length, 1);
  assert.equal(model.fires.length, 1);
  for (const handle of [140n, 141n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('structural stirrups contribute directed 3D linework', () => {
  const model = modelFromSemantics([{
    sourceHandle: 150n,
    row: {
      status: 'ok', class: 'TCH_STRUSTIRRUP', units: { scale: 1 }, refs: [],
      params: {
        point: [0, 0, 100], direction: [0, 1, 0], width: 120, label: 'S1',
      },
    },
  }] as never);
  assert.equal(model.struStirrups.length, 1);
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 150n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === 150n), kind);
  }
});

test('structural hangers and rebar contribute non-plan linework', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 160n,
      row: {
        status: 'ok', class: 'TCH_STRUHANGER', units: { scale: 1 }, refs: [],
        params: {
          point: [0, 0, 100], direction: [1, 0, 0], direction2: [0, 1, 0],
          height: 80, width: 60, width2: 20, value: 1, flag: false, color: 1,
        },
      },
    },
    {
      sourceHandle: 161n,
      row: {
        status: 'ok', class: 'TCH_STRUREINBAR', units: { scale: 1 }, refs: [],
        params: { points: [[0, 0, 0], [100, 0, 0], [100, 100, 0]], closed: true },
      },
    },
  ] as never);
  assert.equal(model.struHangers.length, 1);
  assert.equal(model.struReinBars.length, 1);
  for (const handle of [160n, 161n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('structural bars and symbol focuses contribute non-plan linework', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 170n,
      row: {
        status: 'ok', class: 'TCH_STRUBARBASE', units: { scale: 1 }, refs: [],
        params: { start: [0, 0, 0], end: [100, 0, 0], value: 1, label: 'B1' },
      },
    },
    {
      sourceHandle: 171n,
      row: {
        status: 'ok', class: 'TCH_STRUSYMBFOCUS', units: { scale: 1 }, refs: [],
        params: {
          start: [0, 0, 50], end: [50, 50, 50], front: [0, 0, 1],
          labels: [],
        },
      },
    },
  ] as never);
  assert.equal(model.struBars.length, 1);
  assert.equal(model.struSymFocuses.length, 1);
  for (const handle of [170n, 171n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('structural wall-columns and plain numbers contribute non-plan linework', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 180n,
      row: {
        status: 'ok', class: 'TCH_STRUWCOLUSECT', units: { scale: 1 }, refs: [],
        params: { point: [0, 0, 100], ratio: 1, labels: [] },
      },
    },
    {
      sourceHandle: 181n,
      row: {
        status: 'ok', class: 'TCH_STRUPLAINNUMBER', units: { scale: 1 }, refs: [],
        params: {
          start: [0, 0, 100], end: [100, 0, 100], value: 1, angle: 0, label: '1',
        },
      },
    },
  ] as never);
  assert.equal(model.struWColus.length, 1);
  assert.equal(model.struPlainNumbers.length, 1);
  for (const handle of [180n, 181n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('self bases, in-situ symbols and reinforcement index dims contribute non-plan markers', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 190n,
      row: {
        status: 'ok', class: 'TCH_STRUSELFBASE', units: { scale: 1 }, refs: [],
        params: { point: [0, 0, 0], label: 'S', count: 0 },
      },
    },
    {
      sourceHandle: 191n,
      row: {
        status: 'ok', class: 'TCH_STRUSYMBINSITU', units: { scale: 1 }, refs: [],
        params: { start: [0, 0, 0], end: [50, 0, 0] },
      },
    },
    {
      sourceHandle: 192n,
      row: {
        status: 'ok', class: 'TCH_REIN_INDEX_DIM', units: { scale: 1 }, refs: [],
        params: { point: [20, 20, 0], angle: 0, label: '1' },
      },
    },
  ] as never);
  assert.equal(model.struSelfBases.length, 1);
  assert.equal(model.struSymbInsitus.length, 1);
  assert.equal(model.reinIndexDims.length, 1);
  for (const handle of [190n, 191n, 192n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('evacuation paths and opening slots contribute non-plan linework', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 200n,
      row: {
        status: 'ok', class: 'TCH_EVACPATH', units: { scale: 1 }, refs: [],
        params: {
          width: 10, subtype: 1, start: [0, 0, 0], end: [100, 0, 0],
          path: { vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] },
          extras: [0, 0], flags: [false, false, false],
        },
      },
    },
    {
      sourceHandle: 201n,
      row: {
        status: 'ok', class: 'TCH_OPENINGSLOT', units: { scale: 1 }, refs: [],
        params: {
          subtype: 1, typeA: 0, typeB: 0, typeC: 0, tail: 0,
          vertices: [
            { x: 0, y: 0, z: 10, bulge: 0 },
            { x: 50, y: 0, z: 10, bulge: 0 },
            { x: 50, y: 50, z: 10, bulge: 0 },
          ],
          values: Array.from({ length: 12 }, () => 0),
          closed: true,
        },
      },
    },
  ] as never);
  assert.equal(model.evacPaths.length, 1);
  assert.equal(model.openingSlots.length, 1);
  assert.ok(renderSpatial(model).diagnostics.some(item =>
    item.includes('vendor.tch.openingSlot_spatial: native_dispatch_pending=1')));
  for (const handle of [200n, 201n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('aprons and ascent arrows contribute non-plan linework', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 210n,
      row: {
        status: 'ok', class: 'TCH_APRON', units: { scale: 1 }, refs: [],
        params: {
          width: 60, offset: 0, material: 0, normal: [0, 0, 1],
          vertices: [
            { x: 0, y: 0, z: 0, bulge: 0 },
            { x: 100, y: 0, z: 20, bulge: 0 },
          ],
          edgeWidths: [],
        },
      },
    },
    {
      sourceHandle: 211n,
      row: {
        status: 'ok', class: 'TCH_ASCENT', units: { scale: 1 }, refs: [],
        params: {
          textPoint: [0, 0, 0], textHeight: 3, direction: 0,
          start: [0, 0], end: [100, 100],
        },
      },
    },
  ] as never);
  assert.equal(model.aprons.length, 1);
  assert.equal(model.ascents.length, 1);
  for (const handle of [210n, 211n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('custom and mount roofs contribute non-plan polygon linework', () => {
  const roofRow = (className: string, handle: bigint) => ({
    sourceHandle: handle,
    row: {
      status: 'ok', class: className, units: { scale: 1 }, refs: [],
      params: {
        origin: [0, 0, 0], values: [0, 0, 0], flag: 0,
        roofBase: {
          version: 1, values: [0, 0, 0], byte: 0, shorts: [0, 0],
          polygons: [{
            vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
          }],
        },
      },
    },
  });
  const model = modelFromSemantics([
    roofRow('TCH_CUSPROOF', 220n),
    roofRow('TCH_MOUNTROOF', 221n),
  ] as never);
  assert.equal(model.roofExtras.length, 2);
  for (const handle of [220n, 221n]) {
    assert.ok(renderSpatial(model).entities.some(entity => entity.handle === handle));
    for (const kind of ['elevation', 'axon'] as const) {
      assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === handle), kind);
    }
  }
});

test('floor rectangles contribute non-plan linework', () => {
  const model = modelFromSemantics([{
    sourceHandle: 230n,
    row: {
      status: 'ok', class: 'TCH_FLOORRECT', units: { scale: 1 }, refs: [],
      params: {
        labels: ['A', 'B'], flags: [0, 0], values: [0, 0, 3],
        height: 10, first: [0, 0, 100], second: [100, 100, 100],
      },
    },
  }] as never);
  assert.equal(model.floorRects.length, 1);
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 230n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === 230n), kind);
  }
});

test('room spaces contribute non-plan boundary linework', () => {
  const model = modelFromSemantics([{
    sourceHandle: 240n,
    row: {
      status: 'ok', class: 'TCH_SPACE', units: { scale: 1 }, refs: [],
      params: {
        position: [10, 10, 100], labelHeight: 3, number: '101', name: 'Room',
        vertices: [
          { x: 0, y: 0, bulge: 0 }, { x: 100, y: 0, bulge: 0 },
          { x: 100, y: 100, bulge: 0 }, { x: 0, y: 100, bulge: 0 },
        ],
        closed: true, metrics: Array.from({ length: 10 }, () => 0),
      },
    },
  }] as never);
  assert.equal(model.spaces.length, 1);
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 240n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(renderView(model, { kind }).entities.some(entity => entity.handle === 240n), kind);
  }
});

test('slab holes contribute non-plan hole walls', () => {
  const model = modelFromSemantics([{
    sourceHandle: 260n,
    row: {
      status: 'ok', class: 'TCH_SLAB', units: { scale: 1 }, refs: [],
      params: {
        thickness: 10, elevation: 0, normal: [0, 0, 1],
        boundary: {
          vertices: [
            { x: 0, y: 0 }, { x: 100, y: 0 },
            { x: 100, y: 100 }, { x: 0, y: 100 },
          ],
        },
        holes: [{
          vertices: [
            { x: 20, y: 20 }, { x: 40, y: 20 },
            { x: 40, y: 40 }, { x: 20, y: 40 },
          ],
        }],
      },
    },
  }] as never);
  assert.equal(model.slabs.length, 1);
  assert.equal(model.slabs[0].data.holes?.length, 1);
  assert.ok(renderSpatial(model).entities.some(entity => entity.handle === 260n));
  assert.ok(renderView(model, { kind: 'elevation' }).entities.some(entity => entity.handle === 260n));
});

test('slab with non-horizontal normal transforms its boundary and edges', () => {
  const model = modelFromSemantics([{
    sourceHandle: 261n,
    row: {
      status: 'ok', class: 'TCH_SLAB', units: { scale: 1 }, refs: [],
      params: {
        thickness: 10, elevation: 0, normal: [1, 0, 0],
        boundary: {
          vertices: [
            { x: 0, y: 0 }, { x: 100, y: 0 },
            { x: 100, y: 100 }, { x: 0, y: 100 },
          ],
        },
        holes: [{
          vertices: [
            { x: 20, y: 20 }, { x: 40, y: 20 },
            { x: 40, y: 40 }, { x: 20, y: 40 },
          ],
        }],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  assert.ok(!result.diagnostics.some(item =>
    item.includes('normal_zero_pending') || item.includes('dispersion_unit_pending')));
  const entity = result.entities.find(item => item.handle === 261n);
  assert.ok(entity);
  const lines = entity.primitives.filter(item => item.kind === 1);
  assert.equal(lines.length, 5);
  const allPoints = lines.flatMap(item => item.kind === 1 ? item.points : []);
  const xs = allPoints.map(point => point.x);
  const ys = allPoints.map(point => point.y);
  const zs = allPoints.map(point => point.z);
  assert.equal(Math.min(...xs), 0);
  assert.equal(Math.max(...xs), 10);
  assert.equal(Math.min(...ys), 0);
  assert.equal(Math.max(...ys), 100);
  assert.equal(Math.min(...zs), 0);
  assert.equal(Math.max(...zs), 100);
  assert.equal(allPoints.length, 48);
  const projected = renderView(model, { kind: 'elevation' });
  assert.ok(!projected.diagnostics.some(item =>
    item.includes('view_slab_normal_zero_pending')));
  const projectedLines = projected.entities
    .filter(item => item.handle === 261n)
    .flatMap(item => item.primitives)
    .flatMap(primitive => primitive.kind === 1 ? primitive.points : []);
  const projectedXs = projectedLines.map(point => point.x);
  const projectedYs = projectedLines.map(point => point.y);
  assert.equal(Math.min(...projectedXs), 0);
  assert.equal(Math.max(...projectedXs), 10);
  assert.equal(Math.min(...projectedYs), 0);
  assert.equal(Math.max(...projectedYs), 100);
  assert.equal(projectedLines.length, 48);
});

test('slab with zero normal falls back to the raw boundary path with a pending marker', () => {
  const model = modelFromSemantics([{
    sourceHandle: 262n,
    row: {
      status: 'ok', class: 'TCH_SLAB', units: { scale: 1 }, refs: [],
      params: {
        thickness: 10, elevation: 0, normal: [0, 0, 0],
        boundary: {
          vertices: [
            { x: 0, y: 0 }, { x: 100, y: 0 },
            { x: 100, y: 100 }, { x: 0, y: 100 },
          ],
        },
      },
    },
  }] as never);
  const result = renderSpatial(model);
  assert.ok(result.entities.some(entity => entity.handle === 262n));
  assert.ok(result.diagnostics.some(item =>
    item.includes('vendor.tch.slab_spatial: normal_zero_pending=1')));
});

test('slab normal along +Y maps boundary into the X/Z plane', () => {
  const model = modelFromSemantics([{
    sourceHandle: 315n,
    row: {
      status: 'ok', class: 'TCH_SLAB', units: { scale: 1 }, refs: [],
      params: {
        thickness: 10, elevation: 0, normal: [0, 1, 0],
        boundary: {
          vertices: [
            { x: 0, y: 0 }, { x: 100, y: 0 },
            { x: 100, y: 100 }, { x: 0, y: 100 },
          ],
        },
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 315n);
  assert.ok(entity);
  const lines = entity.primitives.filter(item => item.kind === 1);
  const all = lines.flatMap(item => item.kind === 1 ? item.points : []);
  const xs = all.map(point => point.x);
  const ys = all.map(point => point.y);
  const zs = all.map(point => point.z);
  assert.equal(Math.min(...xs), -100);
  assert.equal(Math.max(...xs), 0);
  assert.equal(Math.min(...ys), 0);
  assert.equal(Math.max(...ys), 10);
  assert.equal(Math.min(...zs), 0);
  assert.equal(Math.max(...zs), 100);
});

test('area redlines contribute non-plan linework while vertical sections stay plan-only', () => {
  const model = modelFromSemantics([
    {
      sourceHandle: 250n,
      row: {
        status: 'ok', class: 'TCH_AREAREDLINE', units: { scale: 1 }, refs: [],
        params: {
          base: [0, 0, 0], subtype: 1, height: 3, closed: true,
          points: [
            { point: [0, 0, 0], label: 'A' },
            { point: [100, 0, 0], label: 'B' },
            { point: [100, 100, 20], label: 'C' },
          ],
        },
      },
    },
    {
      sourceHandle: 251n,
      row: {
        status: 'ok', class: 'TCH_VERTICALSECTION', units: { scale: 1 }, refs: [],
        params: {
          point: [0, 0, 0], label: '1-1', wellCount: 0, version: 1,
          points: [[0, 0, 0], [100, 0, 50], [200, 0, 100]],
        },
      },
    },
  ] as never);
  assert.equal(model.areaRedLines.length, 1);
  assert.equal(model.verticalSections.length, 1);
  const spatial = renderSpatial(model);
  assert.ok(spatial.entities.some(entity => entity.handle === 250n));
  assert.ok(!spatial.entities.some(entity => entity.handle === 251n));
  assert.ok(spatial.replaced.has(251n));
  assert.ok(spatial.diagnostics.some(line => line.startsWith('vendor.tch.verticalsection_spatial:')));
  assert.ok(renderView(model, { kind: 'elevation' }).entities.some(entity => entity.handle === 250n));
  assert.ok(renderView(model, { kind: 'axon' }).entities.some(entity => entity.handle === 250n));
  for (const kind of ['elevation', 'axon'] as const) {
    assert.ok(!renderView(model, { kind }).entities.some(entity => entity.handle === 251n), kind);
  }
});

function writeWaterTankBase(writer: BitWriter): void {
  writer.byte(6);
  writer.bitDouble(100);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

function writeAbsoluteHandle(writer: BitWriter, value: bigint): void {
  const bytes: number[] = [];
  for (let temp = value; temp > 0n; temp >>= 8n) bytes.unshift(Number(temp & 0xffn));
  writer.byte(0x50 | bytes.length);
  for (const byte of bytes) writer.byte(byte);
}

test('spatial view emits a world-space box for a rectangular WaterTank', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  const [x, y, z] = [100, 200, 0];
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [1, 0, 0, 0]) main.byte(value); // shapeType=1, showType=plan
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const handle = 0x909n;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(909n, 910n, [tank]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  assert.ok(tankPoints.length >= 24);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 2400]);
  const xs = tankPoints.map(point => point.x);
  const ys = tankPoints.map(point => point.y);
  assert.ok(Math.abs(Math.min(...xs) - -2900) < 1e-6);
  assert.ok(Math.abs(Math.max(...xs) - 3100) < 1e-6);
  assert.ok(Math.abs(Math.min(...ys) - -1300) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 1700) < 1e-6);
});

test('spatial view emits a cylinder approximation for a round WaterTank', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  const [x, y, z] = [100, 200, 0];
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [0, 0, 0, 0]) main.byte(value); // shapeType=0, showType=plan
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const handle = 0x90an;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(910n, 911n, [tank]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [3000, 5400]);
  const xs = tankPoints.map(point => point.x);
  const ys = tankPoints.map(point => point.y);
  assert.ok(Math.abs(Math.min(...xs) - -2900) < 1e-6);
  assert.ok(Math.abs(Math.max(...xs) - 3100) < 1e-6);
  assert.ok(Math.abs(Math.min(...ys) - -2800) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 3200) < 1e-6);
});

test('spatial view emits a horizontal cylinder for shapeType 2 WaterTank', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  const [x, y, z] = [100, 200, 0];
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [2, 0, 0, 0]) main.byte(value); // shapeType=2, showType=plan
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const handle = 0x90bn;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(911n, 912n, [tank]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  assert.ok(tankPoints.length > 0);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.ok(Math.min(...zs) >= 3000);
  assert.ok(Math.max(...zs) <= 9000);
  const xs = tankPoints.map(point => point.x);
  const ys = tankPoints.map(point => point.y);
  assert.ok(Math.min(...xs) >= -1100 - 1e-6);
  assert.ok(Math.max(...xs) <= 1300 + 1e-6);
  assert.ok(Math.min(...ys) >= -2800 - 1e-6);
  assert.ok(Math.max(...ys) <= 3200 + 1e-6);
});

test('spatial view rotates the shapeType 2 WaterTank horizontal cylinder', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  const [x, y, z] = [0, 0, 0];
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [2, 0, 0, 0]) main.byte(value);
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, Math.PI / 2, 0, 0, 0, 0]) main.bitDouble(value);
  const handle = 0x90cn;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(912n, 913n, [tank]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  const xs = tankPoints.map(point => point.x);
  const ys = tankPoints.map(point => point.y);
  // rotation=pi/2: axis runs along +Y, radial cos term runs along -X.
  assert.ok(Math.min(...ys) <= -1200 + 1e-6);
  assert.ok(Math.max(...ys) >= 1200 - 1e-6);
  assert.ok(Math.min(...xs) <= -3000 + 1e-6);
  assert.ok(Math.max(...xs) >= 3000 - 1e-6);
});

test('spatial view rotates the shapeType 0 WaterTank cylinder', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  const [x, y, z] = [100, 200, 0];
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [0, 0, 0, 0]) main.byte(value);
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, Math.PI / 2, 0, 0, 0, 0]) main.bitDouble(value);
  const handle = 0x90dn;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(913n, 914n, [tank]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  const xs = tankPoints.map(point => point.x);
  const ys = tankPoints.map(point => point.y);
  assert.ok(Math.min(...xs) >= 100 - 3000 - 1e-6);
  assert.ok(Math.max(...xs) <= 100 + 3000 + 1e-6);
  assert.ok(Math.min(...ys) >= 200 - 3000 - 1e-6);
  assert.ok(Math.max(...ys) <= 200 + 3000 + 1e-6);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [3000, 5400]);
  assert.ok(diagnostics(result).some(line => line.includes('cylinder_approximations=')));
});

test('spatial shapeType 0 WaterTank emits cover block references from the handle stream', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(100); main.bitDouble(200); main.bitDouble(0); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [0, 0, 0, 0]) main.byte(value);
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const handles = new BitWriter();
  writeAbsoluteHandle(handles, 0x54n);
  writeAbsoluteHandle(handles, 0x68n);
  writeAbsoluteHandle(handles, 0x270n);
  const handle = 0x90en;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015, handle: handles });
  const frame = buildRecordsFrame(914n, 915n, [tank]);
  const view = new DataView(frame);
  const model = modelFromRecords(
    parseRecords(view, 28, view.getUint32(24, true)),
  );
  const result = renderSpatial(model);
  const cover = result.entities.find(item => item.handle === handle);
  assert.ok(cover);
  const blocks = cover.primitives.filter(item => item.kind === 5);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks.map(item => item.block), [0x270n, 0x270n]);
  assert.deepEqual(blocks.map(item => item.kind === 5 ? item.origin.z : 0), [5400, 3000]);
  assert.deepEqual(blocks.map(item => item.kind === 5 ? item.scale.z : 0), [3000, -3000]);
  const projected = renderView(model, { kind: 'elevation' });
  const projectedCover = projected.entities.find(item =>
    item.handle === handle && item.primitives.some(primitive => primitive.kind === 5));
  assert.ok(projectedCover);
  const projectedBlocks = projectedCover.primitives.filter(item => item.kind === 5);
  assert.equal(projectedBlocks.length, 2);
  assert.deepEqual(projectedBlocks.map(item => item.block), [0x270n, 0x270n]);
  assert.deepEqual(projectedBlocks.map(item => item.kind === 5 ? item.origin.z : 0), [5400, 3000]);
  assert.deepEqual(projectedBlocks.map(item => item.kind === 5 ? item.scale.z : 0), [3000, -3000]);
});

test('spatial shapeType 2 WaterTank emits axial affine cover blocks', () => {
  const main = new BitWriter();
  writeWaterTankBase(main);
  main.byte(1);
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [2, 0, 0, 0]) main.byte(value);
  for (const value of [0, 0, 0, 0, 2.4, 6, 3, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const handles = new BitWriter();
  writeAbsoluteHandle(handles, 0x54n);
  writeAbsoluteHandle(handles, 0x68n);
  writeAbsoluteHandle(handles, 0x270n);
  const handle = 0x90fn;
  const tank = makeRecord('TCH_WATERTANK', handle, main, { dwgVersion: 1015, handle: handles });
  const frame = buildRecordsFrame(915n, 916n, [tank]);
  const view = new DataView(frame);
  const model = modelFromRecords(parseRecords(view, 28, view.getUint32(24, true)));
  const result = renderSpatial(model);
  assert.ok(!result.diagnostics.some(item => item.includes('cover_3d_rotation_pending')));
  const entity = result.entities.find(item => item.handle === handle);
  assert.ok(entity);
  const covers = entity.primitives.filter(item => item.kind === 6);
  assert.equal(covers.length, 2);
  assert.deepEqual(covers.map(item => item.kind === 6 ? item.origin : null), [
    { x: 1200, y: 0, z: 6000 },
    { x: -1200, y: 0, z: 6000 },
  ]);
  assert.deepEqual(covers.map(item => item.kind === 6 ? item.zAxis : null), [
    { x: 3000, y: 0, z: 0 },
    { x: -3000, y: 0, z: 0 },
  ]);
  assert.ok(entity.primitives.some(item => item.kind === 1));
});

test('spatial rectangular WaterTank sleeper orientation swaps sleeper span', () => {
  const modelFor = (orientation: number) => modelFromSemantics([{
    sourceHandle: 311n + BigInt(orientation),
    row: {
      status: 'ok', class: 'TCH_WATERTANK', units: { scale: 100 }, refs: [],
      params: {
        points: Array.from({ length: 7 }, () => [0, 0, 0]),
        shapeType: 1, showType: 0, bools: [false, true],
        sleeperNum: 2, sleeperOrientation: orientation,
        holeRect: false,
        dimensions: {
          highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0.1,
          height: 2.4, length: 6, width: 3, rotation: 0,
          overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0.2,
        },
      },
    },
  }] as never);
  const bounds = (orientation: number) => {
    const result = renderSpatial(modelFor(orientation));
    const handle = 311n + BigInt(orientation);
    const entity = result.entities.find(item => item.handle === handle);
    assert.ok(entity);
    const all = entity.primitives.flatMap(item => item.kind === 1 ? item.points : []);
    const xs = all.map(point => point.x);
    const ys = all.map(point => point.y);
    return {
      xMin: Math.round(Math.min(...xs)), xMax: Math.round(Math.max(...xs)),
      yMin: Math.round(Math.min(...ys)), yMax: Math.round(Math.max(...ys)),
    };
  };
  assert.deepEqual(bounds(0), { xMin: -3050, xMax: 3050, yMin: -1600, yMax: 1600 });
  assert.deepEqual(bounds(1), { xMin: -3100, xMax: 3100, yMin: -1550, yMax: 1550 });
});

test('semantics water tank cover refs reach spatial cover block output', () => {
  const model = modelFromSemantics([{
    sourceHandle: 285n,
    row: {
      status: 'ok', class: 'TCH_WATERTANK', units: { scale: 100 },
      refs: [
        { role: 'text-layer', handle: '68', kind: 'block' },
        { role: 'cover-3d', handle: '270', kind: 'block' },
      ],
      params: {
        points: Array.from({ length: 7 }, (_, index) =>
          index === 0 ? [100, 200, 0] : [0, 0, 0]),
        shapeType: 0, showType: 0, sleeperNum: 0, sleeperOrientation: 0,
        holeRect: false, bools: [false, false],
        dimensions: {
          highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0,
          height: 2.4, length: 6, width: 3, rotation: 0,
          overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
        },
      },
    },
  }] as never);
  assert.equal(model.watertanks.length, 1);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 285n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 5);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks.map(item => item.kind === 5 ? item.block : 0n), [0x270n, 0x270n]);
});

test('projected shapeType 2 WaterTank emits axial affine cover blocks', () => {
  const model = modelFromSemantics([{
    sourceHandle: 307n,
    row: {
      status: 'ok', class: 'TCH_WATERTANK', units: { scale: 100 },
      refs: [{ role: 'cover-3d', handle: '270', kind: 'block' }],
      params: {
        points: Array.from({ length: 7 }, (_, index) =>
          index === 0 ? [0, 0, 0] : [0, 0, 0]),
        shapeType: 2, showType: 0, sleeperNum: 0, sleeperOrientation: 0,
        holeRect: false, bools: [false, false],
        dimensions: {
          highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0,
          height: 6, length: 6, width: 3, rotation: 0,
          overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
        },
      },
    },
  }] as never);
  const view = renderView(model, { kind: 'elevation' });
  const entity = view.entities.find(item => item.handle === 307n &&
    item.primitives.some(primitive => primitive.kind === 6));
  assert.ok(entity);
  const covers = entity.primitives.filter(item => item.kind === 6);
  assert.equal(covers.length, 2);
  assert.ok(covers.every(item => item.kind === 6 && item.block === 0x270n));
  assert.ok(!view.diagnostics.some(item =>
    item.includes('view_watertank_cover_3d_pending')));
});

test('spatial view emits the native SumpPit 3D wireframe for plan records', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit.frames.txt', import.meta.url), 'utf8');
  const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const handle = BigInt('0x' + parts[2]);
  const result = decodeView(frame, 'spatial');
  const pitPoints = points(result, handle);
  assert.ok(pitPoints.length > 0);
  const zs = [...new Set(pitPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [-1200, 350, 0, 450].sort((a, b) => a - b));
  assert.ok(!diagnostics(result).some(item => item.includes('sumppit_spatial: box_approximations')));
  assert.ok(!diagnostics(result).some(item => item.includes('sumppit_spatial: pump_approximations')));
});

test('spatial view keeps rotated SumpPit plan boxes', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit_rot.frames.txt', import.meta.url), 'utf8');
  const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const handle = BigInt('0x' + parts[2]);
  const result = decodeView(frame, 'spatial');
  const pitPoints = points(result, handle);
  assert.ok(pitPoints.length > 0);
  const zs = [...new Set(pitPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [-1200, 0, 350, 450]);
});

test('spatial SumpPit emits hole and pump wireframes from stored fields', () => {
  const model = modelFromSemantics([{
    sourceHandle: 270n,
    row: {
      status: 'ok', class: 'TCH_SUMPPIT', units: { scale: 1 }, refs: [],
      params: {
        position: [0, 0, 0], viewType: 0, length: 200, width: 100, height: 150,
        angle: 0, coverOffset: 10,
        showHole: true, holeSize: 20, holeHeight: 150, holeCount: 2, holeShape: 0,
        holePositions: [[50, 50, 0], [150, 50, 0]],
        pumpVisible: true, pumpLength: 30, pumpWidth: 20, pumpHeight: 80,
        pumpCount: 1, pumpPositions: [[100, 50, 0]],
      },
    },
  }] as never);
  assert.equal(model.sumppits.length, 1);
  const result = renderSpatial(model);
  assert.ok(result.diagnostics.some(item =>
    item.includes('sumppit_spatial: hole_approximations=2')));
  assert.ok(!result.diagnostics.some(item =>
    item.includes('sumppit_spatial: pump_approximations')));
  assert.ok(result.entities.some(entity => entity.handle === 270n));
});

test('spatial SumpPit pump fixture emits a fit-scaled block reference', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit_pump.frames.txt', import.meta.url), 'utf8');
  const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const handle = BigInt('0x' + parts[2]);
  const result = decodeView(frame, 'spatial');
  assert.ok(points(result, handle).length > 0);
  assert.ok(entityKinds(result).get(handle)?.includes(7), 'pump block reference');
  assert.ok(!diagnostics(result).some(item =>
    item.includes('sumppit_spatial: pump_block_extent_pending')));
});

test('spatial SumpPit emits a fit-scaled pump block reference', () => {
  const model = modelFromSemantics([{
    sourceHandle: 301n,
    row: {
      status: 'ok', class: 'TCH_SUMPPIT', units: { scale: 1 },
      refs: [{ role: 'pump-3d', handle: '2a0', kind: 'block' }],
      params: {
        position: [0, 0, 0], viewType: 0, length: 200, width: 100, height: 150,
        angle: Math.PI / 6, coverOffset: 10, showHole: false,
        pumpVisible: true, pumpLength: 30, pumpWidth: 20, pumpHeight: 80,
        pumpCount: 1, pumpPositions: [[100, 50, 0]],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 301n);
  assert.ok(entity);
  const blocks = entity.primitives.filter(item => item.kind === 7);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].kind === 7 ? blocks[0].block : 0n, 0x2a0n);
  assert.deepEqual(blocks[0].kind === 7 ? blocks[0].targetSize : null,
    { x: 30, y: 20, z: 80 });
  assert.deepEqual(blocks[0].kind === 7 ? blocks[0].origin : null,
    { x: 100, y: 50, z: 0 });
  assert.ok(Math.abs((blocks[0].kind === 7 ? blocks[0].rotation : 0) - Math.PI / 6) < 1e-9);
  assert.equal(blocks[0].kind === 7 ? blocks[0].anchor : -1, 1);
  assert.ok(!result.diagnostics.some(item =>
    item.includes('sumppit_spatial: pump_block_extent_pending')));
});

test('projected SumpPit emits fit-scaled pump block references', () => {
  const model = modelFromSemantics([{
    sourceHandle: 305n,
    row: {
      status: 'ok', class: 'TCH_SUMPPIT', units: { scale: 1 },
      refs: [{ role: 'pump-3d', handle: '2a0', kind: 'block' }],
      params: {
        position: [0, 0, 0], viewType: 0, length: 200, width: 100, height: 150,
        angle: Math.PI / 6, coverOffset: 10, showHole: false,
        pumpVisible: true, pumpLength: 30, pumpWidth: 20, pumpHeight: 80,
        pumpCount: 1, pumpPositions: [[100, 50, 0]],
      },
    },
  }] as never);
  const view = renderView(model, { kind: 'elevation' });
  const entity = view.entities.find(item =>
    item.handle === 305n && item.primitives.some(primitive => primitive.kind === 7));
  assert.ok(entity);
  const block = entity.primitives.find(item => item.kind === 7);
  assert.ok(block && block.kind === 7);
  assert.equal(block.block, 0x2a0n);
  assert.deepEqual(block.targetSize, { x: 30, y: 20, z: 80 });
  assert.deepEqual(block.origin, { x: 100, y: 50, z: 0 });
  assert.ok(Math.abs(block.rotation - Math.PI / 6) < 1e-9);
  assert.equal(block.anchor, 1);
  assert.ok(!view.diagnostics.some(item =>
    item.includes('vendor.tch.view_sumppit_pump_block_pending')));
});

test('projected SumpPit pump fixture emits a pump block reference', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit_pump.frames.txt', import.meta.url), 'utf8');
  const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const data = new DataView(frame);
  const model = modelFromRecords(parseRecords(data, 28, data.getUint32(24, true)));
  const view = renderView(model, { kind: 'elevation' });
  const handle = BigInt('0x' + parts[2]);
  const entity = view.entities.find(item =>
    item.handle === handle && item.primitives.some(primitive => primitive.kind === 7));
  assert.ok(entity);
  assert.ok(!view.diagnostics.some(item =>
    item.includes('vendor.tch.view_sumppit_pump_block_pending')));
});

test('SumpPit pump block pending is not counted when dimensions are invalid', () => {
  const model = modelFromSemantics([{
    sourceHandle: 310n,
    row: {
      status: 'ok', class: 'TCH_SUMPPIT', units: { scale: 1 },
      refs: [{ role: 'pump-3d', handle: '2a0', kind: 'block' }],
      params: {
        position: [0, 0, 0], viewType: 0, length: 200, width: 100, height: 150,
        angle: 0, coverOffset: 10, showHole: false,
        pumpVisible: true, pumpLength: 0, pumpPlanLength: 0,
        pumpWidth: 0, pumpPlanWidth: 0, pumpHeight: 0,
        pumpCount: 1, pumpPositions: [[100, 50, 0]],
      },
    },
  }] as never);
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 310n);
  assert.ok(entity);
  assert.ok(!entity.primitives.some(item => item.kind === 5 || item.kind === 7));
  assert.ok(!result.diagnostics.some(item =>
    item.includes('sumppit_spatial: pump_block_extent_pending')));
  const view = renderView(model, { kind: 'elevation' });
  assert.ok(!view.entities.some(item =>
    item.handle === 310n && item.primitives.some(primitive => primitive.kind === 5 || primitive.kind === 7)));
  assert.ok(!view.diagnostics.some(item =>
    item.includes('vendor.tch.view_sumppit_pump_block_pending')));
});

test('spatial SumpPit pump-view fixture emits fit-scaled blocks across all views', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit_pump_views.frames.txt', import.meta.url), 'utf8');
  const lines = text.split('\n').filter(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.equal(lines.length, 3);
  for (const line of lines) {
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    assert.ok(points(result, handle).length > 0, parts[2]);
    assert.ok(entityKinds(result).get(handle)?.includes(7), parts[2]);
    assert.ok(!diagnostics(result).some(item =>
      item.includes('sumppit_spatial: pump_block_extent_pending')), parts[2]);
  }
});

test('legacy base6 SumpPit fixtures keep native hole and pump spatial levels', () => {
  for (const file of [
    'base6_sumppit.frames.txt',
    'base6_sumppit_pump.frames.txt',
  ]) {
    const text = fs.readFileSync(new URL(`../fixtures/generated/${file}`, import.meta.url), 'utf8');
    const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
    assert.ok(line, file);
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    const zs = [...new Set(points(result, handle).map(point => point.z))].sort((a, b) => a - b);
    assert.deepEqual(zs, [-1200, 0, 350, 450], file);
    if (file.includes('pump')) {
      assert.ok(!diagnostics(result).some(item =>
        item.includes('sumppit_spatial: pump_block_extent_pending')), file);
    }
  }
});

test('generated rotated SumpPit fixture keeps native spatial levels across views', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit_rot.frames.txt', import.meta.url), 'utf8');
  const lines = text.split('\n').filter(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.equal(lines.length, 3);
  for (const line of lines) {
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    const zs = [...new Set(points(result, handle).map(point => point.z))].sort((a, b) => a - b);
    assert.deepEqual(zs, [-1200, 0, 350, 450], parts[2]);
  }
});

test('generated SumpPit cover and water fixtures keep native spatial levels', () => {
  for (const file of [
    'base14_sumppit_cover1.frames.txt',
    'base14_sumppit_cover2.frames.txt',
    'base14_sumppit_water.frames.txt',
  ]) {
    const text = fs.readFileSync(new URL(`../fixtures/generated/${file}`, import.meta.url), 'utf8');
    const lines = text.split('\n').filter(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
    assert.equal(lines.length, 3, file);
    for (const line of lines) {
      const parts = line.split(' ');
      const bytes = Buffer.from(parts[3], 'hex');
      const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const handle = BigInt('0x' + parts[2]);
      const result = decodeView(frame, 'spatial');
      const zs = [...new Set(points(result, handle).map(point => point.z))].sort((a, b) => a - b);
      assert.deepEqual(zs, [-1200, 0, 350, 450], `${file} ${parts[2]}`);
    }
  }
});

test('spatial view emits the SumpPit body for main-facade and side-elevation fixed views', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_sumppit.frames.txt', import.meta.url), 'utf8');
  const lines = text.split('\n').filter(item => item.startsWith('SYMFRAME TCH_SUMPPIT '));
  assert.equal(lines.length, 3);
  for (const line of lines) {
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    const pitPoints = points(result, handle);
    assert.ok(pitPoints.length > 0, `no spatial body for ${parts[2]}`);
    const zs = [...new Set(pitPoints.map(point => point.z))].sort((a, b) => a - b);
    assert.equal(zs[0], -1200, `3D body base z for ${parts[2]}`);
    assert.ok(zs.includes(0), `3D body top z for ${parts[2]}`);
  }
});

test('spatial view decodes a real base14 shapeType 2 WaterTank fixture', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_watertank_type2.frames.txt', import.meta.url), 'utf8');
  const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_WATERTANK '));
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const handle = BigInt('0x' + parts[2]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  assert.ok(tankPoints.length > 0);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.equal(zs[0], 0);
  assert.equal(zs[zs.length - 1], 5000);
  assert.ok(zs.includes(2000));
  assert.ok(zs.includes(4000));
  assert.ok(diagnostics(result).some(item => item.includes('cylinder_approximations=')));
});

test('spatial view decodes a real base14 shapeType 0 WaterTank fixture', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_watertank_views.frames.txt', import.meta.url), 'utf8');
  const lines = text.split('\n').filter(item => item.startsWith('SYMFRAME TCH_WATERTANK '));
  const line = lines[lines.length - 1];
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const handle = BigInt('0x' + parts[2]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  assert.ok(tankPoints.length > 0);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 2000, 4500]);
  assert.ok(diagnostics(result).some(item => item.includes('cylinder_approximations=')));
});

test('spatial rectangular WaterTank fixture emits native sleeper and top-hole levels', () => {
  for (const file of [
    'base14_watertank_views.frames.txt',
    'base14_watertank_sleeper1.frames.txt',
    'base14_watertank_holerect.frames.txt',
  ]) {
    const text = fs.readFileSync(new URL(`../fixtures/generated/${file}`, import.meta.url), 'utf8');
    const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_WATERTANK '));
    assert.ok(line, file);
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    const tankPoints = points(result, handle);
    assert.equal(tankPoints.length, file.includes('holerect') ? 160 : 140, file);
    const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
    assert.deepEqual(zs, [0, 100, 2600, 2700], file);
    assert.ok(diagnostics(result).some(item =>
      item.includes('watertank_spatial: hole_approximations=1')), file);
    assert.ok(diagnostics(result).some(item =>
      item.includes('watertank_spatial: sleeper_approximations=3')), file);
  }
});

test('legacy base6 WaterTank fixture emits the same native spatial bands', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base6_watertank_views.frames.txt', import.meta.url), 'utf8');
  const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_WATERTANK '));
  assert.ok(line);
  const parts = line.split(' ');
  const bytes = Buffer.from(parts[3], 'hex');
  const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const handle = BigInt('0x' + parts[2]);
  const result = decodeView(frame, 'spatial');
  const tankPoints = points(result, handle);
  const zs = [...new Set(tankPoints.map(point => point.z))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 100, 2600, 2700]);
});

test('generated rotated WaterTank fixtures keep all shape spatial bands', () => {
  const text = fs.readFileSync(new URL('../fixtures/generated/base14_watertank_rot.frames.txt', import.meta.url), 'utf8');
  const lines = text.split('\n').filter(item => item.startsWith('SYMFRAME TCH_WATERTANK '));
  assert.equal(lines.length, 4);
  const expected = [
    [0, 100, 2600, 2700],
    [0, 100, 2600, 2700],
    [0, 100, 2600, 2700],
    [0, 2000, 4500],
  ];
  lines.forEach((line, index) => {
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    const zs = [...new Set(points(result, handle).map(point => point.z))].sort((a, b) => a - b);
    assert.deepEqual(zs, expected[index], parts[2]);
  });
});

test('spatial view extrudes a CeilingScreen Poly2D outline by its height', () => {
  const data: CeilingScreenData = {
    base: 14, version: 1, saveVersion: 21, installWay: 0, rigity: 1,
    code: '', installCode: 'D', rigityCode: 'G', material: '有机玻璃',
    thickness: 10, height: 100, segmentLength: 2000, elevation: 10,
    outline: {
      closed: true,
      vertices: [
        { x: 0, y: 0, bulge: 0 }, { x: 100, y: 0, bulge: 0 },
        { x: 100, y: 50, bulge: 0 }, { x: 0, y: 50, bulge: 0 },
      ],
    },
    scale: 100,
  };
  const model: Model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [{ handle: 0x910n, data }], diagnostics: [],
  };
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 0x910n);
  assert.ok(entity);
  assert.equal(result.replaced.has(0x910n), true);
  assert.equal(entity.primitives.length, 4);
  const allPoints = entity.primitives.flatMap(item => item.kind === 0 || item.kind === 1 ? item.points : []);
  assert.deepEqual([...new Set(allPoints.map(point => point.z))].sort((a, b) => a - b), [10, 110]);
});

test('generated CeilingScreen fixtures keep their native elevation and height bands', () => {
  for (const [file, expected] of [
    ['base14_ceilingscreen.frames.txt', [0, 500]],
    ['base14_ceilingscreen_arc.frames.txt', [100, 600]],
  ] as const) {
    const text = fs.readFileSync(new URL(`../fixtures/generated/${file}`, import.meta.url), 'utf8');
    const line = text.split('\n').find(item => item.startsWith('SYMFRAME TCH_CEILINGSCREEN '));
    assert.ok(line, file);
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const handle = BigInt('0x' + parts[2]);
    const result = decodeView(frame, 'spatial');
    const zs = [...new Set(points(result, handle).map(point => point.z))].sort((a, b) => a - b);
    assert.deepEqual(zs, [...expected], file);
  }
});
