// Native T30 V1.0 fixed-view geometry for TCH_SUMPPIT (TDbSumpPit):
// plan / main facade / side elevation outlines, covers, holes, pumps,
// water-level dimension and elevation labels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

interface DecodedFrame {
  applied: number;
  diagnostics: string[];
  primitives: Primitive[];
}

function decodeFrame(frame: ArrayBuffer): DecodedFrame {
  const result = readResultFrame(decode(frame));
  const primitives = result.entities.flatMap(entity => entity.primitives);
  assert.equal(result.primitiveCount, result.applied);
  return { applied: result.applied, diagnostics: result.diagnostics, primitives };
}

function generatedFrames(file: string): ArrayBuffer[] {
  const text = fs.readFileSync(new URL(`../fixtures/generated/${file}`, import.meta.url), 'utf8');
  const frames: ArrayBuffer[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_SUMPPIT ')) continue;
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    frames.push(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  }
  return frames;
}

function approx(actual: number, expected: number, message?: string, eps = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= eps,
    `${message ?? 'value'}: expected ${expected}, got ${actual}`);
}

function point(actual: { x: number; y: number; z: number }, x: number, y: number, z = 0): void {
  approx(actual.x, x, 'x');
  approx(actual.y, y, 'y');
  approx(actual.z, z, 'z');
}

function linePoints(primitive: Primitive | undefined): Array<{ x: number; y: number; z: number }> {
  assert.ok(primitive);
  assert.equal(primitive.kind, 0);
  assert.ok(primitive.kind === 0 || primitive.kind === 1);
  return primitive.points;
}

function expectLine(primitive: Primitive | undefined, x1: number, y1: number, x2: number, y2: number): void {
  const points = linePoints(primitive);
  assert.equal(points.length, 2);
  point(points[0], x1, y1);
  point(points[1], x2, y2);
}

function expectPoly(primitive: Primitive | undefined, expected: Array<[number, number]>, closed: boolean, z = 0): void {
  const points = linePoints(primitive);
  assert.equal(points.length, expected.length + (closed ? 1 : 0));
  expected.forEach(([x, y], index) => point(points[index], x, y, z));
  if (closed) point(points[points.length - 1], expected[0][0], expected[0][1], z);
}

test('generated base-14 TCH_SUMPPIT fixtures match native T30 plan/main/side geometry', () => {
  const frames = generatedFrames('base14_sumppit.frames.txt');
  assert.equal(frames.length, 3);
  const [plan, main, side] = frames.map(decodeFrame);
  assert.deepEqual([plan.applied, main.applied, side.applied], [3, 12, 11]);
  // Plan: pit, cover, hole square; pump block handle 0 is not drawn.
  assert.deepEqual(plan.primitives.map(item => item.kind), [0, 0, 0]);
  expectPoly(plan.primitives[0], [[-600, -250], [600, -250], [600, 950], [-600, 950]], true);
  expectPoly(plan.primitives[1], [[-650, -300], [650, -300], [650, 1000], [-650, 1000]], true);
  expectPoly(plan.primitives[2], [[250, 1250], [750, 1250], [750, 750], [250, 750]], true, 350);
  for (const vertex of linePoints(plan.primitives[2])) approx(vertex.z, 350);
  // Main facade: 4 outline lines, cover line, 3 pump symbol lines, 3 water level lines, hole.
  expectLine(main.primitives[0], 2400, 1000, 3600, 1000);
  expectLine(main.primitives[1], 2400, 1000, 2400, -200);
  expectLine(main.primitives[2], 3600, -200, 2400, -200);
  expectLine(main.primitives[3], 3600, 1000, 3600, -200);
  expectLine(main.primitives[4], 2350, 1000, 3650, 1000);
  expectLine(main.primitives[5], 2900, 650, 3100, 650);
  expectLine(main.primitives[6], 2940, 625, 3060, 625);
  expectLine(main.primitives[7], 2970, 600, 3030, 600);
  expectLine(main.primitives[8], 2400, 800, 3600, 800);
  expectLine(main.primitives[9], 2400, 700, 3600, 700);
  expectLine(main.primitives[10], 2400, 0, 3600, 0);
  expectPoly(main.primitives[11], [[3250, 1000], [3250, 1100], [3750, 1100], [3750, 1000]], false);
  // Side elevation: extended cover line + 3 outline lines, pump symbol, water levels, hole.
  expectLine(side.primitives[0], 5350, 1000, 6650, 1000);
  expectLine(side.primitives[1], 5400, 1000, 5400, -200);
  expectLine(side.primitives[2], 6600, -200, 5400, -200);
  expectLine(side.primitives[3], 6600, 1000, 6600, -200);
  expectLine(side.primitives[4], 5900, 650, 6100, 650);
  expectLine(side.primitives[5], 5940, 625, 6060, 625);
  expectLine(side.primitives[6], 5970, 600, 6030, 600);
  expectLine(side.primitives[7], 5400, 800, 6600, 800);
  expectLine(side.primitives[8], 5400, 700, 6600, 700);
  expectLine(side.primitives[9], 5400, 0, 6600, 0);
  expectPoly(side.primitives[10], [[6350, 1000], [6350, 1100], [6850, 1100], [6850, 1000]], false);
  for (const result of [plan, main, side]) {
    assert.ok(!result.diagnostics.some(line => line.includes('vendor.tch.sumppit_view_outline_only')));
    assert.ok(!result.diagnostics.some(line => line.includes('vendor.tch.sumppit_pump_block_extent_pending')));
  }
});

