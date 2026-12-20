// Real-drawing geometry regression tests for TCH_WATERTANK.
// Expected values below come from the T30 water-pump-demo drawing: two
// rectangular plan tanks with a top hole, two inlets and seven sleepers.
// Verified here: shapeType 1, showType 0 (plan), rotation 0, holeRect false,
// sleeperOrientation 1, sleeperNum 7 and spare 0. Pending branches without
// real geometry evidence: shapeType 0/2 spatial faces, rectangular holeRect
// 3D outlines, rotated/non-plan 3D tanks and spatial SLEEPER_LEN overrides.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode, decodeView } from '../../../plugins/tch/src/index.ts';

const framesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../plugins/tch/fixtures/frames',
);

interface Point { x: number; y: number; z: number }
interface Primitive {
  kind: number;
  points?: Point[];
  cx?: number;
  cy?: number;
  cz?: number;
  radius?: number;
}
interface Entity { handle: bigint; primitives: Primitive[] }
interface Parsed { applied: number; diagnostics: string[]; entities: Entity[] }

function readResult(buffer: ArrayBuffer): Parsed {
  const view = new DataView(buffer);
  let offset = 36;
  const diagnosticCount = view.getUint32(32, true);
  const diagnostics: string[] = [];
  for (let index = 0; index < diagnosticCount; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    diagnostics.push(new TextDecoder().decode(new Uint8Array(buffer, offset, length)));
    offset += length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: Entity[] = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const primitives: Primitive[] = [];
    for (let index = 0; index < count; index += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points: Point[] = [];
        for (let point = 0; point < pointCount; point += 1) {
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
      } else {
        throw new Error(`unexpected watertank primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { applied: view.getUint32(28, true), diagnostics, entities };
}

function fixtureFrames(): Array<{ handle: string; frame: ArrayBuffer }> {
  const frames: Array<{ handle: string; frame: ArrayBuffer }> = [];
  for (const line of fs.readFileSync(path.join(framesDir, 'water-pump.frames.txt'), 'utf8').split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_WATERTANK ')) continue;
    const parts = line.split(' ');
    const bytes = Buffer.from(parts[3], 'hex');
    frames.push({
      handle: parts[2],
      frame: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }
  return frames;
}

function close(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1e-3, `${label}: ${actual} != ${expected}`);
}

type ExpectedPlanPrimitive =
  | { kind: 0; points: Array<[number, number]> }
  | { kind: 3; cx: number; cy: number; radius: number };

const PLAN_187: ExpectedPlanPrimitive[] = [
  { kind: 0, points: [[30081.815456876975, 6388.68995213314], [36081.815456876975, 6388.68995213314], [36081.815456876975, 9388.68995213314], [30081.815456876975, 9388.68995213314], [30081.815456876975, 6388.68995213314]] },
  { kind: 3, cx: 35355.12660936514, cy: 8340.76728777777, radius: 50 },
  { kind: 3, cx: 35355.12660936514, cy: 7654.981073962957, radius: 50 },
  { kind: 0, points: [[35405.12660936514, 8340.76728777777], [36502.76983308928, 8340.76728777777]] },
  { kind: 0, points: [[36702.76983308928, 8340.76728777777], [36802.76983308928, 8340.76728777777]] },
  { kind: 0, points: [[36502.76983308928, 8290.76728777777], [36502.76983308928, 8390.76728777777]] },
  { kind: 0, points: [[36702.76983308928, 8290.76728777777], [36702.76983308928, 8390.76728777777]] },
  { kind: 0, points: [[36502.76983308928, 8290.76728777777], [36702.76983308928, 8390.76728777777]] },
  { kind: 0, points: [[36502.76983308928, 8390.76728777777], [36702.76983308928, 8290.76728777777]] },
  { kind: 0, points: [[35405.12660936514, 7654.981073962957], [36502.76983308928, 7654.981073962957]] },
  { kind: 0, points: [[36702.76983308928, 7654.981073962957], [36802.76983308928, 7654.981073962957]] },
  { kind: 0, points: [[36502.76983308928, 7604.981073962957], [36502.76983308928, 7704.981073962957]] },
  { kind: 0, points: [[36702.76983308928, 7604.981073962957], [36702.76983308928, 7704.981073962957]] },
  { kind: 0, points: [[36502.76983308928, 7604.981073962957], [36702.76983308928, 7704.981073962957]] },
  { kind: 0, points: [[36502.76983308928, 7704.981073962957], [36702.76983308928, 7604.981073962957]] },
  { kind: 3, cx: 32309.65495486171, cy: 8764.456468561362, radius: 50 },
  { kind: 3, cx: 32309.65495486171, cy: 9899.120896458317, radius: 50 },
  { kind: 0, points: [[32309.65495486171, 8814.456468561362], [32309.65495486171, 9599.120896458317]] },
  { kind: 0, points: [[32309.65495486171, 9799.120896458317], [32309.65495486171, 9899.120896458317]] },
  { kind: 0, points: [[32359.65495486171, 9599.120896458317], [32259.65495486171, 9599.120896458317]] },
  { kind: 0, points: [[32359.65495486171, 9799.120896458317], [32259.65495486171, 9799.120896458317]] },
  { kind: 0, points: [[32359.65495486171, 9599.120896458317], [32259.65495486171, 9799.120896458317]] },
  { kind: 0, points: [[32259.65495486171, 9599.120896458317], [32359.65495486171, 9799.120896458317]] },
  { kind: 0, points: [[30306.216378334306, 8540.049820540797], [31106.216378334306, 8540.049820540797], [31106.216378334306, 9340.049820540797], [30306.216378334306, 9340.049820540797], [30306.216378334306, 8540.049820540797]] },
  { kind: 0, points: [[30306.216378334306, 8540.049820540797], [30506.216378334306, 9140.049820540797]] },
  { kind: 0, points: [[31106.216378334306, 9340.049820540797], [30506.216378334306, 9140.049820540797]] },
  { kind: 0, points: [[30081.815456876975, 6338.68995213314], [30081.815456876975, 9438.68995213314], [30081.815456876975, 9438.68995213314], [30081.815456876975, 6338.68995213314]] },
  { kind: 0, points: [[31081.815456876975, 6338.68995213314], [31081.815456876975, 9438.68995213314], [31081.815456876975, 9438.68995213314], [31081.815456876975, 6338.68995213314]] },
  { kind: 0, points: [[32081.815456876975, 6338.68995213314], [32081.815456876975, 9438.68995213314], [32081.815456876975, 9438.68995213314], [32081.815456876975, 6338.68995213314]] },
  { kind: 0, points: [[33081.815456876975, 6338.68995213314], [33081.815456876975, 9438.68995213314], [33081.815456876975, 9438.68995213314], [33081.815456876975, 6338.68995213314]] },
  { kind: 0, points: [[34081.815456876975, 6338.68995213314], [34081.815456876975, 9438.68995213314], [34081.815456876975, 9438.68995213314], [34081.815456876975, 6338.68995213314]] },
  { kind: 0, points: [[35081.815456876975, 6338.68995213314], [35081.815456876975, 9438.68995213314], [35081.815456876975, 9438.68995213314], [35081.815456876975, 6338.68995213314]] },
  { kind: 0, points: [[36081.815456876975, 6338.68995213314], [36081.815456876975, 9438.68995213314], [36081.815456876975, 9438.68995213314], [36081.815456876975, 6338.68995213314]] },
];

const PLAN_10BD: ExpectedPlanPrimitive[] = [
  { kind: 0, points: [[28328.460218765762, -4701.9563977505995], [34328.46021876576, -4701.9563977506], [34328.46021876576, -1901.9563977506004], [28328.460218765762, -1901.9563977506007], [28328.460218765762, -4701.9563977505995]] },
  { kind: 3, cx: 33890.84704572619, cy: -2739.431503901811, radius: 50 },
  { kind: 3, cx: 33890.84704572619, cy: -3531.8290733489994, radius: 50 },
  { kind: 0, points: [[33940.84704572619, -2739.431503901811], [35901.27542888641, -2739.431503901811]] },
  { kind: 0, points: [[36101.27542888641, -2739.431503901811], [36201.27542888641, -2739.431503901811]] },
  { kind: 0, points: [[35901.27542888641, -2789.431503901811], [35901.27542888641, -2689.431503901811]] },
  { kind: 0, points: [[36101.27542888641, -2789.431503901811], [36101.27542888641, -2689.431503901811]] },
  { kind: 0, points: [[35901.27542888641, -2789.431503901811], [36101.27542888641, -2689.431503901811]] },
  { kind: 0, points: [[35901.27542888641, -2689.431503901811], [36101.27542888641, -2789.431503901811]] },
  { kind: 0, points: [[33940.84704572619, -3531.8290733489994], [35901.27542888641, -3531.8290733489994]] },
  { kind: 0, points: [[36101.27542888641, -3531.8290733489994], [36201.27542888641, -3531.8290733489994]] },
  { kind: 0, points: [[35901.27542888641, -3581.8290733489994], [35901.27542888641, -3481.8290733489994]] },
  { kind: 0, points: [[36101.27542888641, -3581.8290733489994], [36101.27542888641, -3481.8290733489994]] },
  { kind: 0, points: [[35901.27542888641, -3581.8290733489994], [36101.27542888641, -3481.8290733489994]] },
  { kind: 0, points: [[35901.27542888641, -3481.8290733489994], [36101.27542888641, -3581.8290733489994]] },
  { kind: 3, cx: 29579.370802165347, cy: -2391.160000163127, radius: 50 },
  { kind: 3, cx: 29579.370802165347, cy: -1439.5728303721298, radius: 50 },
  { kind: 0, points: [[29579.370802165347, -2341.160000163127], [29579.370802165347, -1739.5728303721298]] },
  { kind: 0, points: [[29579.370802165347, -1539.5728303721298], [29579.370802165347, -1439.5728303721298]] },
  { kind: 0, points: [[29629.370802165347, -1739.5728303721298], [29529.370802165347, -1739.5728303721298]] },
  { kind: 0, points: [[29629.370802165347, -1539.5728303721298], [29529.370802165347, -1539.5728303721298]] },
  { kind: 0, points: [[29629.370802165347, -1739.5728303721298], [29529.370802165347, -1539.5728303721298]] },
  { kind: 0, points: [[29529.370802165347, -1739.5728303721298], [29629.370802165347, -1539.5728303721298]] },
  { kind: 0, points: [[28328.460218765762, -2401.9563977506004], [28828.460218765762, -2401.9563977506004], [28828.460218765762, -1901.9563977506004], [28328.460218765762, -1901.9563977506004], [28328.460218765762, -2401.9563977506004]] },
  { kind: 0, points: [[28328.460218765762, -2401.9563977506004], [28453.460218765762, -2026.9563977506004]] },
  { kind: 0, points: [[28828.460218765762, -1901.9563977506004], [28453.460218765762, -2026.9563977506004]] },
  { kind: 0, points: [[28328.460218765762, -4751.9563977506], [28328.460218765762, -1851.9563977506], [28328.460218765762, -1851.9563977506], [28328.460218765762, -4751.9563977506]] },
  { kind: 0, points: [[29328.460218765762, -4751.9563977506], [29328.460218765762, -1851.9563977506004], [29328.460218765762, -1851.9563977506004], [29328.460218765762, -4751.9563977506]] },
  { kind: 0, points: [[30328.460218765762, -4751.9563977506], [30328.460218765762, -1851.9563977506004], [30328.460218765762, -1851.9563977506004], [30328.460218765762, -4751.9563977506]] },
  { kind: 0, points: [[31328.46021876576, -4751.9563977506], [31328.46021876576, -1851.956397750601], [31328.46021876576, -1851.956397750601], [31328.46021876576, -4751.9563977506]] },
  { kind: 0, points: [[32328.46021876576, -4751.9563977506], [32328.46021876576, -1851.956397750601], [32328.46021876576, -1851.956397750601], [32328.46021876576, -4751.9563977506]] },
  { kind: 0, points: [[33328.46021876576, -4751.956397750601], [33328.46021876576, -1851.9563977506014], [33328.46021876576, -1851.9563977506014], [33328.46021876576, -4751.956397750601]] },
  { kind: 0, points: [[34328.46021876576, -4751.956397750601], [34328.46021876576, -1851.9563977506014], [34328.46021876576, -1851.9563977506014], [34328.46021876576, -4751.956397750601]] },
];

interface Box { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
interface ExpectedSpatial {
  shell: Box;
  hole: Box;
  sleeperXs: number[];
  sleeperY0: number;
  sleeperY1: number;
  sleeperZ0: number;
  sleeperZ1: number;
}

const SPATIAL_187: ExpectedSpatial = {
  shell: { x0: 30081.815456876975, x1: 36081.815456876975, y0: 6388.68995213314, y1: 9388.68995213314, z0: 200, z1: 2600 },
  hole: { x0: 30306.216378334306, x1: 31106.216378334306, y0: 8540.049820540797, y1: 9340.049820540797, z0: 2600, z1: 2700 },
  sleeperXs: [30081.815456876975, 31081.815456876975, 32081.815456876975, 33081.815456876975, 34081.815456876975, 35081.815456876975, 36081.815456876975],
  sleeperY0: 6338.68995213314,
  sleeperY1: 9438.68995213314,
  sleeperZ0: 0,
  sleeperZ1: 200,
};

const SPATIAL_10BD: ExpectedSpatial = {
  shell: { x0: 28328.460218765762, x1: 34328.460218765762, y0: -4701.9563977506, y1: -1901.9563977506, z0: 100, z1: 2500 },
  hole: { x0: 28328.460218765762, x1: 28828.460218765762, y0: -2401.9563977506, y1: -1901.9563977506, z0: 2500, z1: 2600 },
  sleeperXs: [28328.460218765762, 29328.460218765762, 30328.460218765762, 31328.460218765762, 32328.460218765762, 33328.460218765762, 34328.460218765762],
  sleeperY0: -4751.9563977506,
  sleeperY1: -1851.9563977506,
  sleeperZ0: 0,
  sleeperZ1: 100,
};

function assertPlan(actual: Primitive[], expected: ExpectedPlanPrimitive[], label: string): void {
  assert.equal(actual.length, expected.length, `${label} primitive count`);
  for (let index = 0; index < expected.length; index += 1) {
    const got = actual[index];
    const want = expected[index];
    assert.equal(got.kind, want.kind, `${label} primitive ${index} kind`);
    if (want.kind === 0) {
      const points = got.points ?? [];
      assert.equal(points.length, want.points.length, `${label} primitive ${index} point count`);
      for (let point = 0; point < want.points.length; point += 1) {
        close(points[point].x, want.points[point][0], `${label} primitive ${index} point ${point} x`);
        close(points[point].y, want.points[point][1], `${label} primitive ${index} point ${point} y`);
        close(points[point].z, 0, `${label} primitive ${index} point ${point} z`);
      }
    } else {
      close(got.cx ?? 0, want.cx, `${label} primitive ${index} cx`);
      close(got.cy ?? 0, want.cy, `${label} primitive ${index} cy`);
      close(got.cz ?? 0, 0, `${label} primitive ${index} cz`);
      close(got.radius ?? 0, want.radius, `${label} primitive ${index} radius`);
    }
  }
}

interface Segment { a: Point; b: Point }

function point(x: number, y: number, z: number): Point {
  return { x, y, z };
}

function primitiveSegments(primitive: Primitive, label: string): Segment[] {
  assert.equal(primitive.kind, 1, `${label} kind`);
  const points = primitive.points ?? [];
  assert.equal(points.length % 2, 0, `${label} even point count`);
  const segments: Segment[] = [];
  for (let index = 0; index < points.length; index += 2) {
    const a = points[index];
    const b = points[index + 1];
    assert.ok(
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1e-6,
      `${label} zero-length segment ${index / 2}`,
    );
    segments.push({ a, b });
  }
  return segments;
}

function pointKey(value: Point): string {
  const round = (number: number): number => Math.round(number * 1e3) / 1e3;
  return `${round(value.x)},${round(value.y)},${round(value.z)}`;
}

function uniqueSegments(segments: Segment[]): Segment[] {
  const seen = new Map<string, Segment>();
  for (const segment of segments) {
    const a = pointKey(segment.a);
    const b = pointKey(segment.b);
    const key = a <= b ? `${a}|${b}` : `${b}|${a}`;
    if (!seen.has(key)) seen.set(key, segment);
  }
  return [...seen.values()];
}

function pointsClose(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= 1e-3 && Math.abs(a.y - b.y) <= 1e-3 && Math.abs(a.z - b.z) <= 1e-3;
}

function assertSegmentSet(
  segments: Segment[],
  expected: Array<[Point, Point]>,
  label: string,
): void {
  const unique = uniqueSegments(segments);
  assert.equal(unique.length, expected.length, `${label} unique segment count`);
  for (const [a, b] of expected) {
    const found = unique.some(segment =>
      (pointsClose(segment.a, a) && pointsClose(segment.b, b)) ||
      (pointsClose(segment.a, b) && pointsClose(segment.b, a)));
    assert.ok(found, `${label} missing segment ${pointKey(a)} -> ${pointKey(b)}`);
  }
}

function boxSegments(box: Box): Array<[Point, Point]> {
  const corners: Array<[number, number]> = [
    [box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1],
  ];
  const segments: Array<[Point, Point]> = [];
  for (let index = 0; index < corners.length; index += 1) {
    const [ax, ay] = corners[index];
    const [bx, by] = corners[(index + 1) % corners.length];
    segments.push([point(ax, ay, box.z0), point(bx, by, box.z0)]);
    segments.push([point(ax, ay, box.z1), point(bx, by, box.z1)]);
    segments.push([point(ax, ay, box.z0), point(ax, ay, box.z1)]);
  }
  segments.push([point(box.x0, box.y0, box.z0), point(box.x1, box.y1, box.z0)]);
  segments.push([point(box.x0, box.y0, box.z1), point(box.x1, box.y1, box.z1)]);
  return segments;
}

function sleeperSegments(x: number, expected: ExpectedSpatial): Array<[Point, Point]> {
  return [
    [point(x, expected.sleeperY0, expected.sleeperZ0), point(x, expected.sleeperY1, expected.sleeperZ0)],
    [point(x, expected.sleeperY0, expected.sleeperZ1), point(x, expected.sleeperY1, expected.sleeperZ1)],
    [point(x, expected.sleeperY0, expected.sleeperZ0), point(x, expected.sleeperY0, expected.sleeperZ1)],
    [point(x, expected.sleeperY1, expected.sleeperZ0), point(x, expected.sleeperY1, expected.sleeperZ1)],
  ];
}

function assertSpatial(
  primitives: Primitive[],
  expected: ExpectedSpatial,
  diagnostics: string[],
  label: string,
): void {
  assert.equal(primitives.length, 9, `${label} spatial primitive count`);
  const groups = primitives.map((primitive, index) =>
    primitiveSegments(primitive, `${label} spatial primitive ${index}`));
  assertSegmentSet(groups[0], boxSegments(expected.shell), `${label} shell`);
  assertSegmentSet(groups[1], boxSegments(expected.hole), `${label} hole`);
  assert.equal(expected.sleeperXs.length, 7, `${label} sleeper count`);
  for (let index = 0; index < expected.sleeperXs.length; index += 1) {
    assertSegmentSet(
      groups[index + 2],
      sleeperSegments(expected.sleeperXs[index], expected),
      `${label} sleeper ${index}`,
    );
  }
  assert.equal(uniqueSegments(groups.flat()).length, 56, `${label} unique spatial segments`);
  assert.ok(
    diagnostics.some(line => line.includes('watertank_spatial: sleeper_approximations=7')),
    `${label} sleeper diagnostic`,
  );
  assert.ok(
    diagnostics.some(line => line.includes('watertank_spatial: hole_approximations=1')),
    `${label} hole diagnostic`,
  );
}

test('TCH_WATERTANK real water-pump-demo frames match plan and spatial geometry', () => {
  const frames = fixtureFrames();
  assert.equal(frames.length, 2);
  const expected = new Map<string, { plan: ExpectedPlanPrimitive[]; spatial: ExpectedSpatial }>([
    ['187', { plan: PLAN_187, spatial: SPATIAL_187 }],
    ['10bd', { plan: PLAN_10BD, spatial: SPATIAL_10BD }],
  ]);
  for (const { handle, frame } of frames) {
    const want = expected.get(handle);
    assert.ok(want, `unexpected watertank frame ${handle}`);
    const target = BigInt('0x' + handle);
    const plan = readResult(decode(frame));
    assert.equal(plan.entities.length, 1, `${handle} plan entities`);
    assert.equal(plan.entities[0].handle, target, `${handle} plan handle`);
    assertPlan(plan.entities[0].primitives, want.plan, `${handle} plan`);
    assert.equal(plan.applied, 33, `${handle} plan applied`);

    const spatial = readResult(decodeView(frame, 'spatial'));
    assert.equal(spatial.entities.length, 1, `${handle} spatial entities`);
    assert.equal(spatial.entities[0].handle, target, `${handle} spatial handle`);
    assert.equal(spatial.applied, 9, `${handle} spatial applied`);
    assertSpatial(spatial.entities[0].primitives, want.spatial, spatial.diagnostics, `${handle} spatial`);
  }
});
