// Native T30 V1.0 2D fixed-view geometry regression tests for TCH_WATERTANK.
// Expected primitive sequences come from the real T30 exploded 2D view dump
// for the generated base-14 fixtures (MODE 2D).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decode } from '../../../plugins/tch/src/index.ts';
import { waterTankPrimitives, type WaterTankData } from '../../../plugins/tch/src/entities/water/watertank.ts';
import { waterTankFromRow } from '../../../plugins/tch/src/semantics/domains/water.ts';

const generatedDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../plugins/tch/fixtures/generated',
);

type Expected = Array<Array<string | number>>;
interface Primitive { kind: number; points?: Array<{ x: number; y: number; z: number }>; cx?: number; cy?: number; cz?: number; radius?: number; startAngle?: number; sweep?: number }
interface Parsed { applied: number; diagnostics: string[]; primitives: Primitive[] }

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
  const primitives: Primitive[] = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    for (let index = 0; index < count; index += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        const points = [];
        for (let point = 0; point < pointCount; point += 1) {
          points.push({ x: view.getFloat64(offset, true), y: view.getFloat64(offset + 8, true), z: view.getFloat64(offset + 16, true) });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else if (kind === 2) {
        primitives.push({
          kind, cx: view.getFloat64(offset, true), cy: view.getFloat64(offset + 8, true), cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true), startAngle: view.getFloat64(offset + 32, true), sweep: view.getFloat64(offset + 40, true),
        });
        offset += 48;
      } else if (kind === 3) {
        primitives.push({ kind, cx: view.getFloat64(offset, true), cy: view.getFloat64(offset + 8, true), cz: view.getFloat64(offset + 16, true), radius: view.getFloat64(offset + 24, true) });
        offset += 32;
      } else {
        throw new Error('unexpected watertank primitive kind ' + kind);
      }
    }
  }
  return { applied: view.getUint32(28, true), diagnostics, primitives };
}

function fixtureFrames(file: string): ArrayBuffer[] {
  const frames: ArrayBuffer[] = [];
  for (const line of fs.readFileSync(path.join(generatedDir, file), 'utf8').split('\n')) {
    if (!line.startsWith('SYMFRAME TCH_WATERTANK ')) continue;
    const bytes = Buffer.from(line.split(' ')[3], 'hex');
    frames.push(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }
  return frames;
}

function canonical(primitive: Primitive): Array<string | number> {
  if (primitive.kind === 0) {
    const flat: number[] = [];
    for (const point of primitive.points ?? []) flat.push(point.x, point.y);
    return [flat.length === 4 ? 'l' : 'p', ...flat];
  }
  if (primitive.kind === 3) return ['c', primitive.cx ?? 0, primitive.cy ?? 0, primitive.radius ?? 0];
  return ['a', primitive.cx ?? 0, primitive.cy ?? 0, primitive.radius ?? 0, primitive.startAngle ?? 0, primitive.sweep ?? 0];
}

function closeNumber(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1e-3, `${label}: ${actual} != ${expected}`);
}

function assertGeometry(actual: Primitive[], expected: Expected, label: string): void {
  assert.equal(actual.length, expected.length, `${label} primitive count`);
  for (let index = 0; index < expected.length; index += 1) {
    const got = canonical(actual[index]);
    const want = expected[index];
    assert.equal(got.length, want.length, `${label} primitive ${index} arity`);
    assert.equal(got[0], want[0], `${label} primitive ${index} kind`);
    for (let value = 1; value < want.length; value += 1) {
      closeNumber(got[value] as number, want[value] as number, `${label} primitive ${index} value ${value}`);
    }
  }
}

function fixturePrimitives(file: string, entity: number): { parsed: Parsed; primitives: Primitive[] } {
  const frame = fixtureFrames(file)[entity];
  assert.ok(frame, `${file} entity ${entity}`);
  const parsed = readResult(decode(frame));
  return { parsed, primitives: parsed.primitives };
}

