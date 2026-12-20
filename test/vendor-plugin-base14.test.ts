// Base-14 (`save version 21`) contract tests for the TCH plugin.
//
// The frames under `plugins/tch/fixtures/generated/` are generated T30 V1.0
// fixtures (`YacrTchGen.arx`) — not real sample drawings. The same three
// entities were saved twice (global format 13 → base 6, global format 21 →
// base 14), so the base-14 decoder must produce byte-identical primitives and
// the same semantics parameters as the legacy decoder.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView, extractSemantics } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { base14Encryption, isBase14Record, openBase14 } from '../../../plugins/tch/src/core/base14.ts';
import { SEMANTICS_REQUEST_MAGIC, decodeSemanticsFrame, encodeSemanticsFrame } from '../../../plugins/tch/src/semantics/index.ts';
import { ceilingScreenPrimitives, parseCeilingScreen } from '../../../plugins/tch/src/entities/hvac/ceilingscreen.ts';
import { equipDim2Primitives, parseEquipDim2 } from '../../../plugins/tch/src/entities/annotation/equipment-dim2.ts';
import { floorPipePrimitives, parseFloorPipe } from '../../../plugins/tch/src/entities/hvac/floorpipe.ts';
import { parsePipeCanal, pipeCanalPrimitives } from '../../../plugins/tch/src/entities/water/pipe-canal.ts';
import { waterTankPrimitives } from '../../../plugins/tch/src/entities/water/watertank.ts';
import { underlyingSurfacePrimitives } from '../../../plugins/tch/src/entities/water/underlying-surface.ts';
import { smokeControlZonePrimitives } from '../../../plugins/tch/src/entities/hvac/smoke-control-zone.ts';
import type { CeilingScreenData } from '../../../plugins/tch/src/entities/hvac/ceilingscreen.ts';
import { renderSpatial } from '../../../plugins/tch/src/view/spatial.ts';
import type { Model } from '../../../plugins/tch/src/view/view.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

const generatedDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../plugins/tch/fixtures/generated',
);

interface ParsedPoint { x: number; y: number; z: number }
interface ParsedPrimitive {
  kind: number;
  points?: ParsedPoint[];
  cx?: number; cy?: number; cz?: number; radius?: number; startAngle?: number; sweep?: number;
  origin?: ParsedPoint; height?: number; rotation?: number; wrapWidth?: number;
  attachment?: number; text?: string; block?: bigint; scale?: ParsedPoint;
}
interface ParsedResult {
  status: number;
  applied: number;
  diagnostics: string[];
  entities: Array<{ handle: bigint; primitives: ParsedPrimitive[] }>;
}

function readResult(buffer: ArrayBuffer): ParsedResult {
  const view = new DataView(buffer);
  const result: ParsedResult = {
    status: view.getUint32(24, true),
    applied: view.getUint32(28, true),
    diagnostics: [],
    entities: [],
  };
  let offset = 36;
  const diagnosticCount = view.getUint32(32, true);
  const decoder = new TextDecoder();
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    result.diagnostics.push(decoder.decode(new Uint8Array(buffer, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  for (let index = 0; index < entityCount; index += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedPrimitive[] = [];
    for (let primitiveIndex = 0; primitiveIndex < primitiveCount; primitiveIndex += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points: ParsedPoint[] = [];
        for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
          points.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else if (kind === 2) {
        primitives.push({
          kind,
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
          startAngle: view.getFloat64(offset + 32, true),
          sweep: view.getFloat64(offset + 40, true),
        });
        offset += 48;
      } else if (kind === 3) {
        primitives.push({
          kind,
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
        });
        offset += 32;
      } else if (kind === 4) {
        const origin = {
          x: view.getFloat64(offset, true),
          y: view.getFloat64(offset + 8, true),
          z: view.getFloat64(offset + 16, true),
        };
        const height = view.getFloat64(offset + 24, true);
        const rotation = view.getFloat64(offset + 32, true);
        const wrapWidth = view.getFloat64(offset + 40, true);
        const attachment = view.getUint8(offset + 48);
        const textLength = view.getUint16(offset + 49, true);
        const text = decoder.decode(new Uint8Array(buffer, offset + 51, textLength));
        offset += 51 + textLength;
        primitives.push({ kind, origin, height, rotation, wrapWidth, attachment, text });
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
      } else {
        throw new Error(`unexpected primitive kind ${kind}`);
      }
    }
    result.entities.push({ handle, primitives });
  }
  return result;
}

function assertArc(
  primitive: ParsedPrimitive | undefined,
  expected: { cx: number; cy: number; cz: number; radius: number; startAngle: number; sweep: number },
  tolerance = 1e-6,
): void {
  assert.ok(primitive, 'arc primitive present');
  assert.equal(primitive.kind, 2);
  for (const key of ['cx', 'cy', 'cz', 'radius', 'startAngle', 'sweep'] as const) {
    const actual = primitive[key];
    assert.equal(typeof actual, 'number', `arc ${key} present`);
    const delta = key === 'startAngle'
      ? Math.abs(Math.atan2(
        Math.sin((actual as number) - expected[key]),
        Math.cos((actual as number) - expected[key]),
      ))
      : Math.abs((actual as number) - expected[key]);
    assert.ok(
      delta <= tolerance,
      `arc ${key}: ${actual} ~ ${expected[key]}`,
    );
  }
}

function frames(file: string): Map<string, ArrayBuffer> {
  const map = new Map<string, ArrayBuffer>();
  const lines = fs.readFileSync(path.join(generatedDir, file), 'utf8').split('\n');
  for (const line of lines) {
    if (!line.startsWith('SYMFRAME ')) continue;
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    map.set(parts[1], bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }
  return map;
}

function allFrames(file: string): ArrayBuffer[] {
  const result: ArrayBuffer[] = [];
  const lines = fs.readFileSync(path.join(generatedDir, file), 'utf8').split('\n');
  for (const line of lines) {
    if (!line.startsWith('SYMFRAME ')) continue;
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    result.push(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }
  return result;
}

function readRecords(frame: ArrayBuffer) {
  const view = new DataView(frame);
  return parseRecords(view, 28, view.getUint32(24, true));
}

interface ParsedRow {
  status: string;
  diagnostics?: string[];
  source: Record<string, unknown>;
  params: Record<string, unknown>;
  attributes: unknown[];
}

function semanticsRows(frame: ArrayBuffer): ParsedRow[] {
  const output = extractSemantics(frame);
  const view = new DataView(output);
  const count = view.getUint32(24, true);
  let offset = 28;
  const decoder = new TextDecoder();
  const rows: ParsedRow[] = [];
  for (let index = 0; index < count; index += 1) {
    offset += 16;
    const length = view.getUint32(offset, true);
    offset += 4;
    rows.push(JSON.parse(decoder.decode(new Uint8Array(output, offset, length))) as ParsedRow);
    offset += length;
  }
  assert.equal(offset, output.byteLength, 'semantics frame has no trailing bytes');
  return rows;
}

test('base-14 wall, axis and column decode identically to their legacy base-6 saves', () => {
  const legacy = frames('base6_3ents.frames.txt');
  const current = frames('base14_3ents.frames.txt');
  for (const className of ['TCH_WALL', 'TCH_AXIS_LABEL', 'TCH_COLUMN'] as const) {
    const legacyFrame = legacy.get(className);
    const currentFrame = current.get(className);
    assert.ok(legacyFrame, `missing legacy ${className}`);
    assert.ok(currentFrame, `missing base-14 ${className}`);
    const legacyResult = readResult(decode(legacyFrame));
    const currentResult = readResult(decode(currentFrame));
    assert.equal(currentResult.status, 0, `${className} status`);
    assert.ok(currentResult.applied > 0, `${className} draws`);
    assert.ok(
      currentResult.diagnostics.some(line => line === `vendor.tch.decoded: ${className}=1`),
      `${className} decoded diagnostic`,
    );
    assert.deepEqual(currentResult.entities, legacyResult.entities, `${className} primitives`);
  }
});

test('base-14 semantics match the legacy parameters and report base 14', () => {
  const legacy = frames('base6_3ents.frames.txt');
  const current = frames('base14_3ents.frames.txt');
  const expected = [
    ['TCH_WALL', 12],
    ['TCH_AXIS_LABEL', 7],
    ['TCH_COLUMN', 10],
  ] as const;
  for (const [className, classVersion] of expected) {
    const legacyRows = semanticsRows(legacy.get(className)!);
    const currentRows = semanticsRows(current.get(className)!);
    assert.equal(currentRows.length, 1);
    assert.equal(currentRows[0].status, 'ok', `${className} semantics status`);
    assert.equal(currentRows[0].source.tch_base, 14);
    assert.equal(currentRows[0].source.class_version, classVersion);
    assert.deepEqual(currentRows[0].params, legacyRows[0].params, `${className} params`);
  }
});

test('base-14 header opens for every generated pending-entity fixture', () => {
  const current = frames('base14_pending.frames.txt');
  assert.equal(current.size, 10);
  for (const [className, frame] of current) {
    const records = readRecords(frame);
    assert.equal(records.length, 1);
    const record = records[0];
    assert.equal(isBase14Record(record), true, `${className} base-14 predicate`);
    const stream = openBase14(record);
    assert.equal(stream.baseVersion, 14, `${className} base version`);
    assert.equal(stream.saveVersion, 21, `${className} save version`);
    assert.equal(stream.scale, 100, `${className} scale`);
    assert.equal(stream.angle, 0, `${className} angle`);
    assert.ok(stream.mode >= 0 && stream.mode <= 255, `${className} mode`);
    // The class version byte follows the shared header in the main stream.
    const classVersion = stream.main.readByte();
    assert.ok(classVersion >= 1 && classVersion <= 12, `${className} class version`);
  }
});

test('generated missing-class fixtures decode without throwing and report header status', () => {
  const missing = frames('base14_missing.frames.txt');
  assert.equal(missing.size, 38);
  const headerOk: string[] = [];
  const headerErrors: Record<string, string[]> = {};
  const other: string[] = [];
  for (const [className, frame] of missing) {
    // Every generated frame is one record: both entry points must return a
    // frame instead of throwing. SumpPit has a plan outline, and the remaining
    // drawn classes decode their stored fields + primitive; default/empty
    // fixtures that take a native early-out branch stay at zero applied.
    const decoded = decode(frame);
    const decodedView = new DataView(decoded);
    const decodedNow = new Set([
      'TCH_SUMPPIT', 'TCH_EQUIPMENTDIM',
      'TCH_DOUBLELINEPIPEREDUCER', 'TCH_CABLEDIM',
      'TCH_VERTICALSECTION_FEED',
      'TCH_FIRE_EXTINGUISHER',
      'TCH_IDENTITY',
      'TCH_Section', 'TCH_SECT_STAIR', 'TCH_SECT_MSTAIR',
      'TCH_IDDOT', 'TCH_IDPROCESSLINE', 'TCH_INDEXINSIGHT',
    ]);
    if (decodedNow.has(className)) {
      assert.equal(decodedView.getUint32(24, true), 0, `${className} decode status`);
      assert.ok(decodedView.getUint32(28, true) > 0, `${className} primitives`);
    } else {
      assert.equal(decodedView.getUint32(24, true), 1, `${className} decode status`);
      assert.equal(decodedView.getUint32(28, true), 0, `${className} applied`);
    }
    assert.ok(extractSemantics(frame).byteLength > 0, `${className} semantics frame`);
    const record = readRecords(frame)[0];
    assert.equal(record.className, className);
    if (!isBase14Record(record)) {
      other.push(className);
      continue;
    }
    try {
      const stream = openBase14(record);
      assert.equal(stream.baseVersion, 14, `${className} base version`);
      assert.ok(stream.saveVersion >= 21, `${className} save version`);
      assert.ok(stream.scale > 0, `${className} scale`);
      headerOk.push(className);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      (headerErrors[message] ??= []).push(className);
    }
  }
  assert.equal(headerOk.length, 36);
  assert.deepEqual(other.sort(), ['TCH_IDDOT', 'TCH_IDPROCESSLINE']);
  assert.deepEqual(headerErrors, {});
});

test('base-14 TEntityFields tables are read for the non-empty generated fixtures', () => {
  const missing = frames('base14_missing.frames.txt');
  const expected: Array<[string, number, string[]]> = [
    ['TCH_DOUBLELINEPIPEREDUCER', 2, ['FLANGE_COLOR', 'WELDLINE_COLOR']],
    ['TCH_FLOORPIPE', 18, ['AlterDrawEntryPt', 'BorderBottomCheck', 'ReturnLayer']],
    ['TCH_PIPECANAL', 7, ['ARROW_COLOR', 'TEXT_COLOR']],
  ];
  for (const [className, count, names] of expected) {
    const stream = openBase14(readRecords(missing.get(className)!)[0]);
    assert.equal(stream.fields.length, count, `${className} field count`);
    for (const name of names) {
      assert.ok(stream.fields.some(field => field.name === name), `${className} has ${name}`);
    }
  }
});

test('generated missing-class fixture summary records all 43 classes', () => {
  const summary = JSON.parse(
    fs.readFileSync(path.join(generatedDir, 'missing_generation_summary.json'), 'utf8'),
  ) as { classes: Record<string, { status: string }> };
  const rows = Object.values(summary.classes);
  assert.equal(rows.length, 43);
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  assert.deepEqual(counts, { frame: 38, no_entity_frame: 2, generation_failed: 3 });
});

test('base-14 TCH_TEXT decodes the generator text primitive', () => {
  const textFrames = frames('base14_text.frames.txt');
  const frame = textFrames.get('TCH_TEXT');
  assert.ok(frame, 'missing base-14 TCH_TEXT fixture');
  const result = readResult(decode(frame));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 5);
  const primitives = result.entities[0].primitives;
  assert.equal(primitives.length, 5);
  assert.equal(primitives[0].kind, 0);
  assert.equal(primitives[1].kind, 0);
  const lines = primitives.filter(item => item.kind === 0) as Array<{ points: Array<{ x: number; y: number; z: number }> }>;
  assert.equal(lines.length, 2);
  assert.ok(Math.abs(lines[0].points[1].x - 6333.333333333334) < 1e-6);
  assert.ok(Math.abs(lines[0].points[1].y - 4500) < 1e-6);
  assert.equal(lines[0].points[1].z, 500);
  const words = primitives.filter(item => item.kind === 4) as Array<{ origin: { x: number; y: number; z: number }; height: number; rotation: number; wrapWidth: number; attachment: number; text: string }>;
  assert.deepEqual(words.map(item => item.text), ['YACR', 'TCH', 'TEXT']);
  assert.ok(words.every(item => item.height === 500 && item.rotation === 0 && item.wrapWidth === 0 && item.attachment === 5));
  assert.ok(Math.abs(words[0].origin.x + 3166.666666666667) < 1e-6);
  assert.ok(Math.abs(words[1].origin.x + 642.8571428571431) < 1e-6);
  assert.ok(Math.abs(words[2].origin.x - 1380.9523809523807) < 1e-6);
  assert.ok(words.every(item => item.origin.y === 3750));
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source.tch_base, 14);
  assert.equal(rows[0].source.class_version, 4);
  assert.deepEqual(rows[0].params, {
    text: 'YACR TCH TEXT',
    origin: [0, 4000, 0],
    height: 500,
    rotation: 0,
    attachment: 5,
    wrapWidth: 0,
  });
});

test('base-14 property table is exposed through the shared attributes channel', () => {
  const missing = frames('base14_missing.frames.txt');
  const reduceur = semanticsRows(missing.get('TCH_DOUBLELINEPIPEREDUCER')!)[0];
  assert.equal(reduceur.status, 'ok');
  assert.equal(reduceur.source.tch_base, 14);
  assert.deepEqual(reduceur.attributes, [
    { name: 'FLANGE_COLOR', type: 'short', value: 256 },
    { name: 'WELDLINE_COLOR', type: 'short', value: 256 },
  ]);
  const pipeCanal = semanticsRows(missing.get('TCH_PIPECANAL')!)[0];
  assert.equal(pipeCanal.status, 'ok');
  assert.deepEqual(pipeCanal.attributes, [
    { name: 'ARROW_COLOR', type: 'short', value: 256 },
    { name: 'PIPE_BOX_ANGLE', type: 'double', value: 0 },
    { name: 'PIPE_BOX_COLOR', type: 'short', value: 169 },
    { name: 'PIPE_BOX_LEN', type: 'double', value: 200 },
    { name: 'PIPE_BOX_VISIBLE', type: 'bool', value: false },
    { name: 'PIPE_BOX_WIDTH', type: 'double', value: 200 },
    { name: 'TEXT_COLOR', type: 'short', value: 256 },
  ]);
  const floorPipe = semanticsRows(missing.get('TCH_FLOORPIPE')!)[0];
  assert.equal(floorPipe.status, 'ok');
  assert.equal(floorPipe.attributes.length, 18);
  assert.deepEqual(floorPipe.attributes[0], {
    name: 'AlterDrawEntryPt', type: 'point3d', value: [0, 0, 0],
  });
  assert.deepEqual(floorPipe.attributes[1], {
    name: 'BorderBottomCheck', type: 'bool', value: true,
  });
});

test('base-14 TCH_WATERTANK reads class version 3 and its fixed-view selector', () => {
  const tankFrames = frames('base14_watertank.frames.txt');
  const frame = tankFrames.get('TCH_WATERTANK');
  assert.ok(frame, 'missing base-14 TCH_WATERTANK fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].source.tch_base, 14);
  assert.equal(rows[0].source.class_version, 3);
  assert.equal(rows[0].params.shapeType, 1);
  assert.equal(rows[0].params.showType, 0);
  assert.equal((rows[0].params.points as unknown[]).length, 7);
});

test('generated WaterTank inlet fixtures emit the shape1 plan inlet circles', () => {
  for (const [file, base] of [
    ['base14_watertank_inlets.frames.txt', 14],
    ['base6_watertank_inlets.frames.txt', 6],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 4);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => (row.source.tch_base === 6) === (base === 6)));
    assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
      [1, 0], [1, 1], [1, 2], [0, 0],
    ]);
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, [29, 11, 13, 2]);
  }
});

