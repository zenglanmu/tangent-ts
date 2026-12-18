// Fixed-view selectors persisted in the entity body (TDbWaterTank::ShowType,
// TDbSumpPit::ViewTyp). These are class parameters, not a generic projection.
import assert from 'node:assert/strict';
import test from 'node:test';

import { decode, extractSemantics } from '../../../plugins/tch/src/index.ts';
import type { SemanticsRow } from '../../../plugins/tch/src/semantics/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';
import { parseResult } from './vendor-plugin-building-helpers.ts';

function writeBase(writer: BitWriter): void {
  writer.byte(6);
  writer.bitDouble(100);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

function yaneRows(frame: ArrayBuffer): SemanticsRow[] {
  const semantics = extractSemantics(frame);
  const view = new DataView(semantics);
  const count = view.getUint32(24, true);
  const decoder = new TextDecoder();
  let offset = 28;
  const rows: SemanticsRow[] = [];
  for (let index = 0; index < count; index += 1) {
    offset += 16;
    const length = view.getUint32(offset, true);
    offset += 4;
    rows.push(JSON.parse(decoder.decode(new Uint8Array(semantics, offset, length))) as SemanticsRow);
    offset += length;
  }
  return rows;
}

test('TCH_WATERTANK keeps its stored fixed view selector', () => {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1);
  for (let index = 0; index < 7; index += 1) {
    main.bitDouble(index * 100); main.bitDouble(index * 50); main.bitDouble(0);
  }
  main.pushBit(0); main.pushBit(0);
  // +0x200 shapeType=1, +0x201 showType=1 (main section), +0x202/+0x203.
  for (const value of [1, 1, 0, 0]) main.byte(value);
  for (let index = 0; index < 12; index += 1) main.bitDouble(0);
  const record = makeRecord('TCH_WATERTANK', 0xbc81n, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(175n, 176n, [record]);
  const row = yaneRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.params.shapeType, 1);
  assert.equal(row.params.showType, 1);
});

test('base-6 TCH_SUMPPIT exposes its selector and dimensions while non-plan geometry stays pending', () => {
  const main = new BitWriter();
  writeBase(main);
  main.byte(0); // class version 0: direct layout
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(30);
  main.byte(2); // ViewTyp: side elevation
  main.bitDouble(6); main.bitDouble(4); main.bitDouble(3); main.bitDouble(0);
  main.byte(0); main.bitDouble(0.5); // coverType, coverOffset
  main.bitDouble(1); main.bitDouble(200); main.bitDouble(500); main.bitDouble(100);
  main.byte(0); main.bitLong(0); main.byte(0); main.byte(0); // holes disabled
  main.bitLong(1); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(400); main.bitDouble(300); main.bitDouble(600);
  main.byte(0); main.byte(0); // no pumps
  main.bitLong(1); main.bitDouble(100); main.bitDouble(100);
  const record = makeRecord('TCH_SUMPPIT', 0xbc82n, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(175n, 176n, [record]);
  const row = yaneRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.deepEqual(row.params, {
    position: [10, 20, 30], viewType: 2,
    length: 6, width: 4, height: 3, angle: 0, coverType: 0, coverOffset: 0.5,
    coverFactor: 1, coverGap: 200,
    holeSize: 500, holeHeight: 100, holeCount: 0, showHole: false, holeShape: 0,
    holePositions: [],
    pumpVisible: true, stopPumpWaterLevel: 0, pumpWaterLevel: 0,
    alarmWaterLevel: 0, pitBottom: 0,
    pumpLength: 400, pumpWidth: 300, pumpHeight: 600,
    pumpCount: 0, pumpPositions: [],
    pumpDisplayAlone: true, pumpPlanLength: 100, pumpPlanWidth: 100,
    pumpType: '', pumpPower: '', pumpVoltage: '', textHeight: 0, elePrefix: '',
    waterLevelDimVisible: 0, waterLevelEleDimVisible: 0,
    waterLevelDimDist: 0, waterLevelEleDimDist: 0, textColor: 0,
  });
});

function waterTankWriter(options: {
  showType: number;
  shapeType?: number;
  location?: readonly [number, number, number];
  length?: number;
  width?: number;
  height?: number;
  rotation?: number;
}): BitWriter {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1);
  const [x, y, z] = options.location ?? [100, 200, 0];
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(x); main.bitDouble(y); main.bitDouble(z); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [options.shapeType ?? 1, options.showType, 0, 0]) main.byte(value);
  // +0x208 highLine, +0x210 lowLine, +0x218 holeWidth, +0x220 sleeperWidth,
  // +0x228 height, +0x230 length, +0x238 width, +0x240 rotation, then 4 more.
  const values = [
    0, 0, 0, 0,
    options.height ?? 2.4, options.length ?? 6, options.width ?? 3,
    options.rotation ?? 0, 0, 0, 0, 0,
  ];
  for (const value of values) main.bitDouble(value);
  return main;
}

