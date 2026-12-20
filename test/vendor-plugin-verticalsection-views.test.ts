// Real-frame regression for the fixed vertical-profile drawing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../src/index.ts';
import { readResultFrame } from '../src/abi/result.ts';
import { parseRecords } from '../src/abi/records.ts';
import { parseVerticalSection } from '../src/entities/annotation/verticalsection.ts';
import { verticalSectionPrimitives } from '../src/entities/annotation/verticalsection.ts';

function frame(handle: string): ArrayBuffer {
  const text = fs.readFileSync(
    new URL('../fixtures/frames/vertical-section.frames.txt', import.meta.url),
    'utf8',
  );
  for (const line of text.split('\n')) {
    if (!line.startsWith(`SYMFRAME TCH_VERTICALSECTION ${handle} `)) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  throw new Error(`missing vertical section frame ${handle}`);
}

function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
}

function findText(
  texts: Array<{ text: string; x: number; y: number }>,
  value: string,
  x: number,
  y: number,
): void {
  const match = texts.find(entry => entry.text === value &&
    Math.abs(entry.x - x) < 1e-6 && Math.abs(entry.y - y) < 1e-6);
  assert.ok(match, `missing text ${value} at ${x},${y}`);
}

test('TCH_VERTICALSECTION real frame decodes all well/pipe rows and pending branches', () => {
  const bytes = new Uint8Array(frame('51574'));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const record = parseRecords(view, 28, view.getUint32(24, true))[0];
  const reasons = new Map<string, number>();
  const data = parseVerticalSection(record, reasons);
  assert.ok(data);
  assert.equal(data.wellCount, 13);
  assert.equal(data.labelVersion, 1);
  assert.equal(data.version, 1);
  assert.equal(data.scaleX, 1000);
  assert.equal(data.scaleY, 200);
  assert.equal(data.mode, 0);
  close(data.startDepth ?? Number.NaN, 2.4);
  close(data.maxElev ?? Number.NaN, 311.4);
  close(data.minElev ?? Number.NaN, 300.5);
  close(data.textHeight ?? Number.NaN, 3.5);
  assert.equal(data.wells?.length, 13);
  assert.equal(data.wells?.[0].name, 'Y37');
  assert.equal(data.wells?.[0].flag1, true);
  assert.equal(data.wells?.[1].flag1, false);
  assert.equal(data.wells?.[1].ushort, 600);
  assert.equal(data.wells?.[1].handle.toString(16), '41494');
  assert.equal(data.wells?.[12].name, 'Y43');
  assert.equal(data.wells?.[12].handle.toString(16), '40f4a');
  assert.deepEqual(data.points.length, 7);
  assert.equal(reasons.get('vendor.tch.verticalsection_handles_missing'), undefined);
});

