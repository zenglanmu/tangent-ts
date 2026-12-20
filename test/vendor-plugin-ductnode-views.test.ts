// Duct-node plan and spatial view tests.
//
// The real hvac-vent fixture pins the decoded interface/makeup fields, the
// straight/elbow/tee plan outlines and flange lines, and the world-space 3D
// wireframes (with explicit pending diagnostics for unverified branches).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { parseRecords } from '../../../plugins/tch/src/abi/records.ts';
import {
  ductNodePrimitives,
  parseDuctNode,
} from '../../../plugins/tch/src/entities/hvac/ductnode.ts';

const FRAMES = new URL('../fixtures/frames/hvac-vent.frames.txt', import.meta.url);

interface Point { x: number; y: number; z: number }
interface Primitive {
  kind: number;
  points?: Point[];
  cx?: number; cy?: number; cz?: number; radius?: number;
  startAngle?: number; sweep?: number;
}
interface ParsedEntity { handle: string; primitives: Primitive[] }
interface ParsedResult {
  status: number;
  applied: number;
  diagnostics: string[];
  entities: ParsedEntity[];
}

function parseResult(buffer: ArrayBuffer): ParsedResult {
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
    const handle = view.getBigUint64(offset, true).toString(16);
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
          startAngle: view.getFloat64(offset + 32, true),
          sweep: view.getFloat64(offset + 40, true),
        });
        offset += 48;
      } else {
        throw new Error(`unexpected primitive kind ${kind}`);
      }
    }
    result.entities.push({ handle, primitives });
  }
  return result;
}

function frameHandleRecords(): Map<string, ReturnType<typeof parseRecords>[number]> {
  const lines = fs.readFileSync(FRAMES, 'utf8').split('\n')
    .filter(line => line.startsWith('SYMFRAME TCH_DUCTNODE '));
  const out = new Map<string, ReturnType<typeof parseRecords>[number]>();
  for (const line of lines) {
    const parts = line.split(' ');
    const handle = parts[2].toLowerCase();
    const bytes = Buffer.from(parts[3], 'hex');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const records = parseRecords(view, 28, view.getUint32(24, true));
    out.set(handle, records[0]);
  }
  return out;
}