test('generated WaterTank holeRect fixtures decode the circle hole branch', () => {
  for (const [file, base] of [
    ['base14_watertank_holerect.frames.txt', 14],
    ['base6_watertank_holerect.frames.txt', 6],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 4);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => row.params.holeRect === true));
    assert.ok(rows.every(row => (row.source.tch_base === 6) === (base === 6)));
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, [5, 11, 13, 2]);
  }
});

test('generated WaterTank sleeper-orientation fixtures decode orientation 1', () => {
  for (const [file, base] of [
    ['base14_watertank_sleeper1.frames.txt', 14],
    ['base6_watertank_sleeper1.frames.txt', 6],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 4);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => row.params.sleeperNum === 3));
    assert.ok(rows.every(row => row.params.sleeperOrientation === 1));
    assert.ok(rows.every(row => (row.source.tch_base === 6) === (base === 6)));
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, [7, 13, 11, 2]);
  }
});

test('generated WaterTank rotation fixtures decode rotation pi/6', () => {
  for (const [file, base] of [
    ['base14_watertank_rot.frames.txt', 14],
    ['base6_watertank_rot.frames.txt', 6],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 4);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => Math.abs((row.params.dimensions as Record<string, number>).rotation - Math.PI / 6) < 1e-9));
    assert.ok(rows.every(row => (row.source.tch_base === 6) === (base === 6)));
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, [7, 11, 13, 2]);
  }
});

test('WaterTank shape1 main water-level symbol uses 400/200/100 bars', () => {
  const data = {
    points: [
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
    ],
    version: 1, scale: 100, shapeType: 1, showType: 1,
    sleeperNum: 0, sleeperOrientation: 0, holeRect: false,
    bools: [false, false] as [boolean, boolean],
    dimensions: {
      highLine: 2, lowLine: 0, holeWidth: 0, sleeperWidth: 0.1,
      height: 2.5, length: 3, width: 2, rotation: 0,
      overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
    },
  };
  const primitives = waterTankPrimitives(data, new Map());
  const lines = primitives.filter(primitive => primitive.kind === 0 && primitive.points?.length === 2);
  const lengths = lines.map(line => {
    const [a, b] = line.points!;
    return Math.round(Math.hypot(b.x - a.x, b.y - a.y));
  }).sort((a, b) => a - b);
  assert.deepEqual(lengths, [100, 200, 400, 3000]);
});

test('WaterTank shape1 main intersection sleepers follow orientation', () => {
  const base = {
    points: Array.from({ length: 7 }, () => ({ x: 0, y: 0, z: 0 })),
    version: 1, scale: 100, shapeType: 1, showType: 1,
    sleeperNum: 3, sleeperOrientation: 0, holeRect: false,
    bools: [false, true] as [boolean, boolean],
    dimensions: {
      highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0.1,
      height: 2.5, length: 3, width: 2, rotation: 0,
      overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0.2,
    },
  };
  const elongated = waterTankPrimitives(base, new Map());
  assert.equal(elongated.length, 2);
  const split = waterTankPrimitives({ ...base, sleeperOrientation: 1 }, new Map());
  assert.equal(split.length, 4);
});

test('WaterTank shape1 plan holeRect draws the hole circle branch', () => {
  const data = {
    points: [
      { x: 0, y: 0, z: 0 }, { x: 100, y: 100, z: 0 },
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
    ],
    version: 1, scale: 100, shapeType: 1, showType: 0,
    sleeperNum: 0, sleeperOrientation: 0, holeRect: true,
    bools: [true, true] as [boolean, boolean],
    dimensions: {
      highLine: 0, lowLine: 0, holeWidth: 0.8, sleeperWidth: 0.1,
      height: 2.5, length: 3, width: 2, rotation: 0,
      overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
    },
  };
  const primitives = waterTankPrimitives(data, new Map());
  const circles = primitives.filter(primitive => primitive.kind === 3);
  assert.equal(circles.length, 1);
  assert.equal(circles[0].radius, 400);
});

