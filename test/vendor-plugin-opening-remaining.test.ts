// Remaining native T30 opening branches: bay windows (kind 4) and arc windows
// (kind 3) on straight and curved walls.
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
import { openingFromRow, openingSemantics } from '../../../plugins/tch/src/semantics/domains/architecture.ts';
import {
  BitWriter,
  buildRecordsFrame,
  makeRecord,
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
  bayStyle?: number;
  bayDepth?: number;
  bayWidth?: number;
  bayAux?: number;
  bayRadius?: number;
  slabThickness?: number;
  frameSizeX?: number;
  frameSizeY?: number;
  modeFlags?: number;
  versionExtra?: number;
}

function writeOpeningFields(writer: BitWriter, text: BitWriter, options: OpeningOptions): void {
  writer.byte(5);
  writer.bitDouble(options.position[0]);
  writer.bitDouble(options.position[1]);
  writer.bitDouble(options.position[2]);
  writer.bitDouble(options.width);
  writer.bitDouble(options.thickness ?? 200);
  writer.bitDouble(options.height ?? 2000);
  writer.bitDouble(options.angle ?? 0);
  writer.byte(options.mirror ?? 0);
  writer.byte(options.kind ?? 4);
  writer.bitDouble(0);
  writeText(text, options.label ?? '');
  writer.bitDouble(0);
  writer.bitDouble(0);
  writer.bitDouble(0);
  writer.bitShort(options.flags ?? 0);
  if ((options.kind ?? 4) === 4) {
    writer.byte(options.bayStyle ?? 4);
    writer.bitDouble(options.bayDepth ?? 600);
    writer.bitDouble(options.bayWidth ?? 900);
    writer.bitDouble(options.bayAux ?? 120);
    writer.bitDouble(options.bayRadius ?? 120);
  }
  writer.bitDouble(3.5);
  writer.bitDouble(options.slabThickness ?? 0);
  writer.bitDouble(options.frameSizeX ?? 0);
  writer.bitDouble(options.frameSizeY ?? 0);
  writer.bitShort(0);
  writer.bitLong(options.modeFlags ?? 0);
  writer.bitShort(0);
  writer.pushBit(0);
  writeText(text, '');
  for (let index = 0; index < 4; index += 1) writer.bitDouble(0);
  writer.bitDouble(options.versionExtra ?? 0);
}

function buildOpeningRecord(handle: bigint, options: OpeningOptions, wall: bigint): ReturnType<typeof makeRecord> {
  const text = new BitWriter();
  const main = new BitWriter();
  const handles = new BitWriter();
  main.byte(6);
  main.bitDouble(150);
  main.bitDouble(0);
  main.byte(0);
  main.bitLong(0);
  writeOpeningFields(main, text, options);
  writeHandle(handles, 0n);
  writeHandle(handles, 0n);
  writeHandle(handles, wall);
  for (let index = 0; index < 5; index += 1) writeHandle(handles, 0n);
  return makeRecord('TCH_OPENING', handle, main, { text, handle: handles });
}

function readWall(handle: bigint, options: {
  start: [number, number, number];
  end: [number, number, number];
  angle?: number;
  left: number;
  right: number;
  flags?: number;
  insulation?: number;
}): WallData {
  const reasons = new Map<string, number>();
  const wall = parseWall(makeRecord('TCH_WALL', handle, wallWriter({
    ...options, height: 3000, joins: [0, 0, 0, 0], openings: 0,
  })), reasons);
  assert.ok(wall);
  return wall;
}

function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-6, `expected ${expected}, got ${actual}`);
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
    }
    if (handle === target) return kinds;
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

test('kind 4 decodes the bay style object, frame sizes and mode flags and round-trips them', () => {
  const reasons = new Map<string, number>();
  const record = buildOpeningRecord(0x801n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 4, bayDepth: 600, bayWidth: 900, bayAux: 120,
    bayRadius: 120, slabThickness: 100, frameSizeX: 40, frameSizeY: 40,
    modeFlags: 6, versionExtra: 100,
  }, 0n);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  assert.equal(opening.bayStyle, 4);
  close(opening.bayDepth ?? 0, 600);
  close(opening.bayWidth ?? 0, 900);
  close(opening.bayAux ?? 0, 120);
  close(opening.bayRadius ?? 0, 120);
  close(opening.slabThickness ?? 0, 100);
  close(opening.frameSizeX ?? 0, 40);
  close(opening.frameSizeY ?? 0, 40);
  close(opening.versionExtra ?? 0, 100);
  assert.equal(opening.modeFlags, 6);
  const extracted = openingSemantics(record, reasons);
  assert.ok(extracted);
  assert.deepEqual(extracted.params.bay, {
    style: 4, depth: 600, width: 900, aux: 120, radius: 120,
  });
  assert.equal(extracted.params.modeFlags, 6);
  assert.equal(extracted.params.slabThickness, 100);
  assert.equal(extracted.params.frameSizeX, 40);
  assert.equal(extracted.params.frameSizeY, 40);
  assert.equal(extracted.params.versionExtra, 100);
  const restored = openingFromRow({
    kind: 'tch', class: 'TCH_OPENING', schema: 1, status: 'ok', diagnostics: [],
    source: { dwg_version: 1027, tch_base: 6, class_version: 5 },
    units: { name: 'mm', scale: 100 }, attributes: [], refs: [],
    params: extracted.params,
  } as never);
  assert.ok(restored);
  assert.equal(restored.bayStyle, 4);
  close(restored.bayDepth ?? 0, 600);
  close(restored.slabThickness ?? 0, 100);
  close(restored.frameSizeX ?? 0, 40);
  close(restored.frameSizeY ?? 0, 40);
  assert.equal(restored.modeFlags, 6);
  close(restored.versionExtra ?? 0, 100);
});

