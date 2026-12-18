// `TCH_REGION`: region boundary with two labels.
//
// Plain version 1: boundary(\`ReadPoly2D\`) → two strings → int32 → int32
// → double → style handle → handle count + handles.
//
// The boundary is drawn; the first non-empty string is placed at the boundary
// centroid. Scalars/labels persist as parameters.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface RegionData {
  version: number;
  boundary: Poly2D;
  labels: [string, string];
  values: [number, number, number];
  scale: number;
}

export function parseRegion(record: VendorRecord, reasons: Map<string, number>): RegionData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.region_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.region_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.region_unsupported_version');
    return null;
  }
  const boundary = readPoly2D(main, reasons, 'vendor.tch.region');
  if (!boundary) return null;
  const labelA = readString(streams, reasons);
  const labelB = readString(streams, reasons);
  const first = main.readBitLong();
  const second = main.readBitLong();
  const value = main.readBitDouble();
  main.readBitLong(); // handle count (handles live in the handle stream)
  const count = main.readBitLong();
  if (count < 0 || count > 4096 || !Number.isFinite(value)) {
    bump(reasons, 'vendor.tch.region_layout');
    return null;
  }
  return {
    version,
    boundary,
    labels: [labelA, labelB],
    values: [first, second, value],
    scale,
  };
}

export function regionPrimitives(data: RegionData, reasons: Map<string, number>): Primitive[] {
  const primitives = poly2dPrimitives(data.boundary, 0, reasons, 'vendor.tch.region');
  const label = data.labels[0].trim().length > 0
    ? data.labels[0].trim()
    : data.labels[1].trim();
  if (label.length > 0 && data.boundary.vertices.length > 0) {
    let x = 0;
    let y = 0;
    for (const vertex of data.boundary.vertices) {
      x += vertex.x;
      y += vertex.y;
    }
    x /= data.boundary.vertices.length;
    y /= data.boundary.vertices.length;
    primitives.push({
      kind: 4,
      origin: { x, y, z: 0 },
      height: data.scale * 3,
      rotation: 0,
      wrapWidth: 0,
      attachment: 7,
      text: label,
    });
  }
  return primitives;
}

function readString(streams: ReturnType<typeof openRecord>, reasons: Map<string, number>): string {
  try {
    if (streams.text.reader.remaining < 8) return '';
    return streams.text.next();
  } catch {
    bump(reasons, 'vendor.tch.region_text');
    return '';
  }
}
