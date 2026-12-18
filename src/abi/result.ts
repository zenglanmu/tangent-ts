// Result frame (`YANR`) encoding: diagnostics and primitives.

import { register } from '../plugin/properties.ts';
import type { VendorPluginHost } from '../plugin/properties.ts';
import type { BlockAffinePrimitive, BlockFitPrimitive, DecodedEntity, Primitive } from './types.ts';
import {
  BLOCK_FIT_KNOWN_FLAGS,
  MAX_BLOCK_FIT_ANCHOR,
} from './types.ts';
import type { Point3 } from '../core/bit-reader.ts';
import { decode } from '../index.ts';
import { MAX_DIAGNOSTICS, MAX_DIAGNOSTIC_BYTES, MAX_RESULT_BYTES, RESULT_MAGIC, abiVersion } from './constants.ts';


export function buildResult(
  token: bigint,
  generation: bigint,
  status: number,
  applied: number,
  entities: readonly DecodedEntity[],
  diagnostics: readonly string[],
): ArrayBuffer {
  const encoded = diagnostics
    .slice(0, MAX_DIAGNOSTICS)
    .map(message => clampDiagnostic(message));
  let length = 36 + 4; // header + entity_count
  for (const bytes of encoded) length += 2 + bytes.byteLength;
  for (const entity of entities) {
    length += 8 + 4;
    for (const primitive of entity.primitives) length += primitiveBytes(primitive);
  }
  if (length > MAX_RESULT_BYTES) {
    throw new Error('vendor.result_too_large');
  }

  const buffer = new ArrayBuffer(length);
  const view = new DataView(buffer);
  view.setUint32(0, RESULT_MAGIC, true);
  view.setUint32(4, abiVersion, true);
  view.setBigUint64(8, token, true);
  view.setBigUint64(16, generation, true);
  view.setUint32(24, status, true);
  view.setUint32(28, applied, true);
  view.setUint32(32, encoded.length, true);
  let offset = 36;
  for (const bytes of encoded) {
    view.setUint16(offset, bytes.byteLength, true);
    offset += 2;
    new Uint8Array(buffer, offset, bytes.byteLength).set(bytes);
    offset += bytes.byteLength;
  }
  view.setUint32(offset, entities.length, true);
  offset += 4;
  for (const entity of entities) {
    view.setBigUint64(offset, entity.handle, true);
    offset += 8;
    view.setUint32(offset, entity.primitives.length, true);
    offset += 4;
    for (const primitive of entity.primitives) {
      offset = writePrimitive(view, offset, primitive);
    }
  }
  return buffer;
}


export function encodeText(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}


export function primitiveBytes(primitive: Primitive): number {
  switch (primitive.kind) {
    case 0:
    case 1:
      return 1 + 4 + primitive.points.length * 24;
    case 2:
      return 1 + 48;
    case 3:
      return 1 + 32;
    case 4:
      return 52 + encodeText(primitive.text).byteLength;
    case 5:
      return 65;
    case 6:
      return 105;
    case 7:
      return 67;
  }
}

/** Upper bound of one affine basis axis component (matches the host parser). */
const MAX_BLOCK_AXIS = 1e6;
/** Upper bound of an affine origin coordinate (matches the host parser). */
const MAX_BLOCK_ORIGIN = 1e12;
/** Minimum absolute determinant of a non-degenerate affine basis. */
const MIN_BLOCK_AFFINE_DETERMINANT = 1e-12;