test('TCH_VERTICALSECTION real frame emits the fixed elevation/profile/table drawing', () => {
  const result = readResultFrame(decode(frame('51574')));
  assert.equal(result.status, 0);
  const entity = result.entities.find(entry => entry.handle === 0x51574n);
  assert.ok(entity);
  assert.equal(entity.primitives.length, 290);
  const lines = entity.primitives.filter((p): p is Extract<typeof p, { kind: 0 }> => p.kind === 0);
  const texts = entity.primitives.filter((p): p is Extract<typeof p, { kind: 4 }> => p.kind === 4);
  assert.equal(lines.length, 238);
  assert.equal(texts.length, 52);
  for (const diagnostic of [
    'vendor.tch.verticalsection_pipe_precision_assumed',
    'vendor.tch.verticalsection_text_metrics_assumed',
  ]) {
    assert.ok(result.diagnostics.some(line => line.startsWith(diagnostic)), diagnostic);
  }
  assert.equal(result.diagnostics.some(line => line.startsWith('vendor.tch.verticalsection_hatch_pending')), false);

  const flatTexts = texts.map(primitive => ({
    text: primitive.text,
    x: primitive.origin.x,
    y: primitive.origin.y,
  }));
  findText(flatTexts, '312.00', 1110471.6800425393, 2405823.4974277983);
  findText(flatTexts, '300.00', 1110471.0400425394, 2405733.4974277983);
  findText(flatTexts, 'Y37', 1110517.8600425392, 2405700.666177798);
  findText(flatTexts, 'Y43', 1111057.8600425399, 2405700.666177798);
  findText(flatTexts, '311.40', 1110524.4112925394, 2405679.2874277979);
  findText(flatTexts, '2.40', 1110524.4112925394, 2405665.623427798);
  findText(flatTexts, '1.80', 1110524.4112925394, 2405653.6554277982);
  findText(flatTexts, '309.00', 1110524.4112925394, 2405633.9114277987);
  findText(flatTexts, '305.88', 1110701.380042539, 2405633.9114277987);
  findText(flatTexts, '305.68', 1110707.4425425394, 2405633.9114277987);
  findText(flatTexts, '301.00', 1110971.3800425399, 2405634.2314277985);
  findText(flatTexts, '300.80', 1110977.4425425399, 2405633.9114277987);
  findText(flatTexts, '1:1000', 1110458.460042539, 2405735.0724277985);
  findText(flatTexts, '1:200', 1110447.3050425393, 2405743.0774277984);
  const elevationLabels = flatTexts.filter(entry =>
    /^(30[0-9]|31[0-2])\.[0-9]{2}$/.test(entry.text) && entry.x < 1110480);
  assert.equal(elevationLabels.length, 13);

  const hasSegment = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
  ): boolean => lines.some(primitive => {
    for (let index = 0; index + 1 < primitive.points.length; index += 1) {
      const a = primitive.points[index];
      const b = primitive.points[index + 1];
      const forward = Math.abs(a.x - ax) < 1e-6 && Math.abs(a.y - ay) < 1e-6 &&
        Math.abs(a.z - az) < 1e-6 && Math.abs(b.x - bx) < 1e-6 &&
        Math.abs(b.y - by) < 1e-6 && Math.abs(b.z - bz) < 1e-6;
      const reverse = Math.abs(a.x - bx) < 1e-6 && Math.abs(a.y - by) < 1e-6 &&
        Math.abs(a.z - bz) < 1e-6 && Math.abs(b.x - ax) < 1e-6 &&
        Math.abs(b.y - ay) < 1e-6 && Math.abs(b.z - az) < 1e-6;
      if (forward || reverse) return true;
    }
    return false;
  });
  assert.ok(hasSegment(1110489.1800425393, 2405823.4974277983, 0,
    1110489.1800425393, 2405815.9974277983, 0));
  assert.ok(hasSegment(1110522.9300425393, 2405818.9974277983, 0,
    1110611.43004254, 2405806.2474277983, 0));
  assert.ok(hasSegment(1110522.9300425393, 2405800.9974277983, 0,
    1110611.43004254, 2405789.2974277982, 0));
  assert.ok(hasSegment(1110522.1800425393, 2405818.9974277983, 0,
    1110522.1800425393, 2405718.4974277983, 0));
  assert.ok(hasSegment(1110522.1800425393, 2405932.0224277982, 0,
    1110612.1800425399, 2405905.9974277983, 0));
  assert.ok(hasSegment(1110454.6800425393, 2405718.4974277983, 0,
    1111069.6800425395, 2405718.4974277983, 0));
  assert.ok(hasSegment(1110487.6800425393, 2405823.4974277983, 0,
    1110503.6800425393, 2405827.9599277982, 4.4625));
  assert.ok(hasSegment(1110448.8800425392, 2405733.4974277983, 0,
    1110468.0400425391, 2405733.4974277983, 0));
  assert.ok(hasSegment(1110468.0400425391, 2405733.4974277983, 0,
    1110465.0400425391, 2405733.4974277983, 0));
  assert.ok(hasSegment(1110448.8800425392, 2405733.4974277983, 0,
    1110448.8800425392, 2405752.6574277985, 0));
  assert.ok(hasSegment(1110448.8800425392, 2405752.6574277985, 0,
    1110448.8800425392, 2405749.6574277985, 0));
  assert.ok(hasSegment(1110454.6800425393, 2405194.019427798, 0,
    1111069.6800425395, 2405194.019427798, 0));
  assert.ok(hasSegment(1110454.6800425393, 2405194.019427798, 0,
    1110454.6800425393, 2405718.4974277983, 0));
  assert.ok(hasSegment(1111069.6800425395, 2405194.019427798, 0,
    1111069.6800425395, 2405718.4974277983, 0));
  assert.ok(hasSegment(1110454.6800425393, 2405243.5434277975, 0,
    1111069.68004254, 2405243.5434277975, 0));
  assert.ok(hasSegment(1110454.6800425393, 2405221.8474277975, 0,
    1111069.68004254, 2405221.8474277975, 0));
  assert.ok(hasSegment(1110454.6800425393, 2405205.7194277975, 0,
    1111069.68004254, 2405205.7194277975, 0));
  assert.ok(hasSegment(1110492.1800425393, 2405194.0194277973, 0,
    1110492.1800425393, 2405718.4974277983, 0));
  assert.ok(hasSegment(1110522.1800425393, 2405194.0194277973, 0,
    1110522.1800425393, 2405632.1514277975, 0));
  assert.ok(hasSegment(1111062.18004254, 2405194.0194277973, 0,
    1111062.18004254, 2405632.1514277975, 0));

  const spatial = readResultFrame(decodeView(frame('51574'), 'spatial'));
  assert.equal(spatial.entities.some(entry => entry.handle === 0x51574n), false);
  assert.ok(spatial.diagnostics.some(line => line === 'vendor.tch.verticalsection_spatial: plan_only=1'));
  const planView = readResultFrame(decodeView(frame('51574'), 'plan'));
  assert.equal(planView.entities.find(entry => entry.handle === 0x51574n)?.primitives.length, 290);
});

