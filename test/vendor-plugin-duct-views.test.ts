// Duct 3D/view geometry and vent-pipe field decoding tests.
//
// Pins the native row×column surface meshes, prism face/wireframe counts,
// vent-pipe fields from the real hvac-vent fixture, and explicit refusal
// diagnostics for protected/base-14 bodies.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView, extractSemantics } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import { parseVentPipe, ventPipeFaces, ventPipePrimitives, ventPipeWireSegments } from '../../../plugins/tch/src/entities/hvac/ventpipe.ts';
import type { VentPipeData } from '../../../plugins/tch/src/entities/hvac/ventpipe.ts';
import { buildHvacDuct, hvacDuctMesh, hvacDuctWireSegments } from '../../../plugins/tch/src/entities/hvac/hvac.ts';
import type { HvacDuct } from '../../../plugins/tch/src/entities/hvac/hvac.ts';
import { ductViewSegments, ventPipeViewSegments } from '../../../plugins/tch/src/view/view.ts';
import { SEMANTICS_REQUEST_MAGIC, decodeSemanticsFrame, encodeSemanticsFrame } from '../../../plugins/tch/src/semantics/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';

const FRAMES = new URL('../fixtures/frames/hvac-vent.frames.txt', import.meta.url);

interface Point { x: number; y: number; z: number }
interface Primitive {
  kind: number;
  points?: Point[];
  radius?: number;
  cx?: number; cy?: number; cz?: number;
  text?: string;
  block?: bigint;
  origin?: Point;
  scale?: Point;
}
interface ParsedResult {
  status: number;
  applied: number;
  diagnostics: string[];
  entities: Array<{ handle: bigint; primitives: Primitive[] }>;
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
    const count = view.getUint32(offset, true);
    offset += 4;
    const primitives: Primitive[] = [];
    for (let primitive = 0; primitive < count; primitive += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const countPoints = view.getUint32(offset, true);
        offset += 4;
        const points: Point[] = [];
        for (let point = 0; point < countPoints; point += 1) {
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
        offset += 40;
        const attachment = view.getUint8(offset);
        const length = view.getUint16(offset + 1, true);
        const text = decoder.decode(new Uint8Array(buffer, offset + 3, length));
        offset += 3 + length;
        primitives.push({ kind, text });
      } else if (kind === 5) {
        const block = view.getBigUint64(offset, true);
        const origin = {
          x: view.getFloat64(offset + 8, true),
          y: view.getFloat64(offset + 16, true),
          z: view.getFloat64(offset + 24, true),
        };
        const scale = {
          x: view.getFloat64(offset + 32, true),
          y: view.getFloat64(offset + 40, true),
          z: view.getFloat64(offset + 48, true),
        };
        offset += 64;
        primitives.push({ kind, block, origin, scale });
      } else {
        throw new Error(`unexpected primitive kind ${kind}`);
      }
    }
    result.entities.push({ handle, primitives });
  }
  return result;
}

function close(actual: number, expected: number, tolerance = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `expected ${expected} ± ${tolerance}, got ${actual}`);
}

function bounds(points: readonly Point[]): {
  x: [number, number]; y: [number, number]; z: [number, number];
} {
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const zs = points.map(point => point.z);
  return {
    x: [Math.min(...xs), Math.max(...xs)],
    y: [Math.min(...ys), Math.max(...ys)],
    z: [Math.min(...zs), Math.max(...zs)],
  };
}

function writeInlineText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    writer.byte(value.charCodeAt(index) & 0xff);
  }
}

interface VentOptions {
  start?: [number, number, number];
  end?: [number, number, number];
  width?: number;
  height?: number;
  sectionType?: number;
  kind?: number;
  verticalAngle?: number;
  flangeThickness?: number;
  flangeHead?: number;
  ductWeight?: number;
  mode?: number;
  bulge?: number;
  version?: number;
}

