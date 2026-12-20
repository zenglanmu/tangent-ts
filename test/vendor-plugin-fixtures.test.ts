import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, extractSemantics } from '../../../plugins/tch/src/index.ts';

const framesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../plugins/tch/fixtures/frames');

function decodeFirst(file: string, className: string): { status: number; applied: number } {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  const line = lines.find(entry => entry.startsWith(`SYMFRAME ${className} `));
  assert.ok(line, `missing ${className} in ${file}`);
  const hex = line.split(' ')[3];
  const bytes = Buffer.from(hex, 'hex');
  const result = decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const view = new DataView(result);
  return { status: view.getUint32(24, true), applied: view.getUint32(28, true) };
}

function decodeAll(file: string, className: string): { total: number; ok: number } {
  const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
  let total = 0; let ok = 0;
  for (const line of lines) {
    if (!line.startsWith(`SYMFRAME ${className} `)) continue;
    total += 1;
    const hex = line.split(' ')[3];
    const bytes = Buffer.from(hex, 'hex');
    const result = decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const view = new DataView(result);
    if (view.getUint32(24, true) === 0 && view.getUint32(28, true) > 0) ok += 1;
  }
  return { total, ok };
}

test('base4 circletext fixture walls/arrows/circletext all draw', () => {
  assert.deepEqual(decodeAll('circletext.frames.txt', 'TCH_WALL'), { total: 163, ok: 163 });
  assert.deepEqual(decodeAll('circletext.frames.txt', 'TCH_ARROW'), { total: 10, ok: 10 });
  assert.deepEqual(decodeAll('circletext.frames.txt', 'TCH_CIRCLETEXT'), { total: 80, ok: 80 });
  assert.deepEqual(decodeAll('circletext.frames.txt', 'TCH_RECTSTAIR'), { total: 6, ok: 6 });
});