const VIEWS: Expected[][] = [
  [
    ['p',-1500.0,-1000.0,1500.0,-1000.0,1500.0,1000.0,-1500.0,1000.0,-1500.0,-1000.0],
    ['p',600.0,600.0,1400.0,600.0,1400.0,1400.0,600.0,1400.0,600.0,600.0],
    ['l',600.0,600.0,800.0,1200.0],
    ['l',1400.0,1400.0,800.0,1200.0],
    ['p',-1550.0,900.0,1550.0,900.0,1550.0,1100.0,-1550.0,1100.0,-1550.0,900.0],
    ['p',-1550.0,-100.0,1550.0,-100.0,1550.0,100.0,-1550.0,100.0,-1550.0,-100.0],
    ['p',-1550.0,-1100.0,1550.0,-1100.0,1550.0,-900.0,-1550.0,-900.0,-1550.0,-1100.0],
  ],
  [
    ['p',3500.0,-1250.0,6500.0,-1250.0,6500.0,1250.0,3500.0,1250.0,3500.0,-1250.0],
    ['l',3500.0,750.0,6500.0,750.0],
    ['l',5200.0,700.0,4800.0,700.0],
    ['l',5100.0,650.0,4900.0,650.0],
    ['l',5050.0,600.0,4950.0,600.0],
    ['l',3500.0,-750.0,6500.0,-750.0],
    ['l',5200.0,-800.0,4800.0,-800.0],
    ['l',5100.0,-850.0,4900.0,-850.0],
    ['l',5050.0,-900.0,4950.0,-900.0],
    ['p',5600.0,1250.0,6400.0,1250.0,6400.0,1350.0,5600.0,1350.0,5600.0,1250.0],
    ['p',3450.0,-1350.0,6550.0,-1350.0,6550.0,-1250.0,3450.0,-1250.0,3450.0,-1350.0],
  ],
  [
    ['p',9000.0,-1250.0,11000.0,-1250.0,11000.0,1250.0,9000.0,1250.0,9000.0,-1250.0],
    ['l',9000.0,750.0,11000.0,750.0],
    ['l',10200.0,700.0,9800.0,700.0],
    ['l',10100.0,650.0,9900.0,650.0],
    ['l',10050.0,600.0,9950.0,600.0],
    ['l',9000.0,-750.0,11000.0,-750.0],
    ['l',10200.0,-800.0,9800.0,-800.0],
    ['l',10100.0,-850.0,9900.0,-850.0],
    ['l',10050.0,-900.0,9950.0,-900.0],
    ['p',8600.0,1250.0,9400.0,1250.0,9400.0,1350.0,8600.0,1350.0,8600.0,1250.0],
    ['p',8900.0,-1350.0,9100.0,-1350.0,9100.0,-1250.0,8900.0,-1250.0,8900.0,-1350.0],
    ['p',9900.0,-1350.0,10100.0,-1350.0,10100.0,-1250.0,9900.0,-1250.0,9900.0,-1350.0],
    ['p',10900.0,-1350.0,11100.0,-1350.0,11100.0,-1250.0,10900.0,-1250.0,10900.0,-1350.0],
  ],
  [
    ['c',15000.0,0.0,1500.0],
    ['c',16000.0,1000.0,400.0],
  ],
];
const INLET_PLAN: Expected[][] = [
  [
    ['p',-1500.0,-1000.0,1500.0,-1000.0,1500.0,1000.0,-1500.0,1000.0,-1500.0,-1000.0],
    ['c',800.0,200.0,50.0],
    ['c',800.0,800.0,50.0],
    ['l',840.0,230.0,960.0,320.0],
    ['l',1120.0,440.0,1200.0,500.0],
    ['l',990.0,280.0,930.0,360.0],
    ['l',1150.0,400.0,1090.0,480.0],
    ['l',990.0,280.0,1090.0,480.0],
    ['l',930.0,360.0,1150.0,400.0],
    ['l',840.0,830.0,960.0,920.0],
    ['l',1120.0,1040.0,1200.0,1100.0],
    ['l',990.0,880.0,930.0,960.0],
    ['l',1150.0,1000.0,1090.0,1080.0],
    ['l',990.0,880.0,1090.0,1080.0],
    ['l',930.0,960.0,1150.0,1000.0],
    ['c',300.0,200.0,50.0],
    ['c',300.0,800.0,50.0],
    ['l',300.0,250.0,300.0,500.0],
    ['l',300.0,700.0,300.0,800.0],
    ['l',350.0,500.0,250.0,500.0],
    ['l',350.0,700.0,250.0,700.0],
    ['l',350.0,500.0,250.0,700.0],
    ['l',250.0,500.0,350.0,700.0],
    ['p',600.0,600.0,1400.0,600.0,1400.0,1400.0,600.0,1400.0,600.0,600.0],
    ['l',600.0,600.0,800.0,1200.0],
    ['l',1400.0,1400.0,800.0,1200.0],
    ['p',-1550.0,900.0,1550.0,900.0,1550.0,1100.0,-1550.0,1100.0,-1550.0,900.0],
    ['p',-1550.0,-100.0,1550.0,-100.0,1550.0,100.0,-1550.0,100.0,-1550.0,-100.0],
    ['p',-1550.0,-1100.0,1550.0,-1100.0,1550.0,-900.0,-1550.0,-900.0,-1550.0,-1100.0],
  ],
];
const TYPE2: Expected[][] = [
  [
    ['p',-1250.0,-1500.0,1250.0,-1500.0,1250.0,1500.0,-1250.0,1500.0,-1250.0,-1500.0],
    ['c',1000.0,1000.0,400.0],
    ['p',-825.0,-1200.0,-425.0,-1200.0,-425.0,1200.0,-825.0,1200.0,-825.0,-1200.0],
    ['p',425.0,-1200.0,825.0,-1200.0,825.0,1200.0,425.0,1200.0,425.0,-1200.0],
  ],
  [
    ['l',3750.0,1500.0,6250.0,1500.0],
    ['l',3750.0,-1500.0,6250.0,-1500.0],
    ['a',7350.0,0.0,3900.0,2.7468,0.78958],
    ['a',2650.0,0.0,3900.0,5.88839,0.78958],
    ['p',5600.0,1500.0,6400.0,1500.0,6400.0,1600.0,5600.0,1600.0,5600.0,1500.0],
    ['p',4175.0,-2500.0,4575.0,-2500.0,4575.0,-500.0,4175.0,-500.0,4175.0,-2500.0],
    ['p',5425.0,-2500.0,5825.0,-2500.0,5825.0,-500.0,5425.0,-500.0,5425.0,-2500.0],
  ],
  [
    ['c',10000.0,0.0,1500.0],
    ['p',9600.0,1500.0,10400.0,1500.0,10400.0,1600.0,9600.0,1600.0,9600.0,1500.0],
    ['l',8939.33983,-1060.66017,8939.33983,-3060.66017],
    ['l',11060.66017,-1060.66017,11060.66017,-3060.66017],
    ['l',11060.66017,-3060.66017,8939.33983,-3060.66017],
  ],
];
const SHAPE0: Expected[][] = [
  [
    ['l',3500.0,1250.0,3500.0,-1250.0],
    ['l',6500.0,1250.0,6500.0,-1250.0],
    ['a',5000.0,-2350.0,3900.0,1.17601,0.78958],
    ['a',5000.0,2350.0,3900.0,4.3176,0.78958],
    ['p',4950.0,-3550.0,5050.0,-3550.0,5050.0,-1550.0,4950.0,-1550.0,4950.0,-3550.0],
    ['p',3500.0,-3550.0,3600.0,-3550.0,3600.0,-1250.0,3500.0,-1250.0,3500.0,-3550.0],
    ['p',6400.0,-3550.0,6500.0,-3550.0,6500.0,-1250.0,6400.0,-1250.0,6400.0,-3550.0],
  ],
  [
    ['l',8500.0,1250.0,8500.0,-1250.0],
    ['l',11500.0,1250.0,11500.0,-1250.0],
    ['a',10000.0,-2350.0,3900.0,1.17601,0.78958],
    ['a',10000.0,2350.0,3900.0,4.3176,0.78958],
    ['p',9950.0,-3550.0,10050.0,-3550.0,10050.0,-1550.0,9950.0,-1550.0,9950.0,-3550.0],
    ['p',8500.0,-3550.0,8600.0,-3550.0,8600.0,-1250.0,8500.0,-1250.0,8500.0,-3550.0],
    ['p',11400.0,-3550.0,11500.0,-3550.0,11500.0,-1250.0,11400.0,-1250.0,11400.0,-3550.0],
  ],
];
const HOLERECT_PLAN: Expected[][] = [
  [
    ['p',-1500.0,-1000.0,1500.0,-1000.0,1500.0,1000.0,-1500.0,1000.0,-1500.0,-1000.0],
    ['c',1000.0,1000.0,400.0],
    ['p',-1550.0,900.0,1550.0,900.0,1550.0,1100.0,-1550.0,1100.0,-1550.0,900.0],
    ['p',-1550.0,-100.0,1550.0,-100.0,1550.0,100.0,-1550.0,100.0,-1550.0,-100.0],
    ['p',-1550.0,-1100.0,1550.0,-1100.0,1550.0,-900.0,-1550.0,-900.0,-1550.0,-1100.0],
  ],
];
const SLEEPER1: Expected[][] = [
  [
    ['p',-1500.0,-1000.0,1500.0,-1000.0,1500.0,1000.0,-1500.0,1000.0,-1500.0,-1000.0],
    ['p',600.0,600.0,1400.0,600.0,1400.0,1400.0,600.0,1400.0,600.0,600.0],
    ['l',600.0,600.0,800.0,1200.0],
    ['l',1400.0,1400.0,800.0,1200.0],
    ['p',-1400.0,-1050.0,-1400.0,1050.0,-1600.0,1050.0,-1600.0,-1050.0,-1400.0,-1050.0],
    ['p',100.0,-1050.0,100.0,1050.0,-100.0,1050.0,-100.0,-1050.0,100.0,-1050.0],
    ['p',1600.0,-1050.0,1600.0,1050.0,1400.0,1050.0,1400.0,-1050.0,1600.0,-1050.0],
  ],
  [
    ['p',3500.0,-1250.0,6500.0,-1250.0,6500.0,1250.0,3500.0,1250.0,3500.0,-1250.0],
    ['l',3500.0,750.0,6500.0,750.0],
    ['l',5200.0,700.0,4800.0,700.0],
    ['l',5100.0,650.0,4900.0,650.0],
    ['l',5050.0,600.0,4950.0,600.0],
    ['l',3500.0,-750.0,6500.0,-750.0],
    ['l',5200.0,-800.0,4800.0,-800.0],
    ['l',5100.0,-850.0,4900.0,-850.0],
    ['l',5050.0,-900.0,4950.0,-900.0],
    ['p',5600.0,1250.0,6400.0,1250.0,6400.0,1350.0,5600.0,1350.0,5600.0,1250.0],
    ['p',3400.0,-1350.0,3600.0,-1350.0,3600.0,-1250.0,3400.0,-1250.0,3400.0,-1350.0],
    ['p',4900.0,-1350.0,5100.0,-1350.0,5100.0,-1250.0,4900.0,-1250.0,4900.0,-1350.0],
    ['p',6400.0,-1350.0,6600.0,-1350.0,6600.0,-1250.0,6400.0,-1250.0,6400.0,-1350.0],
  ],
  [
    ['p',9000.0,-1250.0,11000.0,-1250.0,11000.0,1250.0,9000.0,1250.0,9000.0,-1250.0],
    ['l',9000.0,750.0,11000.0,750.0],
    ['l',10200.0,700.0,9800.0,700.0],
    ['l',10100.0,650.0,9900.0,650.0],
    ['l',10050.0,600.0,9950.0,600.0],
    ['l',9000.0,-750.0,11000.0,-750.0],
    ['l',10200.0,-800.0,9800.0,-800.0],
    ['l',10100.0,-850.0,9900.0,-850.0],
    ['l',10050.0,-900.0,9950.0,-900.0],
    ['p',8600.0,1250.0,9400.0,1250.0,9400.0,1350.0,8600.0,1350.0,8600.0,1250.0],
    ['p',8950.0,-1350.0,11050.0,-1350.0,11050.0,-1250.0,8950.0,-1250.0,8950.0,-1350.0],
  ],
  [
    ['c',15000.0,0.0,1500.0],
    ['c',16000.0,1000.0,400.0],
  ],
];
const ROT: Expected[][] = [
  [
    ['p',-799.03811,-1616.0254,1799.03811,-116.0254,799.03811,1616.0254,-1799.03811,116.0254,-799.03811,-1616.0254],
    ['p',853.58984,453.58984,1546.41016,853.58984,1146.41016,1546.41016,453.58984,1146.41016,853.58984,453.58984],
    ['l',853.58984,453.58984,726.79492,1073.20508],
    ['l',1146.41016,1546.41016,726.79492,1073.20508],
    ['p',-1792.33938,4.42286,892.33938,1554.42286,792.33938,1727.62794,-1892.33938,177.62794,-1792.33938,4.42286],
    ['p',-1292.33938,-861.60254,1392.33938,688.39746,1292.33938,861.60254,-1392.33938,-688.39746,-1292.33938,-861.60254],
    ['p',-792.33938,-1727.62794,1892.33938,-177.62794,1792.33938,-4.42286,-892.33938,-1554.42286,-792.33938,-1727.62794],
  ],
  [
    ['p',4325.96189,-1832.53175,6924.03811,-332.53175,5674.03811,1832.53175,3075.96189,332.53175,4325.96189,-1832.53175],
    ['l',3325.96189,-100.48095,5924.03811,1399.51905],
    ['l',4823.20508,706.21778,4476.79492,506.21778],
    ['l',4761.60254,612.91651,4588.39746,512.91651],
    ['l',4743.30127,544.61524,4656.69873,494.61524],
    ['l',4075.96189,-1399.51905,6674.03811,100.48095],
    ['l',5573.20508,-592.82032,5226.79492,-792.82032],
    ['l',5511.60254,-686.12159,5338.39746,-786.12159],
    ['l',5493.30127,-754.42286,5406.69873,-804.42286],
    ['p',5211.60254,1565.54446,5904.42286,1965.54446,5854.42286,2052.147,5161.60254,1652.147,5211.60254,1565.54446],
    ['p',4332.66062,-1944.1343,7017.33938,-394.1343,6967.33938,-307.53175,4282.66062,-1857.53175,4332.66062,-1944.1343],
  ],
  [
    ['p',9758.9746,-1582.53175,11491.0254,-582.53175,10241.0254,1582.53175,8508.9746,582.53175,9758.9746,-1582.53175],
    ['l',8758.9746,149.51905,10491.0254,1149.51905],
    ['l',9823.20508,706.21778,9476.79492,506.21778],
    ['l',9761.60254,612.91651,9588.39746,512.91651],
    ['l',9743.30127,544.61524,9656.69873,494.61524],
    ['l',9508.9746,-1149.51905,11241.0254,-149.51905],
    ['l',10573.20508,-592.82032,10226.79492,-792.82032],
    ['l',10511.60254,-686.12159,10338.39746,-786.12159],
    ['l',10493.30127,-754.42286,10406.69873,-804.42286],
    ['p',8711.60254,699.51905,9404.42286,1099.51905,9354.42286,1186.12159,8661.60254,786.12159,8711.60254,699.51905],
    ['p',9722.37206,-1719.1343,9895.57714,-1619.1343,9845.57714,-1532.53175,9672.37206,-1632.53175,9722.37206,-1719.1343],
    ['p',10588.39746,-1219.1343,10761.60254,-1119.1343,10711.60254,-1032.53175,10538.39746,-1132.53175,10588.39746,-1219.1343],
    ['p',11454.42286,-719.1343,11627.62794,-619.1343,11577.62794,-532.53175,11404.42286,-632.53175,11454.42286,-719.1343],
  ],
  [
    ['c',15000.0,0.0,1500.0],
    ['c',16000.0,1000.0,400.0],
  ],
];


