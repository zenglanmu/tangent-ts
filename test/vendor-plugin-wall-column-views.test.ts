// Regression coverage for wall and column 2D/3D view geometry: side curves,
// opening cut frames, virtual walls, column surface outlines and option bits.
import assert from 'node:assert/strict';
import test from 'node:test';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';
import { BitWriter, buildRecordsFrame, columnWriter, makeRecord, openingWriter, wallWriter } from './vendor-plugin-fixtures.ts';

interface Point { x: number; y: number; z: number }
interface ParsedPrimitive {
  kind: number;
  points?: Point[];
  cx?: number; cy?: number; cz?: number; radius?: number; startAngle?: number; sweep?: number;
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
  const decoder = new TextDecoder();
  let offset = 36;
  const diagCount = view.getUint32(32, true);
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    result.diagnostics.push(decoder.decode(new Uint8Array(buffer, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  for (let entityIndex = 0; entityIndex < entityCount; entityIndex += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedPrimitive[] = [];
    for (let index = 0; index < primitiveCount; index += 1) {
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
        offset += 32;
      } else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) {
        offset += 64;
      } else if (kind === 6) {
        offset += 104;
      } else if (kind === 7) {
        offset += 66;
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    result.entities.push({ handle, primitives });
  }
  return result;
}

function key(point: Point): string {
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  return `${round(point.x)},${round(point.y)},${round(point.z)}`;
}

function uniqueSegments(entity: { primitives: ParsedPrimitive[] } | undefined): Set<string> {
  const out = new Set<string>();
  if (!entity) return out;
  for (const primitive of entity.primitives) {
    if (primitive.kind !== 0 && primitive.kind !== 1) continue;
    const points = primitive.points ?? [];
    if (primitive.kind === 1) {
      for (let index = 0; index + 1 < points.length; index += 2) {
        const a = key(points[index]);
        const b = key(points[index + 1]);
        if (a !== b) out.add(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    } else {
      for (let index = 0; index + 1 < points.length; index += 1) {
        const a = key(points[index]);
        const b = key(points[index + 1]);
        if (a !== b) out.add(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    }
  }
  return out;
}

function opening(kind: number, position: [number, number, number], width: number, height: number, wall: bigint, handle: bigint) {
  const handles = new BitWriter();
  return makeRecord('TCH_OPENING', handle, openingWriter({
    position, width, height, wall, kind, block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
}

test('straight wall spatial emits box edges and opening cut frames on both faces', () => {
  const wallHandle = 0x901n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [4000, 0, 0], left: 100, right: 100, height: 3000,
    joins: [0, 0, 0, 0], openings: 1, extra: 1,
  }));
  const aperture = opening(1, [2000, 0, 900], 1000, 1200, wallHandle, 0x902n);
  const result = readResult(decodeView(buildRecordsFrame(51n, 52n, [wall, aperture]), 'spatial'));
  assert.equal(result.status, 0);
  const wallEntity = result.entities.find(entity => entity.handle === wallHandle);
  assert.ok(wallEntity);
  const segments = uniqueSegments(wallEntity);
  // 12 box edges, 12 opening frame edges and 16 side-face triangulation edges.
  assert.equal(segments.size, 40);
  const hasSegment = (a: string, b: string): boolean =>
    segments.has(`${a}|${b}`) || segments.has(`${b}|${a}`);
  assert.ok(hasSegment('1500,-100,900', '1500,100,900'));
  assert.ok(hasSegment('2500,-100,2100', '2500,100,2100'));
  assert.ok(hasSegment('1500,-100,900', '1500,-100,2100'));
  assert.ok(hasSegment('2500,100,900', '2500,100,2100'));
  assert.ok(hasSegment('0,100,0', '1500,100,900'));
  assert.ok(hasSegment('2500,-100,900', '0,-100,0'));
  assert.ok(!result.diagnostics.some(line => line.includes('wall_opening_cut_pending')));
});

test('wall spatial marks corner-window and arc-window branches pending while keeping cuts', () => {
  const wallHandle = 0x903n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [5000, 0, 0], left: 100, right: 100, height: 3000,
    joins: [0, 0, 0, 0], openings: 2, extra: 1,
  }));
  const corner = opening(5, [1500, 0, 900], 800, 1200, wallHandle, 0x904n);
  const arcWin = opening(3, [3500, 0, 900], 800, 1200, wallHandle, 0x905n);
  const result = readResult(decodeView(buildRecordsFrame(53n, 54n, [wall, corner, arcWin]), 'spatial'));
  assert.ok(result.diagnostics.includes('vendor.tch.wall_spatial: wall_corner_window_branch_pending=1'));
  assert.ok(result.diagnostics.includes('vendor.tch.wall_spatial: wall_opening_kind3_branch_pending=1'));
  const wallEntity = result.entities.find(entity => entity.handle === wallHandle);
  assert.ok(wallEntity);
  // Two openings add the side-face triangulation edges between the jambs.
  assert.equal(uniqueSegments(wallEntity).size, 62);
});

test('virtual wall draws only its centerline in plan, spatial and projected views', () => {
  const wallHandle = 0x906n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [1000, 500, 0], left: 100, right: 100, height: 3000,
    joins: [0, 0, 0, 0], extra: 3,
  }));
  const frame = buildRecordsFrame(55n, 56n, [wall]);
  for (const kind of ['plan', 'spatial', 'elevation'] as const) {
    const result = kind === 'plan'
      ? readResult(decode(frame))
      : readResult(decodeView(frame, kind));
    const entity = result.entities.find(item => item.handle === wallHandle);
    assert.ok(entity, kind);
    assert.equal(entity.primitives.length, 1, kind);
    const primitive = entity.primitives[0];
    assert.equal(primitive.kind, 1, kind);
    assert.equal(primitive.points?.length, 2, kind);
    if (kind === 'plan' || kind === 'spatial') {
      assert.deepEqual(primitive.points?.[0], { x: 0, y: 0, z: 0 });
      assert.deepEqual(primitive.points?.[1], { x: 1000, y: 500, z: 0 });
      if (kind === 'spatial') {
        assert.deepEqual([...new Set(primitive.points?.map(point => point.z))], [0]);
      }
    }
  }
});

test('virtual curved wall keeps a single centerline arc', () => {
  const wall = makeRecord('TCH_WALL', 0x907n, wallWriter({
    start: [0, 0, 0], end: [1000, 0, 0], angle: Math.PI / 2,
    left: 100, right: 100, height: 3000, joins: [0, 0, 0, 0], extra: 3,
  }));
  const result = readResult(decodeView(buildRecordsFrame(57n, 58n, [wall]), 'spatial'));
  const entity = result.entities.find(item => item.handle === 0x907n);
  assert.ok(entity);
  assert.equal(entity.primitives.length, 1);
  assert.equal(entity.primitives[0].kind, 2);
  assert.ok(Math.abs((entity.primitives[0].radius ?? 0) - Math.SQRT1_2 * 1000) < 1e-6);
});

test('curved wall spatial emits concentric side arcs plus opening frame arcs', () => {
  const wallHandle = 0x908n;
  const radius = 1000 / (2 * Math.sin(Math.PI / 4));
  const mid = { x: 500, y: 500 - radius, z: 0 };
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [1000, 0, 0], angle: Math.PI / 2,
    left: 100, right: 100, height: 3000, joins: [0, 0, 0, 0], openings: 1, extra: 1,
  }));
  const aperture = opening(1, [mid.x, mid.y, 900], 300, 1200, wallHandle, 0x909n);
  const result = readResult(decodeView(buildRecordsFrame(59n, 60n, [wall, aperture]), 'spatial'));
  const entity = result.entities.find(item => item.handle === wallHandle);
  assert.ok(entity);
  const arcs = entity.primitives.filter(primitive => primitive.kind === 2);
  assert.ok(arcs.length >= 8);
  const arcZ = new Set(arcs.map(primitive => Math.round(primitive.cz ?? 0)));
  assert.ok(arcZ.has(0));
  assert.ok(arcZ.has(3000));
  assert.ok(arcZ.has(900));
  assert.ok(arcZ.has(2100));
  const radii = new Set(arcs.map(primitive => Math.round((primitive.radius ?? 0) * 1000) / 1000));
  assert.equal(radii.size, 2);
});