test('TCH_VERTICALSECTION emits the six closed five-vertex hatch boundary loops', () => {
  const result = readResultFrame(decode(frame('51574')));
  const entity = result.entities.find(entry => entry.handle === 0x51574n);
  assert.ok(entity);
  const loops: Array<Array<[number, number]>> = [
    [
      [1110522.9300425393, 2405818.9974277983],
      [1110522.9300425393, 2405814.4974277983],
      [1110611.43004254, 2405801.7474277983],
      [1110611.43004254, 2405806.2474277983],
      [1110522.9300425393, 2405818.9974277983],
    ],
    [
      [1110612.93004254, 2405806.2474277983],
      [1110612.93004254, 2405801.7474277983],
      [1110701.2425425393, 2405787.4974277983],
      [1110701.2425425393, 2405791.9974277983],
      [1110612.93004254, 2405806.2474277983],
    ],
    [
      [1110703.1175425393, 2405791.9974277983],
      [1110703.1175425393, 2405787.4974277983],
      [1110791.24254254, 2405775.7224277984],
      [1110791.24254254, 2405780.2224277984],
      [1110703.1175425393, 2405791.9974277983],
    ],
    [
      [1110793.11754254, 2405780.2224277984],
      [1110793.11754254, 2405775.7224277984],
      [1110881.24254254, 2405760.7974277986],
      [1110881.24254254, 2405765.2974277986],
      [1110793.11754254, 2405780.2224277984],
    ],
    [
      [1110883.11754254, 2405765.2974277986],
      [1110883.11754254, 2405760.7974277986],
      [1110971.05504254, 2405751.497427799],
      [1110971.05504254, 2405755.997427799],
      [1110883.11754254, 2405765.2974277986],
    ],
    [
      [1110973.30504254, 2405755.997427799],
      [1110973.30504254, 2405751.497427799],
      [1111061.05504254, 2405749.247427799],
      [1111061.05504254, 2405753.747427799],
      [1110973.30504254, 2405755.997427799],
    ],
  ];
  const polylines = entity.primitives.filter((primitive): primitive is Extract<typeof primitive, { kind: 0 }> =>
    primitive.kind === 0 && primitive.points.length === 5 &&
    primitive.points[0].x === primitive.points[4].x &&
    primitive.points[0].y === primitive.points[4].y &&
    primitive.points[0].y > 2405700);
  assert.equal(polylines.length, 6);
  for (let index = 0; index < loops.length; index += 1) {
    const points = polylines[index].points;
    assert.equal(points.length, 5);
    close(points[0].x, loops[index][0][0]);
    close(points[0].y, loops[index][0][1]);
    for (let vertex = 0; vertex < 5; vertex += 1) {
      assert.equal(points[vertex].z, 0);
      close(points[vertex].x, loops[index][vertex][0]);
      close(points[vertex].y, loops[index][vertex][1]);
    }
  }
});

test('TCH_VERTICALSECTION rows without well data keep the simple profile fallback', () => {
  const primitives = verticalSectionPrimitives({
    point: { x: 0, y: 0, z: 0 },
    label: '1-1',
    wellCount: 0,
    points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 50 }, { x: 200, y: 0, z: 100 }],
    version: 1,
    scale: 1,
  }, new Map());
  assert.equal(primitives.length, 1);
  assert.equal(primitives[0].kind, 0);
  assert.equal(primitives[0].kind === 0 ? primitives[0].points.length : 0, 3);
});