function validateBlockAffine(primitive: BlockAffinePrimitive): void {
  if (primitive.block === 0n) throw new Error('vendor.invalid_block_affine');
  const origin = primitive.origin;
  if (
    !Number.isFinite(origin.x) || !Number.isFinite(origin.y) || !Number.isFinite(origin.z) ||
    Math.abs(origin.x) > MAX_BLOCK_ORIGIN || Math.abs(origin.y) > MAX_BLOCK_ORIGIN ||
    Math.abs(origin.z) > MAX_BLOCK_ORIGIN
  ) {
    throw new Error('vendor.invalid_block_affine');
  }
  for (const axis of [primitive.xAxis, primitive.yAxis, primitive.zAxis]) {
    if (
      !Number.isFinite(axis.x) || !Number.isFinite(axis.y) || !Number.isFinite(axis.z) ||
      Math.abs(axis.x) > MAX_BLOCK_AXIS || Math.abs(axis.y) > MAX_BLOCK_AXIS ||
      Math.abs(axis.z) > MAX_BLOCK_AXIS
    ) {
      throw new Error('vendor.invalid_block_affine');
    }
  }
  const { xAxis: x, yAxis: y, zAxis: z } = primitive;
  const determinant =
    x.x * (y.y * z.z - y.z * z.y) -
    y.x * (x.y * z.z - x.z * z.y) +
    z.x * (x.y * y.z - x.z * y.y);
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= MIN_BLOCK_AFFINE_DETERMINANT) {
    throw new Error('vendor.invalid_block_affine');
  }
}

/** Upper bound of a kind-7 target dimension or rotation (matches the host). */
const MAX_BLOCK_FIT_VALUE = 1e12;

function validateBlockFit(primitive: BlockFitPrimitive): void {
  if (primitive.block === 0n) throw new Error('vendor.invalid_block_fit');
  if (!Number.isInteger(primitive.anchor) || primitive.anchor < 0 ||
      primitive.anchor > MAX_BLOCK_FIT_ANCHOR) {
    throw new Error('vendor.invalid_block_fit');
  }
  if (!Number.isInteger(primitive.flags) || primitive.flags < 0 ||
      (primitive.flags & ~BLOCK_FIT_KNOWN_FLAGS) !== 0) {
    throw new Error('vendor.invalid_block_fit');
  }
  if (!Number.isFinite(primitive.rotation) || Math.abs(primitive.rotation) > MAX_BLOCK_FIT_VALUE) {
    throw new Error('vendor.invalid_block_fit');
  }
  for (const point of [primitive.origin, primitive.targetSize]) {
    if (
      !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z) ||
      Math.abs(point.x) > MAX_BLOCK_FIT_VALUE || Math.abs(point.y) > MAX_BLOCK_FIT_VALUE ||
      Math.abs(point.z) > MAX_BLOCK_FIT_VALUE
    ) {
      throw new Error('vendor.invalid_block_fit');
    }
  }
}