test('kind 4 style 4 plan draws the three nested native bay outlines', () => {
  const wallHandle = 0x810n;
  const reasons = new Map<string, number>();
  const wall = readWall(wallHandle, { start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200 });
  const record = buildOpeningRecord(0x811n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 4, bayDepth: 600, bayWidth: 900, bayAux: 120, bayRadius: 120,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [0, 0, 0]);
  const expected = [
    [[5500, 150], [5500, 630], [4500, 630], [4500, 150]],
    [[5540, 150], [5540, 670], [4460, 670], [4460, 150]],
    [[5620, 150], [5620, 750], [4380, 750], [4380, 150]],
  ];
  primitives.forEach((primitive, index) => {
    assert.equal(primitive.kind, 0);
    if (primitive.kind !== 0) return;
    assert.equal(primitive.points.length, 4);
    primitive.points.forEach((point, vertex) => {
      closePoint(point, [expected[index][vertex][0], expected[index][vertex][1], 0]);
    });
  });
  assert.equal(reasons.get('vendor.tch.opening_bay_symbols'), 1);
});

test('kind 4 style 4 side flags change the front outline and keep insulation offsets', () => {
  const reasons = new Map<string, number>();
  const wallHandle = 0x820n;
  const wall = readWall(wallHandle, { start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200 });
  const record = buildOpeningRecord(0x821n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 4, bayDepth: 600, bayRadius: 120, modeFlags: 2 | 4,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [0, 0, 0]);
  const first = primitives[0];
  assert.equal(first.kind, 0);
  if (first.kind !== 0) return;
  assert.equal(first.points.length, 2);
  closePoint(first.points[0], [5500, 630, 0]);
  closePoint(first.points[1], [4500, 630, 0]);
});

test('kind 4 includes the wall-side insulation thickness in its bay offset and depth', () => {
  const reasons = new Map<string, number>();
  const wallHandle = 0x825n;
  const wall = readWall(wallHandle, {
    start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200,
    flags: 0x22, insulation: 80.080000001,
  });
  const record = buildOpeningRecord(0x826n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 4, bayDepth: 600, bayWidth: 900, bayAux: 120, bayRadius: 120,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.equal(primitives.length, 3);
  const first = primitives[0];
  assert.equal(first.kind, 0);
  if (first.kind !== 0) return;
  const expected: Array<[number, number]> = [[5500, 110], [5500, 590], [4500, 590], [4500, 110]];
  first.points.forEach((point, index) => {
    closePoint(point, [expected[index][0], expected[index][1], 0]);
  });
});

test('kind 4 style 3 draws an included-angle arc through its two wall points', () => {
  const reasons = new Map<string, number>();
  const wallHandle = 0x830n;
  const wall = readWall(wallHandle, { start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200 });
  const record = buildOpeningRecord(0x831n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 3, bayDepth: 600, bayRadius: 120,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.ok(primitives.length >= 1);
  const arc = primitives[0];
  assert.equal(arc.kind, 2);
  if (arc.kind !== 2) return;
  const q = 600 - 120;
  const half = 500;
  const offset = 0;
  const halfTerm = 0.5 * (half * half / q + q);
  const rad = Math.sqrt(halfTerm * 2 * q + offset * offset + 2 * offset * halfTerm - q * q);
  const angle = 4 * Math.atan((q + offset) / rad);
  const expectedRadius = rad / Math.sin(Math.abs(angle) / 2);
  const centerOffset = Math.abs(Math.cos(angle / 2) * expectedRadius);
  close(arc.cz, 0);
  close(arc.radius, expectedRadius);
  close(arc.sweep, angle);
  close(arc.cx, 5000);
  close(arc.cy, 150 - centerOffset);
});

test('kind 4 style 2 plan emits the three native triangular bay outlines', () => {
  const reasons = new Map<string, number>();
  const wallHandle = 0x840n;
  const wall = readWall(wallHandle, { start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200 });
  const record = buildOpeningRecord(0x841n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 2, bayDepth: 600, bayWidth: 900, bayRadius: 120,
  }, wallHandle);
  const opening = decodeOpening(record, reasons);
  assert.ok(opening);
  const primitives = openingPrimitives(opening, new Map([[wallHandle, wall]]), reasons);
  assert.deepEqual(primitives.map(item => item.kind), [0, 0, 0]);
  for (const primitive of primitives) {
    assert.equal(primitive.kind, 0);
    if (primitive.kind !== 0) continue;
    assert.equal(primitive.points.length, 3);
  }
  const first = primitives[0];
  assert.equal(first.kind, 0);
  if (first.kind !== 0) return;
  close(first.points[0].x, 5500);
  close(first.points[0].y, 150);
  close(first.points[1].x, 5000);
  close(first.points[1].y, 590.131259);
  close(first.points[2].x, 4500);
  close(first.points[2].y, 150);
});

test('kind 4 spatial draws glass, side slabs and the outer frame outline', () => {
  const wallHandle = 0x850n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200, height: 3000,
    joins: [0, 0, 0, 0], openings: 0,
  }));
  const opening = buildOpeningRecord(0x851n, {
    position: [5000, 0, 0], width: 1000, height: 2000, thickness: 200,
    kind: 4, bayStyle: 4, bayDepth: 600, bayWidth: 900, bayAux: 120, bayRadius: 120,
    modeFlags: 2 | 4, versionExtra: 100,
  }, wallHandle);
  const result = decodeView(buildRecordsFrame(851n, 852n, [wall, opening]), 'spatial');
  const kinds = resultKinds(result, 0x851n);
  assert.ok(kinds.length > 0);
  assert.ok(kinds.every(kind => kind === 1));
  // Both side flags shorten each style-4 outline to its front edge, so the
  // glass edge + outer frame edge + two closed side slabs give 1 + 1 + 4 + 4.
  assert.equal(kinds.length, 10);
  const points = resultPoints(result, 0x851n);
  assert.ok(points.some(point => Math.abs(point.x - 4500) < 1e-6 && Math.abs(point.y - 750) < 1e-6));
  assert.ok(points.some(point => Math.abs(point.x - 5500) < 1e-6 && Math.abs(point.y - 750) < 1e-6));
  assert.ok(points.some(point => Math.abs(point.z - 2000) < 1e-6));
  assert.ok(resultDiagnostics(result).some(line =>
    line.startsWith('vendor.tch.opening_frame_3d_pending: 1')));
});

