// Native T30 opening 2D/3D view dispatch regression tests (kinds 3-7).
//
// Fixtures are synthetic base-14 TCH_OPENING/WALL records built locally with
// BitWriter so the exact native geometry and pending diagnostics are pinned.

import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeView } from '../../../plugins/tch/src/index.ts';
import {
  decodeOpening,
  openingNative3d,
  openingPrimitives,
} from '../../../plugins/tch/src/entities/architecture/opening.ts';
import { parseWall } from '../../../plugins/tch/src/entities/architecture/wall.ts';
import type { WallData } from '../../../plugins/tch/src/entities/architecture/wall.ts';
import {
  BitWriter,
  buildRecordsFrame,
  makeRecord,
  openingWriter,
  wallWriter,
} from './vendor-plugin-fixtures.ts';

function writeText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    writer.byte(code & 0xff);
    writer.byte((code >>> 8) & 0xff);
  }
}

function writeHandle(writer: BitWriter, value: bigint): void {
  const bytes: number[] = [];
  for (let temp = value; temp > 0n; temp >>= 8n) bytes.unshift(Number(temp & 0xffn));
  writer.byte(bytes.length);
  for (const byte of bytes) writer.byte(byte);
}

interface OpeningOptions {
  position: [number, number, number];
  width: number;
  height?: number;
  thickness?: number;
  angle?: number;
  mirror?: number;
  kind?: number;
  flags?: number;
  label?: string;
  panelWidth?: number;
  topOffset?: number;
  versionExtra?: number;
  segments?: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number; bulge: number }>;
}

function writeBase6(writer: BitWriter, scale = 100): void {
  writer.byte(6);
  writer.bitDouble(scale);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

function writeOpeningFields(writer: BitWriter, text: BitWriter, options: OpeningOptions): void {
  writer.byte(5);
  writer.bitDouble(options.position[0]);
  writer.bitDouble(options.position[1]);
  writer.bitDouble(options.position[2]);
  writer.bitDouble(options.width);
  writer.bitDouble(options.thickness ?? 0.2);
  writer.bitDouble(options.height ?? 2);
  writer.bitDouble(options.angle ?? 0);
  writer.byte(options.mirror ?? 0);
  writer.byte(options.kind ?? 0);
  writer.bitDouble(0);
  writeText(text, options.label ?? '');
  writer.bitDouble(0);
  writer.bitDouble(0);
  writer.bitDouble(0);
  writer.bitShort(options.flags ?? 0);
  if (options.kind === 4) {
    writer.byte(0);
    writer.bitDouble(0);
    writer.bitDouble(0);
    writer.bitDouble(0);
    writer.bitDouble(0);
  } else if ((options.kind === 6 || options.kind === 7)) {
    writer.bitDouble(options.panelWidth ?? 0);
    if (options.kind === 6) writer.bitDouble(options.topOffset ?? 0);
  }
  writer.bitDouble(3.5);
  writer.bitDouble(0);
  writer.bitDouble(0);
  writer.bitDouble(0);
  const segments = options.segments ?? [];
  writer.bitShort(segments.length);
  for (const segment of segments) {
    writer.rawDouble(segment.x1);
    writer.rawDouble(segment.y1);
    writer.rawDouble(segment.x2);
    writer.rawDouble(segment.y2);
    writer.bitDouble(segment.bulge);
  }
  writer.bitLong(0);
  writer.bitShort(0);
  writer.pushBit(0);
  writeText(text, '');
  for (let index = 0; index < 4; index += 1) writer.bitDouble(0);
  writer.bitDouble(options.versionExtra ?? 0);
}

function writeMainHandles(
  handles: BitWriter,
  wall: bigint,
  block2d = 0n,
  block3d = 0n,
): void {
  writeHandle(handles, block2d);
  writeHandle(handles, block3d);
  writeHandle(handles, wall);
  for (let index = 0; index < 5; index += 1) writeHandle(handles, 0n);
}

function buildOpeningRecord(
  handle: bigint,
  options: OpeningOptions,
  wall: bigint,
  block2d = 0n,
  block3d = 0n,
): ReturnType<typeof makeRecord> {
  const text = new BitWriter();
  const main = new BitWriter();
  const handles = new BitWriter();
  writeBase6(main);
  writeOpeningFields(main, text, options);
  writeMainHandles(handles, wall, block2d, block3d);
  return makeRecord('TCH_OPENING', handle, main, { text, handle: handles });
}

function buildWall(handle: bigint, left = 1, right = 2): WallData {
  const reasons = new Map<string, number>();
  const record = makeRecord('TCH_WALL', handle, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left, right, height: 3,
    joins: [0, 0, 0, 0], openings: 1,
  }));
  const wall = parseWall(record, reasons);
  assert.ok(wall);
  return wall;
}

