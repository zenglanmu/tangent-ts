// Contract tests for the room/slab/step/rail building classes.
//
// Layouts follow the official field order after the shared base; synthetic
// records keep the geometry small enough to assert exactly.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView, extractSemantics } from '../../../plugins/tch/src/index.ts';
import {
  SEMANTICS_REQUEST_MAGIC,
  encodeSemanticsFrame,
} from '../../../plugins/tch/src/semantics/index.ts';
import type { SemanticsRow } from '../../../plugins/tch/src/semantics/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord, wallWriter } from './vendor-plugin-fixtures.ts';
import { hasGeometryDecoder, pendingClasses } from '../../../plugins/tch/src/core/classes.ts';

function writeText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    writer.byte(code & 0xff);
    writer.byte((code >>> 8) & 0xff);
  }
}

import { base, polygon, parseResult, rows, yansFrom, spaceWriter } from './vendor-plugin-building-helpers.ts';

// Tests
// ---------------------------------------------------------------------------

test('TCH_SPACE draws the closed room boundary and its number/name', () => {
  const { main, text } = spaceWriter({
    number: '2421',
    name: '排烟机房',
    points: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]],
  });
  const record = makeRecord('TCH_SPACE', 0x900n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(1n, 2n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 3);
  const primitives = result.entities[0].primitives;
  assert.equal(primitives[0].kind, 0);
  assert.equal(primitives[0].points.length, 5);
  const labels = primitives.filter(primitive => primitive.kind === 4).map(primitive => primitive.text);
  assert.deepEqual(labels.sort(), ['2421', '排烟机房']);
});

test('TCH_SPACE round-trips through semantics', () => {
  const { main, text } = spaceWriter({
    number: '2603',
    name: '排烟机房',
    points: [[0, 0], [3000, 0], [3000, 2000], [0, 2000]],
  });
  const record = makeRecord('TCH_SPACE', 0x901n, main, { text });
  const frame = buildRecordsFrame(3n, 4n, [record]);
  const fromRecords = parseResult(decode(frame));
  const fromRows = parseResult(decode(yansFrom(rows(frame))));
  assert.equal(fromRows.applied, fromRecords.applied);
  assert.deepEqual(fromRows.entities.map(entity => entity.primitives.length), [3]);
});

test('TCH_SLAB draws the 2D boundary at zero and the hole at the stored elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(200); // thickness
  main.bitLong(0); // visibility mask (all boundary edges visible)
  main.bitDouble(500); // elevation
  polygon(main, [[0, 0], [5000, 0], [5000, 4000], [0, 4000]]);
  main.bitShort(1); // one hole
  polygon(main, [[1000, 1000], [2000, 1000], [2000, 2000], [1000, 2000]]);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1); // normal
  const record = makeRecord('TCH_SLAB', 0x902n, main);
  const result = parseResult(decode(buildRecordsFrame(5n, 6n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 8);
  assert.ok(result.entities[0].primitives.slice(0, 4).every(primitive => primitive.points[0].z === 0));
  assert.ok(result.entities[0].primitives.slice(4).every(primitive => primitive.points[0].z === 500));
});

test('TCH_STEP draws its stepped edges in plan at z=0', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitLong(3); // type
  main.bitDouble(300); // elevation
  polygon(main, [[0, 0], [300, 0], [300, 150], [0, 150]]);
  main.bitShort(1); // one riser level
  main.bitDouble(20); main.bitDouble(150);
  const record = makeRecord('TCH_STEP', 0x903n, main);
  const result = parseResult(decode(buildRecordsFrame(7n, 8n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[0].points[0].z, 0);
});

test('TCH_HANDRAIL draws the 3D path', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); // poly-path version
  main.byte(1);
  main.byte(0); // type
  main.byte(0); // open
  main.bitShort(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3000); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); // width
  main.bitDouble(100); // height
  main.byte(0); main.byte(1); // alignment 0, Has2D
  const record = makeRecord('TCH_HANDRAIL', 0x904n, main);
  const result = parseResult(decode(buildRecordsFrame(11n, 12n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 4);
  assert.deepEqual(
    result.entities[0].primitives.map(primitive => primitive.kind),
    [0, 0, 1, 1],
  );
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});
function handleWriter(values: readonly bigint[]): BitWriter {
  const writer = new BitWriter();
  for (const value of values) {
    const bytes: number[] = [];
    for (let temp = value; temp > 0n; temp >>= 8n) bytes.unshift(Number(temp & 0xffn));
    writer.byte(bytes.length);
    for (const byte of bytes) writer.byte(byte);
  }
  return writer;
}

