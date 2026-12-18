import { BitWriter } from './vendor-plugin-fixtures.ts';
import { extractSemantics } from '../../../plugins/tch/src/index.ts';
import { encodeSemanticsFrame, SEMANTICS_REQUEST_MAGIC } from '../../../plugins/tch/src/semantics/index.ts';
import type { SemanticsRow } from '../../../plugins/tch/src/semantics/index.ts';

export function writeText(writer: BitWriter, value: string): void {
  writer.bitShort(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    writer.byte(code & 0xff);
    writer.byte((code >>> 8) & 0xff);
  }
}

export function base(writer: BitWriter, scale = 100): void {
  writer.byte(6);
  writer.bitDouble(scale);
  writer.bitDouble(0);
  writer.byte(0);
  writer.bitLong(0);
}

export function polygon(writer: BitWriter, points: ReadonlyArray<[number, number]>, closed = 1): void {
  writer.byte(closed);
  writer.bitShort(points.length);
  for (const [x, y] of points) {
    writer.rawDouble(x);
    writer.rawDouble(y);
    writer.bitDouble(0);
  }
}

export function spaceWriter(options: {
  number: string;
  name: string;
  points: ReadonlyArray<[number, number]>;
  metrics?: number[];
}): { main: BitWriter; text: BitWriter } {
  const main = new BitWriter();
  const text = new BitWriter();
  base(main, 130);
  main.byte(6);
  main.bitShort(49);
  main.bitDouble(1000); main.bitDouble(2000); main.bitDouble(0);
  writeText(text, options.number);
  writeText(text, options.name);
  const metrics = options.metrics ?? [9.7, 11.2, 9.7, 39.1, 42.8, 0, 3.12, 3000, 14100, 12800];
  for (const value of metrics) main.bitDouble(value);
  polygon(main, options.points);
  return { main, text };
}

interface ParsedResult {
  status: number;
  applied: number;
  diagnostics: string[];
  entities: Array<{ handle: bigint; primitives: Array<{ kind: number; points: Array<{ x: number; y: number; z: number }>; text?: string; block?: bigint }> }>;
}

export function parseResult(frame: ArrayBuffer): ParsedResult {
  const view = new DataView(frame);
  const status = view.getUint32(24, true);
  const applied = view.getUint32(28, true);
  const diagCount = view.getUint32(32, true);
  let offset = 36;
  const diagnostics: string[] = [];
  for (let index = 0; index < diagCount; index += 1) {
    const length = view.getUint16(offset, true);
    diagnostics.push(new TextDecoder().decode(new Uint8Array(frame, offset + 2, length)));
    offset += 2 + length;
  }
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: ParsedResult['entities'] = [];
  for (let index = 0; index < entityCount; index += 1) {
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const primitiveCount = view.getUint32(offset, true);
    offset += 4;
    const primitives: ParsedResult['entities'][number]['primitives'] = [];
    for (let p = 0; p < primitiveCount; p += 1) {
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        const count = view.getUint32(offset, true);
        offset += 4;
        const points: Array<{ x: number; y: number; z: number }> = [];
        for (let i = 0; i < count; i += 1) {
          points.push({
            x: view.getFloat64(offset, true),
            y: view.getFloat64(offset + 8, true),
            z: view.getFloat64(offset + 16, true),
          });
          offset += 24;
        }
        primitives.push({ kind, points });
      } else if (kind === 2) {
        offset += 48;
        primitives.push({ kind, points: [] });
      } else if (kind === 3) {
        offset += 32;
        primitives.push({ kind, points: [] });
      } else if (kind === 4) {
        offset += 49;
        const length = view.getUint16(offset, true);
        const text = new TextDecoder().decode(new Uint8Array(frame, offset + 2, length));
        offset += 2 + length;
        primitives.push({ kind, points: [], text });
      } else if (kind === 5) {
        const block = view.getBigUint64(offset, true);
        offset += 64;
        primitives.push({ kind, points: [], block });
      } else if (kind === 6) {
        const block = view.getBigUint64(offset, true);
        offset += 104;
        primitives.push({ kind, points: [], block });
      } else {
        throw new Error(`unknown primitive kind ${kind}`);
      }
    }
    entities.push({ handle, primitives });
  }
  return { status, applied, diagnostics, entities };
}

export function rows(frame: ArrayBuffer): Array<{ key: bigint; sourceHandle: bigint; row: SemanticsRow }> {
  const yane = extractSemantics(frame);
  const view = new DataView(yane);
  const count = view.getUint32(24, true);
  let offset = 28;
  const out: Array<{ key: bigint; sourceHandle: bigint; row: SemanticsRow }> = [];
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index += 1) {
    const key = view.getBigUint64(offset, true);
    const sourceHandle = view.getBigUint64(offset + 8, true);
    const length = view.getUint32(offset + 16, true);
    offset += 20;
    out.push({
      key, sourceHandle,
      row: JSON.parse(decoder.decode(new Uint8Array(yane, offset, length))) as SemanticsRow,
    });
    offset += length;
  }
  return out;
}

export function yansFrom(rowsIn: ReturnType<typeof rows>): ArrayBuffer {
  const frame = encodeSemanticsFrame(9n, 10n, rowsIn.map(entry => ({
    key: entry.key, sourceHandle: entry.sourceHandle, row: entry.row,
  })));
  new DataView(frame).setUint32(0, SEMANTICS_REQUEST_MAGIC, true);
  return frame;
}

// ---------------------------------------------------------------------------