test('kind 3 spatial on a curved wall projects the opening onto the wall arc', () => {
  const wallHandle = 0x860n;
  const wall = makeRecord('TCH_WALL', wallHandle, wallWriter({
    start: [0, 0, 0], end: [10, 0, 0], angle: 0.5, left: 1, right: 1, height: 3,
    joins: [0, 0, 0, 0], openings: 0,
  }));
  const opening = buildOpeningRecord(0x861n, {
    position: [5, 0, 0], width: 2, height: 2, thickness: 200, kind: 3,
  }, wallHandle);
  const result = decodeView(buildRecordsFrame(861n, 862n, [wall, opening]), 'spatial');
  assert.deepEqual(resultKinds(result, 0x861n), [2, 2, 1]);
  const half = 0.25;
  const wallRadius = 10 / (2 * Math.sin(half));
  const centerY = wallRadius * Math.cos(half);
  const radius = Math.hypot(0, centerY);
  const halfAngle = 2 / (2 * wallRadius);
  const points = resultPoints(result, 0x861n);
  // pushExtrudedArc emits top/bottom arcs (as arc records, not points) and the
  // two vertical end edges as the final line primitive.
  assert.equal(points.length, 4);
  const startAngle = -Math.PI / 2 - halfAngle;
  const endAngle = -Math.PI / 2 + halfAngle;
  const bottomStart = [5 + Math.cos(startAngle) * radius, centerY + Math.sin(startAngle) * radius, 0];
  const bottomEnd = [5 + Math.cos(endAngle) * radius, centerY + Math.sin(endAngle) * radius, 0];
  closePoint(points[0], [bottomStart[0], bottomStart[1], 0]);
  closePoint(points[1], [bottomStart[0], bottomStart[1], 2]);
  closePoint(points[2], [bottomEnd[0], bottomEnd[1], 0]);
  closePoint(points[3], [bottomEnd[0], bottomEnd[1], 2]);
});

test('openingNative3d rejects kind 4 without a wall and pending style 1 explicitly', () => {
  const noWall = openingNative3d({
    position: { x: 0, y: 0, z: 0 }, width: 1000, height: 2000, angle: 0,
    thickness: 200, kind: 4, mirror: 0, wall: 0n, bayStyle: 4,
    bayDepth: 600, bayWidth: 900, bayAux: 120, bayRadius: 120,
  }, undefined);
  assert.deepEqual(noWall.primitives, []);
  assert.deepEqual(noWall.pending, ['opening_bay_wall_missing']);
  const wall = readWall(0x870n, { start: [0, 0, 0], end: [10000, 0, 0], left: 100, right: 200 });
  const style1 = openingNative3d({
    position: { x: 5000, y: 0, z: 0 }, width: 1000, height: 2000, angle: 0,
    thickness: 200, kind: 4, mirror: 0, wall: 0x870n, bayStyle: 1,
    bayDepth: 600, bayWidth: 900, bayAux: 120, bayRadius: 120,
  }, wall);
  assert.deepEqual(style1.primitives, []);
  assert.deepEqual(style1.pending, ['opening_bay_style_pending']);
});