function ventPipeRecord(handle: bigint, options: VentOptions = {}): ReturnType<typeof makeRecord> {
  const start = options.start ?? [0, 0, 0];
  const end = options.end ?? [100, 0, 0];
  const version = options.version ?? 2;
  const main = new BitWriter();
  main.byte(4); // base 4
  main.bitDouble(100);
  main.bitDouble(0);
  main.byte(0);
  main.byte(1); // prototype version
  main.byte(50);
  main.byte(options.kind ?? 0);
  main.byte(1);
  for (const value of start) main.bitDouble(value);
  for (const value of end) main.bitDouble(value);
  main.bitDouble(options.bulge ?? 0);
  writeInlineText(main, '');
  main.byte(0); main.byte(0);
  main.byte(0); // list 1
  main.byte(0);
  main.byte(0); // list 2
  main.bitDouble(0);
  main.bitDouble(0); main.bitDouble(0); main.bitDouble(0);
  main.pushBit(0);
  main.byte(version);
  main.byte(options.mode ?? 2);
  main.bitDouble(options.width ?? 200);
  main.bitDouble(options.height ?? 100);
  main.bitDouble(options.ductWeight ?? 0.35);
  main.bitDouble(options.verticalAngle ?? 0);
  main.bitShort(0);
  writeInlineText(main, '');
  main.bitDouble(0); main.bitDouble(0);
  main.byte(0); // list 3
  if (version >= 2) {
    main.byte(options.sectionType ?? 0);
    main.bitDouble(options.flangeHead ?? 100);
    main.bitDouble(options.flangeThickness ?? 0);
    main.byte(0); main.byte(0);
    main.bitDouble(0); main.byte(0); main.bitDouble(0);
    writeInlineText(main, '');
  }
  return makeRecord('TCH_VENTPIPE', handle, main, { dwgVersion: 1015 });
}

function ventData(overrides: Partial<VentPipeData> = {}): VentPipeData {
  return {
    start: { x: 0, y: 0, z: 0 },
    end: { x: 100, y: 0, z: 0 },
    width: 20,
    height: 10,
    sectionType: 0,
    ductType: 1,
    bulge: 0,
    kind: 0,
    verticalAngle: 0,
    flangeThickness: 0,
    flangeHead: 0,
    ductWeight: 0,
    mode: 2,
    version: 2,
    scale: 100,
    ...overrides,
  };
}

function ductData(overrides: Partial<HvacDuct> = {}): HvacDuct {
  return {
    start: { x: 0, y: 0, z: 0 },
    end: { x: 100, y: 0, z: 0 },
    width: 20,
    height: 10,
    ductType: 1,
    sectionType: 0,
    bulge: 0,
    normal: { x: 0, y: 0, z: 1 },
    ...overrides,
  };
}

function recordsFromFrameLine(line: string): ReturnType<typeof parseRecords> {
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return parseRecords(view, 28, view.getUint32(24, true));
}

function fixtureLines(): string[] {
  return fs.readFileSync(FRAMES, 'utf8').split('\n')
    .filter(line => line.startsWith('SYMFRAME TCH_VENTPIPE '));
}