test('column spatial emits box edges, rejects fortified/invalid heights, and keeps bulged outlines', () => {
  const square = [
    { x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }, { x: 0, y: 500 },
  ];
  const normal = makeRecord('TCH_COLUMN', 0x911n, columnWriter({
    position: [0, 0, 0], vertices: square, height: 3000,
    sectionShape: 60, insulationThickness: 80,
  }));
  const fortified = makeRecord('TCH_COLUMN', 0x912n, columnWriter({
    position: [1000, 0, 0], vertices: square, height: 3000, flags: 1,
    sectionShape: 60,
  }));
  const zeroHeight = makeRecord('TCH_COLUMN', 0x913n, columnWriter({
    position: [2000, 0, 0], vertices: square, height: 0,
    sectionShape: 60,
  }));
  const bulged = makeRecord('TCH_COLUMN', 0x914n, columnWriter({
    position: [3000, 0, 0], height: 2000, flags: 6,
    vertices: [
      { x: 3000, y: 0, bulge: 0.5 },
      { x: 3500, y: 0 },
      { x: 3500, y: 500 },
      { x: 3000, y: 500 },
    ],
  }));
  const frame = buildRecordsFrame(61n, 62n, [normal, fortified, zeroHeight, bulged]);
  const result = readResult(decodeView(frame, 'spatial'));
  const normalEntity = result.entities.find(entity => entity.handle === 0x911n);
  assert.ok(normalEntity);
  assert.equal(uniqueSegments(normalEntity).size, 14);
  const normalZ = new Set((normalEntity.primitives[0].points ?? []).map(point => point.z));
  assert.deepEqual([...normalZ].sort((a, b) => a - b), [0, 3000]);
  assert.equal(result.entities.find(entity => entity.handle === 0x912n), undefined);
  assert.equal(result.entities.find(entity => entity.handle === 0x913n), undefined);
  assert.ok(result.diagnostics.includes('vendor.tch.column_spatial: fortified_skipped=1'));
  assert.ok(result.diagnostics.includes('vendor.tch.column_spatial: height_rejected=1'));
  assert.ok(result.diagnostics.includes('vendor.tch.column_spatial: shell_visibility_pending=1'));
  const bulgedEntity = result.entities.find(entity => entity.handle === 0x914n);
  assert.ok(bulgedEntity);
  const arcs = bulgedEntity.primitives.filter(primitive => primitive.kind === 2);
  assert.ok(arcs.length >= 2);
  assert.deepEqual(
    [...new Set(arcs.map(primitive => primitive.cz))].sort((a, b) => a - b),
    [0, 2000],
  );
  const postEntity = bulgedEntity.primitives.find(primitive => primitive.kind === 1);
  assert.ok(postEntity);
  assert.ok((postEntity.points ?? []).some(point => point.z === 0));
  assert.ok((postEntity.points ?? []).some(point => point.z === 2000));
});

test('plan view keeps fortified and zero-height column outlines while 3D views filter them', () => {
  const square = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }, { x: 0, y: 500 }];
  const fortified = makeRecord('TCH_COLUMN', 0x915n, columnWriter({
    position: [0, 0, 0], vertices: square, height: 3000, flags: 1,
  }));
  const frame = buildRecordsFrame(63n, 64n, [fortified]);
  const plan = readResult(decode(frame));
  assert.ok(plan.entities.find(entity => entity.handle === 0x915n));
  const spatial = readResult(decodeView(frame, 'spatial'));
  assert.equal(spatial.entities.find(entity => entity.handle === 0x915n), undefined);
});