export function writePrimitive(view: DataView, offset: number, primitive: Primitive): number {
  view.setUint8(offset, primitive.kind);
  offset += 1;
  switch (primitive.kind) {
    case 0:
    case 1: {
      view.setUint32(offset, primitive.points.length, true);
      offset += 4;
      for (const point of primitive.points) {
        view.setFloat64(offset, point.x, true);
        view.setFloat64(offset + 8, point.y, true);
        view.setFloat64(offset + 16, point.z, true);
        offset += 24;
      }
      return offset;
    }
    case 2: {
      view.setFloat64(offset, primitive.cx, true);
      view.setFloat64(offset + 8, primitive.cy, true);
      view.setFloat64(offset + 16, primitive.cz, true);
      view.setFloat64(offset + 24, primitive.radius, true);
      view.setFloat64(offset + 32, primitive.startAngle, true);
      view.setFloat64(offset + 40, primitive.sweep, true);
      return offset + 48;
    }
    case 3: {
      view.setFloat64(offset, primitive.cx, true);
      view.setFloat64(offset + 8, primitive.cy, true);
      view.setFloat64(offset + 16, primitive.cz, true);
      view.setFloat64(offset + 24, primitive.radius, true);
      return offset + 32;
    }
    case 4: {
      view.setFloat64(offset, primitive.origin.x, true);
      view.setFloat64(offset + 8, primitive.origin.y, true);
      view.setFloat64(offset + 16, primitive.origin.z, true);
      view.setFloat64(offset + 24, primitive.height, true);
      view.setFloat64(offset + 32, primitive.rotation, true);
      view.setFloat64(offset + 40, primitive.wrapWidth, true);
      view.setUint8(offset + 48, primitive.attachment);
      const bytes = encodeText(primitive.text);
      view.setUint16(offset + 49, bytes.byteLength, true);
      new Uint8Array(view.buffer, view.byteOffset + offset + 51, bytes.byteLength).set(bytes);
      return offset + 51 + bytes.byteLength;
    }
    case 5: {
      view.setBigUint64(offset, primitive.block, true);
      view.setFloat64(offset + 8, primitive.origin.x, true);
      view.setFloat64(offset + 16, primitive.origin.y, true);
      view.setFloat64(offset + 24, primitive.origin.z, true);
      view.setFloat64(offset + 32, primitive.scale.x, true);
      view.setFloat64(offset + 40, primitive.scale.y, true);
      view.setFloat64(offset + 48, primitive.scale.z, true);
      view.setFloat64(offset + 56, primitive.rotation, true);
      return offset + 64;
    }
    case 6: {
      validateBlockAffine(primitive);
      view.setBigUint64(offset, primitive.block, true);
      let at = offset + 8;
      for (const point of [primitive.origin, primitive.xAxis, primitive.yAxis, primitive.zAxis]) {
        view.setFloat64(at, point.x, true);
        view.setFloat64(at + 8, point.y, true);
        view.setFloat64(at + 16, point.z, true);
        at += 24;
      }
      return offset + 104;
    }
    case 7: {
      validateBlockFit(primitive);
      view.setBigUint64(offset, primitive.block, true);
      let at = offset + 8;
      for (const point of [primitive.origin, primitive.targetSize]) {
        view.setFloat64(at, point.x, true);
        view.setFloat64(at + 8, point.y, true);
        view.setFloat64(at + 16, point.z, true);
        at += 24;
      }
      view.setFloat64(at, primitive.rotation, true);
      at += 8;
      view.setUint8(at, primitive.anchor);
      view.setUint8(at + 1, primitive.flags);
      return offset + 66;
    }
  }
}


export function clampDiagnostic(message: string): Uint8Array {
  const encoder = new TextEncoder();
  let bytes = encoder.encode(message);
  if (bytes.byteLength <= MAX_DIAGNOSTIC_BYTES) return bytes;
  let end = message.length;
  while (end > 0) {
    end -= 1;
    bytes = encoder.encode(message.slice(0, end));
    if (bytes.byteLength <= MAX_DIAGNOSTIC_BYTES) return bytes;
  }
  return new Uint8Array(0);
}

/** One decoded result frame (plugin-internal use by the spatial view merge). */
export interface ParsedResultFrame {
  token: bigint;
  generation: bigint;
  status: number;
  applied: number;
  diagnostics: string[];
  entities: DecodedEntity[];
  /** Every primitive count in the two entity groups; equals `applied` when valid. */
  primitiveCount: number;
}

/**
 * Parse one result frame this module wrote. This is intentionally an internal
 * inverse of `buildResult` (the host has its own validating parser); it never
 * accepts an unknown primitive kind.
 */