test('TCH_WATERTANK rectangular tank draws its stored plan and section outlines', () => {
  for (const [showType, expected] of [
    [0, { xmin: -2900, xmax: 3100, ymin: -1300, ymax: 1700 }],
    [1, { xmin: -2900, xmax: 3100, ymin: -1000, ymax: 1400 }],
    [2, { xmin: -1400, xmax: 1600, ymin: -1000, ymax: 1400 }],
  ] as const) {
    const record = makeRecord('TCH_WATERTANK', 0xbc90n + BigInt(showType), waterTankWriter({ showType }), { dwgVersion: 1015 });
    const frame = buildRecordsFrame(175n, 176n, [record]);
    const parsed = parseResult(decode(frame));
    assert.equal(parsed.applied, 1, `showType ${showType} draws`);
    const points = parsed.entities[0].primitives[0].points;
    assert.ok(points && points.length === 5);
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    assert.ok(Math.abs(Math.min(...xs) - expected.xmin) < 1e-6, `showType ${showType} xmin`);
    assert.ok(Math.abs(Math.max(...xs) - expected.xmax) < 1e-6, `showType ${showType} xmax`);
    assert.ok(Math.abs(Math.min(...ys) - expected.ymin) < 1e-6, `showType ${showType} ymin`);
    assert.ok(Math.abs(Math.max(...ys) - expected.ymax) < 1e-6, `showType ${showType} ymax`);
    assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.watertank_view_outline_only')));
  }
});

test('TCH_WATERTANK shapeType 0 plan draws the outer circle and optional hole circle', () => {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1);
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(100); main.bitDouble(200); main.bitDouble(0); }
    else if (index === 1) { main.bitDouble(130); main.bitDouble(250); main.bitDouble(0); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(1); main.pushBit(0); // +0x1f8 hole flag set
  for (const value of [0, 0, 0, 0]) main.byte(value); // shapeType=0, showType=plan
  for (const value of [0, 0, 0.8, 0, 0, 6, 0, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const record = makeRecord('TCH_WATERTANK', 0xbc95n, main, { dwgVersion: 1015 });
  const parsed = parseResult(decode(buildRecordsFrame(175n, 176n, [record])));
  assert.equal(parsed.status, 0);
  assert.equal(parsed.applied, 2);
  assert.deepEqual(parsed.entities[0].primitives.map(item => item.kind), [3, 3]);
  assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.watertank_circle_plan')));
});

test('TCH_WATERTANK shapeType 0 plan skips the secondary circle when the flag is clear', () => {
  const main = new BitWriter();
  writeBase(main);
  main.byte(1);
  for (let index = 0; index < 7; index += 1) {
    if (index === 0) { main.bitDouble(100); main.bitDouble(200); main.bitDouble(0); }
    else if (index === 1) { main.bitDouble(130); main.bitDouble(250); main.bitDouble(0); }
    else { main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); }
  }
  main.pushBit(0); main.pushBit(0);
  for (const value of [0, 0, 0, 0]) main.byte(value);
  for (const value of [0, 0, 0.8, 0, 0, 6, 0, 0, 0, 0, 0, 0]) main.bitDouble(value);
  const record = makeRecord('TCH_WATERTANK', 0xbc96n, main, { dwgVersion: 1015 });
  const parsed = parseResult(decode(buildRecordsFrame(177n, 178n, [record])));
  assert.equal(parsed.status, 0);
  assert.deepEqual(parsed.entities[0].primitives.map(item => item.kind), [3]);
  assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.watertank_circle_plan')));
});