test('WaterTank shape1 plan emits circles for nonzero inlet/overfall points', () => {
  const data = {
    points: [
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
      { x: 100, y: 0, z: 0 }, { x: 200, y: 0, z: 0 },
      { x: 300, y: 0, z: 0 }, { x: 400, y: 0, z: 0 }, { x: 500, y: 0, z: 0 },
    ],
    version: 1, scale: 100, shapeType: 1, showType: 0, bools: [true, true] as [boolean, boolean],
    dimensions: {
      highLine: 0, lowLine: 0, holeWidth: 0.8, sleeperWidth: 0.1,
      height: 2.5, length: 3, width: 2, rotation: 0,
      overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0,
    },
  };
  const primitives = waterTankPrimitives(data, new Map());
  assert.equal(primitives.filter(primitive => primitive.kind === 3).length, 4);
});

test('generated TCH_WATERTANK shape0 section fixtures draw the outer frame and arcs', () => {
  const generated = allFrames('base14_watertank_shape0_sect.frames.txt');
  assert.equal(generated.length, 2);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
    [0, 1], [0, 2],
  ]);
  assert.ok(rows.every(row => row.status === 'ok'));
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [7, 7]);
});

test('legacy base-6 TCH_WATERTANK type2 fixtures cover the three views', () => {
  const generated = allFrames('base6_watertank_type2.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
    [2, 0], [2, 1], [2, 2],
  ]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.source.tch_base === 6));
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [4, 7, 5]);
});

test('legacy base-6 TCH_WATERTANK shape0 section fixtures draw the outer frame and arcs', () => {
  const generated = allFrames('base6_watertank_shape0_sect.frames.txt');
  assert.equal(generated.length, 2);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
    [0, 1], [0, 2],
  ]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.source.tch_base === 6));
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [7, 7]);
});

test('generated TCH_WATERTANK shapeType2 fixtures cover plan/main/left outlines', () => {
  const generated = allFrames('base14_watertank_type2.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
    [2, 0], [2, 1], [2, 2],
  ]);
  assert.ok(rows.every(row => row.status === 'ok'));
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [4, 7, 5]);
});

test('legacy base-6 TCH_WATERTANK fixtures match the four fixed views', () => {
  const generated = allFrames('base6_watertank_views.frames.txt');
  assert.equal(generated.length, 4);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
    [1, 0], [1, 1], [1, 2], [0, 0],
  ]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.source.tch_base === 6));
  assert.equal((rows[0].params.dimensions as Record<string, number>).height, 2.5);
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [7, 11, 13, 2]);
});

test('generated TCH_WATERTANK fixtures cover rectangular and circular fixed views', () => {
  const generated = allFrames('base14_watertank_views.frames.txt');
  assert.equal(generated.length, 4);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => [row.params.shapeType, row.params.showType]), [
    [1, 0], [1, 1], [1, 2], [0, 0],
  ]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.equal((rows[0].params.dimensions as Record<string, number>).height, 2.5);
  assert.equal((rows[0].params.dimensions as Record<string, number>).length, 3);
  assert.equal((rows[0].params.dimensions as Record<string, number>).width, 2);
  assert.equal((rows[0].params.dimensions as Record<string, number>).holeWidth, 0.8);
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [7, 11, 13, 2]);
});

test('legacy base-6 TCH_SUMPPIT version 1 fixtures decode the three fixed views', () => {
  const generated = allFrames('base6_sumppit.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => row.params.viewType), [0, 1, 2]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.source.tch_base === 6));
  assert.ok(rows.every(row => row.params.showHole === true));
  assert.ok(rows.every(row => row.params.pumpVisible === true));
  assert.equal(rows[0].params.holeCount, 1);
  assert.equal(rows[0].params.pumpCount, 1);
  assert.deepEqual(rows[0].params.pumpPositions[0], [-200, 1000, 0]);
  assert.ok(rows.every(row => row.refs.every(ref => ref.handle === '0')));
  assert.equal(rows[0].params.textHeight, 3.5);
  assert.equal(rows[0].params.elePrefix, 'H');
  assert.equal(rows[0].params.waterLevelDimDist, -30);
  assert.equal(rows[0].params.waterLevelEleDimDist, -100);
  assert.equal(rows[0].params.textColor, 7);
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [3, 12, 11]);
});

test('generated TCH_SUMPPIT coverType2 fixture draws cover grating lines', () => {
  const generated = allFrames('base14_sumppit_cover2.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => row.params.viewType), [0, 1, 2]);
  assert.ok(rows.every(row => row.params.coverType === 2));
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [9, 12, 11]);
});

test('legacy base-6 SumpPit coverType1/2 fixtures draw cover geometry', () => {
  for (const [file, expected] of [
    ['base6_sumppit_cover1.frames.txt', [4, 12, 11]],
    ['base6_sumppit_cover2.frames.txt', [9, 12, 11]],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 3);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => row.status === 'ok'));
    assert.ok(rows.every(row => row.source.tch_base === 6));
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, expected);
  }
});

test('generated SumpPit rotation fixtures decode angle pi/6', () => {
  for (const [file, base] of [
    ['base14_sumppit_rot.frames.txt', 14],
    ['base6_sumppit_rot.frames.txt', 6],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 3);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => Math.abs(row.params.angle - Math.PI / 6) < 1e-9));
    assert.ok(rows.every(row => (row.source.tch_base === 6) === (base === 6)));
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, [3, 12, 11]);
  }
});

test('SumpPit water-level metadata fixtures decode flags and distances in both bases', () => {
  for (const [file, base] of [
    ['base14_sumppit_water.frames.txt', 14],
    ['base6_sumppit_water.frames.txt', 6],
  ] as const) {
    const generated = allFrames(file);
    assert.equal(generated.length, 3);
    const rows = generated.map(frame => semanticsRows(frame)[0]);
    assert.ok(rows.every(row => row.status === 'ok'));
    assert.ok(rows.every(row => (row.source.tch_base === 6) === (base === 6)));
    assert.ok(rows.every(row => row.params.waterLevelDimVisible === 1));
    assert.ok(rows.every(row => row.params.waterLevelEleDimVisible === 1));
    assert.ok(rows.every(row => row.params.waterLevelDimDist === 120));
    assert.ok(rows.every(row => row.params.waterLevelEleDimDist === 80));
    const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
    assert.deepEqual(applied, [3, 33, 32]);
  }
});

test('generated TCH_SUMPPIT coverType1 fixture draws the cover opening polyline', () => {
  const generated = allFrames('base14_sumppit_cover1.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => row.params.viewType), [0, 1, 2]);
  assert.ok(rows.every(row => row.params.coverType === 1));
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [4, 12, 11]);
});

test('base-14 SumpPit parses trailing pump strings and water-level metadata', () => {
  const frame = frames('base14_sumppit.frames.txt').get('TCH_SUMPPIT');
  assert.ok(frame, 'missing SumpPit fixture');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.params.pumpType, '');
  assert.equal(row.params.pumpPower, '');
  assert.equal(row.params.pumpVoltage, '');
  assert.equal(row.params.textHeight, 3.5);
  assert.equal(row.params.elePrefix, 'H');
  assert.equal(row.params.waterLevelDimVisible, 0);
  assert.equal(row.params.waterLevelEleDimVisible, 0);
  assert.equal(row.params.waterLevelDimDist, -30);
  assert.equal(row.params.waterLevelEleDimDist, -100);
  assert.equal(row.params.textColor, 7);
  assert.equal(row.params.stopPumpWaterLevel, -1000);
  assert.equal(row.params.pumpWaterLevel, -300);
  assert.equal(row.params.alarmWaterLevel, -200);
  assert.equal(row.params.pitBottom, -1200);
});

test('generated TCH_SUMPPIT fixtures cover all three fixed views and hole/pump metadata', () => {
  const generated = allFrames('base14_sumppit.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => row.params.viewType), [0, 1, 2]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.params.showHole === true));
  assert.ok(rows.every(row => row.params.pumpVisible === true));
  assert.equal(rows[0].params.holeSize, 500);
  assert.equal(rows[0].params.holeCount, 1);
  assert.equal(rows[0].params.pumpCount, 1);
  assert.deepEqual(rows[0].params.pumpPositions[0], [-200, 1000, 0]);
  assert.deepEqual(rows[1].params.pumpPositions[0], [2800, 1000, 0]);
  assert.deepEqual(rows[2].params.pumpPositions[0], [5800, 1000, 0]);
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [3, 12, 11]);
});