function frameBytes(handle: string): ArrayBuffer {
  const line = fs.readFileSync(FRAMES, 'utf8').split('\n')
    .find(entry => entry.startsWith(`SYMFRAME TCH_DUCTNODE ${handle} `));
  assert.ok(line, `missing duct node handle ${handle}`);
  const bytes = Buffer.from(line.split(' ')[3], 'hex');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function round(value: number): number { return Math.round(value * 1000) / 1000; }

function pointKey(point: Point): string {
  return `${round(point.x)},${round(point.y)},${round(point.z)}`;
}

function segmentKey(a: Point, b: Point): string {
  const ka = pointKey(a);
  const kb = pointKey(b);
  return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function lineSet(primitives: Primitive[]): Set<string> {
  const out = new Set<string>();
  for (const primitive of primitives) {
    if (primitive.kind !== 0) continue;
    const points = primitive.points ?? [];
    for (let index = 0; index + 1 < points.length; index += 1) {
      out.add(segmentKey(points[index], points[index + 1]));
    }
  }
  return out;
}

function spatialSegments(primitives: Primitive[]): Set<string> {
  const out = new Set<string>();
  for (const primitive of primitives) {
    const points = primitive.points ?? [];
    if (primitive.kind === 1 || primitive.kind === 0) {
      for (let index = 0; index + 1 < points.length; index += 2) {
        out.add(segmentKey(points[index], points[index + 1]));
      }
    }
  }
  return out;
}

function near(actual: number, expected: number, tolerance = 1e-3): void {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `expected ${expected} +/- ${tolerance}, got ${actual}`);
}

function arcEndpoints(cx: number, cy: number, radius: number, start: number, sweep: number): string[] {
  const at = (angle: number): string =>
    `${round(cx + radius * Math.cos(angle))},${round(cy + radius * Math.sin(angle))}`;
  return [at(start), at(start + sweep)].sort();
}

test('all 64 real duct-node frames decode their interface and makeup fields', () => {
  const records = frameHandleRecords();
  assert.equal(records.size, 64);
  let decoded = 0;
  for (const [handle, record] of records) {
    const reasons = new Map<string, number>();
    const node = parseDuctNode(record, reasons);
    assert.ok(node, `${handle} did not decode: ${[...reasons.keys()].join(',')}`);
    const ductReasons = [...reasons.keys()].filter(code => code.startsWith('vendor.tch.ductnode'));
    assert.deepEqual(ductReasons, [], `${handle} duct diagnostics`);
    assert.ok(node.interfaces && node.interfaces.length === node.makeups?.length,
      `${handle} interface/makeup counts`);
    assert.ok((node.interfaces?.length ?? 0) > 0, `${handle} interfaces`);
    assert.ok(node.makeups?.every(item => item.width > 0 && item.height > 0), `${handle} sizes`);
    assert.ok(node.makeups?.every(item => item.flangeDistance > 0), `${handle} flange distance`);
    decoded += 1;
  }
  assert.equal(decoded, 64);

  const node = parseDuctNode(records.get('708')!, new Map());
  assert.ok(node);
  assert.equal(node.nodeType, 6);
  assert.equal(node.drawMod, 4);
  assert.equal(node.sysDrawMod, 2);
  assert.equal(node.align, 4);
  assert.equal(node.mainDuctNum, 0);
  assert.equal(node.flangeDistance, 100);
  assert.equal(node.flangeThickness, 0);
  assert.equal(node.interfaces?.length, 3);
  assert.deepEqual(node.makeups?.map(item => item.width), [500, 320, 250]);
  assert.deepEqual(node.makeups?.map(item => item.height), [200, 200, 200]);
  near(node.point.x, 49205.3927546831, 1e-6);
  near(node.point.y, 23829.947592679455, 1e-6);
  near(node.point.z, 2100, 1e-6);
  near(node.interfaces![0].point.y, 23459.947592679455, 1e-6);
  near(node.interfaces![1].point.x, 48745.3927546831, 1e-6);

  const straight = parseDuctNode(records.get('70b')!, new Map());
  assert.ok(straight);
  assert.equal(straight.nodeType, 0);
  assert.equal(straight.interfaces?.length, 1);
  assert.equal(straight.makeups?.[0].width, 250);
  near(straight.point.x, 51015.05403124125, 1e-6);
  near(straight.point.y, 22415.640145019, 1e-6);
});

test('place/arc plan output matches the native duct-node geometry', () => {
  const expected: Record<string, {
    lines: Array<[[number, number, number], [number, number, number]]>;
    arcs: Array<[number, number, number, [number, number], [number, number]]>;
  }> = {
    '70b': {
      lines: [[[50890.054, 22415.64, 0], [51140.054, 22415.64, 0]]],
      arcs: [],
    },
    '70d': {
      lines: [[[47091.043, 22418.165, 0], [47341.043, 22418.165, 0]]],
      arcs: [],
    },
    '70e': {
      lines: [[[47341.043, 26708.098, 0], [47091.043, 26708.098, 0]]],
      arcs: [],
    },
    '708': {
      lines: [
        [[49205.393, 23829.948, 0], [49205.393, 23459.948, 0]],
        [[49205.393, 23829.948, 0], [48745.393, 23829.948, 0]],
        [[49205.393, 23829.948, 0], [49630.393, 23829.948, 0]],
        [[49455.393, 23459.948, 0], [49455.393, 23564.948, 0]],
        [[49595.393, 23704.948, 0], [49630.393, 23704.948, 0]],
        [[48955.393, 23459.948, 0], [48955.393, 23501.948, 0]],
        [[48787.393, 23669.948, 0], [48745.393, 23669.948, 0]],
        [[49555.393, 23459.948, 0], [48855.393, 23459.948, 0]],
        [[48745.393, 23569.948, 0], [48745.393, 24089.948, 0]],
        [[49630.393, 24054.948, 0], [49630.393, 23604.948, 0]],
      ],
      arcs: [
        [49595.393, 23564.948, 140, [49595.393, 23704.948], [49455.393, 23564.948]],
        [48787.393, 23501.948, 168, [48955.393, 23501.948], [48787.393, 23669.948]],
        [48745.393, 22706.386, 1283.561, [49236.095, 23892.448], [48745.393, 23989.948]],
        [49630.393, 22679.929, 1275.019, [49630.393, 23954.948], [49236.095, 23892.448]],
      ],
    },
    '709': {
      lines: [
        [[50715.054, 23829.948, 0], [50765.054, 23829.948, 0]],
        [[51015.054, 23529.948, 0], [51015.054, 23579.948, 0]],
        [[50715.054, 23704.948, 0], [50765.054, 23704.948, 0]],
        [[50890.054, 23529.948, 0], [50890.054, 23579.948, 0]],
        [[50715.054, 23954.948, 0], [50765.054, 23954.948, 0]],
        [[51140.054, 23529.948, 0], [51140.054, 23579.948, 0]],
        [[50715.054, 23604.948, 0], [50715.054, 24054.948, 0]],
        [[51240.054, 23529.948, 0], [50790.054, 23529.948, 0]],
      ],
      arcs: [
        [50765.054, 23579.948, 250, [51015.054, 23579.948], [50765.054, 23829.948]],
        [50765.054, 23579.948, 125, [50890.054, 23579.948], [50765.054, 23704.948]],
        [50765.054, 23579.948, 375, [51140.054, 23579.948], [50765.054, 23954.948]],
      ],
    },
    '710': {
      lines: [
        [[47216.043, 23829.948, 0], [47516.043, 23829.948, 0]],
        [[47216.043, 23829.948, 0], [47216.043, 23494.948, 0]],
        [[47216.043, 23829.948, 0], [47216.043, 24164.948, 0]],
        [[47516.043, 23989.948, 0], [47481.043, 23989.948, 0]],
        [[47341.043, 24129.948, 0], [47341.043, 24164.948, 0]],
        [[47516.043, 23669.948, 0], [47481.043, 23669.948, 0]],
        [[47341.043, 23529.948, 0], [47341.043, 23494.948, 0]],
        [[47516.043, 24089.948, 0], [47516.043, 23569.948, 0]],
        [[47441.043, 23494.948, 0], [46991.043, 23494.948, 0]],
        [[46991.043, 24164.948, 0], [47441.043, 24164.948, 0]],
      ],
      arcs: [
        [47481.043, 24129.948, 140, [47341.043, 24129.948], [47481.043, 23989.948]],
        [47481.043, 23529.948, 140, [47481.043, 23669.948], [47341.043, 23529.948]],
        [48020.093, 23494.948, 929.05, [47153.543, 23829.948], [47091.043, 23494.948]],
        [48020.093, 24164.948, 929.05, [47091.043, 24164.948], [47153.543, 23829.948]],
      ],
    },
  };
  for (const [handle, spec] of Object.entries(expected)) {
    const parsed = parseResult(decode(frameBytes(handle)));
    const entity = parsed.entities.find(item => item.handle === handle);
    assert.ok(entity, `missing plan entity ${handle}`);
    const expectedLines = new Set(spec.lines.map(([a, b]) => segmentKey(
      { x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] },
    )));
    assert.deepEqual(lineSet(entity.primitives), expectedLines, `${handle} plan lines`);
    const arcs = entity.primitives.filter(item => item.kind === 2);
    assert.equal(arcs.length, spec.arcs.length, `${handle} arc count`);
    for (const [cx, cy, radius, from, to] of spec.arcs) {
      const match = arcs.find(item =>
        Math.abs((item.cx ?? 0) - cx) <= 1e-3 &&
        Math.abs((item.cy ?? 0) - cy) <= 1e-3 &&
        Math.abs((item.cz ?? 0)) <= 1e-9 &&
        Math.abs((item.radius ?? 0) - radius) <= 1e-3);
      assert.ok(match, `${handle} arc center/radius ${cx},${cy},${radius}`);
      const expectedEndpoints = [`${round(from[0])},${round(from[1])}`, `${round(to[0])},${round(to[1])}`].sort();
      assert.deepEqual(
        arcEndpoints(match.cx!, match.cy!, match.radius!, match.startAngle!, match.sweep!),
        expectedEndpoints,
        `${handle} arc endpoints ${cx},${cy},${radius}`,
      );
    }
    assert.ok(entity.primitives.every(item => !item.points ||
      item.points.every(point => Math.abs(point.z) <= 1e-9)), `${handle} plan z=0`);
  }
});