test('TCH_SUMPPIT plan view draws its outer TDbRect outline', () => {
  const main = new BitWriter();
  writeBase(main);
  main.byte(0);
  main.bitDouble(10); main.bitDouble(20); main.bitDouble(30);
  main.byte(0); // ViewTyp: plan
  main.bitDouble(6); main.bitDouble(4); main.bitDouble(3); main.bitDouble(0);
  main.byte(0); main.bitDouble(0.5);
  main.bitDouble(1); main.bitDouble(200); main.bitDouble(2); main.bitDouble(1);
  main.byte(1); main.bitLong(1); main.byte(0); main.byte(1); // one circular hole
  main.bitDouble(11); main.bitDouble(20); main.bitDouble(30);
  main.bitLong(1); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.bitDouble(400); main.bitDouble(300); main.bitDouble(600);
  main.byte(0); main.byte(0); // pump metadata, no pump instances
  main.bitLong(1); main.bitDouble(100); main.bitDouble(100);
  const record = makeRecord('TCH_SUMPPIT', 0xbc83n, main, { dwgVersion: 1015 });
  const frame = buildRecordsFrame(175n, 176n, [record]);
  const parsed = parseResult(decode(frame));
  assert.equal(parsed.applied, 3);
  const primitive = parsed.entities[0].primitives[0];
  assert.equal(primitive.kind, 0);
  const points = primitive.points ?? [];
  assert.equal(points.length, 5);
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  assert.ok(Math.abs(Math.min(...xs) - 7) < 1e-6);
  assert.ok(Math.abs(Math.max(...xs) - 13) < 1e-6);
  assert.ok(Math.abs(Math.min(...ys) - 15.5) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 19.5) < 1e-6);
  assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.sumppit_view_outline_only')));
  assert.equal(parsed.entities[0].primitives.length, 3);
  const cover = parsed.entities[0].primitives[1];
  assert.equal(cover.kind, 0);
  const coverPoints = cover.points ?? [];
  const cxs = coverPoints.map(point => point.x), cys = coverPoints.map(point => point.y);
  assert.ok(Math.abs(Math.min(...cxs) - 6.5) < 1e-6);
  assert.ok(Math.abs(Math.max(...cxs) - 13.5) < 1e-6);
  assert.ok(Math.abs(Math.min(...cys) - 15) < 1e-6);
  assert.ok(Math.abs(Math.max(...cys) - 20) < 1e-6);
  const hole = parsed.entities[0].primitives[2];
  assert.equal(hole.kind, 3);
});

test('TCH_SUMPPIT main facade and side elevation draw their outer outlines', () => {
  const cases = [
    [1, 7, 13, 18.5, 21.5],
    [2, 8, 12, 18.5, 21.5],
  ] as const;
  for (const [viewType, xmin, xmax, ymin, ymax] of cases) {
    const main = new BitWriter();
    writeBase(main);
    main.byte(0);
    main.bitDouble(10); main.bitDouble(20); main.bitDouble(30);
    main.byte(viewType);
    main.bitDouble(6); main.bitDouble(4); main.bitDouble(3); main.bitDouble(0);
    main.byte(0); main.bitDouble(0.5);
    main.bitDouble(1); main.bitDouble(200); main.bitDouble(500); main.bitDouble(100);
    main.byte(0); main.bitLong(0); main.byte(0); main.byte(0);
    main.bitLong(1); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
    main.bitDouble(400); main.bitDouble(300); main.bitDouble(600);
    main.byte(0); main.byte(0);
    main.bitLong(1); main.bitDouble(100); main.bitDouble(100);
    const record = makeRecord('TCH_SUMPPIT', 0xbc84n + BigInt(viewType), main, { dwgVersion: 1015 });
    const frame = buildRecordsFrame(175n, 176n, [record]);
    const parsed = parseResult(decode(frame));
    assert.equal(parsed.applied, 1);
    const points = parsed.entities[0].primitives[0].points ?? [];
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    assert.ok(Math.abs(Math.min(...xs) - xmin) < 1e-6);
    assert.ok(Math.abs(Math.max(...xs) - xmax) < 1e-6);
    assert.ok(Math.abs(Math.min(...ys) - ymin) < 1e-6);
    assert.ok(Math.abs(Math.max(...ys) - ymax) < 1e-6);
    assert.ok(parsed.diagnostics.some(line => line.includes('vendor.tch.sumppit_view_outline_only')));
  }
});