test('legacy base-6 TCH_SUMPPIT pump fixture resolves the shared block handle', () => {
  const frame = frames('base6_sumppit_pump.frames.txt').get('TCH_SUMPPIT');
  assert.ok(frame, 'missing base-6 SumpPit pump fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source.tch_base, 6);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].params.pumpCount, 1);
  assert.deepEqual(rows[0].refs.map(ref => ref.handle), ['172', '172', '172', '172']);
  const decoded = decode(frame);
  const view = new DataView(decoded);
  assert.equal(view.getUint32(24, true), 0);
  assert.equal(view.getUint32(28, true), 4);
});

test('generated TCH_SUMPPIT all-view pump fixture resolves handles in main/side too', () => {
  const generated = allFrames('base14_sumppit_pump_views.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => row.params.viewType), [0, 1, 2]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.refs.every(ref => ref.handle === '15C')));
  assert.deepEqual(rows.map(row => row.params.pumpPositions[0][0]), [800, 5800, 10800]);
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [4, 13, 12]);
});

test('legacy base-6 TCH_SUMPPIT all-view pump fixture resolves handles in main/side', () => {
  const generated = allFrames('base6_sumppit_pump_views.frames.txt');
  assert.equal(generated.length, 3);
  const rows = generated.map(frame => semanticsRows(frame)[0]);
  assert.deepEqual(rows.map(row => row.params.viewType), [0, 1, 2]);
  assert.ok(rows.every(row => row.status === 'ok'));
  assert.ok(rows.every(row => row.source.tch_base === 6));
  assert.ok(rows.every(row => row.refs.every(ref => ref.handle === '15C')));
  assert.deepEqual(rows.map(row => row.params.pumpPositions[0][0]), [800, 5800, 10800]);
  const applied = generated.map(frame => new DataView(decode(frame)).getUint32(28, true));
  assert.deepEqual(applied, [4, 13, 12]);
});

test('generated TCH_SUMPPIT pump fixture resolves the shared block handle', () => {
  const frame = frames('base14_sumppit_pump.frames.txt').get('TCH_SUMPPIT');
  assert.ok(frame, 'missing SumpPit pump fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].params.pumpCount, 1);
  assert.equal(rows[0].refs.length, 4);
  assert.deepEqual(rows[0].refs.map(ref => ref.handle), ['15C', '15C', '15C', '15C']);
  const decoded = decode(frame);
  const view = new DataView(decoded);
  assert.equal(view.getUint32(24, true), 0);
  assert.equal(view.getUint32(28, true), 4);
});

test('base-14 TCH_SUMPPIT exposes its fixed-view selector and plan parameters', () => {
  const missing = frames('base14_missing.frames.txt');
  const frame = missing.get('TCH_SUMPPIT');
  assert.ok(frame, 'missing base-14 TCH_SUMPPIT fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].source.tch_base, 14);
  assert.equal(rows[0].source.class_version, 1);
  const params = rows[0].params;
  assert.deepEqual({
    position: params.position, viewType: params.viewType,
    length: params.length, width: params.width, height: params.height,
    angle: params.angle, coverType: params.coverType, coverOffset: params.coverOffset,
    coverFactor: params.coverFactor, coverGap: params.coverGap,
    holeSize: params.holeSize, holeHeight: params.holeHeight,
    holeCount: params.holeCount, showHole: params.showHole, holeShape: params.holeShape,
    pumpVisible: params.pumpVisible, stopPumpWaterLevel: params.stopPumpWaterLevel,
    pumpWaterLevel: params.pumpWaterLevel, pumpLength: params.pumpLength,
    pumpWidth: params.pumpWidth, pumpHeight: params.pumpHeight, pumpCount: params.pumpCount,
    pumpDisplayAlone: params.pumpDisplayAlone, pumpPlanLength: params.pumpPlanLength,
    pumpPlanWidth: params.pumpPlanWidth,
  }, {
    position: [0, 0, 0], viewType: 0,
    length: 1200, width: 1200, height: 1200, angle: 0,
    coverType: 0, coverOffset: 50, coverFactor: 1, coverGap: 200,
    holeSize: 500, holeHeight: 100, holeCount: 1, showHole: false, holeShape: 1,
    pumpVisible: true, stopPumpWaterLevel: -1000, pumpWaterLevel: -300,
    pumpLength: 400, pumpWidth: 300, pumpHeight: 600, pumpCount: 0,
    pumpDisplayAlone: true, pumpPlanLength: 100, pumpPlanWidth: 100,
  });
  assert.equal((params.holePositions as unknown[]).length, 4);
  assert.equal((params.pumpPositions as unknown[]).length, 4);
  assert.equal(rows[0].refs.length, 4);
  assert.ok(!(rows[0].diagnostics ?? []).includes('vendor.tch.geometry_not_implemented'));
});

test('generated TCH_CEILINGSCREEN fixture persists a real 4000x2000 outline', () => {
  const frame = frames('base14_ceilingscreen.frames.txt').get('TCH_CEILINGSCREEN');
  assert.ok(frame, 'missing base-14 CeilingScreen outline fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].params.height, 500);
  assert.equal(rows[0].params.thickness, 10);
  assert.equal(rows[0].params.segmentLength, 2000);
  const outline = rows[0].params.outline as { closed: boolean; vertices: Array<{ x: number; y: number; bulge: number }> };
  assert.equal(outline.closed, true);
  assert.equal(outline.vertices.length, 4);
  assert.deepEqual(
    outline.vertices.map(vertex => [vertex.x, vertex.y]),
    [[0, 0], [4000, 0], [4000, 2000], [0, 2000]],
  );
  const decoded = decode(frame);
  const view = new DataView(decoded);
  assert.equal(view.getUint32(24, true), 0);
  assert.equal(view.getUint32(28, true), 1);
});

test('legacy base-6 TCH_CEILINGSCREEN arc fixture keeps bulge and elevation', () => {
  const frame = frames('base6_ceilingscreen_arc.frames.txt').get('TCH_CEILINGSCREEN');
  assert.ok(frame, 'missing legacy base-6 CeilingScreen arc fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].source.tch_base, 6);
  assert.equal(rows[0].params.elevation, 100);
  const outline = rows[0].params.outline as { vertices: Array<{ bulge: number }> };
  assert.equal(outline.vertices.length, 4);
  assert.equal(outline.vertices[1].bulge, 0.5);
  const decoded = decode(frame);
  const view = new DataView(decoded);
  assert.equal(view.getUint32(24, true), 0);
  assert.equal(view.getUint32(28, true), 3);
});

test('legacy base-6 TCH_CEILINGSCREEN decodes the generator rectangle outline', () => {
  const frame = frames('base6_ceilingscreen.frames.txt').get('TCH_CEILINGSCREEN');
  assert.ok(frame, 'missing legacy base-6 CeilingScreen fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].source.tch_base, 6);
  assert.equal(rows[0].params.height, 500);
  assert.equal(rows[0].params.elevation, 0);
  const outline = rows[0].params.outline as { closed: boolean; vertices: unknown[] };
  assert.equal(outline.closed, true);
  assert.equal(outline.vertices.length, 4);
  const decoded = decode(frame);
  const view = new DataView(decoded);
  assert.equal(view.getUint32(24, true), 0);
  assert.equal(view.getUint32(28, true), 1);
});

test('generated TCH_CEILINGSCREEN arc fixture keeps bulge and elevation', () => {
  const frame = frames('base14_ceilingscreen_arc.frames.txt').get('TCH_CEILINGSCREEN');
  assert.ok(frame, 'missing CeilingScreen arc fixture');
  const rows = semanticsRows(frame);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].params.elevation, 100);
  const outline = rows[0].params.outline as { closed: boolean; vertices: Array<{ bulge: number }> };
  assert.equal(outline.closed, true);
  assert.equal(outline.vertices.length, 4);
  assert.equal(outline.vertices[1].bulge, 0.5);
  const decoded = decode(frame);
  const view = new DataView(decoded);
  assert.equal(view.getUint32(24, true), 0);
  assert.equal(view.getUint32(28, true), 3);
  const primitives = readResult(decoded).entities[0].primitives;
  assert.equal(primitives.length, 3);
  assert.equal(primitives[0].kind, 0);
  assert.deepEqual(primitives[0].points, [
    { x: 0, y: 0, z: 100 }, { x: 4000, y: 0, z: 100 },
  ]);
  assertArc(primitives[1], {
    cx: 83.68263535406, cy: 1000, cz: 100,
    radius: 4041.972501221071, startAngle: -0.25, sweep: 0.5,
  });
  assert.equal(primitives[2].kind, 0);
  assert.deepEqual(primitives[2].points, [
    { x: 4000, y: 2000, z: 100 },
    { x: 0, y: 2000, z: 100 },
    { x: 0, y: 0, z: 100 },
  ]);
});

test('base-14 TCH_CEILINGSCREEN reads its class fields and empty generated outline', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_CEILINGSCREEN');
  assert.ok(frame, 'missing TCH_CEILINGSCREEN frame');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.params.installWay, 0);
  assert.equal(row.params.rigity, 1);
  assert.equal(row.params.code, '');
  assert.equal(row.params.installCode, 'D');
  assert.equal(row.params.rigityCode, 'G');
  assert.equal(row.params.material, '有机玻璃');
  assert.equal(row.params.thickness, 10);
  assert.equal(row.params.height, 500);
  assert.equal(row.params.segmentLength, 2000);
  assert.equal(row.params.elevation, 0);
  assert.deepEqual(row.params.outline, { closed: false, vertices: [] });
});

test('real CeilingScreen arc fixture extrudes sampled side faces to elevation + height', () => {
  const frame = frames('base14_ceilingscreen_arc.frames.txt').get('TCH_CEILINGSCREEN');
  assert.ok(frame, 'missing CeilingScreen arc fixture');
  const data = parseCeilingScreen(readRecords(frame)[0], new Map());
  assert.ok(data, 'arc fixture must parse');
  const model: Model = {
    walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [],
    slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [],
    watertanks: [], sumppits: [], ceilingscreens: [{ handle: 0x910n, data }], diagnostics: [],
  };
  const result = renderSpatial(model);
  const entity = result.entities.find(item => item.handle === 0x910n);
  assert.ok(entity);
  assert.equal(entity.primitives.length, 8);
  const points = entity.primitives.flatMap(primitive =>
    primitive.kind === 0 ? primitive.points : []);
  assert.deepEqual([...new Set(points.map(point => point.z))].sort((a, b) => a - b), [100, 600]);
  const xs = [...new Set(points.map(point => Math.round(point.x * 1e6) / 1e6))]
    .sort((a, b) => a - b);
  assert.deepEqual(xs, [0, 4000, 4080.268142, 4120.603723]);
});

test('CeilingScreen outline emits a closed polyline at the stored elevation', () => {
  const data: CeilingScreenData = {
    base: 14, version: 1, saveVersion: 21, installWay: 0, rigity: 1,
    code: '', installCode: 'D', rigityCode: 'G', material: '有机玻璃',
    thickness: 10, height: 500, segmentLength: 2000, elevation: 5,
    outline: {
      closed: true,
      vertices: [
        { x: 0, y: 0, bulge: 0 }, { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 5, bulge: 0 }, { x: 0, y: 5, bulge: 0 },
      ],
    },
    scale: 100,
  };
  const primitives = ceilingScreenPrimitives(data, new Map());
  assert.equal(primitives.length, 1);
  assert.equal(primitives[0].kind, 0);
  const points = primitives[0].points ?? [];
  assert.equal(points.length, 5);
  assert.ok(points.every(point => point.z === 5));
});

function yansFromYane(yane: ArrayBuffer): ArrayBuffer {
  const request = yane.slice(0);
  new DataView(request).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  const decoded = decodeSemanticsFrame(request);
  const encoded = encodeSemanticsFrame(decoded.token, decoded.generation, decoded.rows);
  new DataView(encoded).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  return encoded;
}

test('base-14 TCH_EQUIPMENTDIM reads the TDbSymbWithText v4 base and leader fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_EQUIPMENTDIM');
  assert.ok(frame, 'missing base-14 TCH_EQUIPMENTDIM fixture');
  const result = readResult(decode(frame));
  assert.equal(result.status, 0);
  assert.equal(result.applied, 3);
  assert.ok(!result.diagnostics.some(line =>
    line.startsWith('vendor.tch.equipmentdim_leader_approx')));
  const primitives = result.entities[0].primitives;
  assert.equal(primitives.length, 3);
  assertArc(primitives[0], {
    cx: 0, cy: 0, cz: 0, radius: 800, startAngle: 0, sweep: Math.PI,
  });
  assertArc(primitives[1], {
    cx: 0, cy: 0, cz: 0, radius: 800, startAngle: Math.PI, sweep: Math.PI,
  });
  assert.equal(primitives[2].kind, 4);
  assert.equal(primitives[2].text, '');
  assert.equal(primitives[2].height, 3.5);
  assert.deepEqual(primitives[2].origin, { x: 0, y: 0, z: 0 });
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  assert.deepEqual(row.params, {
    point1: [0, 0, 0], point2: [0, 0, 0],
    label1: '', label2: '设备标注',
    double1: 0, double2: 8, double3: 0, double4: 0,
    byte1: 1, byte2: 0, double5: 0.6, double6: 0.2,
    flag: false, textHeight: 3.5, angle: 0, textColor: 7, symbolVersion: 4,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 3);
  assert.equal(rebuilt.entities[0].primitives[2].text, '');
});

test('base-14 TCH_EQUIPDIM2 reads the class-version-3 TDbEquipDimNew fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_EQUIPDIM2');
  assert.ok(frame, 'missing base-14 TCH_EQUIPDIM2 fixture');
  const result = readResult(decode(frame));
  assert.equal(result.status, 1);
  assert.equal(result.applied, 0);
  assert.equal(result.entities.length, 0);
  assert.ok(result.diagnostics.some(line =>
    line.startsWith('vendor.tch.equipdim2_empty_point')));
  const spatial = readResult(decodeView(frame, 'spatial'));
  assert.equal(spatial.status, 1);
  assert.equal(spatial.applied, 0);
  assert.equal(spatial.entities.length, 0);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 3);
  assert.deepEqual(row.params, {
    start: [0, 0, 0], end: [0, 0, 0],
    flag: true, value1: 0, value2: -1,
    labels: ['', '', '', '', '', '', 'x'],
    tail: 0, textHeight: 3.5, angle: 0, textColor: 7, symbolVersion: 4,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 1);
  assert.equal(rebuilt.applied, 0);
  assert.equal(rebuilt.entities.length, 0);
});

