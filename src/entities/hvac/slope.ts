// `TCH_SLOPE`: HVAC slope annotation (boundary + nested slope polygons).
//
// Plain version 1 after the shared base:
//   three int16 → three booleans → referenced-handle count(BL)
//   → elevation(BD) → boundary(\`ReadPoly2D\`)
//   → child count(BS) × child (same elevation/boundary/children shape).
//
// Each node is drawn as its boundary at its own elevation; children recurse.
// The enums/booleans are parameters.

import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import { poly2dPrimitives, readPoly2D } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { BitReader } from '../../core/bit-reader.ts';

const MAX_DEPTH = 8;

export interface SlopeNode {
  elevation: number;
  boundary: Poly2D;
  children: SlopeNode[];
}

export interface SlopeData {
  version: number;
  values: [number, number, number];
  flags: [boolean, boolean, boolean];
  root: SlopeNode;
  scale: number;
}

export function parseSlope(record: VendorRecord, reasons: Map<string, number>): SlopeData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.slope_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, 'vendor.tch.slope_cipher_unsupported');
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.slope_unsupported_version');
    return null;
  }
  const values: [number, number, number] = [
    main.readBitShort(), main.readBitShort(), main.readBitShort(),
  ];
  const flags: [boolean, boolean, boolean] = [
    main.readBit() !== 0, main.readBit() !== 0, main.readBit() !== 0,
  ];
  const handleCount = main.readBitLong();
  if (handleCount < 0 || handleCount > 1024) {
    bump(reasons, 'vendor.tch.slope_handle_count');
    return null;
  }
  const root = readNode(main, reasons, 0);
  if (!root) return null;
  return { version, values, flags, root, scale };
}

function readNode(main: BitReader, reasons: Map<string, number>, depth: number): SlopeNode | null {
  if (depth > MAX_DEPTH) {
    bump(reasons, 'vendor.tch.slope_depth');
    return null;
  }
  const elevation = main.readBitDouble();
  const boundary = readPoly2D(main, reasons, 'vendor.tch.slope');
  if (!boundary) return null;
  const count = main.readBitShort();
  if (count < 0 || count > 256 || !Number.isFinite(elevation)) {
    bump(reasons, 'vendor.tch.slope_child_count');
    return null;
  }
  const children: SlopeNode[] = [];
  for (let index = 0; index < count; index += 1) {
    const child = readNode(main, reasons, depth + 1);
    if (!child) return null;
    children.push(child);
  }
  return { elevation, boundary, children };
}

export function slopePrimitives(data: SlopeData, reasons: Map<string, number>): Primitive[] {
  const primitives: Primitive[] = [];
  const visit = (node: SlopeNode): void => {
    primitives.push(...poly2dPrimitives(node.boundary, node.elevation, reasons, 'vendor.tch.slope'));
    for (const child of node.children) visit(child);
  };
  visit(data.root);
  return primitives;
}