function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
}

function closePoint(point: { x: number; y: number; z: number }, expected: [number, number, number]): void {
  close(point.x, expected[0]);
  close(point.y, expected[1]);
  close(point.z, expected[2]);
}

function resultPoints(frame: ArrayBuffer, target?: bigint): Array<{ x: number; y: number; z: number }> {
  const view = new DataView(frame);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  for (let index = 0; index < diagCount; index += 1) offset += 2 + view.getUint16(offset, true);
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const keep = target === undefined || handle === target;
    const count = view.getUint32(offset, true);
    offset += 4;
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        for (let p = 0; p < pointCount; p += 1) {
          if (keep) {
            out.push({
              x: view.getFloat64(offset, true),
              y: view.getFloat64(offset + 8, true),
              z: view.getFloat64(offset + 16, true),
            });
          }
          offset += 24;
        }
      } else if (kind === 2) offset += 48;
      else if (kind === 3) offset += 32;
      else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) offset += 64;
      else if (kind === 6) offset += 104;
      else if (kind === 7) offset += 66;
      else throw new Error(`unknown primitive kind ${kind}`);
    }
  }
  return out;
}

function resultKinds(frame: ArrayBuffer, target: bigint): number[] {
  const view = new DataView(frame);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  for (let index = 0; index < diagCount; index += 1) offset += 2 + view.getUint16(offset, true);
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const kinds: number[] = [];
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      kinds.push(kind);
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4 + pointCount * 24;
      } else if (kind === 2) offset += 48;
      else if (kind === 3) offset += 32;
      else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) offset += 64;
      else if (kind === 6) offset += 104;
      else if (kind === 7) offset += 66;
    }
    if (handle === target) return kinds;
  }
  return [];
}

function resultFits(frame: ArrayBuffer, target: bigint): Array<{
  block: bigint;
  origin: { x: number; y: number; z: number };
  targetSize: { x: number; y: number; z: number };
  rotation: number;
  anchor: number;
  flags: number;
}> {
  const view = new DataView(frame);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  for (let index = 0; index < diagCount; index += 1) offset += 2 + view.getUint16(offset, true);
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  for (let entity = 0; entity < entityCount; entity += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const fits: Array<{
      block: bigint;
      origin: { x: number; y: number; z: number };
      targetSize: { x: number; y: number; z: number };
      rotation: number;
      anchor: number;
      flags: number;
    }> = [];
    for (let item = 0; item < count; item += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const pointCount = view.getUint32(offset, true);
        offset += 4 + pointCount * 24;
      } else if (kind === 2) offset += 48;
      else if (kind === 3) offset += 32;
      else if (kind === 4) {
        offset += 49;
        offset += 2 + view.getUint16(offset, true);
      } else if (kind === 5) offset += 64;
      else if (kind === 6) offset += 104;
      else if (kind === 7) {
        fits.push({
          block: view.getBigUint64(offset, true),
          origin: {
            x: view.getFloat64(offset + 8, true),
            y: view.getFloat64(offset + 16, true),
            z: view.getFloat64(offset + 24, true),
          },
          targetSize: {
            x: view.getFloat64(offset + 32, true),
            y: view.getFloat64(offset + 40, true),
            z: view.getFloat64(offset + 48, true),
          },
          rotation: view.getFloat64(offset + 56, true),
          anchor: view.getUint8(offset + 64),
          flags: view.getUint8(offset + 65),
        });
        offset += 66;
      }
    }
    if (handle === target) return fits;
  }
  return [];
}

function resultDiagnostics(frame: ArrayBuffer): string[] {
  const view = new DataView(frame);
  const count = view.getUint32(32, true);
  const decoder = new TextDecoder();
  const out: string[] = [];
  let offset = 36;
  for (let index = 0; index < count; index += 1) {
    const length = view.getUint16(offset, true);
    offset += 2;
    out.push(decoder.decode(new Uint8Array(frame, offset, length)));
    offset += length;
  }
  return out;
}