test('TCH_EQUIPDIM2 keeps the base line for non-origin points', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_EQUIPDIM2');
  assert.ok(frame, 'missing base-14 TCH_EQUIPDIM2 fixture');
  const record = readRecords(frame)[0];
  const data = parseEquipDim2(record, new Map());
  assert.ok(data, 'TCH_EQUIPDIM2 parse');
  const reasons = new Map<string, number>();
  const primitives = equipDim2Primitives({
    ...data,
    start: { x: 10, y: 20, z: 0 },
    end: { x: 30, y: 40, z: 0 },
  }, reasons);
  assert.equal(primitives.length, 1);
  assert.deepEqual(primitives[0].points, [
    { x: 10, y: 20, z: 0 }, { x: 30, y: 40, z: 0 },
  ]);
  assert.ok(reasons.has('vendor.tch.equipdim2_dimension_line_only'));
  assert.deepEqual(equipDim2Primitives({
    ...data,
    start: { x: 10, y: 20, z: 0 },
    end: { x: 0, y: 0, z: 5 },
  }, new Map()), []);
  assert.deepEqual(equipDim2Primitives({
    ...data,
    start: { x: 0, y: 0, z: 0 },
    end: { x: 30, y: 40, z: 0 },
  }, new Map()), []);
});

test('base-14 THDbEquipment base decodes TCH_FAN and TCH_FANCOIL fields', () => {
  for (const className of ['TCH_FAN', 'TCH_FANCOIL'] as const) {
    const frame = frames('base14_missing.frames.txt').get(className);
    assert.ok(frame, `missing base-14 ${className} fixture`);
    const row = semanticsRows(frame)[0];
    assert.equal(row.status, 'ok', `${className} semantics status`);
    assert.equal(row.source.tch_base, 14, `${className} base`);
    assert.equal(row.source.class_version, 2, `${className} class version`);
    assert.equal(row.params.pipeNodeVersion, 1);
    assert.equal(row.params.labelVersion, 3);
    assert.equal(row.params.labelDataVersion, 21);
    assert.equal(row.params.labelTextHeight, 3.5);
    assert.equal(row.params.labelSecond, 0);
    assert.equal(row.params.equipmentVersion, 2);
    assert.equal(row.params.dataVersion, 21);
    assert.equal(row.params.block2d, '0');
    assert.deepEqual(row.params.location, [0, 0, 0]);
    assert.deepEqual(row.params.direction, [1, 0, 0]);
    assert.equal(row.params.flags, 0);
    assert.equal(row.params.drawLabel, false);
    assert.ok(Math.abs((row.params.angle as number) - Math.PI / 4) < 1e-12);
    assert.deepEqual(row.params.values, [0, 0, 0, 0]);
    assert.deepEqual(row.params.interfaces, []);
    const decoded = readResult(decode(frame));
    assert.equal(decoded.status, 1, `${className} has no block handle in the default fixture`);
    assert.equal(decoded.applied, 0);
    assert.ok(decoded.diagnostics.some(line =>
      line.startsWith('vendor.tch.equipment_base_block_missing')));
    const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
    assert.equal(rebuilt.applied, 0);
  }
});

test('base-14 TCH_WATERALLOT reads the version-2 equipment base and allot fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_WATERALLOT');
  assert.ok(frame, 'missing base-14 TCH_WATERALLOT fixture');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  assert.equal(row.params.pipeNodeVersion, 1);
  assert.equal(row.params.labelTextHeight, 3.5);
  assert.deepEqual(row.params.direction, [1, 0, 0]);
  assert.equal(row.params.byte1, 0);
  assert.deepEqual(row.params.values, [0, 0, 0, 0]);
  assert.equal(row.params.byte2, 2);
  assert.equal(row.params.selector, 2);
  assert.equal(row.params.saveVersion, 21);
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 1);
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.equipment_base_block_missing')));
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_FLOORPIPE reads the version-5 floor-pipe fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_FLOORPIPE');
  assert.ok(frame, 'missing base-14 TCH_FLOORPIPE fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 1);
  assert.equal(decoded.applied, 0);
  assert.equal(decoded.entities.length, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.floorpipe_spacing_invalid')));
  const spatial = readResult(decodeView(frame, 'spatial'));
  assert.equal(spatial.status, 1);
  assert.equal(spatial.applied, 0);
  assert.equal(spatial.entities.length, 0);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 5);
  assert.equal(row.params.version, 5);
  assert.equal(row.params.dataVersion, 21);
  assert.deepEqual(row.params.start, [0, 0, 0]);
  assert.deepEqual(row.params.end, [0, 0, 0]);
  assert.equal(row.params.ushort1, 1);
  assert.equal(row.params.ushort2, 1);
  assert.equal(row.params.bool1, false);
  assert.ok(Math.abs((row.params.double2 as number) - 0.35) < 1e-12);
  assert.equal(row.params.ushort3, 0);
  assert.deepEqual(row.params.doubles2, [100, 0]);
  assert.deepEqual(row.params.doubles3, [1000, 1000]);
  assert.equal(row.params.bool2, true);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 1);
  assert.equal(rebuilt.applied, 0);
  assert.equal(rebuilt.entities.length, 0);
});

test('TCH_FLOORPIPE keeps the base segment when spacing and entry type are valid', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_FLOORPIPE');
  assert.ok(frame, 'missing base-14 TCH_FLOORPIPE fixture');
  const record = readRecords(frame)[0];
  const data = parseFloorPipe(record, new Map());
  assert.ok(data, 'TCH_FLOORPIPE parse');
  const reasons = new Map<string, number>();
  const primitives = floorPipePrimitives({
    ...data,
    start: { x: 10, y: 20, z: 0 },
    end: { x: 30, y: 40, z: 0 },
    doubles1: [100, 0, 0, 0],
  }, reasons);
  assert.equal(primitives.length, 1);
  assert.deepEqual(primitives[0].points, [
    { x: 10, y: 20, z: 0 }, { x: 30, y: 40, z: 0 },
  ]);
  assert.ok(reasons.has('vendor.tch.floorpipe_coil_approx'));
  const invalidEntry = new Map<string, number>();
  assert.deepEqual(floorPipePrimitives({
    ...data,
    doubles1: [100, 0, 0, 0],
    ushort1: 0,
  }, invalidEntry), []);
  assert.ok(invalidEntry.has('vendor.tch.floorpipe_entry_type_invalid'));
});

test('synthetic TCH_FLOORPIPE legacy version-4 body uses direct field readers', () => {
  const template = frames('base14_missing.frames.txt').get('TCH_FLOORPIPE');
  assert.ok(template, 'missing TCH_FLOORPIPE template fixture');
  const record = readRecords(template)[0];
  const header = openBase14(record);
  const main = new BitWriter();
  for (let index = 0; index < header.main.position; index += 1) {
    main.pushBit((record.main[index >> 3] >> (7 - (index & 7))) & 1);
  }
  main.byte(4);
  for (let index = 0; index < 6; index += 1) main.bitDouble(0);
  main.bitDouble(0);
  main.bitShort(0);
  main.bitShort(0);
  for (let index = 0; index < 4; index += 1) main.bitDouble(0);
  for (let index = 0; index < 2; index += 1) main.bitDouble(0);
  main.pushBit(0);
  main.bitDouble(0);
  main.bitShort(0);
  for (let index = 0; index < 2; index += 1) main.bitDouble(0);
  main.pushBit(0);
  const text = new BitWriter();
  for (let index = 0; index < header.text.reader.position; index += 1) {
    text.pushBit((record.text[index >> 3] >> (7 - (index & 7))) & 1);
  }
  const handle = new BitWriter();
  for (let index = 0; index < record.handleBits; index += 1) {
    handle.pushBit((record.handleStream[index >> 3] >> (7 - (index & 7))) & 1);
  }
  const synth = makeRecord('TCH_FLOORPIPE', record.handle, main, {
    text, handle,
    mainSkipBits: record.mainSkipBits,
    textSkipBits: record.textSkipBits,
    handleSkipBits: record.handleSkipBits,
  });
  const row = semanticsRows(buildRecordsFrame(430n, 430n, [synth]))[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.class_version, 4);
  assert.equal(row.params.version, 4);
  assert.equal(row.params.dataVersion, 0);
  assert.ok(Array.isArray(row.params.start));
});

test('space-derived UnderlyingSurface/SmokeControlZone emit TdSpace polygons', () => {
  const space = {
    outline: {
      closed: false,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 4, y: 0, bulge: 0 },
        { x: 4, y: 3, bulge: 0 },
      ],
    },
    polygons: [],
    point: { x: 0, y: 0, z: 2 },
  };
  for (const [build, prefix] of [
    [underlyingSurfacePrimitives, 'vendor.tch.underlyingsurface'],
    [smokeControlZonePrimitives, 'vendor.tch.smokecontrolzone'],
  ] as const) {
    const reasons = new Map<string, number>();
    const primitives = build({ space } as never, reasons);
    assert.equal(primitives.length, 1);
    assert.equal(primitives[0].kind, 0);
    assert.ok((primitives[0].points ?? []).length >= 3);
    assert.equal(reasons.get(`${prefix}_outline_only`), 1);
  }
});

test('base-14 TCH_DOUBLELINEPIPEREDUCER reads the TDbEquipment v5 base and reducer fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_DOUBLELINEPIPEREDUCER');
  assert.ok(frame, 'missing base-14 TCH_DOUBLELINEPIPEREDUCER fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 4);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.doublelinepipereducer_approx')));
  assert.equal(decoded.entities[0].primitives.length, 4);
  for (const primitive of decoded.entities[0].primitives) {
    assert.equal(primitive.kind, 0);
    assert.deepEqual(primitive.points, [
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
    ]);
  }
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  const params = row.params as Record<string, unknown>;
  const base = params.base as Record<string, unknown>;
  assert.equal(base.nodeVersion, 1);
  assert.equal(base.nodeField, 1);
  assert.equal(base.version, 5);
  assert.equal(base.dataVersion, 21);
  assert.equal(base.handleA, '0');
  assert.equal(base.handleB, '0');
  assert.equal(base.handleC, '0');
  assert.deepEqual(base.at, [0, 0, 0]);
  assert.deepEqual(base.direction, [1, 0, 0]);
  assert.equal(base.scale, 1);
  assert.equal(base.flag, true);
  assert.equal(base.mirror, 0);
  assert.equal(base.double1, 0);
  assert.equal(base.double2, 0.5);
  assert.equal(base.flag2, true);
  assert.equal(base.byte254, -1);
  assert.equal(base.byte255, -1);
  assert.equal(base.byte256, 0);
  assert.equal(params.classVersion, 2);
  assert.equal(params.dataVersion, 21);
  assert.deepEqual(params.point, [0, 0, 0]);
  assert.deepEqual(params.doubles, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(params.short1, 0);
  assert.equal(params.short2, 3);
  assert.equal(params.short3, 0);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 4);
});