function baseTank(overrides: Partial<WaterTankData> = {}): WaterTankData {
  return {
    points: [
      { x: 0, y: 0, z: 0 }, { x: 1000, y: 1000, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 },
    ],
    version: 1, scale: 100, shapeType: 1, showType: 0,
    sleeperNum: 3, sleeperOrientation: 0, holeRect: false,
    bools: [true, true],
    dimensions: {
      highLine: 2, lowLine: 0.5, holeWidth: 0.8, sleeperWidth: 0.1,
      height: 2.5, length: 3, width: 2, rotation: 0,
      overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0.2,
    },
    ...overrides,
  };
}

test('TCH_WATERTANK views fixture matches native T30 2D plan, section and circle geometry', () => {
  const frames = fixtureFrames('base14_watertank_views.frames.txt');
  assert.equal(frames.length, 4);
  for (let index = 0; index < frames.length; index += 1) {
    const parsed = readResult(decode(frames[index]));
    assertGeometry(parsed.primitives, VIEWS[index], `views[${index}]`);
    assert.ok(!parsed.diagnostics.some(line => line.startsWith('vendor.tch.watertank_')), `views[${index}] pending diagnostic`);
  }
});

test('TCH_WATERTANK inlets fixture draws native plan inlets and keeps sections free of inlet symbols', () => {
  const frames = fixtureFrames('base14_watertank_inlets.frames.txt');
  assert.equal(frames.length, 4);
  const plan = readResult(decode(frames[0]));
  assertGeometry(plan.primitives, INLET_PLAN[0], 'inlets plan');
  // waterInEle is zero and the overfall line stays inside the plan rectangle,
  // so the section views contain only their outline/levels/hole/sleepers.
  for (const index of [1, 2, 3]) {
    const parsed = readResult(decode(frames[index]));
    assertGeometry(parsed.primitives, VIEWS[index], `inlets view[${index}]`);
  }
});