export function readResultFrame(buffer: ArrayBuffer): ParsedResultFrame {
  if (buffer.byteLength < 36) throw new Error('vendor.truncated');
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== RESULT_MAGIC) throw new Error('vendor.bad_magic');
  if (view.getUint32(4, true) !== abiVersion) throw new Error('vendor.unsupported_abi');
  const token = view.getBigUint64(8, true);
  const generation = view.getBigUint64(16, true);
  const status = view.getUint32(24, true);
  const applied = view.getUint32(28, true);
  const diagnosticCount = view.getUint32(32, true);
  let offset = 36;
  const decoder = new TextDecoder();
  const diagnostics: string[] = [];
  for (let index = 0; index < diagnosticCount; index += 1) {
    if (offset + 2 > buffer.byteLength) throw new Error('vendor.truncated');
    const length = view.getUint16(offset, true);
    offset += 2;
    if (offset + length > buffer.byteLength) throw new Error('vendor.truncated');
    diagnostics.push(decoder.decode(new Uint8Array(buffer, offset, length)));
    offset += length;
  }
  if (offset + 4 > buffer.byteLength) throw new Error('vendor.truncated');
  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const entities: DecodedEntity[] = [];
  let primitiveCount = 0;
  for (let index = 0; index < entityCount; index += 1) {
    if (offset + 12 > buffer.byteLength) throw new Error('vendor.truncated');
    const handle = view.getBigUint64(offset, true);
    offset += 8;
    const count = view.getUint32(offset, true);
    offset += 4;
    const primitives: Primitive[] = [];
    for (let item = 0; item < count; item += 1) {
      if (offset >= buffer.byteLength) throw new Error('vendor.truncated');
      const kind = view.getUint8(offset);
      offset += 1;
      if (kind === 0 || kind === 1) {
        if (offset + 4 > buffer.byteLength) throw new Error('vendor.truncated');
        const pointCount = view.getUint32(offset, true);
        offset += 4;
        if (offset + pointCount * 24 > buffer.byteLength) throw new Error('vendor.truncated');
        const points: Point3[] = [];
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
        if (offset + 48 > buffer.byteLength) throw new Error('vendor.truncated');
        primitives.push({
          kind: 2,
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
          startAngle: view.getFloat64(offset + 32, true),
          sweep: view.getFloat64(offset + 40, true),
        });
        offset += 48;
      } else if (kind === 3) {
        if (offset + 32 > buffer.byteLength) throw new Error('vendor.truncated');
        primitives.push({
          kind: 3,
          cx: view.getFloat64(offset, true),
          cy: view.getFloat64(offset + 8, true),
          cz: view.getFloat64(offset + 16, true),
          radius: view.getFloat64(offset + 24, true),
        });
        offset += 32;
      } else if (kind === 4) {
        if (offset + 51 > buffer.byteLength) throw new Error('vendor.truncated');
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
        if (offset + 51 + textLength > buffer.byteLength) throw new Error('vendor.truncated');
        const text = decoder.decode(new Uint8Array(buffer, offset + 51, textLength));
        offset += 51 + textLength;
        primitives.push({ kind: 4, origin, height, rotation, wrapWidth, attachment, text });
      } else if (kind === 5) {
        if (offset + 64 > buffer.byteLength) throw new Error('vendor.truncated');
        primitives.push({
          kind: 5,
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
      } else if (kind === 6) {
        if (offset + 104 > buffer.byteLength) throw new Error('vendor.truncated');
        const primitive: BlockAffinePrimitive = {
          kind: 6,
          block: view.getBigUint64(offset, true),
          origin: {
            x: view.getFloat64(offset + 8, true),
            y: view.getFloat64(offset + 16, true),
            z: view.getFloat64(offset + 24, true),
          },
          xAxis: {
            x: view.getFloat64(offset + 32, true),
            y: view.getFloat64(offset + 40, true),
            z: view.getFloat64(offset + 48, true),
          },
          yAxis: {
            x: view.getFloat64(offset + 56, true),
            y: view.getFloat64(offset + 64, true),
            z: view.getFloat64(offset + 72, true),
          },
          zAxis: {
            x: view.getFloat64(offset + 80, true),
            y: view.getFloat64(offset + 88, true),
            z: view.getFloat64(offset + 96, true),
          },
        };
        validateBlockAffine(primitive);
        primitives.push(primitive);
        offset += 104;
      } else if (kind === 7) {
        if (offset + 66 > buffer.byteLength) throw new Error('vendor.truncated');
        const primitive: BlockFitPrimitive = {
          kind: 7,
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
        };
        validateBlockFit(primitive);
        primitives.push(primitive);
        offset += 66;
      } else {
        throw new Error(`vendor.unknown_primitive: ${kind}`);
      }
      primitiveCount += 1;
    }
    entities.push({ handle, primitives });
  }
  if (offset !== buffer.byteLength) throw new Error('vendor.trailing_bytes');
  return { token, generation, status, applied, diagnostics, entities, primitiveCount };
}