test('base-14 TCH_CABLEDIM reads the version-6 BitShort class fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_CABLEDIM');
  assert.ok(frame, 'missing base-14 TCH_CABLEDIM fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 2);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.cabledim_approx')));
  const primitives = decoded.entities[0].primitives;
  assert.equal(primitives.length, 2);
  assertArc(primitives[0], {
    cx: 0, cy: 0, cz: 0, radius: 20, startAngle: 0, sweep: Math.PI,
  });
  assertArc(primitives[1], {
    cx: 0, cy: 0, cz: 0, radius: 20, startAngle: Math.PI, sweep: Math.PI,
  });
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 6);
  assert.deepEqual(row.params, {
    version: 6, dataVersion: 21,
    double1: 0, double2: 0,
    start: [0, 0, 0], end: [0, 0, 0], direction: [0, 0, 0],
    double3: 0, double4: 1.2,
    ushorts: [0, 0, 0, 0, 0],
    label1: 'Lable_CabNo', label2: '',
    ushort1: 1, ushort2: 0, double5: 0, label3: '',
    values: [], label4: '',
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 2);
});

test('base-14 TDbInterfacesObj and its base wrappers expose reference fields', () => {
  const expected: Array<[string, string, string]> = [
    ['TCH_INTERFACESOBJ', 'interfaces', '0'],
    ['TCH_DBEQUIPMENTBASE', 'equipment', '16F'],
    ['TCH_DBFITTINGBASE', 'fitting', '177'],
    ['TCH_DBPARTBASE', 'part', '17F'],
  ];
  for (const [className, kind, subHandle] of expected) {
    const frame = frames('base14_missing.frames.txt').get(className);
    assert.ok(frame, `missing base-14 ${className} fixture`);
    const row = semanticsRows(frame)[0];
    assert.equal(row.status, 'ok', `${className} semantics status`);
    assert.equal(row.source.tch_base, 14);
    assert.equal(row.source.class_version, 3);
    assert.equal(row.params.kind, kind);
    assert.equal(row.params.version, 3);
    assert.equal(row.params.dataVersion, 21);
    assert.equal(row.params.handleA, '0');
    assert.equal(row.params.handleB, '0');
    assert.equal(row.params.fieldByte, 0);
    assert.equal(row.params.fieldShort, -1);
    if (kind === 'interfaces') {
      assert.equal(row.params.subVersion, 0);
    } else {
      assert.equal(row.params.subVersion, 3);
      assert.equal(row.params.subDataVersion, 21);
      assert.equal(row.params.subHandle, subHandle);
    }
    if (kind === 'fitting') {
      assert.equal(row.params.extraVersion, 21);
      assert.equal(row.params.extraValue, 0);
      assert.equal(row.params.extraValue2, 0);
    }
    const decoded = readResult(decode(frame));
    assert.equal(decoded.applied, 0);
    const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
    assert.equal(rebuilt.applied, 0);
  }
});

test('base-14 TCH_PIPENODE and TCH_PIPEATTACHMENT expose their base fields', () => {
  const nodeFrame = frames('base14_missing.frames.txt').get('TCH_PIPENODE');
  assert.ok(nodeFrame, 'missing base-14 TCH_PIPENODE fixture');
  const nodeRow = semanticsRows(nodeFrame)[0];
  assert.equal(nodeRow.status, 'ok');
  assert.equal(nodeRow.source.tch_base, 14);
  assert.equal(nodeRow.source.class_version, 1);
  assert.deepEqual(nodeRow.params, {
    version: 1, field: 1, name: '', interfaces: [],
  });
  assert.equal(readResult(decode(nodeFrame)).applied, 0);
  const rebuiltNode = readResult(decode(yansFromYane(extractSemantics(nodeFrame))));
  assert.equal(rebuiltNode.applied, 0);

  const attachmentFrame = frames('base14_missing.frames.txt').get('TCH_PIPEATTACHMENT');
  assert.ok(attachmentFrame, 'missing base-14 TCH_PIPEATTACHMENT fixture');
  const attachmentRow = semanticsRows(attachmentFrame)[0];
  assert.equal(attachmentRow.status, 'ok');
  assert.equal(attachmentRow.source.tch_base, 14);
  assert.equal(attachmentRow.source.class_version, 2);
  assert.deepEqual(attachmentRow.params, {
    version: 2, dataVersion: 21, kind: 0,
    point: [0, 0, 0], direction: [1, 0, 0], handle: '0',
  });
  assert.deepEqual(attachmentRow.refs ?? [], []);
  assert.equal(readResult(decode(attachmentFrame)).applied, 0);
  const rebuiltAttachment = readResult(decode(yansFromYane(extractSemantics(attachmentFrame))));
  assert.equal(rebuiltAttachment.applied, 0);
});

test('base-14 TCH_VERTICALSECTION_FEED reads the label-style base and profile fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_VERTICALSECTION_FEED');
  assert.ok(frame, 'missing base-14 TCH_VERTICALSECTION_FEED fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.verticalsection_feed_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 3);
  assert.deepEqual(row.params, {
    labelVersion: 3, labelDataVersion: 21,
    labelHeight: 3.5, labelSecond: 0,
    version: 3, dataVersion: 21,
    position: [0, 0, 0],
    ushort1: 100, ushort2: 50, ushort3: 0,
    doubles: [0, 0, 0, 0],
    header: '井编号 井径（mm） 设计地面标高（m） 自然地面标高（m） 埋设深度（m） 覆土厚度（m） 管标高（m）管径（mm） 备注',
    wellCount: 0, points: [[0, 0, 0]], trailer: 1,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_PIPEPROTOTYPE reads the version-2 prototype base fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_PIPEPROTOTYPE');
  assert.ok(frame, 'missing base-14 TCH_PIPEPROTOTYPE fixture');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  assert.deepEqual(row.params, {
    version: 2, dataVersion: 21,
    bytes: [0, 0, 1],
    start: [0, 0, 0], end: [0, 0, 0],
    bulge: 0, name: '',
    byte4: 0, byte5: 0, count: 0, byte6: 0, listCount: 0,
    double1: 3, point: [0, 0, 0], flag: false,
  });
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_PIPECANAL reads the TDbPipe base and canal fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_PIPECANAL');
  assert.ok(frame, 'missing base-14 TCH_PIPECANAL fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 1);
  assert.equal(decoded.applied, 0);
  assert.equal(decoded.entities.length, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.pipecanal_zero_length')));
  const spatial = readResult(decodeView(frame, 'spatial'));
  assert.equal(spatial.status, 1);
  assert.equal(spatial.applied, 0);
  assert.equal(spatial.entities.length, 0);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  const params = row.params as Record<string, unknown>;
  assert.equal(params.pipeVersion, 4);
  assert.equal(params.pipeDataVersion, 21);
  assert.deepEqual(params.pipeDoubles1, [0.3, 0, 0, 0.35]);
  assert.equal(params.pipeUshort, 0);
  assert.equal(params.pipeName, '');
  assert.deepEqual(params.pipeDoubles2, [0, 0]);
  assert.equal(params.pipeDouble3, 0);
  assert.deepEqual(params.pipeExtras, []);
  assert.equal(params.classVersion, 2);
  assert.equal(params.dataVersion, 21);
  assert.deepEqual(params.doubles, [800, 800, 0]);
  assert.equal(params.double4, 0);
  assert.deepEqual(params.ushorts, [0, 0]);
  assert.equal(params.name, '');
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 1);
  assert.equal(rebuilt.applied, 0);
  assert.equal(rebuilt.entities.length, 0);
});

test('TCH_PIPECANAL keeps the base segment for a non-degenerate centre line', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_PIPECANAL');
  assert.ok(frame, 'missing base-14 TCH_PIPECANAL fixture');
  const record = readRecords(frame)[0];
  const data = parsePipeCanal(record, new Map());
  assert.ok(data, 'TCH_PIPECANAL parse');
  const reasons = new Map<string, number>();
  const primitives = pipeCanalPrimitives({
    ...data,
    prototype: {
      ...data.prototype,
      start: { x: 10, y: 20, z: 0 },
      end: { x: 30, y: 40, z: 0 },
    },
  }, reasons);
  assert.equal(primitives.length, 1);
  assert.deepEqual(primitives[0].points, [
    { x: 10, y: 20, z: 0 }, { x: 30, y: 40, z: 0 },
  ]);
  assert.ok(reasons.has('vendor.tch.pipecanal_approx'));
  assert.deepEqual(pipeCanalPrimitives({
    ...data,
    prototype: {
      ...data.prototype,
      start: { x: 10, y: 20, z: 0 },
      end: { x: 10, y: 20, z: 5 },
    },
  }, new Map()), []);
});

test('base-14 TCH_FIRE_EXTINGUISHER reads the direct filer scalar fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_FIRE_EXTINGUISHER');
  assert.ok(frame, 'missing base-14 TCH_FIRE_EXTINGUISHER fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.fire_extinguisher_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.deepEqual(row.params, {
    string1: '', string2: '',
    point1: [0, 0, 0], point2: [0, 0, 0], vector: [0, 0, 0],
    bool1: true, bool2: true,
    double1: 1.3602353266274e-311, double2: 0, double3: 0, double4: 1,
    int1: 0, int2: 384, int3: 0, short1: 0, byte1: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_HVACDIMENSIONEX reads its version-only body', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_HVACDIMENSIONEX');
  assert.ok(frame, 'missing base-14 TCH_HVACDIMENSIONEX fixture');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, { version: 1 });
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_IDENTITY reads its version-4 fields and emits the chart drawing', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_IDENTITY');
  assert.ok(frame, 'missing base-14 TCH_IDENTITY fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 694);
  assert.equal(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.identity_frame_approx')), false);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 4);
  assert.deepEqual(row.params, {
    version: 4, dataVersion: 21, position: [0, 0, 0], double1: 101000,
    ushorts: [5, 1, 4, 3, 2, 1, 65382, 26163],
    doubles: [5, 5, 5, 10],
    flags: [true, true, true, true, true, true],
    label: '', scaleFactor: 1,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 694);
});

test('base-14 TCH_Section reads the version-2 curve/section fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_Section');
  assert.ok(frame, 'missing base-14 TCH_Section fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 3);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.section_approx')));
  const primitives = decoded.entities[0].primitives;
  assert.equal(primitives[0].kind, 4);
  assert.equal(primitives[0].text, 'SECTION');
  assert.deepEqual(primitives[0].origin, { x: 0, y: -297.5, z: 0 });
  assert.equal(primitives[0].height, 3.5);
  assert.equal(primitives[1].kind, 0);
  assert.deepEqual(primitives[1].points, [
    { x: -665, y: -505.75, z: 0 }, { x: 665, y: -505.75, z: 0 },
  ]);
  assert.equal(primitives[2].kind, 0);
  assert.deepEqual(primitives[2].points, [
    { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
  ]);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  assert.deepEqual(row.params, {
    version: 2, dataVersion: 21, name: 'SECTION',
    double1: 150, double2: 250, origin: [0, 0, 0],
    recordCount: 0, fillCount: 0, toggle1: 255, toggle2: 153,
    style: 'DASH', toggle3: 1, start: [0, 0, 0], end: [0, 0, 0],
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 3);
});