test('TCH demo fixtures decode representative frames', () => {
  for (const [file, className] of [
    ['electrical.frames.txt', 'TCH_CABLETRY'],
    ['hvac-vent.frames.txt', 'TCH_VENTPIPE'],
    ['radiator.frames.txt', 'TCH_RADIATOR'],
    ['water-pump.frames.txt', 'TCH_PUMP'],
    ['water-well.frames.txt', 'TCH_WELL'],
    ['water-well.frames.txt', 'TCH_WELLDIM'],
    ['hvac-vent.frames.txt', 'TCH_DUCTNODE'],
    ['hvac-vent.frames.txt', 'TCH_AIRLETS'],
    ['water-pump.frames.txt', 'TCH_FLANGE'],
    ['water-pump.frames.txt', 'TCH_WATERTANK'],
    ['mep.frames.txt', 'TCH_HANDRAIL'],
    ['circletext.frames.txt', 'TCH_CIRCLETEXT'],
    ['circletext.frames.txt', 'TCH_WALL'],
    ['circletext.frames.txt', 'TCH_ARROW'],
    ['circletext.frames.txt', 'TCH_RECTSTAIR'],
    ['vertical-section.frames.txt', 'TCH_PIPE'],
    ['vertical-section.frames.txt', 'TCH_WELL'],
    ['vertical-section.frames.txt', 'TCH_WELLDIM'],
    ['vertical-section.frames.txt', 'TCH_COMPOSING'],
    ['vertical-section.frames.txt', 'TCH_COORD'],
    ['vertical-section.frames.txt', 'TCH_DIMENSION2'],
    ['vertical-section.frames.txt', 'TCH_DRAWINGNAME'],
    ['vertical-section.frames.txt', 'TCH_EQUIPMENT'],
    ['vertical-section.frames.txt', 'TCH_MULTILEADER'],
    ['vertical-section.frames.txt', 'TCH_PIPEMULTDIM'],
    ['vertical-section.frames.txt', 'TCH_RUPTURE'],
    ['vertical-section.frames.txt', 'TCH_STAKE'],
    ['vertical-section.frames.txt', 'TCH_ARROW'],
    ['vertical-section.frames.txt', 'TCH_VERTICALSECTION'],
    ['circletext.frames.txt', 'TCH_TEXT'],
    ['circletext.frames.txt', 'TCH_PIPE'],
    ['circletext.frames.txt', 'TCH_SPACE'],
    ['circletext.frames.txt', 'TCH_SHEET'],
  ] as const) {
    const result = decodeFirst(file, className);
    assert.equal(result.status, 0, `${className} fixture status`);
    assert.ok(result.applied > 0, `${className} fixture applied`);
  }
});
test('TCH fixture manifest matches the checked-in counts', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(framesDir, '../manifest.json'), 'utf8'),
  ) as { files: Record<string, { frames: number; classes: Record<string, number> }> };
  assert.equal(manifest.files['electrical.frames.txt'].classes.TCH_CABLETRY, 555);
  assert.equal(manifest.files['hvac-vent.frames.txt'].classes.TCH_VENTPIPE, 64);
  assert.equal(manifest.files['hvac-vent.frames.txt'].classes.TCH_DUCTNODE, 64);
  assert.equal(manifest.files['hvac-vent.frames.txt'].classes.TCH_AIRLETS, 32);
  assert.equal(manifest.files['radiator.frames.txt'].classes.TCH_RADIATOR, 378);
  assert.equal(manifest.files['radiator.frames.txt'].classes.TCH_WALL, 153);
  assert.equal(manifest.files['radiator.frames.txt'].classes.TCH_PIPE, 1678);
  assert.equal(manifest.files['radiator.frames.txt'].classes.TCH_TEXT, 3);
  assert.equal(manifest.files['circletext.frames.txt'].classes.TCH_CIRCLETEXT, 80);
  assert.equal(manifest.files['circletext.frames.txt'].classes.TCH_WALL, 163);
  assert.equal(manifest.files['circletext.frames.txt'].classes.TCH_PIPE, 1385);
  assert.equal(manifest.files['circletext.frames.txt'].classes.TCH_ARROW, 10);
  assert.equal(manifest.files['circletext.frames.txt'].classes.TCH_RECTSTAIR, 6);
  assert.equal(manifest.files['electrical.frames.txt'].frames, 1406);
  assert.equal(manifest.files['hvac-vent.frames.txt'].frames, 172);
  assert.equal(manifest.files['mep.frames.txt'].frames, 1669);
  assert.equal(manifest.files['radiator.frames.txt'].frames, 3510);
  assert.equal(manifest.files['community-wastewater.frames.txt'].frames, 51);
  assert.equal(manifest.files['community-wastewater.frames.txt'].classes.TCH_WELL, 26);
  assert.equal(manifest.files['community-wastewater.frames.txt'].classes.TCH_PIPE, 25);
  assert.equal(manifest.files['water-pump.frames.txt'].frames, 78);
  assert.equal(manifest.files['water-well.frames.txt'].frames, 804);
  assert.equal(manifest.files['circletext.frames.txt'].frames, 3249);
  assert.equal(manifest.files['vertical-section.frames.txt'].frames, 296);
  assert.equal(manifest.files['vertical-section.frames.txt'].classes.TCH_VERTICALSECTION, 1);
  assert.equal(Object.values(manifest.files).reduce((sum, file) => sum + file.frames, 0), 11235);
});
test('all fixture classes except the known context/data classes draw', () => {
  const seen = new Set<string>();
  const drawn = new Set<string>();
  for (const file of fs.readdirSync(framesDir).filter(entry => entry.endsWith('.frames.txt'))) {
    const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
    for (const line of lines) {
      if (!line.startsWith('SYMFRAME ')) continue;
      const parts = line.split(' ');
      if (parts.length < 4) continue;
      seen.add(parts[1]);
      const bytes = Buffer.from(parts[3], 'hex');
      const result = decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      const view = new DataView(result);
      if (view.getUint32(24, true) === 0 && view.getUint32(28, true) > 0) drawn.add(parts[1]);
    }
  }
  const zero = [...seen].filter(className => !drawn.has(className)).sort();
  // TCH_PIPEFITTING has no native 2D plan geometry (3D-only tube) and the
  // fixture TCH_RAIL records clear the plan flag; keep both with the valid
  // no-display classes in the plan pass.
  assert.deepEqual(zero, ['TCH_PIPEFITTING', 'TCH_RAIL', 'TCH_TRENCHFITTING']);
});
test('extractSemantics accepts every fixture frame', () => {
  let count = 0;
  for (const file of fs.readdirSync(framesDir).filter(entry => entry.endsWith('.frames.txt'))) {
    const lines = fs.readFileSync(path.join(framesDir, file), 'utf8').split('\n');
    for (const line of lines) {
      if (!line.startsWith('SYMFRAME ')) continue;
      const hex = line.split(' ')[3];
      const bytes = Buffer.from(hex, 'hex');
      const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const result = extractSemantics(frame);
      assert.ok(result.byteLength > 0, file);
      count += 1;
    }
  }
  assert.ok(count > 8000);
});