test('kind 6 decodes its extra width/offset fields and emits the native 2D door-window band', () => {
  const wallHandle = 0x700n;
  const reasons = new Map<string, number>();
  const wall = buildWall(wallHandle, 1, 2);
  const record = buildOpeningRecord(0x701n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 6, panelWidth: 0.8, topOffset: 0.5,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  close(opening.panelWidth ?? 0, 0.8);
  close(opening.topOffset ?? 0, 0.5);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [1, 1, 1, 1, 1, 2, 1]);
  const lines: Array<[number, number, number, number]> = [
    [4, -0.5, 5.2, -0.5],
    [4, 0.5, 5.2, 0.5],
    [4, -1.5, 5.2, -1.5],
    [4, 1.5, 5.2, 1.5],
  ];
  for (let index = 0; index < lines.length; index += 1) {
    const primitive = primitives[index];
    assert.equal(primitive.kind, 1);
    if (primitive.kind !== 1) return;
    assert.equal(primitive.points.length, 2);
    closePoint(primitive.points[0], [lines[index][0], lines[index][1], 0]);
    closePoint(primitive.points[1], [lines[index][2], lines[index][3], 0]);
  }
  const connector = primitives[4];
  assert.equal(connector.kind, 1);
  if (connector.kind !== 1) return;
  closePoint(connector.points[0], [5.2, -1.5, 0]);
  closePoint(connector.points[1], [5.2, 1.5, 0]);
  const arc = primitives[5];
  assert.equal(arc.kind, 2);
  if (arc.kind !== 2) return;
  close(arc.cx, 6);
  close(arc.cy, 0);
  close(arc.cz, 0);
  close(arc.radius, 0.8);
  close(arc.startAngle, Math.PI / 2);
  close(arc.sweep, Math.PI / 2);
  const radiusLine = primitives[6];
  assert.equal(radiusLine.kind, 1);
  if (radiusLine.kind !== 1) return;
  closePoint(radiusLine.points[0], [6, 0, 0]);
  closePoint(radiusLine.points[1], [6, 0.8, 0]);
  assert.equal(reasons.get('vendor.tch.opening_doorwin_symbols'), 1);
  assert.equal(reasons.get('vendor.tch.opening_native_2d_dispatch_pending'), undefined);
});

test('kind 6 mirror mode 1 mirrors the band and moves the swing arc to the left jamb', () => {
  const wallHandle = 0x702n;
  const reasons = new Map<string, number>();
  const wall = buildWall(wallHandle, 1, 2);
  const record = buildOpeningRecord(0x703n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 6, mirror: 1, panelWidth: 0.8, topOffset: 0.5,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.equal(primitives.length, 7);
  const first = primitives[0];
  assert.equal(first.kind, 1);
  if (first.kind !== 1) return;
  closePoint(first.points[0], [4.8, -0.5, 0]);
  closePoint(first.points[1], [6, -0.5, 0]);
  const connector = primitives[4];
  assert.equal(connector.kind, 1);
  if (connector.kind !== 1) return;
  closePoint(connector.points[0], [6, -1.5, 0]);
  closePoint(connector.points[1], [6, 1.5, 0]);
  const arc = primitives[5];
  assert.equal(arc.kind, 2);
  if (arc.kind !== 2) return;
  close(arc.cx, 4);
  close(arc.cy, 0);
  close(arc.radius, 0.8);
  close(arc.startAngle, 0);
  close(arc.sweep, Math.PI / 2);
});

test('kind 7 emits two door leaves as native lines and swing arcs', () => {
  const reasons = new Map<string, number>();
  const record = buildOpeningRecord(0x710n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 7, panelWidth: 0.8,
  }, 0n);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  close(opening.panelWidth ?? 0, 0.8);
  const primitives = openingPrimitives(opening, new Map(), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [0, 2, 2, 0]);
  const leftLeaf = primitives[0];
  assert.equal(leftLeaf.kind, 0);
  if (leftLeaf.kind !== 0) return;
  closePoint(leftLeaf.points[0], [4, 0, 0]);
  closePoint(leftLeaf.points[1], [4, 1.2, 0]);
  const arc1 = primitives[1];
  assert.equal(arc1.kind, 2);
  if (arc1.kind !== 2) return;
  close(arc1.cx, 4);
  close(arc1.cy, 0);
  close(arc1.radius, 1.2);
  close(arc1.startAngle, Math.PI / 2);
  close(arc1.sweep, -Math.PI / 2);
  const arc2 = primitives[2];
  assert.equal(arc2.kind, 2);
  if (arc2.kind !== 2) return;
  close(arc2.cx, 6);
  close(arc2.cy, 0);
  close(arc2.radius, 0.8);
  close(Math.abs(arc2.startAngle), Math.PI);
  close(arc2.sweep, -Math.PI / 2);
  const rightLeaf = primitives[3];
  assert.equal(rightLeaf.kind, 0);
  if (rightLeaf.kind !== 0) return;
  closePoint(rightLeaf.points[0], [6, 0.8, 0]);
  closePoint(rightLeaf.points[1], [6, 0, 0]);
  assert.equal(reasons.get('vendor.tch.opening_twodoor_symbols'), 1);
});