test('generated TCH_SUMPPIT cover fixtures match native opening and grating geometry', () => {
  const cover1 = generatedFrames('base14_sumppit_cover1.frames.txt').map(decodeFrame);
  assert.deepEqual(cover1.map(item => item.applied), [4, 12, 11]);
  expectPoly(cover1[0].primitives[2], [[-600, 950], [-450, -100], [600, -250]], false);
  assert.ok(!cover1[0].diagnostics.some(line => line.includes('vendor.tch.sumppit_cover_')));

  const cover2 = generatedFrames('base14_sumppit_cover2.frames.txt').map(decodeFrame);
  assert.deepEqual(cover2.map(item => item.applied), [9, 12, 11]);
  expectPoly(cover2[0].primitives[2], [[-600, 950], [-450, -100], [600, -250]], false);
  for (let index = 0; index < 5; index += 1) {
    const x = -400 + index * 200;
    expectLine(cover2[0].primitives[3 + index], x, 950, x, -250);
  }
});

test('generated rotated TCH_SUMPPIT fixture matches native 30-degree geometry', () => {
  const frames = generatedFrames('base14_sumppit_rot.frames.txt').map(decodeFrame);
  assert.deepEqual(frames.map(item => item.applied), [3, 12, 11]);
  const planPit = linePoints(frames[0].primitives[0]);
  point(planPit[0], 105.38475772933685, -382.5317547305484);
  point(planPit[1], 1144.6152422706632, 217.46824526945156);
  const planHole = linePoints(frames[0].primitives[2]);
  point(planHole[0], 158.49364905389032, 1091.5063509461097, 350);
  point(planHole[1], 591.5063509461097, 1341.5063509461097, 350);
  const main = frames[1].primitives;
  expectLine(main[4], 2437.0834875401147, 675, 3562.9165124598853, 1325);
  const mainHole = linePoints(main[11]);
  point(mainHole[0], 3158.4936490538903, 1091.5063509461097);
  point(mainHole[3], 3591.5063509461097, 1341.5063509461097);
  const sideHole = linePoints(frames[2].primitives[10]);
  point(sideHole[0], 6129.9038105676655, 1075);
  point(sideHole[3], 6562.916512459885, 1325);
});

test('generated TCH_SUMPPIT pump fixtures place fit-scaled block references', () => {
  const frames = generatedFrames('base14_sumppit_pump_views.frames.txt').map(decodeFrame);
  assert.deepEqual(frames.map(item => item.applied), [4, 13, 12]);
  const expected = [
    { origin: [800, 1000, 0], target: [100, 100, -1], anchor: 1 },
    { origin: [5800, -200, 0], target: [400, 600, -1], anchor: 2 },
    { origin: [10350, -200, 0], target: [300, 600, -1], anchor: 2 },
  ];
  frames.forEach((frame, index) => {
    const block = frame.primitives.find(item => item.kind === 7);
    assert.ok(block && block.kind === 7);
    assert.equal(block.block, 0x15cn);
    approx(block.rotation, 0);
    point(block.origin, expected[index].origin[0], expected[index].origin[1], expected[index].origin[2]);
    approx(block.targetSize.x, expected[index].target[0]);
    approx(block.targetSize.y, expected[index].target[1]);
    approx(block.targetSize.z, expected[index].target[2]);
    assert.equal(block.anchor, expected[index].anchor);
    assert.equal(block.flags, 0);
    assert.ok(!frame.diagnostics.some(line =>
      line.includes('vendor.tch.sumppit_pump_block_extent_pending')));
  });
});

