// Real-frame regressions for annotation symbol/dimension plan geometry, text
// placement and spatial (3D) suppression.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView, extractSemantics } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import type { Primitive } from '../src/abi/types.ts';
import { encodeSemanticsFrame, SEMANTICS_REQUEST_MAGIC } from '../src/semantics/index.ts';
import type { SemanticsRow } from '../src/semantics/index.ts';

function frame(file: string, cls: string, handle: string): ArrayBuffer {
  const text = fs.readFileSync(new URL(`../fixtures/frames/${file}.frames.txt`, import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME ${cls} ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing ${cls} ${handle} in ${file}`);
}

function planPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decode(input));
  assert.equal(result.status, 0);
  const entity = result.entities.find(entry => entry.handle === handle);
  assert.ok(entity, `missing plan entity ${handle.toString(16)}`);
  return entity.primitives;
}

function spatialPrimitives(input: ArrayBuffer, handle: bigint): Primitive[] {
  const result = readResultFrame(decodeView(input, 'spatial'));
  const entity = result.entities.find(entry => entry.handle === handle);
  return entity ? entity.primitives : [];
}

function approx(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1e-6, `${label}: ${actual} != ${expected}`);
}

function onlyText(primitives: readonly Primitive[]): Extract<Primitive, { kind: 4 }> {
  const texts = primitives.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.equal(texts.length, 1);
  return texts[0];
}

function semanticsFrame(input: ArrayBuffer): ArrayBuffer {
  const yane = extractSemantics(input);
  const view = new DataView(yane);
  const count = view.getUint32(24, true);
  let offset = 28;
  const decoder = new TextDecoder();
  const rows: Array<{ key: bigint; sourceHandle: bigint; row: SemanticsRow }> = [];
  for (let index = 0; index < count; index += 1) {
    const key = view.getBigUint64(offset, true);
    const sourceHandle = view.getBigUint64(offset + 8, true);
    const length = view.getUint32(offset + 16, true);
    offset += 20;
    rows.push({
      key, sourceHandle,
      row: JSON.parse(decoder.decode(new Uint8Array(yane, offset, length))) as SemanticsRow,
    });
    offset += length;
  }
  const encoded = encodeSemanticsFrame(9n, 10n, rows);
  new DataView(encoded).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  return encoded;
}

test('TCH_ARROW real frames emit the native tail+base polyline, stored/v5 text and no 3D', () => {
  // circletext 3166: v3 record stores the text location; the polyline appends
  // one base vertex 300 units back from the tip.
  const arrow = frame('circletext', 'TCH_ARROW', '3166');
  const prims = planPrimitives(arrow, 0x3166n);
  const path = prims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(path.length, 1);
  assert.equal(path[0].points.length, 5);
  approx(path[0].points[3].x, 77442.75260929414, 'arrow v3 x');
  approx(path[0].points[3].y, -98159.4302719176, 'arrow v3 y');
  approx(path[0].points[4].x, 77442.75260929414, 'arrow base x');
  approx(path[0].points[4].y, -97859.4302719176, 'arrow base y');
  const label = onlyText(prims);
  assert.equal(label.text, '下');
  assert.equal(label.height, 350);
  assert.equal(label.attachment, 2);
  approx(label.origin.x, 75742.75260929414, 'stored text x');
  approx(label.origin.y, -99964.4302719176, 'stored text y');
  assert.deepEqual(spatialPrimitives(arrow, 0x3166n), []);

  // mep 4a14: v5 record derives the text from the first segment.
  const mepArrow = frame('mep', 'TCH_ARROW', '4a14');
  const mepPrims = planPrimitives(mepArrow, 0x4a14n);
  const mepPath = mepPrims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(mepPath.length, 1);
  assert.equal(mepPath[0].points.length, 3);
  approx(mepPath[0].points[2].x, 60426.31137495089, 'mep arrow base x');
  approx(mepPath[0].points[2].y, -34823.85908182338, 'mep arrow base y');
  const mepLabel = onlyText(mepPrims);
  assert.equal(mepLabel.text, '上');
  assert.equal(mepLabel.attachment, 4);
  approx(mepLabel.origin.x, 62402.46279167943, 'mep text x');
  approx(mepLabel.origin.y, -34823.85908182338, 'mep text y');
  assert.deepEqual(spatialPrimitives(mepArrow, 0x4a14n), []);

  // vertical-section 418fa: mode-2 slope arrow keeps its stored text point.
  const slope = frame('vertical-section', 'TCH_ARROW', '418fa');
  const slopePrims = planPrimitives(slope, 0x418fan);
  const slopePath = slopePrims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(slopePath.length, 1);
  assert.equal(slopePath[0].points.length, 3);
  approx(slopePath[0].points[2].x, 1110591.2010363555, 'slope base x');
  approx(slopePath[0].points[2].y, 2406368.711775845, 'slope base y');
  const slopeLabel = onlyText(slopePrims);
  assert.equal(slopeLabel.text, 'i=0.02');
  assert.equal(slopeLabel.height, 3.75);
  assert.equal(slopeLabel.attachment, 8);
  approx(slopeLabel.origin.x, 1110586.3260363555, 'slope text x');
  approx(slopeLabel.origin.y, 2406370.1444176743, 'slope text y');
  assert.deepEqual(spatialPrimitives(slope, 0x418fan), []);
});

test('TCH_ELEVATION real frames format standard text and place right-side labels natively', () => {
  for (const [handle, value, x, y] of [
    ['49a2', '-0.300', 73596.58210928683, -45510.05012011016],
    ['4a1e', '%%P0.000', 70909.41208410569, -29744.800090124365],
    ['4a1f', '-0.300', 75855.00850262653, -29296.99584068288],
  ] as const) {
    const input = frame('mep', 'TCH_ELEVATION', handle);
    const prims = planPrimitives(input, BigInt(`0x${handle}`));
    const lines = prims.filter((p): p is Extract<Primitive, { kind: 1 }> => p.kind === 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].points.length, 6);
    const label = onlyText(prims);
    assert.equal(label.text, value);
    assert.equal(label.attachment, 9);
    approx(label.origin.x, x, `${handle} text x`);
    approx(label.origin.y, y, `${handle} text y`);
    assert.deepEqual(spatialPrimitives(input, BigInt(`0x${handle}`)), []);
  }
});

test('TCH_SYMB_SECTION real frames keep plan geometry and suppress spatial output', () => {
  for (const [file, handle, label] of [
    ['mep', '4c28', 'I'],
    ['water-pump', '1075', '1'],
  ] as const) {
    const input = frame(file, 'TCH_SYMB_SECTION', handle);
    const prims = planPrimitives(input, BigInt(`0x${handle}`));
    assert.equal(prims.length, 4);
    const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
    assert.equal(texts.length, 2);
    assert.deepEqual(texts.map(item => item.text), [label, label]);
    assert.deepEqual(spatialPrimitives(input, BigInt(`0x${handle}`)), []);
  }
});

test('TCH_DIMENSION2 plan geometry stays and spatial output is suppressed', () => {
  const input = frame('circletext', 'TCH_DIMENSION2', '317d');
  const prims = planPrimitives(input, 0x317dn);
  const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.deepEqual(texts.map(item => item.text), ['25340']);
  assert.deepEqual(spatialPrimitives(input, 0x317dn), []);
  const spatial = readResultFrame(decodeView(input, 'spatial'));
  assert.ok(spatial.diagnostics.some(line => line.startsWith('vendor.tch.dimension_spatial: plan_only=')));
});

test('TCH_STAKE real frame emits the marker, leader line and label with no 3D', () => {
  const input = frame('vertical-section', 'TCH_STAKE', '51598');
  const prims = planPrimitives(input, 0x51598n);
  const paths = prims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(paths.length, 2);
  approx(paths[0].points[0].x, 1110544.2473382617, 'stake tick a x');
  approx(paths[0].points[0].y, 2406137.9880595612, 'stake tick a y');
  approx(paths[0].points[1].x, 1110544.2473834183, 'stake tick b x');
  approx(paths[0].points[1].y, 2406131.9880595612, 'stake tick b y');
  approx(paths[1].points[1].x, 1110544.2474172856, 'stake line end x');
  approx(paths[1].points[1].y, 2406127.4880595612, 'stake line end y');
  const label = onlyText(prims);
  assert.equal(label.text, 'K0+000');
  assert.equal(label.height, 4.5);
  assert.equal(label.attachment, 4);
  approx(label.origin.x, 1110544.24742293, 'stake text x');
  approx(label.origin.y, 2406126.7380595612, 'stake text y');
  approx(label.rotation, 4.712396506477353, 'stake text rotation');
  assert.deepEqual(spatialPrimitives(input, 0x51598n), []);
});

test('TCH_NORTHTHUMB real frame emits the circle, arrow line and empty text with no 3D', () => {
  const input = frame('circletext', 'TCH_NORTHTHUMB', '3365');
  const prims = planPrimitives(input, 0x3365n);
  const circles = prims.filter((p): p is Extract<Primitive, { kind: 3 }> => p.kind === 3);
  assert.equal(circles.length, 1);
  approx(circles[0].radius, 1200, 'north radius');
  approx(circles[0].cy, -82027.17140416897, 'north center y');
  const paths = prims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(paths.length, 1);
  approx(paths[0].points[0].y, -83227.17140416897, 'north tail y');
  approx(paths[0].points[1].y, -80827.17140416897, 'north tip y');
  const label = onlyText(prims);
  assert.equal(label.text, '');
  assert.equal(label.height, 500);
  assert.equal(label.attachment, 5);
  approx(label.origin.x, -30242.35956680664, 'north text x');
  approx(label.origin.y, -80327.17140416897, 'north text y');
  assert.deepEqual(spatialPrimitives(input, 0x3365n), []);
});

test('TCH_ERRORMSG real frame emits the crossed rectangle with no 3D', () => {
  const input = frame('circletext', 'TCH_ERRORMSG', '3273');
  const prims = planPrimitives(input, 0x3273n);
  assert.equal(prims.length, 3);
  const rect = prims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(rect.length, 1);
  assert.equal(rect[0].points.length, 5);
  approx(rect[0].points[0].x, -56262.72142652878, 'errormsg bl x');
  approx(rect[0].points[0].y, -100928.28026293911, 'errormsg bl y');
  approx(rect[0].points[2].x, -56222.72142652878, 'errormsg tr x');
  approx(rect[0].points[2].y, -100888.28026293911, 'errormsg tr y');
  const lines = prims.filter((p): p is Extract<Primitive, { kind: 1 }> => p.kind === 1);
  assert.equal(lines.length, 2);
  approx(lines[0].points[0].x, -56262.72142652878, 'errormsg diag a x');
  approx(lines[0].points[1].y, -100888.28026293911, 'errormsg diag a y');
  approx(lines[1].points[0].y, -100888.28026293911, 'errormsg diag b y');
  approx(lines[1].points[1].y, -100928.28026293911, 'errormsg diag b end y');
  assert.deepEqual(spatialPrimitives(input, 0x3273n), []);
});

test('TCH_RUPTURE and TCH_TRENCHFITTING suppress spatial primitives', () => {
  const rupture = frame('vertical-section', 'TCH_RUPTURE', '415e1');
  assert.equal(planPrimitives(rupture, 0x415e1n).length, 1);
  assert.deepEqual(spatialPrimitives(rupture, 0x415e1n), []);
  const fitting = frame('electrical', 'TCH_TRENCHFITTING', '864e');
  const result = readResultFrame(decode(fitting));
  const entity = result.entities.find(entry => entry.handle === 0x864en);
  assert.ok(!entity || entity.primitives.length === 0);
  assert.deepEqual(spatialPrimitives(fitting, 0x864en), []);
});

test('TCH_VPIPEDIM real frame emits the two lines and placed label with no 3D', () => {
  const input = frame('mep', 'TCH_VPIPEDIM', '5704');
  const prims = planPrimitives(input, 0x5704n);
  const lines = prims.filter((p): p is Extract<Primitive, { kind: 1 }> => p.kind === 1);
  assert.equal(lines.length, 2);
  approx(lines[0].points[1].x, 129045.92757927836, 'vpipe turn x');
  approx(lines[1].points[1].x, 129975.24240281772, 'vpipe line end x');
  approx(lines[1].points[1].y, 27809.277283445233, 'vpipe line end y');
  const label = onlyText(prims);
  assert.equal(label.text, 'XL');
  assert.equal(label.height, 350);
  assert.equal(label.attachment, 9);
  approx(label.origin.x, 129975.24240281772, 'vpipe text x');
  approx(label.origin.y, 27879.277283445233, 'vpipe text y');
  assert.deepEqual(spatialPrimitives(input, 0x5704n), []);
});

test('TCH_COMPOSING real frame emits the row box and script-split label runs', () => {
  const input = frame('vertical-section', 'TCH_COMPOSING', '414d4');
  const prims = planPrimitives(input, 0x414d4n);
  const lines = prims.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.equal(lines.length, 5);
  assert.equal(texts.length, 9);
  approx(lines[0].points[0].x, 1110583.4682315341, 'composing leader x');
  approx(lines[0].points[1].x, 1110598.6693930868, 'composing leader end x');
  approx(lines[1].points[0].x, 1110598.6693930868, 'composing row right');
  approx(lines[1].points[1].x, 1110544.2072987815, 'composing row left');
  assert.deepEqual(texts.map(item => item.text), [
    '303.05(', '设计路面', '.)',
    '301.91(', '涵顶', ')',
    '299.41(', '涵内底', ')',
  ]);
  approx(texts[0].origin.x, 1110545.7072987815, 'composing text x');
  approx(texts[0].origin.y, 2406240.6438881154, 'composing text y');
  assert.deepEqual(spatialPrimitives(input, 0x414d4n), []);
});

test('TCH_COORD real frame emits both labels and the native base line', () => {
  const input = frame('vertical-section', 'TCH_COORD', '41559');
  const prims = planPrimitives(input, 0x41559n);
  assert.equal(prims.length, 4);
  const lines = prims.filter((p): p is Extract<Primitive, { kind: 1 }> => p.kind === 1);
  assert.equal(lines.length, 2);
  approx(lines[0].points[1].x, 1110985.5436837333, 'coord turn x');
  approx(lines[1].points[1].x, 1110942.6788008022, 'coord base end x');
  const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.deepEqual(texts.map(item => item.text), ['X=2406899.644', 'Y=1110885.560']);
  approx(texts[0].origin.x, 1110942.6788008022, 'coord x label');
  approx(texts[0].origin.y, 2406202.1028253217, 'coord x label y');
  approx(texts[1].origin.y, 2406193.7028253214, 'coord y label y');
  assert.deepEqual(spatialPrimitives(input, 0x41559n), []);
});

test('TCH_DRAWINGNAME real frame emits both texts and the single underline', () => {
  const input = frame('vertical-section', 'TCH_DRAWINGNAME', '415ba');
  const prims = planPrimitives(input, 0x415ban);
  assert.equal(prims.length, 3);
  const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.deepEqual(texts.map(item => item.text), ['排水管道总平面图（一）', '1:1500']);
  approx(texts[0].origin.x, 1110844.0242981252, 'drawing name x');
  approx(texts[0].origin.z, -11994.401517882921, 'drawing name z');
  approx(texts[1].origin.x, 1110964.4613059992, 'drawing scale x');
  const line = prims.find((p): p is Extract<Primitive, { kind: 1 }> => p.kind === 1);
  assert.ok(line);
  approx(line.points[1].x, 1110959.0613059993, 'drawing line end');
  assert.deepEqual(spatialPrimitives(input, 0x415ban), []);
});

test('TCH_TRENCH real frame emits the trench sides, brackets and four-face body', () => {
  const input = frame('electrical', 'TCH_TRENCH', '864d');
  const plan = planPrimitives(input, 0x864dn);
  assert.equal(plan.length, 8);
  const seeded = plan.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(seeded.length, 8);
  // Native 2D sides are full-length offsets (no origin seed line).
  approx(seeded[0].points[0].x, 145209.04738923177, 'trench right start x');
  approx(seeded[0].points[0].y, 85712.56070542181, 'trench right start y');
  approx(seeded[0].points[1].x, 145209.04738923177, 'trench right end x');
  approx(seeded[0].points[1].y, 88412.56070541867, 'trench right end y');
  approx(seeded[1].points[0].x, 144709.04738923177, 'trench left start x');
  approx(seeded[1].points[0].y, 85712.56070542181, 'trench left start y');
  approx(seeded[1].points[1].x, 144709.04738923177, 'trench left end x');
  approx(seeded[1].points[1].y, 88412.56070541867, 'trench left end y');
  approx(seeded[4].points[0].x, 144709.04738923177, 'trench bracket start');
  const spatial = spatialPrimitives(input, 0x864dn);
  assert.equal(spatial.length, 4);
  const first = spatial[0];
  assert.ok(first.kind === 0);
  approx(first.points[0].x, 145209.04738923177, 'trench face x');
  approx(first.points[2].z, -800, 'trench face depth');
});

test('TCH_DBHEQUIPMENT real frame emits the six 3D equipment box faces', () => {
  const input = frame('mep', 'TCH_DBHEQUIPMENT', '61bd');
  const spatial = spatialPrimitives(input, 0x61bdn);
  const faces = spatial.filter((p): p is Extract<Primitive, { kind: 0 }> => p.kind === 0);
  assert.equal(faces.length, 6);
  const xs = faces.flatMap(face => face.points.map(item => item.x));
  const ys = faces.flatMap(face => face.points.map(item => item.y));
  const zs = faces.flatMap(face => face.points.map(item => item.z));
  approx(Math.min(...xs), 70401.00168340943, 'equipment box min x');
  approx(Math.max(...xs), 70801.00168340943, 'equipment box max x');
  approx(Math.min(...ys), -8.763545213267207, 'equipment box min y');
  approx(Math.max(...ys), 391.2364547867328, 'equipment box max y');
  approx(Math.min(...zs), 2300, 'equipment box z0');
  approx(Math.max(...zs), 2400, 'equipment box z1');
});

test('TCH_MULTILEADER real frame keeps literal toggles and upper anchor pending', () => {
  const input = frame('hvac-vent', 'TCH_MULTILEADER', '79f');
  const result = readResultFrame(decode(input));
  const entity = result.entities.find(entry => entry.handle === 0x79fn);
  assert.ok(entity);
  const texts = entity.primitives.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.equal(texts.length, 2);
  assert.equal(texts[0].text, '方形散流器(250×250)');
  approx(texts[0].origin.x, 42861.002858163236, 'multileader upper x');
  approx(texts[0].origin.y, 30487.710780805708, 'multileader upper y');
  assert.equal(texts[1].text, '风量(1000m^U3^U/h)');
  approx(texts[1].origin.x, 42861.002858163236, 'multileader lower x');
  approx(texts[1].origin.y, 29922.710780805708, 'multileader lower y');
  assert.ok(result.diagnostics.some(line => line.startsWith('vendor.tch.multileader_upper_anchor_pending')));
  assert.deepEqual(spatialPrimitives(input, 0x79fn), []);
});

test('TCH_MULTILEADER vertical-section frames place both text rows at native anchors', () => {
  const rows = [
    ['38ef5', 0x38ef5n, 34.80468071867634, 14.383252147247765, 8.383252147247765],
    ['4140c', 0x4140cn, 1110496.2871490992, 2406150.4405010105, 2406137.881990372],
    ['4140f', 0x4140fn, 1110458.1984571728, 2406094.0676970268, 2406081.7485480905],
    ['41411', 0x41411n, 1110453.7911851779, 2406110.0391894598, null],
    ['4142d', 0x4142dn, 1110664.4364615493, 2406203.923700955, 2406191.444977551],
  ] as const;
  for (const [handle, key, x, upperY, lowerY] of rows) {
    const input = frame('vertical-section', 'TCH_MULTILEADER', handle);
    const prims = planPrimitives(input, key);
    const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
    assert.equal(texts.length, lowerY === null ? 1 : 2, `${handle} text count`);
    approx(texts[0].origin.x, x, `${handle} upper x`);
    approx(texts[0].origin.y, upperY, `${handle} upper y`);
    if (texts.length === 2) {
      assert.ok(lowerY !== null);
      approx(texts[1].origin.x, x, `${handle} lower x`);
      approx(texts[1].origin.y, lowerY, `${handle} lower y`);
    }
  }
});

test('TCH_MULTILEADER upper anchor survives the semantics round-trip', () => {
  const input = frame('vertical-section', 'TCH_MULTILEADER', '4140c');
  const fromSemantics = semanticsFrame(input);
  const prims = planPrimitives(fromSemantics, 0x4140cn);
  const texts = prims.filter((p): p is Extract<Primitive, { kind: 4 }> => p.kind === 4);
  assert.equal(texts.length, 2);
  approx(texts[0].origin.y, 2406150.4405010105, 'semantics multileader upper y');
  approx(texts[1].origin.y, 2406137.881990372, 'semantics multileader lower y');
});