test('kind 7 mirror mode 3 reflects the leaves and reverses the swing sweep', () => {
  const reasons = new Map<string, number>();
  const record = buildOpeningRecord(0x711n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 7, mirror: 3, panelWidth: 0.8,
  }, 0n);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map(), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [0, 2, 2, 0]);
  const arc1 = primitives[1];
  assert.equal(arc1.kind, 2);
  if (arc1.kind !== 2) return;
  close(arc1.cx, 4);
  close(arc1.cy, 0);
  close(arc1.radius, 1.2);
  close(arc1.startAngle, -Math.PI / 2);
  close(arc1.sweep, Math.PI / 2);
  const arc2 = primitives[2];
  assert.equal(arc2.kind, 2);
  if (arc2.kind !== 2) return;
  close(arc2.cx, 6);
  close(arc2.cy, 0);
  close(arc2.radius, 0.8);
  close(Math.abs(arc2.startAngle), Math.PI);
  close(arc2.sweep, Math.PI / 2);
});

test('kind 3 draws no plan symbol and an empty bay style is explicitly unsupported', () => {
  for (const kind of [3, 4]) {
    const reasons = new Map<string, number>();
    const record = buildOpeningRecord(0x720n + BigInt(kind), {
      position: [5, 0, 0], width: 2, height: 2, thickness: 0.2, kind,
    }, 0x730n);
    const opening = decodeOpening(record, reasons);
    assert.ok(opening);
    assert.deepEqual(openingPrimitives(opening, new Map(), reasons), []);
    if (kind === 3) {
      assert.equal(reasons.get('vendor.tch.opening_arc_window_2d_no_geometry'), 1);
    } else {
      assert.equal(reasons.get('vendor.tch.opening_bay_style_unsupported'), 1);
    }
  }
});

test('kind 3 spatial without a wall streams the linear outline rectangle at z=0', () => {
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 0x730n, openingWriter({
    position: [500, 0, 0], width: 1000, thickness: 200, height: 2000,
    wall: 0n, kind: 3, block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(730n, 731n, [opening]), 'spatial');
  assert.deepEqual(resultKinds(result, 0x730n), [1]);
  const points = resultPoints(result, 0x730n);
  assert.equal(points.length, 8);
  const expected: Array<[number, number, number]> = [
    [1000, -100, 0], [1000, 100, 0],
    [1000, 100, 0], [0, 100, 0],
    [0, 100, 0], [0, -100, 0],
    [0, -100, 0], [1000, -100, 0],
  ];
  points.forEach((point, index) => closePoint(point, expected[index]));
  assert.ok(!resultDiagnostics(result).some(line => line.includes('opening_') && line.includes('pending')));
});

test('kind 3 spatial with a straight wall extrudes the straight wall opening span', () => {
  const wallHandle = 0x731n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
    joins: [0, 0, 0, 0], openings: 1,
  }));
  const handles = new BitWriter();
  const opening = makeRecord('TCH_OPENING', 0x732n, openingWriter({
    position: [5, 0, 0], width: 2, thickness: 0.2, height: 2,
    wall: wallHandle, kind: 3, block2d: 0n, block3d: 0n, handles,
  }), { handle: handles });
  const result = decodeView(buildRecordsFrame(732n, 733n, [wall, opening]), 'spatial');
  assert.deepEqual(resultKinds(result, 0x732n), [1]);
  const points = resultPoints(result, 0x732n);
  const expected: Array<[number, number, number]> = [
    [4, 0, 0], [6, 0, 0],
    [4, 0, 2], [6, 0, 2],
    [4, 0, 0], [4, 0, 2],
    [6, 0, 0], [6, 0, 2],
  ];
  assert.equal(points.length, expected.length);
  points.forEach((point, index) => closePoint(point, expected[index]));
  assert.ok(resultDiagnostics(result).some(line =>
    line.startsWith('vendor.tch.opening_frame_3d_pending: 1')));
});