test('generated TCH_SUMPPIT water fixture matches native dimension lines and labels', () => {
  const frames = generatedFrames('base14_sumppit_water.frames.txt').map(decodeFrame);
  assert.deepEqual(frames.map(item => item.applied), [3, 33, 32]);
  const main = frames[1];
  // Water-level dim (13 primitives): vertical line, 4 ticks+labels, 4 diagonal ticks.
  expectLine(main.primitives[11], 3720, -200, 3720, 2310);
  const labelRows = [1200, 1570, 1940, 2310];
  const labels = ['集水坑底', '停泵水位', '启泵水位', '报警水位'];
  labelRows.forEach((y, index) => {
    expectLine(main.primitives[12 + index * 2], 3720, y, 4644, y);
    const label = main.primitives[13 + index * 2];
    assert.ok(label && label.kind === 4);
    assert.equal(label.text, labels[index]);
    approx(label.height, 350);
    approx(label.rotation, 0);
    assert.equal(label.attachment, 8);
    point(label.origin, 4182, y + 10);
  });
  const tickCenters: Array<[number, number]> = [[3720, -200], [3720, 0], [3720, 700], [3720, 800]];
  tickCenters.forEach(([cx, cy], index) => {
    const tick = main.primitives[20 + index];
    assert.ok(tick);
    const points = linePoints(tick);
    point(points[0], cx - Math.SQRT1_2 * 10, cy - Math.SQRT1_2 * 10);
    point(points[1], cx + Math.SQRT1_2 * 10, cy + Math.SQRT1_2 * 10);
  });
  // Elevation symbols: four 4-line geometries and four text labels each.
  const eleLevels = ['H-1.200', 'H-1.000', 'H-0.300', 'H-0.200'];
  const elePoints: Array<[number, number]> = [[2480, -200], [2480, 0], [2480, 700], [2480, 800]];
  const baseScale = 100;
  const textHeight = 3.5;
  const unitHeight = 3 + 0.1 * textHeight + textHeight + textHeight;
  const measured = 2 * baseScale * unitHeight + 0.1 * textHeight * baseScale * 3;
  const symbolScale = baseScale * (700 / measured);
  const triangle = 3 * symbolScale;
  const baseWorld = 1.2 * 7 * 0.6 * textHeight * symbolScale;
  eleLevels.forEach((value, index) => {
    const lines = main.primitives[24 + index * 2];
    assert.ok(lines && lines.kind === 1);
    const [ox, oy] = elePoints[index];
    const expected = [
      [ox, oy], [ox - triangle, oy + triangle],
      [ox, oy], [ox + triangle, oy + triangle],
      [ox - baseWorld, oy], [ox + triangle, oy],
      [ox - triangle, oy + triangle], [ox + 15 * symbolScale, oy + triangle],
    ];
    assert.equal(lines.kind === 1 ? lines.points.length : 0, expected.length);
    if (lines.kind === 1) {
      expected.forEach(([x, y], pointIndex) => {
        point(lines.points[pointIndex], x, y);
      });
    }
    const label = main.primitives[25 + index * 2];
    assert.ok(label && label.kind === 4);
    assert.equal(label.text, value);
    approx(label.height, textHeight * symbolScale);
    approx(label.rotation, 0);
    assert.equal(label.attachment, 7);
    point(
      label.origin,
      ox - triangle - baseWorld / 6,
      oy + triangle + 0.1 * textHeight * symbolScale + textHeight * symbolScale,
    );
  });
  expectPoly(main.primitives[32], [[3250, 1000], [3250, 1100], [3750, 1100], [3750, 1000]], false);
  assert.ok(main.diagnostics.some(line =>
    line.includes('vendor.tch.sumppit_water_level_dim_text_metrics_assumed: 1')));
  assert.ok(main.diagnostics.some(line =>
    line.includes('vendor.tch.sumppit_water_level_ele_dim_text_metrics_assumed: 1')));
  assert.ok(!main.diagnostics.some(line =>
    line.includes('vendor.tch.sumppit_water_level_ele_dim_symbol_pending')));
  // Side elevation: anchor x shifts to 6720 for the dim and 5480 for elevation labels.
  expectLine(frames[2].primitives[10], 6720, -200, 6720, 2310);
  expectLine(frames[2].primitives[11], 6720, 1200, 7644, 1200);
  approx(
    frames[2].primitives[24].kind === 4 ? frames[2].primitives[24].origin.x : 0,
    5480 - triangle - baseWorld / 6,
  );
  expectPoly(frames[2].primitives[31], [[6350, 1000], [6350, 1100], [6850, 1100], [6850, 1000]], false);
});