test('TCH_BALCONY draws its outline at the stored elevation', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitLong(0); // type
  main.bitDouble(1200); // elevation
  polygon(main, [[0, 0], [3000, 0], [3000, 1200], [0, 1200]]);
  for (const value of [100, 100, 900, 0]) main.bitDouble(value);
  const record = makeRecord('TCH_BALCONY', 0x905n, main);
  const result = parseResult(decode(buildRecordsFrame(21n, 22n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
  assert.equal(result.entities[0].primitives[0].points[0].z, 1200);
});

test('TCH_RAIL draws the rail polyline', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.byte(0); // closed
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [2000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitDouble(1000); main.bitDouble(50); main.byte(4); // Has2D
  const record = makeRecord('TCH_RAIL', 0x906n, main);
  const result = parseResult(decode(buildRecordsFrame(23n, 24n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});

test('TCH_POLY_CURVE draws its 3D polyline', () => {
  const main = new BitWriter();
  base(main);
  main.byte(0); // base polycurve version
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 500]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.byte(0); // open
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  const record = makeRecord('TCH_POLY_CURVE', 0x907n, main);
  const result = parseResult(decode(buildRecordsFrame(25n, 26n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});

test('TCH_MVINSERT uses the 2D block in plan and the 3D block in views', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.byte(1); // view kind
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1); main.bitDouble(1); main.bitDouble(1); main.bitDouble(0);
  const record = makeRecord('TCH_MVINSERT', 0x908n, main, { handle: handleWriter([0xAAAn, 0xBBBn]) });
  const frame = buildRecordsFrame(27n, 28n, [record]);
  const plan = parseResult(decode(frame));
  assert.equal(plan.status, 0);
  assert.equal(plan.entities[0].primitives[0].kind, 5);
  assert.equal(plan.entities[0].primitives[0].block, 0xAAAn);
  const axon = parseResult(decodeView(frame, 'axon'));
  assert.equal(axon.status, 0);
  assert.equal(axon.entities[0].primitives[0].kind, 5);
  assert.equal(axon.entities[0].primitives[0].block, 0xBBBn);
});
test('TCH_SPACE reads its strings inline on an AC1018 record', () => {
  const main = new BitWriter();
  base(main, 130);
  main.byte(6);
  main.bitShort(49);
  main.bitDouble(1000); main.bitDouble(2000); main.bitDouble(0);
  for (const value of ['2421', 'ROOM-1']) {
    // R2004 inline string: BitShort byte length + code-page bytes.
    main.bitShort(Buffer.byteLength(value, 'utf8'));
    for (const byte of Buffer.from(value, 'utf8')) main.byte(byte);
  }
  for (const value of [9.7, 11.2, 9.7, 39.1, 42.8, 0, 3.12, 3000, 14100, 12800]) {
    main.bitDouble(value);
  }
  polygon(main, [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]);
  const record = makeRecord('TCH_SPACE', 0x909n, main, { dwgVersion: 1018 });
  const result = parseResult(decode(buildRecordsFrame(29n, 30n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 3);
  const labels = result.entities[0].primitives
    .filter(primitive => primitive.kind === 4)
    .map(primitive => primitive.text);
  assert.deepEqual(labels.sort(), ['2421', 'ROOM-1']);
});
test('TCH_APRON draws its base polyline', () => {
  const main = new BitWriter();
  base(main);
  main.byte(0); // polycurve base version
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [5000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.byte(0); // open
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1); // normal
  main.byte(1); // apron version
  main.bitDouble(600); main.bitDouble(0);
  main.bitShort(0);
  main.bitLong(20);
  const record = makeRecord('TCH_APRON', 0x90an, main);
  const result = parseResult(decode(buildRecordsFrame(31n, 32n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});
test('TCH_OPENINGSLOT draws its closed path', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitShort(1); // subtype
  main.pushBit(0); // style boolean
  main.bitShort(0); main.bitShort(1); main.bitShort(2);
  main.bitShort(1); // closed
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  for (let index = 0; index < 12; index += 1) main.bitDouble(0);
  main.bitShort(0);
  const record = makeRecord('TCH_OPENINGSLOT', 0x90bn, main);
  const result = parseResult(decode(buildRecordsFrame(33n, 34n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 3);
});
test('TCH_AREAREDLINE draws the labelled boundary', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); // base point
  main.bitShort(0); // subtype
  main.pushBit(1); // closed
  main.bitDouble(300); // label height
  main.bitLong(3);
  for (const [x, y] of [[0, 0], [2000, 0], [2000, 1000]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(0);
    text.bitShort(1);
    text.byte(65); text.byte(0); // 'A'
  }
  const record = makeRecord('TCH_AREAREDLINE', 0x90cn, main, { text });
  const result = parseResult(decode(buildRecordsFrame(35n, 36n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 4);
  assert.equal(result.entities[0].primitives[0].points.length, 4);
});
test('TCH_WALLPATCH draws its curve list and outline', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitShort(1); // one curve
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(2000); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); // bulge
  main.bitDouble(100); // value
  polygon(main, [[0, 0], [2000, 0], [2000, 300], [0, 300]]);
  main.bitDouble(50); // second
  main.byte(0); // handle count
  main.byte(2); // type
  const record = makeRecord('TCH_WALLPATCH', 0x90dn, main);
  const result = parseResult(decode(buildRecordsFrame(37n, 38n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 4);
});
test('TCH_WALL_PATCH version 4 allows an empty curve list', () => {
  const main = new BitWriter();
  base(main);
  main.byte(4);
  main.bitShort(0); // no curves
  main.bitDouble(100);
  polygon(main, [[0, 0], [2000, 0], [2000, 300], [0, 300]]);
  main.bitDouble(50);
  main.byte(0); main.byte(2);
  main.byte(0); main.byte(0);
  main.bitLong(0); main.bitDouble(0);
  const record = makeRecord('TCH_WALL_PATCH', 0x90fn, main);
  const result = parseResult(decode(buildRecordsFrame(41n, 42n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 3);
});
test('TCH_LANDFORM draws boundary and holes at their elevations', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  polygon(main, [[0, 0], [5000, 0], [5000, 4000], [0, 4000]]);
  main.bitDouble(100); // boundary elevation
  main.bitLong(1); // one hole
  polygon(main, [[1000, 1000], [2000, 1000], [2000, 2000], [1000, 2000]]);
  main.bitDouble(150);
  main.bitShort(0); main.bitShort(0);
  main.bitDouble(0); main.bitDouble(0);
  main.bitLong(0);
  const record = makeRecord('TCH_LANDFORM', 0x90en, main);
  const result = parseResult(decode(buildRecordsFrame(39n, 40n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[0].points[0].z, 100);
  assert.equal(result.entities[0].primitives[1].points[0].z, 150);
});
test('TCH_VERTSLAB draws its panel footprint', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3000); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(200); main.bitDouble(3000); main.bitDouble(0);
  main.byte(1);
  const record = makeRecord('TCH_VERTSLAB', 0x90fn, main);
  const result = parseResult(decode(buildRecordsFrame(41n, 42n, [record])));
  assert.equal(result.status, 0);
  const points = result.entities[0].primitives[0].points;
  assert.equal(points.length, 8);
  assert.equal(points[0].y, 100);
  assert.equal(points[0].x, 0);
});
test('TCH_CURTAIN_WALL reuses the wall body and reads its grid fields', () => {
  const main = wallWriter({
    start: [0, 0, 0], end: [4000, 0, 0], left: 100, right: 100, height: 3000,
    trailing: 1,
  });
  main.byte(7); // marker
  for (let index = 0; index < 6; index += 1) main.bitDouble(1);
  main.byte(0); main.byte(0);
  const record = makeRecord('TCH_CURTAIN_WALL', 0x910n, main);
  const result = parseResult(decode(buildRecordsFrame(43n, 44n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
  assert.equal(result.entities[0].primitives[0].points.length, 8);
});
test('TCH_SHEET draws the cell grid and cell text', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(1); // sheet version
  main.byte(1); main.byte(0); // grid style v1, flags 0
  main.byte(1); main.byte(0); // divider 1
  main.byte(1); main.byte(0); // divider 2
  // title row + cell + title version/byte
  main.byte(1); main.byte(1); main.byte(0); main.byte(0); main.bitDouble(400); main.byte(0);
  main.byte(1); main.bitShort(0); main.byte(1); main.byte(0);
  writeText(text, '门窗表');
  main.byte(1); main.byte(0);
  // one column
  main.byte(1);
  main.byte(1); main.byte(1); main.byte(0); main.byte(1); main.byte(0); main.byte(0); main.bitDouble(1000);
  // one row
  main.byte(1);
  main.byte(1); main.byte(1); main.byte(0); main.byte(0); main.bitDouble(500); main.byte(0);
  main.bitShort(0); // no ranges
  // one cell
  main.byte(1); main.bitShort(0); main.byte(1); main.byte(0);
  writeText(text, '甲级防火门');
  main.bitDouble(0); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_SHEET', 0x911n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(45n, 46n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 5);
  const labels = result.entities[0].primitives
    .filter(primitive => primitive.kind === 4)
    .map(primitive => primitive.text);
  assert.deepEqual(labels, ['甲级防火门']);
});
test('TCH_RECT draws a rotated rectangle', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitShort(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); main.bitDouble(500); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  main.byte(0);
  const record = makeRecord('TCH_RECT', 0x912n, main);
  const result = parseResult(decode(buildRecordsFrame(47n, 48n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 5);
  assert.deepEqual(result.entities[0].primitives[0].points[2], { x: 1000, y: 500, z: 0 });
});
test('TCH_SLOPE draws the boundary and nested children', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitShort(0); main.bitShort(0); main.bitShort(0);
  main.pushBit(0); main.pushBit(0); main.pushBit(0);
  main.bitLong(0); // handle count
  main.bitDouble(100); // root elevation
  polygon(main, [[0, 0], [2000, 0], [2000, 1000], [0, 1000]]);
  main.bitShort(1); // one child
  main.bitDouble(150);
  polygon(main, [[500, 200], [1000, 200], [1000, 600], [500, 600]]);
  main.bitShort(0);
  const record = makeRecord('TCH_SLOPE', 0x913n, main);
  const result = parseResult(decode(buildRecordsFrame(49n, 50n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[0].points[0].z, 100);
  assert.equal(result.entities[0].primitives[1].points[0].z, 150);
});
test('TCH_ARCSTAIR draws both flight outlines', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); main.bitShort(0); main.bitDouble(1200); main.byte(0); // stair base
  main.byte(1); // arc stair version
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  for (const value of [3000, 0, 1.5, 3]) main.bitDouble(value);
  polygon(main, [[0, 0], [3000, 0], [3000, 1200], [0, 1200]]);
  polygon(main, [[500, 0], [2500, 0], [2500, 1000], [500, 1000]]);
  const record = makeRecord('TCH_ARCSTAIR', 0x914n, main);
  const result = parseResult(decode(buildRecordsFrame(51n, 52n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
});
test('TCH_CURVESTAIR draws its two bulged edges', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); main.bitShort(0); main.bitDouble(1200); main.byte(0); // stair base
  main.byte(1); main.bitDouble(1200); // curve stair version + width
  for (const [x1, y1, x2, y2, bulge] of [[0, 0, 3000, 0, 0], [0, 1200, 3000, 1200, 0.3]] as const) {
    main.bitDouble(x1); main.bitDouble(y1); main.bitDouble(x2); main.bitDouble(y2); main.bitDouble(bulge);
  }
  const record = makeRecord('TCH_CURVESTAIR', 0x915n, main);
  const result = parseResult(decode(buildRecordsFrame(53n, 54n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[1].kind, 2);
});
test('TCH_NETSHELF draws its tray path', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(300); main.bitDouble(100); main.pushBit(0);
  main.bitShort(2);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(3000); main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_NETSHELF', 0x916n, main);
  const result = parseResult(decode(buildRecordsFrame(55n, 56n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});
test('TCH_PROMPTMARK draws its text at the stored position', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(2);
  main.bitLong(0); main.byte(0);
  writeText(text, '标注');
  main.bitDouble(10); main.bitDouble(20);
  main.bitDouble(300); main.bitDouble(0.5); main.bitDouble(1);
  const record = makeRecord('TCH_PROMPTMARK', 0x917n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(57n, 58n, [record])));
  assert.equal(result.status, 0);
  const textPrimitive = result.entities[0].primitives[0];
  assert.equal(textPrimitive.kind, 4);
  assert.equal(textPrimitive.text, '标注');
});
test('TCH_POLYMESH draws polygon wireframes', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitShort(1); // one polygon
  main.bitShort(3);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 100], [0, 1000, 200]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitShort(0); // doubles
  main.bitShort(0); // points
  const record = makeRecord('TCH_POLYMESH', 0x918n, main);
  const result = parseResult(decode(buildRecordsFrame(59n, 60n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 3);
});
test('TCH_PROMPTMARK reads inline text on an AC1018 record', () => {
  const main = new BitWriter();
  base(main);
  main.byte(2);
  main.bitLong(0); main.byte(0);
  main.bitShort(4);
  for (const byte of Buffer.from('MARK', 'ascii')) main.byte(byte);
  main.bitDouble(10); main.bitDouble(20);
  main.bitDouble(300); main.bitDouble(0); main.bitDouble(1);
  const record = makeRecord('TCH_PROMPTMARK', 0x918n, main, { dwgVersion: 1018 });
  const result = parseResult(decode(buildRecordsFrame(61n, 62n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].text, 'MARK');
});

test('TCH_POLY_CURVE decodes on an AC1018 record', () => {
  const main = new BitWriter();
  base(main);
  main.byte(0);
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  const record = makeRecord('TCH_POLY_CURVE', 0x919n, main, { dwgVersion: 1018 });
  const result = parseResult(decode(buildRecordsFrame(63n, 64n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});
test('TCH_DIMENSION draws an angular dimension arc and label', () => {
  const main = new BitWriter();
  base(main);
  main.byte(3);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(2); // start angle + height factor
  main.bitShort(1);
  main.bitDouble(Math.PI / 6); // 30 degrees
  main.bitShort(0x90);
  main.bitDouble(990); main.bitDouble(1090);
  const record = makeRecord('TCH_DIMENSION', 0x91an, main);
  const result = parseResult(decode(buildRecordsFrame(65n, 66n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[0].kind, 2);
  const label = result.entities[0].primitives[1];
  assert.equal(label.kind, 4);
  assert.equal(label.text, '30°');
});
test('TCH_DIMENSION draws a linear dimension from point+direction+length', () => {
  const main = new BitWriter();
  base(main);
  main.byte(3);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(16.67);
  main.bitShort(1);
  main.bitDouble(1000);
  main.bitShort(0x80);
  const record = makeRecord('TCH_DIMENSION', 0x91bn, main);
  const result = parseResult(decode(buildRecordsFrame(67n, 68n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[0].kind, 1);
  assert.equal(result.entities[0].primitives[1].text, '1000');
});
test('TCH_TDBINSIGHT draws its label at the anchor', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(1); main.bitDouble(300); // symb base
  main.byte(1); // insight version
  main.bitShort(0);
  writeText(text, '视线');
  writeText(text, '');
  main.bitDouble(100); main.bitDouble(200); main.bitDouble(0);
  for (let index = 0; index < 3; index += 1) main.bitDouble(0);
  main.bitLong(0); main.byte(0); main.bitDouble(0);
  const record = makeRecord('TCH_TDBINSIGHT', 0x91cn, main, { text });
  const result = parseResult(decode(buildRecordsFrame(69n, 70n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].text, '视线');
});
test('TCH_COORD draws the leader and label', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(1); main.bitDouble(300);
  main.byte(6);
  main.byte(0); main.byte(0);
  main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); main.bitDouble(0);
  main.bitDouble(500); main.bitDouble(500);
  main.byte(0);
  main.bitDouble(0); main.bitDouble(0);
  main.byte(0);
  main.bitDouble(1000); main.bitDouble(200);
  writeText(text, 'A');
  const record = makeRecord('TCH_COORD', 0x91dn, main, { text });
  const result = parseResult(decode(buildRecordsFrame(71n, 72n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[1].text, 'A');
});
test('TCH_POLYMESH2 draws the base path and polygons', () => {
  const main = new BitWriter();
  base(main);
  main.byte(0); // polycurve base version
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.byte(0); // open
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  main.byte(1); main.byte(0); // curve mesh version + byte
  main.bitDouble(0); main.bitDouble(0); // helper point
  polygon(main, [[0, 0], [100, 0], [0, 100]]);
  main.byte(1); // polymesh2 version
  main.bitShort(1);
  main.bitShort(3);
  for (const [x, y, z] of [[0, 0, 0], [500, 0, 0], [0, 500, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitShort(0); main.bitShort(0);
  const record = makeRecord('TCH_POLYMESH2', 0x91en, main);
  const result = parseResult(decode(buildRecordsFrame(73n, 74n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
});
test('TCH_CURVEMESH draws its path and outline', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  main.byte(0); // open
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitDouble(0); main.bitDouble(0);
  polygon(main, [[0, 0], [100, 0], [0, 100]]);
  const record = makeRecord('TCH_CURVEMESH', 0x91fn, main);
  const result = parseResult(decode(buildRecordsFrame(75n, 76n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 4);
  assert.deepEqual(
    result.entities[0].primitives.map(primitive => primitive.kind),
    [0, 0, 1, 1],
  );
});
test('TCH_REGION draws its boundary and label', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(1);
  polygon(main, [[0, 0], [1000, 0], [0, 1000]]);
  writeText(text, '区域A');
  writeText(text, '');
  main.bitLong(0); main.bitLong(0); main.bitDouble(0);
  main.bitLong(0); main.bitLong(0);
  const record = makeRecord('TCH_REGION', 0x920n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(77n, 78n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[1].text, '区域A');
});
test('TCH_CAMERA draws its sight line', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); main.bitDouble(0); main.bitDouble(0);
  main.byte(0);
  main.bitDouble(45); main.bitDouble(0.1); main.bitDouble(1000);
  main.byte(0);
  const record = makeRecord('TCH_CAMERA', 0x921n, main);
  const result = parseResult(decode(buildRecordsFrame(79n, 80n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[0].points.length, 2);
});
test('TCH_CUSPROOF draws its roof-base polygons', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1); // cusp version
  main.byte(1); // roof base version
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.byte(0);
  main.bitShort(0); main.bitShort(0);
  main.bitLong(1);
  polygon(main, [[0, 0], [3000, 0], [3000, 2000], [0, 2000]]);
  main.bitLong(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  for (let index = 0; index < 3; index += 1) main.bitDouble(0);
  main.byte(0);
  const record = makeRecord('TCH_CUSPROOF', 0x922n, main);
  const result = parseResult(decode(buildRecordsFrame(81n, 82n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
});
test('TCH_WIREDIM draws its run and label', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.bitShort(1);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0], [2000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z);
  }
  main.pushBit(0);
  main.bitDouble(0); main.bitDouble(300); // values
  writeText(text, 'BV');
  writeText(text, '');
  main.bitDouble(0);
  const record = makeRecord('TCH_WIREDIM', 0x923n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(83n, 84n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[1].text, 'BV');
});
test('TCH_ASCENT draws the arrow and 上 label', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(300); main.byte(0);
  main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(1000); main.bitDouble(0);
  const record = makeRecord('TCH_ASCENT', 0x924n, main);
  const result = parseResult(decode(buildRecordsFrame(85n, 86n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 3);
  assert.equal(result.entities[0].primitives[2].text, '上');
});
test('new building classes round-trip through semantics', () => {
  const slabMain = new BitWriter();
  base(slabMain);
  slabMain.byte(1); slabMain.bitDouble(200); slabMain.bitLong(60); slabMain.bitDouble(0);
  polygon(slabMain, [[0, 0], [1000, 0], [1000, 1000], [0, 1000]]);
  slabMain.bitShort(0);
  slabMain.bitDouble(0); slabMain.bitDouble(0); slabMain.bitDouble(1);
  const slab = makeRecord('TCH_SLAB', 0x930n, slabMain);

  const rectMain = new BitWriter();
  base(rectMain);
  rectMain.byte(1); rectMain.bitShort(0);
  rectMain.bitDouble(0); rectMain.bitDouble(0); rectMain.bitDouble(0);
  rectMain.bitDouble(500); rectMain.bitDouble(300); rectMain.bitDouble(0); rectMain.bitDouble(0);
  rectMain.bitDouble(0); rectMain.bitDouble(0); rectMain.bitDouble(1);
  rectMain.byte(0);
  const rect = makeRecord('TCH_RECT', 0x931n, rectMain);

  const cameraMain = new BitWriter();
  base(cameraMain);
  cameraMain.byte(1);
  cameraMain.bitDouble(0); cameraMain.bitDouble(0); cameraMain.bitDouble(0);
  cameraMain.bitDouble(1000); cameraMain.bitDouble(0); cameraMain.bitDouble(0);
  cameraMain.byte(0);
  cameraMain.bitDouble(0); cameraMain.bitDouble(0); cameraMain.bitDouble(0);
  cameraMain.byte(0);
  const camera = makeRecord('TCH_CAMERA', 0x932n, cameraMain);

  const frame = buildRecordsFrame(87n, 88n, [slab, rect, camera]);
  const fromRecords = parseResult(decode(frame));
  const fromRows = parseResult(decode(yansFrom(rows(frame))));
  assert.equal(fromRows.status, fromRecords.status);
  assert.equal(fromRows.applied, fromRecords.applied);
  assert.equal(fromRows.entities.length, fromRecords.entities.length);
});
test('TCH_WIREDIM2 draws the multi-wire run and label', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.bitShort(1);
  for (const [x, y, z] of [[0, 0, 0], [2000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z);
  }
  main.bitShort(1);
  main.bitDouble(1000); main.bitDouble(500); main.bitDouble(0);
  main.pushBit(0); main.pushBit(0);
  main.bitDouble(0); main.bitDouble(300);
  writeText(text, 'W1'); writeText(text, '');
  main.bitDouble(0);
  writeText(text, 'X');
  const record = makeRecord('TCH_WIREDIM2', 0x925n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(89n, 90n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 2);
  assert.equal(result.entities[0].primitives[1].text, 'W1');
});
test('TCH_SHEET reads inline title/cell strings on AC1018', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.byte(1); main.byte(0);
  main.byte(1); main.byte(0);
  main.byte(1); main.byte(0);
  main.byte(1); main.byte(1); main.byte(0); main.byte(0); main.bitDouble(400); main.byte(0);
  main.byte(1); main.bitShort(0); main.byte(1); main.byte(0);
  main.bitShort(1); main.byte(84); // 'T'
  main.byte(1); main.byte(0);
  main.byte(1);
  main.byte(1); main.byte(1); main.byte(0); main.byte(1); main.byte(0); main.byte(0); main.bitDouble(1000);
  main.byte(1);
  main.byte(1); main.byte(1); main.byte(0); main.byte(0); main.bitDouble(500); main.byte(0);
  main.bitShort(0);
  main.byte(1); main.bitShort(0); main.byte(1); main.byte(0);
  main.bitShort(1); main.byte(65); // 'A'
  main.bitDouble(0); main.byte(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_SHEET', 0x926n, main, { dwgVersion: 1018 });
  const result = parseResult(decode(buildRecordsFrame(91n, 92n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 5);
  assert.equal(result.entities[0].primitives.filter(p => p.kind === 4)[0].text, 'A');
});
test('TCH_REGION reads its inline label on AC1018', () => {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  polygon(main, [[0, 0], [1000, 0], [0, 1000]]);
  main.bitShort(1); main.byte(82); // 'R'
  main.bitShort(0);
  main.bitLong(0); main.bitLong(0); main.bitDouble(0);
  main.bitLong(0); main.bitLong(0);
  const record = makeRecord('TCH_REGION', 0x927n, main, { dwgVersion: 1018 });
  const result = parseResult(decode(buildRecordsFrame(93n, 94n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[1].text, 'R');
});

test('TCH_WIREDIM reads inline labels on AC1018', () => {
  const main = new BitWriter();
  base(main);
  main.bitShort(1);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0], [2000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z);
  }
  main.pushBit(0);
  main.bitDouble(0); main.bitDouble(300);
  main.bitShort(2); main.byte(66); main.byte(86); // 'BV'
  main.bitShort(0);
  main.bitDouble(0);
  const record = makeRecord('TCH_WIREDIM', 0x928n, main, { dwgVersion: 1018 });
  const result = parseResult(decode(buildRecordsFrame(95n, 96n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.entities[0].primitives[1].text, 'BV');
});
test('TCH_DORMER draws its label', () => {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main);
  main.byte(2);
  main.bitShort(1);
  for (let index = 0; index < 11; index += 1) main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(1);
  main.pushBit(0);
  main.bitDouble(300); // text height
  writeText(text, 'D');
  main.bitDouble(0); main.bitDouble(0);
  const record = makeRecord('TCH_DORMER', 0x929n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(97n, 98n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
  assert.equal(result.entities[0].primitives[0].text, 'D');
});
test('TCH_WALL accepts the base-5 R2000 header', () => {
  const record = makeRecord('TCH_WALL', 0x93an, wallWriter({
    start: [0, 0, 0], end: [1000, 0, 0], left: 100, right: 100, height: 3000,
    baseVersion: 5,
  }));
  const result = parseResult(decode(buildRecordsFrame(151n, 152n, [record])));
  assert.equal(result.status, 0);
  assert.ok(result.applied > 0);
});
test('TCH_TEXT decodes a base-5 R2000 record', () => {
  const main = new BitWriter();
  main.byte(5); main.bitDouble(100); main.bitDouble(0); main.byte(0); main.bitLong(0);
  main.byte(1);
  main.bitShort(3);
  for (const byte of Buffer.from('OLD', 'ascii')) main.byte(byte);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(300); main.bitDouble(0); main.byte(5);
  const record = makeRecord('TCH_TEXT', 0x93bn, main, { dwgVersion: 1015 });
  const result = parseResult(decode(buildRecordsFrame(153n, 154n, [record])));
  assert.equal(result.status, 0);
  assert.ok(result.entities[0].primitives.some(primitive => primitive.text === 'OLD'));
});
test('TCH_RAIL v2 with a small key stays plain', () => {
  const main = new BitWriter();
  base(main);
  main.byte(2); main.byte(0); // version + encryption key
  main.byte(0); main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [2000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.bitDouble(1000); main.bitDouble(50); main.byte(4); // Has2D
  const record = makeRecord('TCH_RAIL', 0x93cn, main);
  const result = parseResult(decode(buildRecordsFrame(155n, 156n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 1);
});
test('TCH_CURVEMESH v2 low-key uses raw point2d', () => {
  const main = new BitWriter();
  base(main);
  main.byte(2); main.byte(1); // version + key
  main.byte(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(1); main.byte(0);
  main.bitShort(2);
  for (const [x, y, z] of [[0, 0, 0], [1000, 0, 0]] as const) {
    main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); main.bitDouble(0);
  }
  main.rawDouble(0); main.rawDouble(0);
  polygon(main, [[0, 0], [100, 0], [0, 100]]);
  const record = makeRecord('TCH_CURVEMESH', 0x93dn, main);
  const result = parseResult(decode(buildRecordsFrame(157n, 158n, [record])));
  assert.equal(result.status, 0);
  assert.ok(result.applied > 0);
});
test('TCH_TEXT decodes a base-4 legacy record', () => {
  const main = new BitWriter();
  main.byte(4); main.bitDouble(100); main.bitDouble(0); main.byte(0);
  main.byte(1); main.bitShort(3);
  for (const byte of Buffer.from('OLD', 'ascii')) main.byte(byte);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(300); main.bitDouble(0); main.byte(5);
  const record = makeRecord('TCH_TEXT', 0x93en, main, { dwgVersion: 1015 });
  const result = parseResult(decode(buildRecordsFrame(43n, 44n, [record])));
  assert.equal(result.status, 0);
  assert.ok(result.entities[0].primitives.some(primitive => primitive.text === 'OLD'));
});
test('TCH_FIREZONE uses the space boundary as its fire-zone outline', () => {
  const { main, text } = spaceWriter({
    number: 'FZ-1',
    name: '防火分区',
    points: [[0, 0], [2000, 0], [2000, 1500], [0, 1500]],
  });
  const record = makeRecord('TCH_FIREZONE', 0x930n, main, { text });
  const result = parseResult(decode(buildRecordsFrame(301n, 302n, [record])));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 3);
  assert.equal(result.entities[0].primitives[0].kind, 0);
});
test('TCH_FIREZONE round-trips through semantics', () => {
  const { main, text } = spaceWriter({
    number: 'FZ-2',
    name: '防火分区',
    points: [[0, 0], [2000, 0], [2000, 1500], [0, 1500]],
  });
  const record = makeRecord('TCH_FIREZONE', 0x931n, main, { text });
  const frame = buildRecordsFrame(303n, 304n, [record]);
  const fromRecords = parseResult(decode(frame));
  const fromRows = parseResult(decode(yansFrom(rows(frame))));
  assert.equal(fromRows.applied, fromRecords.applied);
  assert.equal(fromRows.entities[0].primitives[0].kind, 0);
});