test('kind 5 plan uses native wall-face and inner offsets rather than thirds of the wall', () => {
  const wallHandle = 0x740n;
  const reasons = new Map<string, number>();
  const wall = buildWall(wallHandle, 1, 2);
  const record = buildOpeningRecord(0x741n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2, kind: 5,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.equal(primitives.length, 4);
  const ys = [0.5, -0.5, 1, -2];
  primitives.forEach((primitive, index) => {
    assert.equal(primitive.kind, 1);
    if (primitive.kind !== 1) return;
    closePoint(primitive.points[0], [4, ys[index], 0]);
    closePoint(primitive.points[1], [6, ys[index], 0]);
  });
  assert.equal(reasons.get('vendor.tch.opening_band_symbols'), 1);
  assert.equal(reasons.get('vendor.tch.opening_native_2d_dispatch_pending'), undefined);
});

test('kind 5 spatial extrudes the trimmed wall centerline and keeps frame/side pending', () => {
  const wallHandle = 0x742n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
    joins: [0, 0, 0, 0], openings: 1,
  }));
  const opening = buildOpeningRecord(0x743n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2, kind: 5,
  }, wallHandle);
  const result = decodeView(buildRecordsFrame(743n, 744n, [wall, opening]), 'spatial');
  assert.deepEqual(resultKinds(result, 0x743n), [1]);
  const points = resultPoints(result, 0x743n);
  assert.equal(points.length, 8);
  const expected: Array<[number, number, number]> = [
    [4, 0, 0], [6, 0, 0],
    [4, 0, 2], [6, 0, 2],
    [4, 0, 0], [4, 0, 2],
    [6, 0, 0], [6, 0, 2],
  ];
  points.forEach((point, index) => closePoint(point, expected[index]));
  const diagnostics = resultDiagnostics(result);
  assert.ok(diagnostics.some(line => line.startsWith('vendor.tch.opening_frame_3d_pending: 1')));
  assert.ok(diagnostics.some(line => line.startsWith('vendor.tch.opening_band_window_3d_pending: 1')));
});

test('kind 6 spatial without blocks emits native fallback extrusions and swing arc', () => {
  const wallHandle = 0x750n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
    joins: [0, 0, 0, 0], openings: 1,
  }));
  const opening = buildOpeningRecord(0x751n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 6, panelWidth: 0.8, topOffset: 0.5,
  }, wallHandle);
  const result = decodeView(buildRecordsFrame(751n, 752n, [wall, opening]), 'spatial');
  assert.deepEqual(resultKinds(result, 0x751n), [1, 1, 2, 2, 1, 1]);
  const points = resultPoints(result, 0x751n);
  const upper: Array<[number, number, number]> = [
    [4, -0.5, 1.5], [5.2, -0.5, 1.5],
    [4, -0.5, 2], [5.2, -0.5, 2],
    [4, -0.5, 1.5], [4, -0.5, 2],
    [5.2, -0.5, 1.5], [5.2, -0.5, 2],
  ];
  upper.forEach((expected, index) => closePoint(points[index], expected));
  const lowerStart = points[8];
  const lowerEnd = points[9];
  closePoint(lowerStart, [4, 0.5, 1.5]);
  closePoint(lowerEnd, [5.2, 0.5, 1.5]);
  const arcVertical = points.slice(16, 20);
  closePoint(arcVertical[0], [6, 0.8, 0]);
  closePoint(arcVertical[1], [6, 0.8, 2]);
  closePoint(arcVertical[2], [5.2, 0, 0]);
  closePoint(arcVertical[3], [5.2, 0, 2]);
  const radiusLine = points.slice(20, 28);
  closePoint(radiusLine[0], [6, 0, 0]);
  closePoint(radiusLine[1], [6, 0.8, 0]);
  closePoint(radiusLine[2], [6, 0, 2]);
  closePoint(radiusLine[3], [6, 0.8, 2]);
  assert.ok(!resultDiagnostics(result).some(line =>
    line.includes('opening_3d_block_pending') || line.includes('opening_frame_3d_pending')));
});