test('base-6 synthetic SumpPit honors pump visibility, cover factor shift and invalid handle', () => {
  const writeBase = (writer: BitWriter): void => {
    writer.byte(6);
    writer.bitDouble(100);
    writer.bitDouble(0);
    writer.byte(0);
    writer.bitLong(0);
  };
  const writeHandle = (writer: BitWriter, value: bigint): void => {
    const bytes: number[] = [];
    for (let temp = value; temp > 0n; temp >>= 8n) bytes.unshift(Number(temp & 0xffn));
    writer.byte(bytes.length);
    for (const byte of bytes) writer.byte(byte);
  };
  const writer = (options: {
    viewType: number;
    pumpVisible: boolean;
    pumpCount: number;
    coverFactor: number;
    handles?: bigint[];
  }): BitWriter => {
    const main = new BitWriter();
    writeBase(main);
    main.byte(0);
    main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
    main.byte(options.viewType);
    main.bitDouble(10); main.bitDouble(4); main.bitDouble(3); main.bitDouble(0);
    main.byte(0); main.bitDouble(1); main.bitDouble(options.coverFactor); main.bitDouble(200);
    main.bitDouble(2); main.bitDouble(1);
    main.byte(1); main.bitLong(1); main.byte(0); main.byte(1);
    main.bitDouble(1); main.bitDouble(2); main.bitDouble(0);
    main.bitLong(options.pumpVisible ? 1 : 0);
    main.bitDouble(-10); main.bitDouble(-3); main.bitDouble(-2); main.bitDouble(-12);
    main.bitDouble(4); main.bitDouble(3); main.bitDouble(6);
    main.byte(options.pumpCount); main.byte(1);
    main.bitDouble(5); main.bitDouble(2); main.bitDouble(0);
    main.bitLong(1); main.bitDouble(1); main.bitDouble(1);
    return main;
  };
  // Cover factor between 0 and 0.999 shifts the cover center toward +xdir.
  const planMain = writer({ viewType: 0, pumpVisible: true, pumpCount: 1, coverFactor: 0.5 });
  const handles = new BitWriter();
  for (const value of [0n, 0n, 0n, 0n, 0n]) writeHandle(handles, value);
  const plan = decodeFrame(buildRecordsFrame(175n, 176n, [
    makeRecord('TCH_SUMPPIT', 0xbd01n, planMain, { dwgVersion: 1015, handle: handles }),
  ]));
  // Pit center: (0,0) - perp*(4/2+1) = (0,-3). Cover length = 0.5*(10+2)=6,
  // delta = (12-6)/2 = 3, cover center = (3,-3), cover size 6 x 6.
  expectPoly(plan.primitives[0], [[-5, -5], [5, -5], [5, -1], [-5, -1]], true);
  expectPoly(plan.primitives[1], [[0, -6], [6, -6], [6, 0], [0, 0]], true);
  // Handle 0 draws no pump block; the hole square is still emitted.
  assert.equal(plan.primitives.filter(item => item.kind === 5 || item.kind === 7).length, 0);
  assert.deepEqual(plan.diagnostics.some(line => line.includes('sumppit_pump_builtin')), false);

  // Main facade always draws the 3-line pump symbol, but water levels and
  // dimension decorations are gated by pumpVisible && pumpCount > 0.
  const mainOff = decodeFrame(buildRecordsFrame(175n, 176n, [
    makeRecord('TCH_SUMPPIT', 0xbd02n, writer({ viewType: 1, pumpVisible: false, pumpCount: 0, coverFactor: 1 }), { dwgVersion: 1015 }),
  ]));
  assert.equal(mainOff.applied, 4 + 1 + 3 + 1);
  assert.equal(mainOff.primitives.filter(item => item.kind === 4).length, 0);
  // Main facade valid pump handle projects the pump onto the bottom edge.
  const mainHandles = new BitWriter();
  for (const value of [0x100n, 0x200n, 0x201n, 0x202n, 0x203n]) writeHandle(mainHandles, value);
  const mainOn = decodeFrame(buildRecordsFrame(175n, 176n, [
    makeRecord('TCH_SUMPPIT', 0xbd03n, writer({ viewType: 1, pumpVisible: true, pumpCount: 1, coverFactor: 1 }), { dwgVersion: 1015, handle: mainHandles }),
  ]));
  const block = mainOn.primitives.find(item => item.kind === 7);
  assert.ok(block && block.kind === 7);
  assert.equal(block.block, 0x201n);
  // The anchor point is the projected base on the bottom edge: x = -5 + 10 = 5,
  // y = -3; the host aligns the scaled bbox bottom-centre to it.
  assert.deepEqual(block.origin, { x: 5, y: -3, z: 0 });
  assert.deepEqual(block.targetSize, { x: 4, y: 6, z: -1 });
  assert.equal(block.anchor, 2);
  assert.ok(!mainOn.diagnostics.some(line =>
    line.includes('vendor.tch.sumppit_pump_block_extent_pending')));
});
