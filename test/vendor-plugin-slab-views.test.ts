// 2D/3D slab and vertical-slab geometry contract tests.
import assert from 'node:assert/strict';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { BitWriter, buildRecordsFrame, makeRecord } from './vendor-plugin-fixtures.ts';
import { base, polygon, writeText } from './vendor-plugin-building-helpers.ts';

interface Point { x: number; y: number; z: number }
interface ParsedPrimitive { kind: number; points: Point[]; arc?: Record<string, number> }
interface ParsedEntity { handle: bigint; primitives: ParsedPrimitive[] }
interface ParsedFrame { status: number; applied: number; diagnostics: string[]; entities: ParsedEntity[] }

function parseFrame(frame: ArrayBuffer): ParsedFrame {
  const view = new DataView(frame);
  const status = view.getUint32(24, true);
  const applied = view.getUint32(28, true);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    diagnostics.push(decoder.decode(new Uint8Array(frame, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: ParsedEntity[] = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedPrimitive[] = [];
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points: Point[] = [];
        for (let p = 0; p < pointCount; p += 1) {
          points.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else if (kind === 2) {
        const arc = {
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
          startAngle: view.getFloat64(offset + 32, true),
          sweep: view.getFloat64(offset + 40, true),
        };
        offset += 48;
        primitives.push({ kind, points: [], arc });
      } else if (kind === 3) {
        offset += 32;
        primitives.push({ kind, points: [] });
      } else if (kind === 4) {
        offset += 49;
        const length = view.getUint16(offset, true);
        offset += 2 + length;
        primitives.push({ kind, points: [] });
      } else if (kind === 5) {
        offset += 64;
        primitives.push({ kind, points: [] });
      } else if (kind === 6) {
        offset += 104;
        primitives.push({ kind, points: [] });
      } else if (kind === 7) {
        offset += 66;
        primitives.push({ kind, points: [] });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { status, applied, diagnostics, entities };
}

function segmentPoints(entity: ParsedEntity): Point[] {
  return entity.primitives.flatMap(primitive =>
    primitive.kind === 0 || primitive.kind === 1 ? primitive.points : []);
}

function hasSegment(points: readonly Point[], from: Point, to: Point): boolean {
  const near = (a: Point, b: Point): boolean =>
    Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
  for (let index = 0; index + 1 < points.length; index += 2) {
    const a = points[index];
    const b = points[index + 1];
    if ((near(a, from) && near(b, to)) || (near(a, to) && near(b, from))) return true;
  }
  return false;
}

function slabWriter(options: {
  thickness: number;
  elevation: number;
  boundary: ReadonlyArray<[number, number]>;
  holes?: ReadonlyArray<ReadonlyArray<[number, number]>>;
  normal: [number, number, number];
  bulges?: ReadonlyArray<number>;
}): BitWriter {
  const main = new BitWriter();
  base(main);
  main.byte(1);
  main.bitDouble(options.thickness);
  main.bitLong(0);
  main.bitDouble(options.elevation);
  main.byte(1);
  main.bitShort(options.boundary.length);
  options.boundary.forEach(([x, y], index) => {
    main.rawDouble(x);
    main.rawDouble(y);
    main.bitDouble(options.bulges?.[index] ?? 0);
  });
  const holes = options.holes ?? [];
  main.bitShort(holes.length);
  for (const hole of holes) {
    main.byte(1);
    main.bitShort(hole.length);
    for (const [x, y] of hole) {
      main.rawDouble(x);
      main.rawDouble(y);
      main.bitDouble(0);
    }
  }
  main.bitDouble(options.normal[0]);
  main.bitDouble(options.normal[1]);
  main.bitDouble(options.normal[2]);
  return main;
}

function vertSlabWriter(options: {
  base: [number, number, number];
  center: [number, number, number];
  width: number;
  height: number;
  floorHeight: number;
  flags: number;
  holes?: ReadonlyArray<{
    closed: boolean;
    vertices: ReadonlyArray<{ x: number; y: number; z: number; bulge?: number }>;
  }>;
}): { main: BitWriter; text: BitWriter } {
  const main = new BitWriter();
  const text = new BitWriter();
  main.byte(6);
  main.bitDouble(100);
  main.bitDouble(0);
  main.byte(0);
  const holes = options.holes ?? [];
  main.bitLong(holes.length + 1);
  writeText(text, '竖板开洞数量');
  main.bitLong(5);
  main.bitShort(holes.length);
  for (let index = 0; index < holes.length; index += 1) {
    const hole = holes[index];
    writeText(text, `洞口${index + 1}`);
    main.bitLong(100);
    main.bitLong(hole.vertices.length + 1);
    writeText(text, '洞口线闭合');
    main.bitLong(1);
    main.byte(hole.closed ? 1 : 0);
    for (let vertexIndex = 0; vertexIndex < hole.vertices.length; vertexIndex += 1) {
      const vertex = hole.vertices[vertexIndex];
      writeText(text, `v${vertexIndex + 1}`);
      main.bitLong(100);
      main.bitLong(2);
      writeText(text, '点');
      main.bitLong(0xca);
      main.bitDouble(vertex.x);
      main.bitDouble(vertex.y);
      main.bitDouble(vertex.z);
      writeText(text, '凸度');
      main.bitLong(200);
      main.bitDouble(vertex.bulge ?? 0);
    }
  }
  main.byte(1);
  for (const value of options.base) main.bitDouble(value);
  for (const value of options.center) main.bitDouble(value);
  main.bitDouble(options.width);
  main.bitDouble(options.height);
  main.bitDouble(options.floorHeight);
  main.byte(options.flags);
  return { main, text };
}

test('slab +Z spatial extruds the stored boundary and elevation', () => {
  const main = slabWriter({
    thickness: 200, elevation: 100, normal: [0, 0, 1],
    boundary: [[0, 0], [1000, 0], [1000, 500], [0, 500]],
  });
  const frame = buildRecordsFrame(1n, 2n, [makeRecord('TCH_SLAB', 0x1001n, main)]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  assert.equal(spatial.status, 0);
  const entity = spatial.entities[0];
  assert.deepEqual(entity.primitives.map(primitive => primitive.kind), [0, 0, 1]);
  const base = entity.primitives[0].points;
  const top = entity.primitives[1].points;
  assert.ok(base.every(point => point.z === 100));
  assert.ok(top.every(point => point.z === 300));
  assert.equal(base.length, 5);
  assert.equal(top.length, 5);
  const connectors = entity.primitives[2].points;
  assert.equal(connectors.length, 12);
  assert.ok(hasSegment(connectors, { x: 0, y: 0, z: 100 }, { x: 0, y: 0, z: 300 }));
  assert.ok(hasSegment(connectors, { x: 1000, y: 500, z: 100 }, { x: 1000, y: 500, z: 300 }));
  assert.ok(hasSegment(connectors, { x: 0, y: 500, z: 100 }, { x: 1000, y: 0, z: 100 }));
  assert.ok(hasSegment(connectors, { x: 0, y: 500, z: 300 }, { x: 1000, y: 0, z: 300 }));
  const elevation = parseFrame(decodeView(frame, 'elevation'));
  const projected = segmentPoints(elevation.entities[0]);
  const ys = projected.map(point => point.y);
  assert.equal(Math.min(...ys), 100);
  assert.equal(Math.max(...ys), 300);
});

test('slab +Z negative thickness extrudes downward', () => {
  const main = slabWriter({
    thickness: -200, elevation: 100, normal: [0, 0, 1],
    boundary: [[0, 0], [400, 0], [400, 300], [0, 300]],
  });
  const frame = buildRecordsFrame(3n, 4n, [makeRecord('TCH_SLAB', 0x1002n, main)]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const entity = spatial.entities[0];
  const zs = entity.primitives.flatMap(primitive => primitive.points.map(point => point.z));
  assert.equal(Math.min(...zs), -100);
  assert.equal(Math.max(...zs), 100);
  assert.ok(entity.primitives.some(primitive => primitive.kind === 1));
});

test('slab zero thickness draws only the shell outline', () => {
  const main = slabWriter({
    thickness: 0.0005, elevation: 50, normal: [0, 0, 1],
    boundary: [[0, 0], [400, 0], [400, 300], [0, 300]],
  });
  const frame = buildRecordsFrame(5n, 6n, [makeRecord('TCH_SLAB', 0x1003n, main)]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const entity = spatial.entities[0];
  assert.equal(entity.primitives.length, 2);
  assert.equal(entity.primitives[0].kind, 0);
  assert.ok(entity.primitives[0].points.every(point => point.z === 50));
  assert.equal(entity.primitives[1].kind, 1);
  assert.ok(entity.primitives[1].points.every(point => point.z === 50));
});

test('slab tilted normal transforms the boundary and thickness vector', () => {
  const main = slabWriter({
    thickness: 10, elevation: 0, normal: [0, 1, 0],
    boundary: [[0, 0], [100, 0], [100, 50], [0, 50]],
  });
  const frame = buildRecordsFrame(7n, 8n, [makeRecord('TCH_SLAB', 0x1004n, main)]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const entity = spatial.entities[0];
  const points = segmentPoints(entity);
  assert.deepEqual([...new Set(points.map(point => point.x))].sort((a, b) => a - b), [-100, 0]);
  assert.deepEqual([...new Set(points.map(point => point.y))].sort((a, b) => a - b), [0, 10]);
  assert.deepEqual([...new Set(points.map(point => point.z))].sort((a, b) => a - b), [0, 50]);
  assert.ok(hasSegment(points, { x: 0, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }));
  assert.ok(!spatial.diagnostics.some(line => line.includes('pending')));
  const plan = parseFrame(decode(frame));
  const planPoints = segmentPoints(plan.entities[0]);
  assert.equal(Math.max(...planPoints.map(point => point.y)), 10);
  assert.equal(Math.max(...planPoints.map(point => point.z)), 50);
});

test('slab tilted curved boundary marks dispersion pending and emits segments', () => {
  const main = slabWriter({
    thickness: 10, elevation: 0, normal: [0, 1, 0],
    boundary: [[0, 0], [100, 0], [100, 50], [0, 50]],
    bulges: [0.5, 0, 0, 0],
  });
  const frame = buildRecordsFrame(9n, 10n, [makeRecord('TCH_SLAB', 0x1005n, main)]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  assert.ok(spatial.diagnostics.includes('vendor.tch.slab_spatial: dispersion_unit_pending=1'));
  assert.ok(spatial.entities[0].primitives.every(primitive => primitive.kind === 1));
  assert.ok(spatial.entities[0].primitives.some(primitive => primitive.points.length > 8));
});

test('slab zero normal falls back to the raw boundary branch with pending diagnostic', () => {
  const main = slabWriter({
    thickness: 20, elevation: 0, normal: [0, 0, 0],
    boundary: [[0, 0], [100, 0], [100, 50], [0, 50]],
  });
  const frame = buildRecordsFrame(11n, 12n, [makeRecord('TCH_SLAB', 0x1006n, main)]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  assert.ok(spatial.diagnostics.includes('vendor.tch.slab_spatial: normal_zero_pending=1'));
  const points = segmentPoints(spatial.entities[0]);
  assert.equal(Math.min(...points.map(point => point.z)), 0);
  assert.equal(Math.max(...points.map(point => point.z)), 20);
  const elevation = parseFrame(decodeView(frame, 'elevation'));
  assert.ok(elevation.diagnostics.includes('vendor.tch.view_slab_normal_zero_pending: 1'));
});

test('slab 2D plan flattens the boundary and keeps holes at the stored elevation', () => {
  const main = slabWriter({
    thickness: 200, elevation: 500, normal: [0, 0, 1],
    boundary: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]],
    holes: [[[200, 200], [400, 200], [400, 400], [200, 400]]],
  });
  const frame = buildRecordsFrame(13n, 14n, [makeRecord('TCH_SLAB', 0x1007n, main)]);
  const plan = parseFrame(decode(frame));
  const planPrimitives = plan.entities[0].primitives;
  assert.equal(planPrimitives.length, 8);
  assert.ok(planPrimitives.slice(0, 4).every(primitive => primitive.points.every(point => point.z === 0)));
  assert.ok(planPrimitives.slice(4).every(primitive => primitive.points.every(point => point.z === 500)));
});

test('vertical slab 2D footprint follows the flag and offsets across the axis', () => {
  const writer = vertSlabWriter({
    base: [0, 0, 0], center: [3000, 0, 0], width: 200,
    height: 3000, floorHeight: 1000, flags: 1,
  });
  const record = makeRecord('TCH_VERTSLAB', 0x2001n, writer.main, { text: writer.text });
  const frame = buildRecordsFrame(15n, 16n, [record]);
  const plan = parseFrame(decode(frame));
  const entity = plan.entities[0];
  assert.equal(entity.primitives.length, 1);
  const points = entity.primitives[0].points;
  assert.equal(points.length, 8);
  assert.deepEqual(points[0], { x: 0, y: 100, z: 0 });
  assert.deepEqual(points[1], { x: 3000, y: 100, z: 0 });
  assert.deepEqual(points[2], { x: 0, y: -100, z: 0 });
  assert.deepEqual(points[3], { x: 3000, y: -100, z: 0 });
  assert.ok(hasSegment(points, { x: 0, y: -100, z: 0 }, { x: 0, y: 100, z: 0 }));
  assert.ok(hasSegment(points, { x: 3000, y: -100, z: 0 }, { x: 3000, y: 100, z: 0 }));
  const hidden = vertSlabWriter({
    base: [0, 0, 0], center: [3000, 0, 0], width: 200,
    height: 3000, floorHeight: 1000, flags: 0,
  });
  const hiddenFrame = buildRecordsFrame(17n, 18n, [
    makeRecord('TCH_VERTSLAB', 0x2002n, hidden.main, { text: hidden.text }),
  ]);
  assert.equal(parseFrame(decode(hiddenFrame)).applied, 0);
  const spatialHidden = parseFrame(decodeView(hiddenFrame, 'spatial'));
  assert.ok(spatialHidden.entities.length === 1);
  assert.ok(spatialHidden.entities[0].primitives[0].points.length >= 24);
});

test('vertical slab 3D emits two faces, end heights and thickness connectors', () => {
  const writer = vertSlabWriter({
    base: [0, 0, 0], center: [3000, 0, 0], width: 200,
    height: 3000, floorHeight: 1000, flags: 1,
  });
  const frame = buildRecordsFrame(19n, 20n, [
    makeRecord('TCH_VERTSLAB', 0x2003n, writer.main, { text: writer.text }),
  ]);
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const entity = spatial.entities[0];
  assert.equal(entity.primitives.length, 1);
  const points = entity.primitives[0].points;
  assert.equal(points.length, 24);
  assert.ok(hasSegment(points, { x: 0, y: 100, z: 0 }, { x: 3000, y: 100, z: 0 }));
  assert.ok(hasSegment(points, { x: 3000, y: 100, z: 0 }, { x: 3000, y: 100, z: 1000 }));
  assert.ok(hasSegment(points, { x: 3000, y: 100, z: 1000 }, { x: 0, y: 100, z: 3000 }));
  assert.ok(hasSegment(points, { x: 0, y: 100, z: 3000 }, { x: 0, y: 100, z: 0 }));
  assert.ok(hasSegment(points, { x: 0, y: -100, z: 0 }, { x: 3000, y: -100, z: 0 }));
  assert.ok(hasSegment(points, { x: 0, y: 100, z: 0 }, { x: 0, y: -100, z: 0 }));
  assert.ok(hasSegment(points, { x: 3000, y: 100, z: 1000 }, { x: 3000, y: -100, z: 1000 }));
  assert.ok(hasSegment(points, { x: 0, y: 100, z: 3000 }, { x: 0, y: -100, z: 3000 }));
  const elevation = parseFrame(decodeView(frame, 'elevation'));
  const projected = segmentPoints(elevation.entities[0]);
  assert.equal(Math.min(...projected.map(point => point.x)), 0);
  assert.equal(Math.max(...projected.map(point => point.x)), 3000);
  assert.equal(Math.min(...projected.map(point => point.y)), 0);
  assert.equal(Math.max(...projected.map(point => point.y)), 3000);
});

test('vertical slab diagonal axis offsets perpendicular to the panel direction', () => {
  const writer = vertSlabWriter({
    base: [0, 0, 0], center: [0, 1000, 0], width: 200,
    height: 1000, floorHeight: 1000, flags: 1,
  });
  const frame = buildRecordsFrame(21n, 22n, [
    makeRecord('TCH_VERTSLAB', 0x2004n, writer.main, { text: writer.text }),
  ]);
  const plan = parseFrame(decode(frame));
  const points = plan.entities[0].primitives[0].points;
  assert.deepEqual(points[0], { x: -100, y: 0, z: 0 });
  assert.deepEqual(points[1], { x: -100, y: 1000, z: 0 });
  assert.deepEqual(points[2], { x: 100, y: 0, z: 0 });
  assert.deepEqual(points[3], { x: 100, y: 1000, z: 0 });
});

test('vertical slab with holes reads field-table holes for 2D spans and 3D faces', () => {
  const holes = [{
    closed: true,
    vertices: [
      { x: 300, y: 0, z: 1300 },
      { x: 700, y: 0, z: 1500 },
      { x: 500, y: 0, z: 1700 },
    ],
  }];
  const writer = vertSlabWriter({
    base: [0, 0, 0], center: [1000, 0, 0], width: 200,
    height: 3000, floorHeight: 3000, flags: 1, holes,
  });
  const frame = buildRecordsFrame(23n, 24n, [
    makeRecord('TCH_VERTSLAB', 0x2005n, writer.main, { text: writer.text }),
  ]);
  const plan = parseFrame(decode(frame));
  const planPoints = plan.entities[0].primitives[0].points;
  assert.equal(planPoints.length, 12);
  assert.ok(hasSegment(planPoints, { x: 300, y: -100, z: 1300 }, { x: 300, y: 100, z: 1300 }));
  assert.ok(hasSegment(planPoints, { x: 700, y: -100, z: 1500 }, { x: 700, y: 100, z: 1500 }));
  const spatial = parseFrame(decodeView(frame, 'spatial'));
  const spatialPoints = spatial.entities[0].primitives[0].points;
  assert.ok(hasSegment(spatialPoints, { x: 300, y: -100, z: 1300 }, { x: 300, y: 100, z: 1300 }));
  assert.ok(hasSegment(spatialPoints, { x: 300, y: -100, z: 1300 }, { x: 700, y: -100, z: 1500 }));
  assert.ok(hasSegment(spatialPoints, { x: 300, y: 100, z: 1300 }, { x: 700, y: 100, z: 1500 }));
  assert.ok(hasSegment(spatialPoints, { x: 700, y: -100, z: 1500 }, { x: 700, y: 100, z: 1500 }));
  assert.ok(hasSegment(spatialPoints, { x: 500, y: -100, z: 1700 }, { x: 700, y: -100, z: 1500 }));
});