test('kind 6 spatial with both block handles emits native fit-scaled blocks for both lines', () => {
  const wallHandle = 0x760n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], left: 1, right: 2, height: 3,
    joins: [0, 0, 0, 0], openings: 1,
  }));
  const opening = buildOpeningRecord(0x761n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 6, panelWidth: 0.8, topOffset: 0.5,
  }, wallHandle, 0x2a0n, 0x2b0n);
  const result = decodeView(buildRecordsFrame(761n, 762n, [wall, opening]), 'spatial');
  assert.equal(resultPoints(result, 0x761n).length, 0);
  assert.deepEqual(resultKinds(result, 0x761n), [7, 7]);
  const fits = resultFits(result, 0x761n);
  assert.equal(fits.length, 2);
  assert.equal(fits[0].block, 0x2b0n);
  closePoint(fits[0].origin, [4.6, 0, 1.5]);
  closePoint(fits[0].targetSize, [1.2, 0, 0.5]);
  close(fits[0].rotation, 0);
  assert.equal(fits[0].anchor, 0);
  assert.equal(fits[0].flags, 1);
  assert.equal(fits[1].block, 0x2a0n);
  closePoint(fits[1].origin, [5.6, 0, 0]);
  closePoint(fits[1].targetSize, [0.8, 0, 2]);
  close(fits[1].rotation, 0);
  assert.equal(fits[1].anchor, 0);
  assert.equal(fits[1].flags, 1);
  assert.ok(!resultDiagnostics(result).some(line =>
    line.includes('opening_3d_block_pending')));
});

test('kind 7 spatial with block3d emits the primary leaf fit block and reports the missing leaf', () => {
  const opening = buildOpeningRecord(0x770n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 7, panelWidth: 0.8,
  }, 0n, 0n, 0x2b0n);
  const result = decodeView(buildRecordsFrame(770n, 771n, [opening]), 'spatial');
  assert.equal(resultPoints(result, 0x770n).length, 0);
  assert.deepEqual(resultKinds(result, 0x770n), [7]);
  const fits = resultFits(result, 0x770n);
  assert.equal(fits.length, 1);
  assert.equal(fits[0].block, 0x2b0n);
  closePoint(fits[0].origin, [4.6, 0, 0]);
  closePoint(fits[0].targetSize, [1.2, 0, 2]);
  assert.equal(fits[0].anchor, 0);
  assert.equal(fits[0].flags, 1);
  assert.ok(resultDiagnostics(result).some(line =>
    line.startsWith('vendor.tch.opening_two_door_block_missing: 1')));
});

test('kind 7 spatial without blocks reports the missing source blocks explicitly', () => {
  const opening = buildOpeningRecord(0x771n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 0.2,
    kind: 7, panelWidth: 0.8,
  }, 0n);
  const result = decodeView(buildRecordsFrame(771n, 772n, [opening]), 'spatial');
  assert.equal(resultPoints(result, 0x771n).length, 0);
  assert.ok(resultDiagnostics(result).some(line =>
    line.startsWith('vendor.tch.opening_two_door_block_missing: 1')));
});

test('openingNative3d rejects zero-height openings and unknown dedicated kinds', () => {
  const zero = openingNative3d({
    position: { x: 0, y: 0, z: 0 }, width: 1, height: 0, angle: 0,
    thickness: 0.2, kind: 6, mirror: 0,
  }, undefined);
  assert.deepEqual(zero.primitives, []);
  assert.deepEqual(zero.pending, []);
  const unknown = openingNative3d({
    position: { x: 0, y: 0, z: 0 }, width: 1, height: 1, angle: 0,
    thickness: 0.2, kind: 9, mirror: 0,
  }, undefined);
  assert.deepEqual(unknown.primitives, []);
  assert.deepEqual(unknown.pending, ['opening_native_dispatch_unsupported']);
});