test('TCH_WATERTANK shapeType 2 and shapeType 0 fixtures match native lines, arcs and supports', () => {
  const type2 = fixtureFrames('base14_watertank_type2.frames.txt');
  assert.equal(type2.length, 3);
  for (let index = 0; index < type2.length; index += 1) {
    assertGeometry(readResult(decode(type2[index])).primitives, TYPE2[index], `type2[${index}]`);
  }
  const shape0 = fixtureFrames('base14_watertank_shape0_sect.frames.txt');
  assert.equal(shape0.length, 2);
  for (let index = 0; index < shape0.length; index += 1) {
    assertGeometry(readResult(decode(shape0[index])).primitives, SHAPE0[index], `shape0[${index}]`);
  }
});

test('TCH_WATERTANK holeRect and sleeper-orientation fixtures match native branching', () => {
  const holerect = fixtureFrames('base14_watertank_holerect.frames.txt');
  assertGeometry(readResult(decode(holerect[0])).primitives, HOLERECT_PLAN[0], 'holerect plan');
  for (const index of [1, 2, 3]) {
    assertGeometry(readResult(decode(holerect[index])).primitives, VIEWS[index], `holerect view[${index}]`);
  }
  const sleeper1 = fixtureFrames('base14_watertank_sleeper1.frames.txt');
  assert.equal(sleeper1.length, 4);
  for (let index = 0; index < sleeper1.length; index += 1) {
    assertGeometry(readResult(decode(sleeper1[index])).primitives, SLEEPER1[index], `sleeper1[${index}]`);
  }
});