test('base-14 TCH_AUTOSTAIR reads the stair/poly-path fields from the pending fixture', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_AUTOSTAIR');
  assert.ok(frame, 'missing base-14 TCH_AUTOSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.autostair_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 2200, 100, 900],
    byte1: 1,
    doubles2: [60, 0.4, 0.6, 949, 3.5, 3000, 30, 6000, 2200],
    tailByte: 0, tailLong: 0, tailDouble: 120, tailByte2: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_CORNERSTAIR reads the corner-stair fields from the pending fixture', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_CORNERSTAIR');
  assert.ok(frame, 'missing base-14 TCH_CORNERSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.cornerstair_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200, 1200, 1200],
    byte1: 0, byte2: 0, double1: 900, byte3: 1, byte4: 0,
    doubles2: [60, 0, 150, 150], int16: 26316,
    doubles3: [0.5235987755982988, 3.5], uint32: 512,
    doubles4: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_CROSSSTAIR reads the cross-stair fields from the pending fixture', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_CROSSSTAIR');
  assert.ok(frame, 'missing base-14 TCH_CROSSSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.crossstair_no_local_geometry')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200, 1200, 1200],
    byte1: 1, doubles2: [3600, 900], bytes: [1, 0, 0],
    doubles3: [60, -1.0284403483238903e+61, 150], int16: -13159,
    doubles4: [0.5235987755982988, 3.5], uint32: 512,
    doubles5: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_RECTCORNERSTAIR reads the rect-corner-stair fields', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_RECTCORNERSTAIR');
  assert.ok(frame, 'missing base-14 TCH_RECTCORNERSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.rectcornerstair_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200, 1200, 1200, 1200, 1200, 1200, 1200, 1200, 1200],
    bytes1: [2, 2, 2, 2], doubles2: [0, 900],
    bytes2: [1, 0, 2],
    doubles3: [60, 0, 150, 0.5235987755982988],
    int16: 4, double1: 3.5, uint32: 512,
    doubles4: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_TRIANGLESTAIR reads the triangle-stair fields', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_TRIANGLESTAIR');
  assert.ok(frame, 'missing base-14 TCH_TRIANGLESTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.trianglestair_no_local_geometry')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200], byte1: 0,
    doubles2: [3600, 900], bytes: [1, 0],
    doubles3: [60, 0, 150], int16: 10794,
    doubles4: [0.5235987755982988, 3.5], uint32: 512,
    doubles5: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_PARALLELSTAIR reads the parallel-stair fields', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_PARALLELSTAIR');
  assert.ok(frame, 'missing base-14 TCH_PARALLELSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.parallelstair_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200, 1200, 1200, 1200],
    bytes1: [0, 0], doubles2: [3600, 900], bytes2: [1, 0, 0],
    doubles3: [60, -1.0044616980510016e+61, 150, 150],
    int16: 26367, doubles4: [0.5235987755982988, 3.5],
    uint32: 512, doubles5: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_SCISSORSSTAIR reads the scissors-stair fields', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_SCISSORSSTAIR');
  assert.ok(frame, 'missing base-14 TCH_SCISSORSSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.scissorsstair_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200], bytes1: [0, 0],
    doubles2: [3600, 900], bytes2: [1, 0, 0],
    doubles3: [60, 0, 150, 150], int16: -1,
    doubles4: [0.5235987755982988, 3.5], uint32: 512,
    doubles5: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_DOUBLEMULSTAIR reads the double-multi-stair fields', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_DOUBLEMULSTAIR');
  assert.ok(frame, 'missing base-14 TCH_DOUBLEMULSTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.status, 0);
  assert.equal(decoded.applied, 1);
  assert.ok(!decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.doublemulstair_approx')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 1);
  assert.deepEqual(row.params, {
    polyVersion: 3, polyDataVersion: 21,
    version: 1, dataVersion: 21, point: [0, 0, 0],
    doubles1: [0, 220, 300, 1200, 1200, 1200, 1200, 0],
    bytes1: [0, 0, 0], doubles2: [3600, 900], bytes2: [1, 0, 0],
    doubles3: [60, 0, 150, 150], int16: 0,
    doubles4: [0.5235987755982988, 1200, 1300, 3.5],
    uint32: 512, doubles5: [200, 120, 120], trailingByte: 0,
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.status, 0);
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_MULTISTAIR reads flags/lists/doubles and reports no local geometry', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_MULTISTAIR');
  assert.ok(frame, 'missing base-14 TCH_MULTISTAIR fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.multistair_no_local_geometry')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 5);
  assert.deepEqual(row.params, {
    version: 5, dataVersion: 21, flag: 1536,
    byte1: 1, byte2: 0, points: [],
    doubles1: [0, 1200, 3000, 300, 150, 900, 60, 0, 120, 200, 120],
    doubles2: [0, 0], byte3: 0, flag2: 0, bytes: [],
    doubles3: [0, 0, 800, 0.5235987755982988, 3.5],
  });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_EQURELATIVEDIM has an empty persisted body and reports no fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_EQURELATIVEDIM');
  assert.ok(frame, 'missing base-14 TCH_EQURELATIVEDIM fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.equrelativedim_no_fields')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.deepEqual(row.params, {});
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 TCH_INDEXINSIGHT has an empty persisted body and reports no fields', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_INDEXINSIGHT');
  assert.ok(frame, 'missing base-14 TCH_INDEXINSIGHT fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 4);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.indexinsight_no_fields')));
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.indexinsight_default_symbol')));
  const primitives = decoded.entities[0]?.primitives ?? [];
  assert.equal(primitives.length, 4);
  assertArc(primitives[0], {
    cx: 0, cy: 0, cz: 0, radius: 500,
    startAngle: Math.PI / 2, sweep: -Math.PI,
  });
  assert.equal(primitives[1].kind, 0);
  assert.deepEqual(primitives[1].points, [
    { x: 0, y: -500, z: 0 },
    { x: 0, y: -707.1067811865476, z: 0 },
    { x: 707.1067811865476, y: 0, z: 0 },
    { x: 0, y: 707.1067811865476, z: 0 },
    { x: 0, y: 500, z: 0 },
  ]);
  assertArc(primitives[2], {
    cx: 0, cy: 0, cz: 0, radius: 500,
    startAngle: Math.PI / 2, sweep: Math.PI,
  });
  assertArc(primitives[3], {
    cx: 0, cy: 0, cz: 0, radius: 500,
    startAngle: -Math.PI / 2, sweep: Math.PI,
  });
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.deepEqual(row.params, {});
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 4);
});

test('base-14 TCH_HEQUIPMENT reads the shared THDbEquipment base', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_HEQUIPMENT');
  assert.ok(frame, 'missing base-14 TCH_HEQUIPMENT fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.equipment_base_block_missing')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  const params = row.params as Record<string, unknown>;
  assert.equal(params.pipeNodeVersion, 1);
  assert.equal(params.pipeNodeField, 1);
  assert.deepEqual(params.interfaces, []);
  assert.equal(params.labelVersion, 3);
  assert.equal(params.labelDataVersion, 21);
  assert.equal(params.labelTextHeight, 3.5);
  assert.equal(params.equipmentVersion, 2);
  assert.equal(params.dataVersion, 21);
  assert.equal(params.block2d, '0');
  assert.equal(params.block3d, '0');
  assert.equal(params.auxHandle, '0');
  assert.deepEqual(params.direction, [1, 0, 0]);
  assert.equal(params.sizeX, 0);
  assert.equal(params.sizeY, 0);
  assert.equal(params.sizeZ, 0);
  assert.equal(params.drawLabel, false);
  assert.equal(params.classVersion, 2);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 empty-body arch classes report no fields', () => {
  for (const className of [
    'TCH_LAYOUTLEGEND', 'TCH_PARKINGSPACE',
  ]) {
    const frame = frames('base14_missing.frames.txt').get(className);
    assert.ok(frame, `missing base-14 ${className} fixture`);
    const decoded = readResult(decode(frame));
    assert.equal(decoded.applied, 0);
    assert.ok(decoded.diagnostics.some(line => line.includes('_no_fields')));
    const row = semanticsRows(frame)[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.source.tch_base, 14);
    assert.deepEqual(row.params, {});
    const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
    assert.equal(rebuilt.applied, 0);
  }
});

test('base-14 TCH_EDGECOMP reads its edge-component fields and empty outlines', () => {
  const frame = frames('base14_pending.frames.txt').get('TCH_EDGECOMP');
  assert.ok(frame, 'missing base-14 TCH_EDGECOMP fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 1);
  assert.ok(decoded.diagnostics.some(line => line.includes('edgecomp_no_outline')));
  assert.deepEqual(decoded.entities[0]?.primitives, [{ kind: 0, points: [] }]);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  const params = row.params as Record<string, unknown>;
  assert.equal(params.version, 2);
  assert.equal(params.dataVersion, 21);
  assert.deepEqual(params.point, [0, 0, 0]);
  assert.deepEqual(params.outline, { closed: false, vertices: [] });
  assert.equal(params.double1, 0);
  assert.equal(params.byte1, 24);
  assert.equal(params.secondOutline, null);
  assert.deepEqual(params.point2, [0, 0, 0]);
  assert.deepEqual(params.point3, [0, 0, 0]);
  assert.equal(params.double2, 3.5);
  assert.equal(params.label, '');
  assert.equal(params.byte2, 0);
  assert.equal(params.uint32, 32);
  assert.deepEqual(params.bytes, [7, 255, 0, 255]);
  assert.deepEqual(params.doubles1, [0, 0]);
  assert.equal(params.byte3, 255);
  assert.deepEqual(params.doubles2, [0, 0]);
  assert.equal(params.tail, 0);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_UNDERLYINGSURFACE and TCH_SMOKECONTROLZONE read the T30 space base', () => {
  const checks: Array<[string, number, string]> = [
    ['TCH_UNDERLYINGSURFACE', 1, 'underlyingsurface_no_geometry'],
    ['TCH_SMOKECONTROLZONE', 2, 'smokecontrolzone_no_geometry'],
  ];
  for (const [className, version, diagnostic] of checks) {
    const frame = frames('base14_missing.frames.txt').get(className);
    assert.ok(frame, `missing base-14 ${className} fixture`);
    const decoded = readResult(decode(frame));
    assert.equal(decoded.applied, 0);
    assert.ok(decoded.diagnostics.some(line => line.includes(diagnostic)));
    const row = semanticsRows(frame)[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.source.tch_base, 14);
    assert.equal(row.source.class_version, version);
    const params = row.params as Record<string, unknown>;
    const space = params.space as Record<string, unknown>;
    assert.equal(space.version, 9);
    assert.equal(space.dataVersion, 21);
    assert.deepEqual(space.point, [0, 0, 0]);
    assert.deepEqual(space.outline, { closed: false, vertices: [] });
    assert.equal(params.version, version);
    assert.equal(params.dataVersion, 21);
    if (className === 'TCH_UNDERLYINGSURFACE') {
      assert.equal(params.byte1, 0);
      assert.equal(params.ushort, 7);
      assert.equal(params.double1, 0.1);
      assert.equal(params.byte2, 1);
      assert.equal(params.double2, 0);
      assert.deepEqual(params.strings, ['', '', '', '', '', '']);
      assert.equal(params.tailUshort, 65535);
    }
    const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
    assert.equal(rebuilt.applied, 0);
  }
});

test('base-14 TCH_ROAD reads its BitDouble field and reports no geometry', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_ROAD');
  assert.ok(frame, 'missing base-14 TCH_ROAD fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line => line.includes('road_no_geometry')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 0);
  assert.deepEqual(row.params, { double1: 0 });
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 0);
});