function frameForHandle(handle: string): ArrayBuffer {
  const line = fixtureLines().find(entry =>
    entry.startsWith(`SYMFRAME TCH_VENTPIPE ${handle} `));
  assert.ok(line, `missing vent pipe handle ${handle}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// ---------------------------------------------------------------------------
// Vent pipe field decoding
// ---------------------------------------------------------------------------

test('TCH_VENTPIPE parses height, section, kind, vertical angle and flange fields', () => {
  const record = ventPipeRecord(0x100n, {
    start: [0, 0, 0], end: [100, 0, 0],
    width: 200, height: 80, sectionType: 0, kind: 0,
    verticalAngle: Math.PI / 2, flangeThickness: 12.5, flangeHead: 33,
    ductWeight: 0.4, mode: 2, version: 2,
  });
  const frame = buildRecordsFrame(21n, 22n, [record]);
  const parsed = parseRecords(new DataView(frame), 28, 1)[0];
  const data = parseVentPipe(parsed, new Map());
  assert.ok(data);
  assert.equal(data.width, 200);
  assert.equal(data.height, 80);
  assert.equal(data.sectionType, 0);
  assert.equal(data.ductType, 1);
  assert.equal(data.kind, 0);
  assert.equal(data.bulge, 0);
  close(data.verticalAngle, Math.PI / 2);
  assert.equal(data.flangeThickness, 12.5);
  assert.equal(data.flangeHead, 33);
  assert.equal(data.ductWeight, 0.4);
  assert.equal(data.mode, 2);
  assert.equal(data.version, 2);
  assert.equal(data.scale, 100);
  assert.equal(data.base, 4);

  const semantics = extractSemantics(frame);
  const semView = new DataView(semantics);
  semView.setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  const rows = decodeSemanticsFrame(semantics).rows;
  assert.equal(rows[0].row.status, 'ok');
  assert.equal(rows[0].row.params.width, 200);
  assert.equal(rows[0].row.params.height, 80);
  assert.equal(rows[0].row.params.sectionType, 0);
  assert.equal(rows[0].row.params.ductType, 1);
  assert.equal(rows[0].row.params.kind, 0);
  close(Number(rows[0].row.params.verticalAngle), Math.PI / 2);
  assert.equal(rows[0].row.params.flangeThickness, 12.5);
  assert.equal(rows[0].row.params.flangeHead, 33);
});

test('TCH_VENTPIPE version-1 defaults derive a circular section from zero height', () => {
  const record = ventPipeRecord(0x101n, {
    start: [0, 0, 0], end: [100, 0, 0], width: 200, height: 0, version: 1,
  });
  const parsed = parseRecords(new DataView(buildRecordsFrame(1n, 2n, [record])), 28, 1)[0];
  const data = parseVentPipe(parsed, new Map());
  assert.ok(data);
  assert.equal(data.sectionType, 1);
  assert.equal(data.flangeHead, 100);
  assert.equal(data.flangeThickness, 50);
  assert.equal(data.ductType, 1);
});

test('TCH_VENTPIPE semantics round-trip preserves the new fields', () => {
  const record = ventPipeRecord(0x102n, {
    start: [10, 20, 30], end: [110, 20, 30], width: 160, height: 90,
    sectionType: 0, verticalAngle: Math.PI / 4, flangeThickness: 8,
    flangeHead: 40, ductWeight: 0.5, mode: 2, version: 2,
  });
  const frame = buildRecordsFrame(23n, 24n, [record]);
  const source = readResult(decode(frame));
  const semantics = extractSemantics(frame);
  const semView = new DataView(semantics);
  semView.setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  const rows = decodeSemanticsFrame(semantics).rows;
  const request = encodeSemanticsFrame(23n, 24n, [{
    key: 0x102n, sourceHandle: 0x102n, row: rows[0].row,
  }]);
  new DataView(request).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  const rebuilt = readResult(decode(request));
  assert.deepEqual(rebuilt.entities, source.entities);
  assert.equal(rows[0].row.params.height, 90);
  close(Number(rows[0].row.params.verticalAngle), Math.PI / 4);
  assert.equal(rows[0].row.params.flangeThickness, 8);
  assert.equal(rows[0].row.params.flangeHead, 40);
});

// ---------------------------------------------------------------------------
// Vent pipe 3D geometry
// ---------------------------------------------------------------------------

test('vent pipe straight rectangular prism emits six faces and twelve edges', () => {
  const data = ventData({ flangeThickness: 0 });
  const faces = ventPipeFaces(data);
  assert.equal(faces.length, 6);
  assert.ok(faces.every(face => face.length === 4));
  const wire = ventPipeWireSegments(data);
  assert.equal(wire.length, 12);
  assert.deepEqual(ventPipeViewSegments(data), wire);
  const box = bounds(wire.flat());
  assert.deepEqual(box.x.map(value => Math.round(value * 1e6) / 1e6), [2, 98]);
  assert.deepEqual(box.y.map(value => Math.round(value * 1e6) / 1e6), [-10, 10]);
  assert.deepEqual(box.z.map(value => Math.round(value * 1e6) / 1e6), [-5, 5]);
});

test('vent pipe straight prism trims half the flange thickness from each end', () => {
  const data = ventData({ flangeThickness: 50 });
  const wire = ventPipeWireSegments(data);
  assert.equal(wire.length, 12);
  const box = bounds(wire.flat());
  assert.equal(box.x[0], 25);
  assert.equal(box.x[1], 75);
  assert.equal(box.y[0], -10);
  assert.equal(box.y[1], 10);
  assert.equal(box.z[0], -5);
  assert.equal(box.z[1], 5);
});

test('vent pipe vertical rectangular prism follows VDAngle', () => {
  const data = ventData({
    start: { x: 0, y: 0, z: 0 },
    end: { x: 0, y: 0, z: 100 },
    verticalAngle: Math.PI / 2,
    width: 20,
    height: 10,
  });
  const faces = ventPipeFaces(data);
  assert.equal(faces.length, 6);
  const wire = ventPipeWireSegments(data);
  assert.equal(wire.length, 12);
  const box = bounds(wire.flat());
  close(box.x[0], -5); close(box.x[1], 5);
  close(box.y[0], -10); close(box.y[1], 10);
  assert.deepEqual(box.z, [2, 98]);

  const plan = ventPipePrimitives(data, new Map());
  assert.equal(plan.length, 1);
  assert.equal(plan[0].kind, 0);
  assert.ok(plan[0].kind === 0 && plan[0].points.length === 5);
  close(plan[0].kind === 0 ? plan[0].points[0].x : 0, -5);
  close(plan[0].kind === 0 ? plan[0].points[0].y : 0, 10);
});

test('vent pipe circular run uses width as diameter with 40 sides and caps', () => {
  const data = ventData({ sectionType: 1, height: 10 });
  const faces = ventPipeFaces(data);
  assert.equal(faces.length, 120); // 40 side quads + two 40-triangle caps
  assert.equal(faces.filter(face => face.length === 4).length, 40);
  assert.equal(faces.filter(face => face.length === 3).length, 80);
  const wire = ventPipeWireSegments(data);
  assert.equal(wire.length, 120);
  const box = bounds(wire.flat());
  assert.deepEqual(box.x.map(value => Math.round(value * 1e6) / 1e6), [2, 98]);
  assert.deepEqual(box.y.map(value => Math.round(value * 1e6) / 1e6), [-10, 10]);
  assert.deepEqual(box.z.map(value => Math.round(value * 1e6) / 1e6), [-10, 10]);
});

test('vent pipe arc approximates 41 boxes with caps only at both ends', () => {
  const data = ventData({ bulge: 0.5 });
  const faces = ventPipeFaces(data);
  assert.equal(faces.length, 166); // 41 * 4 side faces + 2 end caps
  assert.ok(faces.every(face => face.length === 4));
  const wire = ventPipeWireSegments(data);
  assert.equal(wire.length, 332); // 42 rings * 4 + 41 spans * 4
  const box = bounds(wire.flat());
  close(box.x[0], -9.362068978135373);
  close(box.x[1], 109.36206897813537);
  close(box.y[0], -34.98015619073791);
  close(box.y[1], 7.35989725953474);
  assert.equal(box.z[0], -5);
  assert.equal(box.z[1], 5);

  const round = ventData({ bulge: 0.5, sectionType: 1 });
  assert.equal(ventPipeFaces(round).length, 1720); // 41 * 40 quads + 2 * 40 triangles
  assert.equal(ventPipeWireSegments(round).length, 3320);
});

test('vent pipe kind 1/2 emits only the centre curve', () => {
  const line = ventData({ kind: 1 });
  assert.deepEqual(ventPipeFaces(line), []);
  assert.equal(ventPipeWireSegments(line).length, 1);
  assert.equal(ventPipeWireSegments(line)[0][0].x, 0);
  assert.equal(ventPipeWireSegments(line)[0][1].x, 100);
  assert.deepEqual(ventPipePrimitives(line, new Map()), [{
    kind: 0,
    points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }],
  }]);

  const arc = ventData({ kind: 2, bulge: 0.5 });
  assert.deepEqual(ventPipeFaces(arc), []);
  assert.equal(ventPipeWireSegments(arc).length, 41);
  close(ventPipeWireSegments(arc)[0][0].x, 0);
  close(ventPipeWireSegments(arc)[0][0].y, 0);
  assert.equal(ventPipeWireSegments(arc)[0][0].z, 0);
});

// ---------------------------------------------------------------------------
// Real hvac-vent fixture
// ---------------------------------------------------------------------------

test('real TCH_VENTPIPE fixture decodes fields, plan geometry and spatial prisms', () => {
  const lines = fixtureLines();
  assert.equal(lines.length, 64);

  const first = parseVentPipe(recordsFromFrameLine(lines[0])[0], new Map());
  assert.ok(first);
  assert.equal(first.width, 250);
  assert.equal(first.height, 200);
  assert.equal(first.sectionType, 0);
  assert.equal(first.ductType, 1);
  assert.equal(first.kind, 0);
  assert.equal(first.verticalAngle, 0);
  assert.equal(first.flangeThickness, 50);
  assert.equal(first.flangeHead, 100);
  assert.equal(first.ductWeight, 0.35);
  assert.equal(first.mode, 2);
  assert.equal(first.version, 2);
  close(first.start.x, 54512.98387710162, 1e-6);
  close(first.start.y, 30312.772140327415, 1e-6);
  assert.equal(first.start.z, 2100);
  close(first.end.x, 55977.81438915302, 1e-6);

  const plan = readResult(decode(frameForHandle('6f9')));
  assert.equal(plan.status, 0);
  assert.equal(plan.applied, 3);
  const planPrimitives = plan.entities[0].primitives;
  assert.equal(planPrimitives.length, 3);
  assert.ok(planPrimitives.every(primitive => primitive.kind === 0));
  const planBox = bounds(planPrimitives.flatMap(primitive => primitive.points ?? []));
  close(planBox.x[0], 54512.98387710162, 1e-6);
  close(planBox.x[1], 55977.81438915302, 1e-6);
  close(planBox.y[0], 30187.772140327415, 1e-6);
  close(planBox.y[1], 30437.772140327415, 1e-6);
  assert.deepEqual(planBox.z, [0, 0]);

  const spatial = readResult(decodeView(frameForHandle('6f9'), 'spatial'));
  assert.equal(spatial.status, 0);
  assert.equal(spatial.entities[0].primitives.length, 1);
  const spatialPoints = spatial.entities[0].primitives[0].points ?? [];
  assert.equal(spatialPoints.length, 24);
  const spatialBox = bounds(spatialPoints);
  close(spatialBox.x[0], 54537.98387710162, 1e-6);
  close(spatialBox.x[1], 55952.81438915302, 1e-6);
  close(spatialBox.y[0], 30187.772140327415, 1e-6);
  close(spatialBox.y[1], 30437.772140327415, 1e-6);
  assert.deepEqual(spatialBox.z, [2000, 2200]);

  const verticalLine = lines.find(line => line.startsWith('SYMFRAME TCH_VENTPIPE b18 '));
  assert.ok(verticalLine);
  const vertical = parseVentPipe(recordsFromFrameLine(verticalLine)[0], new Map());
  assert.ok(vertical);
  close(vertical.verticalAngle, Math.PI / 2);
  assert.equal(vertical.width, 1250);
  assert.equal(vertical.height, 500);
  assert.equal(vertical.flangeThickness, 0);
  assert.equal(vertical.flangeHead, 30);
  const verticalSpatial = readResult(decodeView(frameForHandle('b18'), 'spatial'));
  const verticalBox = bounds(verticalSpatial.entities[0].primitives[0].points ?? []);
  close(verticalBox.x[0], 57652.597565655684, 1e-6);
  close(verticalBox.x[1], 58152.597565655684, 1e-6);
  close(verticalBox.y[0], 21998.623757322024, 1e-6);
  close(verticalBox.y[1], 23248.623757322024, 1e-6);
  assert.deepEqual(verticalBox.z, [2, 1848]);

  const kindLine = lines.find(line => line.startsWith('SYMFRAME TCH_VENTPIPE b73 '));
  assert.ok(kindLine);
  const kindRecord = recordsFromFrameLine(kindLine)[0];
  const kindData = parseVentPipe(kindRecord, new Map());
  assert.ok(kindData);
  assert.equal(kindData.kind, 1);
  assert.equal(kindData.mode, 1);
  assert.equal(kindData.start.x, kindData.end.x);
  assert.equal(kindData.start.y, kindData.end.y);
  assert.equal(kindData.start.z, kindData.end.z);
  const kindDecoded = readResult(decode(frameForHandle('b73')));
  assert.equal(kindDecoded.status, 1);
  assert.equal(kindDecoded.entities.length, 0);
  assert.ok(kindDecoded.diagnostics.some(line =>
    line.startsWith('vendor.tch.no_display: TCH_VENTPIPE=1')));
});

test('real TCH_VENTPIPE fixture decodes 63 runs and leaves one degenerate run undrawn', () => {
  let drawn = 0;
  let noDisplay = 0;
  for (const line of fixtureLines()) {
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    const result = readResult(decode(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ));
    if (result.status === 0 && result.applied > 0) drawn += 1;
    else if (result.status === 1) noDisplay += 1;
  }
  assert.deepEqual({ drawn, noDisplay }, { drawn: 63, noDisplay: 1 });
});

test('real TCH_VENTPIPE frames match native plan lines and trimmed prism bounds', () => {
  const expected: Record<string, {
    plan: [number, number, number, number];
    spatial: [number, number, number, number, number, number];
  }> = {
    '6f9': {
      plan: [54512.983877, 55977.814389, 30187.772140, 30437.772140],
      spatial: [54537.983877, 55952.814389, 30187.772140, 30437.772140, 2000, 2200],
    },
    '6fa': {
      plan: [56152.814389, 56472.814389, 28709.840092, 30012.772140],
      spatial: [56152.814389, 56472.814389, 28711.840092, 30010.772140, 2000, 2200],
    },
    '6fb': {
      plan: [53967.960426, 55942.814389, 27999.840092, 28499.840092],
      spatial: [53969.960426, 55940.814389, 27999.840092, 28499.840092, 2000, 2200],
    },
    '6fc': {
      plan: [53167.960427, 53668.188258, 21978.613671, 27699.828146],
      spatial: [53167.960506, 53668.188178, 21980.613671, 27697.828146, 2000, 2200],
    },
    '6ff': {
      plan: [53818.253965, 54342.749022, 20428.623627, 21678.623627],
      spatial: [53820.253965, 54340.749022, 20428.623627, 21678.623627, 1850, 2350],
    },
    '700': {
      plan: [42355.392755, 48655.392755, 20553.623627, 21553.623627],
      spatial: [42357.392755, 48653.392755, 20553.623627, 21553.623627, 2000, 2500],
    },
  };
  for (const [handle, values] of Object.entries(expected)) {
    const plan = readResult(decode(frameForHandle(handle)));
    assert.equal(plan.entities[0].primitives.length, 3, `${handle} plan prims`);
    const planBox = bounds(plan.entities[0].primitives.flatMap(primitive => primitive.points ?? []));
    const planActual = [planBox.x[0], planBox.x[1], planBox.y[0], planBox.y[1]];
    for (let index = 0; index < 4; index += 1) close(planActual[index], values.plan[index], 2e-3);
    assert.deepEqual(planBox.z, [0, 0]);
    const spatial = readResult(decodeView(frameForHandle(handle), 'spatial'));
    const spatialBox = bounds(spatial.entities[0].primitives[0].points ?? []);
    const actual = [
      spatialBox.x[0], spatialBox.x[1], spatialBox.y[0], spatialBox.y[1],
      spatialBox.z[0], spatialBox.z[1],
    ];
    for (let index = 0; index < 6; index += 1) {
      close(actual[index], values.spatial[index], 2e-3);
    }
  }
});

test('real TCH_AIRLETS frames emit native 2D/3D block references', () => {
  const expected: Record<string, { x: number; y: number; z: number; scale: number; zScale: number }> = {
    '711': { x: 57987.10581283909, y: 30312.772140327415, z: 1937, scale: 0.625, zScale: 0.63 },
    '712': { x: 54638.69872893064, y: 30312.772140327415, z: 1937, scale: 0.625, zScale: 0.63 },
    '713': { x: 56312.814389152976, y: 26305.939488546366, z: 1920, scale: 0.8, zScale: 0.8 },
    '723': { x: 47216.04315840776, y: 22541.058863085327, z: 1937, scale: 0.625, zScale: 0.63 },
    '724': { x: 51015.05403124125, y: 22541.058863085327, z: 1937, scale: 0.625, zScale: 0.63 },
    '725': { x: 47216.04315840776, y: 26584.229439117331, z: 1937, scale: 0.625, zScale: 0.63 },
  };
  for (const [handle, values] of Object.entries(expected)) {
    const line = fs.readFileSync(FRAMES, 'utf8').split('\n')
      .find(entry => entry.startsWith(`SYMFRAME TCH_AIRLETS ${handle} `));
    assert.ok(line, handle);
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    const frame = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const plan = readResult(decode(frame));
    assert.equal(plan.entities[0].primitives.length, 1, `${handle} plan`);
    const planBlock = plan.entities[0].primitives[0];
    assert.equal(planBlock.kind, 5);
    assert.ok((planBlock.block ?? 0n) !== 0n);
    assert.deepEqual(planBlock.origin, { x: values.x, y: values.y, z: 0 });
    assert.deepEqual(planBlock.scale, { x: values.scale, y: values.scale, z: 1 });
    const spatial = readResult(decodeView(frame, 'spatial'));
    assert.equal(spatial.entities[0].primitives.length, 1, `${handle} spatial`);
    const block = spatial.entities[0].primitives[0];
    assert.equal(block.kind, 5);
    assert.ok((block.block ?? 0n) !== 0n);
    assert.deepEqual(block.origin, { x: values.x, y: values.y, z: values.z });
    assert.deepEqual(block.scale, { x: values.scale, y: values.scale, z: values.zScale });
  }
});

// ---------------------------------------------------------------------------
// HVAC duct (TCH_DBHVACDUCT) native surface-mesh geometry
// ---------------------------------------------------------------------------

test('HVAC duct straight rectangular mesh is a closed 5x2 side grid without caps', () => {
  const data = ductData();
  const mesh = hvacDuctMesh(data);
  assert.ok(mesh);
  assert.equal(mesh.layout, 'straight');
  assert.equal(mesh.section, 'rect');
  assert.equal(mesh.rows, 5);
  assert.equal(mesh.cols, 2);
  assert.equal(mesh.points.length, 10);
  assert.deepEqual(mesh.points[0], { x: 0, y: 10, z: 5 });
  assert.deepEqual(mesh.points[1], { x: 100, y: 10, z: 5 });
  assert.deepEqual(mesh.points[8], mesh.points[0]);
  assert.deepEqual(mesh.points[9], mesh.points[1]);
  const wire = ductViewSegments(data);
  assert.equal(wire.length, 12);
  assert.deepEqual(hvacDuctWireSegments(data), wire);
  const box = bounds(wire.flat());
  assert.deepEqual(box.x, [0, 100]);
  assert.deepEqual(box.y, [-10, 10]);
  assert.deepEqual(box.z, [-5, 5]);
});

test('HVAC duct straight circular mesh uses 24 sides and 25 angular rows', () => {
  const data = ductData({ sectionType: 1 });
  const mesh = hvacDuctMesh(data);
  assert.ok(mesh);
  assert.equal(mesh.layout, 'straight');
  assert.equal(mesh.section, 'round');
  assert.equal(mesh.rows, 25);
  assert.equal(mesh.cols, 2);
  assert.equal(mesh.points.length, 50);
  close(mesh.points[0].x, 0); close(mesh.points[0].y, 10); close(mesh.points[0].z, 0);
  close(mesh.points[2].x, 0);
  close(mesh.points[2].y, 10 * Math.cos(Math.PI / 12));
  close(mesh.points[2].z, 10 * Math.sin(Math.PI / 12));
  assert.deepEqual(mesh.points[48], mesh.points[0]);
  assert.deepEqual(mesh.points[49], mesh.points[1]);
  const wire = ductViewSegments(data);
  assert.equal(wire.length, 72);
  const box = bounds(wire.flat());
  assert.deepEqual(box.x, [0, 100]);
  close(box.y[0], -10); close(box.y[1], 10);
  close(box.z[0], -10); close(box.z[1], 10);
});

test('HVAC duct arc mesh samples 4*atan(bulge) and rejects narrow radii', () => {
  const rect = ductData({ ductType: 2, bulge: 0.5 });
  const mesh = hvacDuctMesh(rect);
  assert.ok(mesh);
  assert.equal(mesh.layout, 'arc');
  assert.equal(mesh.rows, 9); // floor(1.85459 / 0.261799) + 2
  assert.equal(mesh.cols, 5);
  assert.equal(mesh.points.length, 45);
  close(mesh.points[0].x, -8); close(mesh.points[0].y, -6); assert.equal(mesh.points[0].z, 5);
  close(mesh.points[4].x, -8); close(mesh.points[4].y, -6); assert.equal(mesh.points[4].z, 5);
  const wire = ductViewSegments(rect);
  assert.equal(wire.length, 68); // 8 spans * 4 + 9 rings * 4
  const box = bounds(wire.flat());
  close(box.z[0], -5); close(box.z[1], 5);
  assert.deepEqual(bounds(wire.flat()).x.map(value => Math.round(value)), [-8, 108]);

  const round = ductData({ ductType: 2, sectionType: 1, bulge: 0.5 });
  const roundMesh = hvacDuctMesh(round);
  assert.ok(roundMesh);
  assert.equal(roundMesh.rows, 9);
  assert.equal(roundMesh.cols, 26);
  assert.equal(roundMesh.points.length, 234);
  close(roundMesh.points[0].x, -8); close(roundMesh.points[0].y, -6); close(roundMesh.points[0].z, 0);
  assert.equal(ductViewSegments(round).length, 425); // 8*25 + 9*25

  // radius = 50 for bulge 1 and chord 100; width 50 leaves radius-width = 0
  const rejected = ductData({ ductType: 2, bulge: 1, width: 50 });
  assert.equal(hvacDuctMesh(rejected), null);
  assert.deepEqual(ductViewSegments(rejected), []);
  assert.deepEqual(buildHvacDuct(rejected), []);
  assert.ok(hvacDuctMesh(ductData({ ductType: 2, bulge: 1, width: 49 })));
});

test('HVAC duct section 2 and degenerate runs draw nothing', () => {
  const hidden = ductData({ sectionType: 2 });
  assert.equal(hvacDuctMesh(hidden), null);
  assert.deepEqual(ductViewSegments(hidden), []);
  assert.deepEqual(buildHvacDuct(hidden), []);

  const fallback = ductData({ ductType: 2, bulge: 1e-7, sectionType: 1 });
  const mesh = hvacDuctMesh(fallback);
  assert.ok(mesh);
  assert.equal(mesh.layout, 'straight');
  assert.equal(mesh.rows, 25);
  assert.equal(hvacDuctMesh({ ...fallback, sectionType: 2 }), null);
  assert.deepEqual(ductViewSegments({ ...fallback, sectionType: 2 }), []);
});

test('HVAC duct arc plan outline is emitted with a centre line', () => {
  const plan = buildHvacDuct(ductData({ ductType: 2, bulge: 0.5 }));
  assert.equal(plan.length, 2);
  assert.equal(plan[0].kind, 0);
  assert.equal(plan[1].kind, 0);
  assert.ok(plan[0].kind === 0 && plan[0].points.length === 85);
  assert.ok(plan[1].kind === 0 && plan[1].points.length === 42);
});

// ---------------------------------------------------------------------------
// Explicit refusal diagnostics
// ---------------------------------------------------------------------------

test('TCH_VENTPIPE refuses base-14 and protected bodies with stable diagnostics', () => {
  const base14 = new BitWriter();
  base14.byte(14);
  base14.bitDouble(100);
  const base14Result = readResult(decode(buildRecordsFrame(31n, 32n, [
    makeRecord('TCH_VENTPIPE', 0x200n, base14, { dwgVersion: 1015 }),
  ])));
  assert.equal(base14Result.entities.length, 0);
  assert.ok(base14Result.diagnostics.some(line =>
    line.startsWith('vendor.tch.ventpipe_base14_unsupported:')));

  const protectedBody = new BitWriter();
  protectedBody.byte(9);
  protectedBody.byte(0); // invalid protection mark: no cipher body accepted
  protectedBody.byte(0);
  const cipherResult = readResult(decode(buildRecordsFrame(33n, 34n, [
    makeRecord('TCH_VENTPIPE', 0x201n, protectedBody, { dwgVersion: 1015 }),
  ])));
  assert.equal(cipherResult.entities.length, 0);
  assert.ok(cipherResult.diagnostics.some(line =>
    line.startsWith('vendor.tch.ventpipe_cipher_unsupported:')));
});

test('TCH_DBHVACDUCT refuses base-14 bodies without guessing', () => {
  const main = new BitWriter();
  main.byte(14);
  main.bitDouble(100);
  const result = readResult(decode(buildRecordsFrame(35n, 36n, [
    makeRecord('TCH_DBHVACDUCT', 0x202n, main, { dwgVersion: 1027 }),
  ])));
  assert.equal(result.entities.length, 0);
  assert.ok(result.diagnostics.some(line =>
    line.startsWith('vendor.tch.hvac_cipher_unsupported:')));
});
