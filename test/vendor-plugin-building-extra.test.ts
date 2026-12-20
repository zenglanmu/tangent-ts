// Contract tests for aliases, encodings and multi-view output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { base, polygon, parseResult, rows, spaceWriter, writeText, yansFrom } from './vendor-plugin-building-helpers.ts';
import { BitWriter, buildRecordsFrame, makeRecord, wallWriter } from './vendor-plugin-fixtures.ts';
import { hasGeometryDecoder, pendingClasses } from '../../../plugins/tch/src/core/classes.ts';

test('TCH_DIM is the legacy dimension alias', () => {
  const main = new BitWriter();
  base(main);
  main.byte(3);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(2);
  main.bitShort(1);
  main.bitDouble(Math.PI / 6);
  main.bitShort(0x90);
  main.bitDouble(990); main.bitDouble(1090);
  const record = makeRecord('TCH_DIM', 0x92an, main);
  const result = parseResult(decode(buildRecordsFrame(99n, 100n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[0].kind, 2);
});
test('pending registry entries never hide a decoded class', () => {
  const domains = ['arch', 'hvac', 'water', 'electric', 'structure', 'general'] as const;
  for (const domain of domains) {
    for (const name of pendingClasses(domain)) {
      assert.equal(hasGeometryDecoder(name), false, `${name} is decoded but still pending`);
    }
  }
});
test('TCH_PROMPTMARK reads R2000 inline text', () => {
  const main = new BitWriter();
  base(main);
  main.byte(2);
  main.bitLong(0); main.byte(0);
  main.bitShort(3);
  for (const byte of Buffer.from('R2K', 'ascii')) main.byte(byte);
  main.bitDouble(10); main.bitDouble(20);
  main.bitDouble(300); main.bitDouble(0); main.bitDouble(1);
  const record = makeRecord('TCH_PROMPTMARK', 0x92bn, main, { dwgVersion: 1015 });
  const result = parseResult(decode(buildRecordsFrame(101n, 102n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].text, 'R2K');
});
test('TCH_PROMPTMARK reads R2010 UTF-16 text stream', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(2);
  main.bitLong(0); main.byte(0);
  writeText(text, 'R10');
  main.bitDouble(10); main.bitDouble(20);
  main.bitDouble(300); main.bitDouble(0); main.bitDouble(1);
  const record = makeRecord('TCH_PROMPTMARK', 0x92cn, main, { text, dwgVersion: 1024 });
  const result = parseResult(decode(buildRecordsFrame(103n, 104n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].text, 'R10');
});
test('TCH_SPACE keeps a room whose metric block stores NaN', () => {
  const { main, text } = spaceWriter({
    number: 'NAN-1',
    name: 'NaN room',
    points: [[0, 0], [1000, 0], [0, 1000]],
    metrics: [9.7, 11.2, 9.7, 39.1, 42.8, 0, 3.12, 3000, 14100, Number.NaN],
  });
  const record = makeRecord('TCH_SPACE', 0x92dn, main, { text });
  const result = parseResult(decode(buildRecordsFrame(105n, 106n, [record])));
  assert.equal(result.status, 0);
  assert.ok(result.applied >= 1);
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.space_metrics_nan')));
});
test('TCH_WALL names an unsupported protection mark', () => {
  const main = wallWriter({ start: [0, 0, 0], end: [1000, 0, 0], left: 100, right: 100, height: 3000, mark: 3 });
  const record = makeRecord('TCH_WALL', 0x92en, main);
  const result = parseResult(decode(buildRecordsFrame(107n, 108n, [record])));
  assert.equal(result.status, 1);
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.wall_mark_unsupported')));
});
test('TCH_SLAB contributes its thickness band in elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(200); main.bitLong(60); main.bitDouble(500);
  polygon(main, [[0, 0], [5000, 0], [5000, 4000], [0, 4000]]);
  main.bitShort(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  const record = makeRecord('TCH_SLAB', 0x92fn, main);
  const frame = buildRecordsFrame(109n, 110n, [record]);
  const result = parseResult(decodeView(frame, 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.ok(result.entities[0].primitives.length > 0);
});
test('TCH_VERTSLAB contributes its face in elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3000); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(200); main.bitDouble(3000); main.bitDouble(0);
  main.byte(0);
  const record = makeRecord('TCH_VERTSLAB', 0x930n, main);
  const result = parseResult(decodeView(buildRecordsFrame(111n, 112n, [record]), 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.ok(result.entities[0].primitives.length >= 1);
  assert.ok(result.entities[0].primitives[0].points.length >= 8);
});
test('TCH_RAIL contributes its top line in elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); main.byte(0);
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [2000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitDouble(1000); main.bitDouble(50); main.byte(0);
  const record = makeRecord('TCH_RAIL', 0x931n, main);
  const result = parseResult(decodeView(buildRecordsFrame(113n, 114n, [record]), 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.equal(result.entities[0].primitives[0].points[0].y, 1000);
});
test('TCH_STEP contributes its riser band in elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitLong(3);
  main.bitDouble(300);
  polygon(main, [[0, 0], [300, 0], [300, 150], [0, 150]]);
  main.bitShort(1);
  main.bitDouble(20); main.bitDouble(150);
  const record = makeRecord('TCH_STEP', 0x932n, main);
  const result = parseResult(decodeView(buildRecordsFrame(115n, 116n, [record]), 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.ok(result.entities[0].primitives.length > 0);
});
test('TCH_BALCONY contributes its band and railing in elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitLong(0);
  main.bitDouble(1200);
  polygon(main, [[0, 0], [3000, 0], [3000, 1200], [0, 1200]]);
  for (const value of [100, 100, 900, 0]) main.bitDouble(value);
  const record = makeRecord('TCH_BALCONY', 0x933n, main);
  const result = parseResult(decodeView(buildRecordsFrame(117n, 118n, [record]), 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.ok(result.entities[0].primitives.length > 0);
});
test('TCH_HANDRAIL contributes its top line in elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); main.byte(1); main.byte(0); main.byte(0);
  main.bitShort(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3000); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); // width
  main.bitDouble(100); // height
  main.byte(0); main.byte(0);
  const record = makeRecord('TCH_HANDRAIL', 0x934n, main);
  const result = parseResult(decodeView(buildRecordsFrame(119n, 120n, [record]), 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.equal(result.entities[0].primitives[0].points[0].y, 100);
  assert.ok(result.diagnostics.some(line => line.includes('view_handrail_fallback: 1')));
});
test('TCH_CURTAIN_WALL contributes its wall prism in elevation', () => {
  const main = wallWriter({
    start: [0, 0, 0], end: [4000, 0, 0], left: 100, right: 100, height: 3000,
    trailing: 1,
  });
  main.byte(7);
  for (let index = 0; index < 6; index += 1) main.bitDouble(1);
  main.byte(0); main.byte(0);
  const record = makeRecord('TCH_CURTAIN_WALL', 0x935n, main);
  const result = parseResult(decodeView(buildRecordsFrame(121n, 122n, [record]), 'elevation'));
  assert.equal(result.entities.length, 1);
  assert.ok(result.entities[0].primitives.length > 0);
});
test('new multi-view classes round-trip through semantics', () => {
  const slabMain = new BitWriter();
  base(slabMain);
  slabMain.byte(1); slabMain.bitDouble(200); slabMain.bitLong(60); slabMain.bitDouble(500);
  polygon(slabMain, [[0, 0], [5000, 0], [5000, 4000], [0, 4000]]);
  slabMain.bitShort(0);
  slabMain.bitDouble(0); slabMain.bitDouble(0); slabMain.bitDouble(1);
  const slab = makeRecord('TCH_SLAB', 0x936n, slabMain);

  const railMain = new BitWriter();
  base(railMain);
  railMain.byte(1); railMain.byte(0); railMain.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [2000, 0, 0]] as const) {
    railMain.bitDouble(x); railMain.bitDouble(y); railMain.bitDouble(z); railMain.bitDouble(0);
  }
  railMain.bitDouble(1000); railMain.bitDouble(50); railMain.byte(0);
  const rail = makeRecord('TCH_RAIL', 0x937n, railMain);

  const stepMain = new BitWriter();
  base(stepMain);
  stepMain.byte(1); stepMain.bitLong(3); stepMain.bitDouble(300);
  polygon(stepMain, [[0, 0], [300, 0], [300, 150], [0, 150]]);
  stepMain.bitShort(1);
  stepMain.bitDouble(20); stepMain.bitDouble(150);
  const step = makeRecord('TCH_STEP', 0x938n, stepMain);

  const frame = buildRecordsFrame(123n, 124n, [slab, rail, step]);
  const fromRecords = parseResult(decodeView(frame, 'elevation'));
  const fromRows = parseResult(decodeView(yansFrom(rows(frame)), 'elevation'));
  assert.equal(fromRows.entities.length, fromRecords.entities.length);
  assert.equal(
    fromRows.entities.reduce((sum, entity) => sum + entity.primitives.length, 0),
    fromRecords.entities.reduce((sum, entity) => sum + entity.primitives.length, 0),
  );
});
test('TCH_DIMENSION round-trips through semantics', () => {
  const main = new BitWriter();
  base(main);
  main.byte(3);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(2);
  main.bitShort(1);
  main.bitDouble(Math.PI / 6);
  main.bitShort(0x90);
  main.bitDouble(990); main.bitDouble(1090);
  const record = makeRecord('TCH_DIMENSION', 0x939n, main);
  const frame = buildRecordsFrame(125n, 126n, [record]);
  const fromRows = parseResult(decode(yansFrom(rows(frame))));
  assert.equal(fromRows.status, 0);
  assert.equal(fromRows.applied, 2);
  assert.equal(fromRows.entities[0].primitives[0].kind, 2);
  assert.equal(fromRows.entities[0].primitives[1].text, '30°');
});
test('decoded classes have a semantics case or a known gap', () => {
  const indexSource = fs.readFileSync(
    new URL('../../../plugins/tch/src/decode/decoders.ts', import.meta.url), 'utf8',
  );
  const semanticsDir = new URL('../../../plugins/tch/src/semantics/', import.meta.url);
  const readSemanticsTree = (dir: URL): string => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory()
      ? [readSemanticsTree(new URL(entry.name + '/', dir))]
      : entry.name.endsWith('.ts') ? [fs.readFileSync(new URL(entry.name, dir), 'utf8')] : [])
    .join('\n');
  const semanticsSource = readSemanticsTree(semanticsDir);
  const decoded = [...indexSource.matchAll(/^  (TCH_[A-Z0-9_]+):/gm)].map(match => match[1]);
  const cases = new Set([...semanticsSource.matchAll(/case '(TCH_[A-Z0-9_]+)'/g)].map(match => match[1]));
  const knownGaps = new Set<string>();
;
  const missing = [...new Set(decoded)].filter(name => !cases.has(name) && !knownGaps.has(name));
  assert.deepEqual(missing, []);
});