test('TCH_WATERTANK rotated fixture matches native rotation of holes, levels, sleepers and symbols', () => {
  const rotated = fixtureFrames('base14_watertank_rot.frames.txt');
  assert.equal(rotated.length, 4);
  for (let index = 0; index < rotated.length; index += 1) {
    assertGeometry(readResult(decode(rotated[index])).primitives, ROT[index], `rot[${index}]`);
  }
});

test('TCH_WATERTANK diagnostics and SLEEPER_LEN override', () => {
  const reasons = new Map<string, number>();
  const data = baseTank();
  const primitives = waterTankPrimitives(data, reasons);
  assert.equal(primitives.length, 7);
  assert.equal(reasons.size, 0);

  const overrideReasons = new Map<string, number>();
  const overridden = waterTankPrimitives(baseTank({ sleeperLen: 5 }), overrideReasons);
  assert.equal(overridden.length, 7);
  assert.equal(overrideReasons.size, 0);
  const sleeper = overridden[4];
  assert.equal(sleeper.kind, 0);
  const xs = (sleeper.points ?? []).map(point => point.x);
  assert.ok(Math.abs(Math.min(...xs) + 2500) < 1e-6);
  assert.ok(Math.abs(Math.max(...xs) - 2500) < 1e-6);

  const badViewReasons = new Map<string, number>();
  assert.deepEqual(waterTankPrimitives(baseTank({ showType: 9 }), badViewReasons), []);
  assert.equal(badViewReasons.get('vendor.tch.watertank_view_unsupported'), 1);

  const badGeometryReasons = new Map<string, number>();
  const badPoints = baseTank().points.map((point, index) => index === 0 ? { x: Number.NaN, y: 0, z: 0 } : point);
  assert.deepEqual(waterTankPrimitives(baseTank({ points: badPoints }), badGeometryReasons), []);
  assert.equal(badGeometryReasons.get('vendor.tch.watertank_geometry_invalid'), 1);
});

test('TCH_WATERTANK sleeperLen survives semantics row restore', () => {
  const row = {
    status: 'ok', class: 'TCH_WATERTANK', units: { scale: 100 }, refs: [],
    params: {
      points: Array.from({ length: 7 }, () => [0, 0, 0]),
      version: 1, shapeType: 1, showType: 0,
      sleeperNum: 2, sleeperOrientation: 0, holeRect: false,
      sleeperLen: 5, bools: [false, true],
      dimensions: {
        highLine: 0, lowLine: 0, holeWidth: 0, sleeperWidth: 0.1,
        height: 2, length: 3, width: 2, rotation: 0,
        overfallEle: 0, rushEle: 0, waterInEle: 0, spare: 0.2,
      },
    },
  } as never;
  const restored = waterTankFromRow(row);
  assert.ok(restored);
  assert.equal(restored.sleeperLen, 5);
  const invalid = waterTankFromRow({
    ...(row as Record<string, unknown>),
    params: { ...((row as { params: Record<string, unknown> }).params), sleeperLen: 'bad' },
  } as never);
  assert.equal(invalid, null);
});