test('unverified plan branches emit an explicit pending diagnostic and no local rectangle', () => {
  const records = frameHandleRecords();
  const pendingHandle = [...records.entries()].find(([, record]) => {
    const node = parseDuctNode(record, new Map());
    return node?.nodeType === 7;
  })?.[0];
  assert.ok(pendingHandle, 'missing nodeType 7 real frame');
  const parsed = parseResult(decode(frameBytes(pendingHandle)));
  assert.equal(parsed.applied, 0);
  assert.equal(parsed.entities.length, 0);
  assert.ok(parsed.diagnostics.some(code => code.startsWith('vendor.tch.ductnode_view_pending')));
});

test('spatial duct-node wireframes match the native 3D edge sets', () => {
  const cases = [
    { handle: '709', count: 438, min: [50713.054, 23527.948, 1900], max: [51240.054, 24054.948, 2300] },
    { handle: '710', count: 69, min: [46991.043, 23492.948, 1900], max: [47518.043, 24166.948, 2300] },
  ];
  for (const item of cases) {
    const parsed = parseResult(decodeView(frameBytes(item.handle), 'spatial'));
    const entity = parsed.entities.find(entry => entry.handle === item.handle);
    assert.ok(entity, `missing spatial entity ${item.handle}`);
    const segments = spatialSegments(entity.primitives);
    assert.equal(segments.size, item.count, `${item.handle} 3D segment count`);
    const points: Point[] = [];
    for (const primitive of entity.primitives) points.push(...(primitive.points ?? []));
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const zs = points.map(point => point.z);
    near(Math.min(...xs), item.min[0]);
    near(Math.min(...ys), item.min[1]);
    near(Math.min(...zs), item.min[2]);
    near(Math.max(...xs), item.max[0]);
    near(Math.max(...ys), item.max[1]);
    near(Math.max(...zs), item.max[2]);
  }

  const elbow = spatialSegments(parseResult(decodeView(frameBytes('709'), 'spatial'))
    .entities.find(entry => entry.handle === '709')!.primitives);
  assert.ok(elbow.has(segmentKey(
    { x: 50713.054, y: 23604.948, z: 2300 },
    { x: 50717.054, y: 23604.948, z: 2300 },
  )), 'elbow flange box edge');
  assert.ok(elbow.has(segmentKey(
    { x: 50717.054, y: 23704.948, z: 2200 },
    { x: 50767.054, y: 23954.948, z: 2200 },
  )), 'elbow body diagonal edge');

  const tee = spatialSegments(parseResult(decodeView(frameBytes('710'), 'spatial'))
    .entities.find(entry => entry.handle === '710')!.primitives);
  assert.ok(tee.has(segmentKey(
    { x: 47091.043, y: 23829.948, z: 2000 },
    { x: 47091.043, y: 23829.948, z: 2200 },
  )), 'tee junction vertical edge');
  assert.ok(tee.has(segmentKey(
    { x: 47091.043, y: 23829.948, z: 2200 },
    { x: 47341.043, y: 23989.948, z: 2200 },
  )), 'tee top seam');
  assert.ok(tee.has(segmentKey(
    { x: 47514.043, y: 23569.948, z: 2300 },
    { x: 47514.043, y: 24089.948, z: 2300 },
  )), 'tee flange box edge');

  for (const handle of ['708', '70b', '70d', '70e']) {
    const parsed = parseResult(decodeView(frameBytes(handle), 'spatial'));
    assert.equal(parsed.entities.find(entry => entry.handle === handle), undefined,
      `${handle} spatial should not leak plan primitives`);
  }
  const failedTee = parseResult(decodeView(frameBytes('708'), 'spatial'));
  assert.ok(failedTee.diagnostics.includes('vendor.tch.ductnode_spatial_pending: tee_geometry=1'));
  const straight = parseResult(decodeView(frameBytes('70b'), 'spatial'));
  assert.ok(!straight.diagnostics.some(code => code.startsWith('vendor.tch.ductnode_spatial_pending')));
});
