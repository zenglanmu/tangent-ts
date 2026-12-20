import assert from 'node:assert/strict';
import test from 'node:test';
import { TCH_BUILTIN_BLOCKS, tchBuiltinBlock, tchBuiltinBlockNames } from '../../../plugins/tch/src/blocks/builtin.ts';
import { decode } from '../../../plugins/tch/src/index.ts';
import { parseResult } from './vendor-plugin-building-helpers.ts';
import { BitWriter, buildRecordsFrame, makeRecord, openingWriter } from './vendor-plugin-fixtures.ts';

test('TCH built-in block library carries the standard 2D opening symbols', () => {
  const names = tchBuiltinBlockNames();
  assert.equal(names.length, 395);
  for (const name of [
    '$TCHSYS$DOOR2D', '$TCHSYS$WIN2D', '$TCHSYS$APDOOR2D',
    '$WINLIB2D$00000001', '$WINLIB2D$00000039',
    '$DORLIB2D$00000001', '$DORLIB2D$00000135',
    '$LVTRY$00000171', '$LVTRY$00000221',
    '$EBALLIB$00000011', '$EBALLIB$00000014',
    '$WHLIB2D$00000002', '$WHLIB2D$00000024',
    '$POLYSHAPE$00000023',
  ]) {
    assert.ok(names.includes(name), `missing built-in block ${name}`);
    assert.ok(tchBuiltinBlock(name), `lookup failed for ${name}`);
  }
  assert.equal(tchBuiltinBlock('$tchsys$door2d')?.name, '$TCHSYS$DOOR2D');
  assert.equal(tchBuiltinBlock('$NOT_A_TCH_BLOCK$'), null);
  for (const block of TCH_BUILTIN_BLOCKS) {
    assert.ok(block.segments.length >= 4, `${block.name} has geometry`);
    assert.equal(block.segments.length % 4, 0, `${block.name} is a flat segment list`);
    assert.ok(block.segments.every(Number.isFinite), `${block.name} has finite coordinates`);
  }
});

test('a blockless door uses the embedded DOOR2D definition with the insert transform', () => {
  const handles = new BitWriter();
  const main = openingWriter({
    position: [5, 0, 0], width: 2, wall: 0n, handles, kind: 0,
  });
  const opening = makeRecord('TCH_OPENING', 0x3e8d0n, main, { handle: handles });
  const parsed = parseResult(decode(buildRecordsFrame(400n, 401n, [opening])));
  assert.equal(parsed.status, 0);
  assert.equal(parsed.applied, 1);
  const primitive = parsed.entities[0].primitives[0];
  assert.equal(primitive.kind, 1);
  assert.ok(primitive.points && primitive.points.length > 4);
  // First source segment of TCHSYS.DOOR2D: (0.45, 0.975) -> (0.5, 0.975),
  // scaled by the opening's width/depth around position (5, 0).
  assert.ok(Math.abs(primitive.points[0].x - 5.9) < 1e-6);
  assert.ok(Math.abs(primitive.points[0].y - 1.95) < 1e-6);
  assert.ok(Math.abs(primitive.points[1].x - 6.0) < 1e-6);
  assert.ok(Math.abs(primitive.points[1].y - 1.95) < 1e-6);
  assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.opening_builtin_symbol')));
});

test('a blockless window uses the embedded WIN2D definition', () => {
  const handles = new BitWriter();
  const main = openingWriter({
    position: [5, 0, 0], width: 2, thickness: 0.2, wall: 0n, handles, kind: 1,
  });
  const opening = makeRecord('TCH_OPENING', 0x3e8d1n, main, { handle: handles });
  const parsed = parseResult(decode(buildRecordsFrame(402n, 403n, [opening])));
  assert.equal(parsed.status, 0);
  assert.equal(parsed.applied, 1);
  const primitive = parsed.entities[0].primitives[0];
  assert.equal(primitive.kind, 1);
  assert.ok(primitive.points && primitive.points.length > 4);
  // WIN2D first segment (-0.5, 0.5) -> (0.5, 0.5), scaled by width 2 and
  // wall depth 0.2 around (5, 0).
  assert.ok(Math.abs(primitive.points[0].x - 4.0) < 1e-6);
  assert.ok(Math.abs(primitive.points[0].y - 0.1) < 1e-6);
  assert.ok(Math.abs(primitive.points[1].x - 6.0) < 1e-6);
  assert.ok(Math.abs(primitive.points[1].y - 0.1) < 1e-6);
  assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.opening_builtin_symbol')));
});