test('base-14 site-plan LineRoad/ArcRoad/Parking decode their 2D points', () => {
  for (const [className, diagnostic, pointCount] of [
    ['TCH_LINEROAD', 'lineroard_no_geometry', 2],
    ['TCH_ARCROAD', 'arcroad_no_geometry', 3],
    ['TCH_PARKING', 'parking_no_geometry', 5],
  ] as const) {
    const frame = frames('base14_missing.frames.txt').get(className);
    assert.ok(frame, `missing base-14 ${className} fixture`);
    const decoded = readResult(decode(frame));
    assert.equal(decoded.applied, 0);
    assert.ok(decoded.diagnostics.some(line => line.includes(diagnostic)));
    const row = semanticsRows(frame)[0];
    assert.equal(row.status, 'ok');
    assert.equal(row.source.tch_base, 14);
    const params = row.params as Record<string, unknown>;
    if (className === 'TCH_PARKING') {
      assert.equal((params.points as unknown[]).length, 5);
      assert.deepEqual(params.bools, [false, false, false]);
      assert.deepEqual(params.lastPoint, [0, 0]);
      assert.equal(params.double1, 0);
    } else {
      assert.equal((params.points as unknown[]).length, pointCount);
      const points = params.points as Array<[number, number]>;
      assert.ok(points.every(point => point.length === 2 && point[0] === 0 && point[1] === 0));
      if (className === 'TCH_LINEROAD') {
        assert.equal(params.double1, null);
      } else {
        assert.equal(params.double1, 1.6912068814088727e-306);
      }
    }
    const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
    assert.equal(rebuilt.applied, 0);
  }
});

test('base-14 TCH_IDPROCESSLINE decodes version-2 fields and mode-75 boolean', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_IDPROCESSLINE');
  assert.ok(frame, 'missing base-14 TCH_IDPROCESSLINE fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 1);
  assert.deepEqual(decoded.entities[0]?.primitives, [{
    kind: 0,
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 60, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
    ],
  }]);
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 2);
  assert.deepEqual(row.params, {
    version: 2, dataVersion: 21, flag: true, mode: 75,
    points: [[0, 0, 0], [0, 0, 0]],
  });
  assert.deepEqual(row.refs.map(ref => ref.handle), ['0', '800766400000000', '0']);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 1);
});

test('base-14 TCH_IDDOT reads version-3 fields, handles and dot marker', () => {
  const frame = frames('base14_missing.frames.txt').get('TCH_IDDOT');
  assert.ok(frame, 'missing base-14 TCH_IDDOT fixture');
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 3);
  assert.ok(!decoded.diagnostics.some(line => line.includes('iddot_marker_approx')));
  const primitives = decoded.entities[0]?.primitives ?? [];
  assert.equal(primitives.length, 3);
  assertArc(primitives[0], {
    cx: 0, cy: 0, cz: 0, radius: 50,
    startAngle: Math.PI, sweep: -Math.PI,
  });
  assertArc(primitives[1], {
    cx: 0, cy: 0, cz: 0, radius: 50,
    startAngle: 0, sweep: -Math.PI,
  });
  assert.deepEqual(primitives[2], {
    kind: 4,
    origin: { x: 0, y: 400, z: 0 },
    height: 300,
    rotation: 0,
    wrapWidth: 0,
    attachment: 5,
    text: '',
  });
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 3);
  assert.deepEqual(row.params, {
    version: 3, dataVersion: 21,
    point1: [0, 0, 0], point2: [0, 0, 0],
    flag: false, label: '', value: 7, mode: 68,
  });
  assert.deepEqual(row.refs.map(ref => ref.handle), ['0', '54']);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 3);
});

test('generated plan-only index insight and edge component symbols suppress in spatial', () => {
  for (const [file, className] of [
    ['base14_missing.frames.txt', 'TCH_INDEXINSIGHT'],
    ['base14_pending.frames.txt', 'TCH_EDGECOMP'],
  ] as const) {
    const frame = frames(file).get(className);
    assert.ok(frame, `missing ${className} fixture`);
    assert.ok(readResult(decodeView(frame, 'plan')).entities.length > 0);
    assert.equal(readResult(decodeView(frame, 'spatial')).entities.length, 0);
  }
});

test('generated dot and process-line symbols keep their plan geometry in spatial', () => {
  for (const className of ['TCH_IDDOT', 'TCH_IDPROCESSLINE']) {
    const frame = frames('base14_missing.frames.txt').get(className);
    assert.ok(frame, `missing ${className} fixture`);
    const plan = readResult(decodeView(frame, 'plan'));
    const spatial = readResult(decodeView(frame, 'spatial'));
    assert.deepEqual(spatial.entities, plan.entities);
  }
});

test('synthetic TCH_PIPEBASE body reads interface base and tail fields', () => {
  const template = frames('base14_missing.frames.txt').get('TCH_INTERFACESOBJ');
  assert.ok(template, 'missing TCH_INTERFACESOBJ template fixture');
  const record = readRecords(template)[0];
  const main = new BitWriter();
  for (let index = 0; index < record.mainBits; index += 1) {
    main.pushBit((record.main[index >> 3] >> (7 - (index & 7))) & 1);
  }
  main.bitShort(4);
  main.byte(21);
  main.bitLong(1); // edge item count
  for (let index = 0; index < 9; index += 1) main.bitDouble(index === 0 ? 1 : 0);
  main.bitShort(0);
  main.bitLong(0);
  main.bitDouble(0);
  for (let index = 0; index < 9; index += 1) main.bitDouble(0);

  const text = new BitWriter();
  for (let index = 0; index < record.textBits; index += 1) {
    text.pushBit((record.text[index >> 3] >> (7 - (index & 7))) & 1);
  }
  const mode = openBase14(record).mode;
  const encryption = base14Encryption(mode);
  const encode = (value: string): string => {
    const chars = [...value].map(char => char.charCodeAt(0));
    const source = [48, chars[0] ?? 48, 48, ...chars.slice(1)];
    const bytes = source.reverse().map(byte => (byte ^ encryption.key) & 0xff);
    let raw = '';
    for (const byte of bytes) {
      raw += String.fromCharCode(encryption.base + Math.floor(byte / 26));
      raw += String.fromCharCode(encryption.base + (byte % 26));
    }
    return raw;
  };
  for (const value of ['1', '1', '0', '0']) {
    const raw = encode(value);
    text.bitShort(raw.length);
    for (const char of raw) text.rawShort(char.charCodeAt(0));
  }

  const handle = new BitWriter();
  for (let index = 0; index < record.handleBits; index += 1) {
    handle.pushBit((record.handleStream[index >> 3] >> (7 - (index & 7))) & 1);
  }
  handle.byte(0); // edge owner soft pointer
  handle.byte(0); // soft pointer list slot
  const synth = makeRecord('TCH_PIPEBASE', record.handle, main, {
    text, handle,
    mainSkipBits: record.mainSkipBits,
    textSkipBits: record.textSkipBits,
    handleSkipBits: record.handleSkipBits,
  });
  const frame = buildRecordsFrame(420n, 420n, [synth]);
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 1);
  assert.ok(decoded.diagnostics.some(line => line.includes('pipebase_edges_outline_only')));
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.class_version, 4);
  const params = row.params as Record<string, unknown>;
  assert.equal(params.pipeVersion, 4);
  assert.equal(params.pipeDataVersion, 21);
  assert.deepEqual(params.point1, [0, 0, 0]);
  assert.deepEqual(params.vector, [0, 0, 0]);
  assert.equal(params.double1, 0);
  assert.equal(params.uint16, 0);
  const edges = params.edges as Array<Record<string, unknown>>;
  assert.equal(edges.length, 1);
  assert.equal(edges[0].owner, '0');
  assert.equal((edges[0].items as unknown[]).length, 1);
  const firstItem = edges[0].items as Array<Record<string, unknown>>;
  assert.deepEqual(firstItem[0].points, [[0, 1, 0], [0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(params.softPointers, ['0']);
  const rebuilt = readResult(decode(yansFromYane(extractSemantics(frame))));
  assert.equal(rebuilt.applied, 1);
});

test('generated TCH_PIPEBASE base-14 fixture round-trips the real field layout', () => {
  const frame = frames('base14_pipebase.frames.txt').get('TCH_PIPEBASE');
  assert.ok(frame, 'missing generated TCH_PIPEBASE fixture');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  assert.equal(row.source.class_version, 4);
  const params = row.params as Record<string, unknown>;
  assert.equal(params.interfacesVersion, 3);
  assert.equal(params.interfacesDataVersion, 21);
  assert.equal(params.pipeVersion, 4);
  assert.equal(params.pipeDataVersion, 21);
  assert.deepEqual(params.point1, [0, 0, 0]);
  assert.deepEqual(params.point2, [1000, 200, 0]);
  assert.deepEqual(params.vector, [0, 0, 0]);
  assert.equal(params.double1, 0.25);
  assert.equal(params.uint16, 0);
  assert.deepEqual(params.edges, []);
  assert.deepEqual(params.softPointers, []);
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.includes('pipebase_no_geometry')));
});

test('generated TCH_ESTRM base-14 fixture reads its zero-point body', () => {
  const frame = frames('base14_estrm.frames.txt').get('TCH_ESTRM');
  assert.ok(frame, 'missing generated TCH_ESTRM fixture');
  const row = semanticsRows(frame)[0];
  assert.equal(row.status, 'ok');
  assert.equal(row.source.tch_base, 14);
  const params = row.params as Record<string, unknown>;
  assert.equal(params.count, 0);
  assert.deepEqual(params.points, []);
  assert.equal(params.flag, true);
  assert.equal(params.double1, 100);
  const decoded = readResult(decode(frame));
  assert.equal(decoded.applied, 0);
  assert.ok(decoded.diagnostics.some(line =>
    line.includes('estrm_no_geometry')));
});
