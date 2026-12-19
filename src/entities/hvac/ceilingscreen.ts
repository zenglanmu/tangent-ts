// `TCH_CEILINGSCREEN`: TDbCeilingScreen.
//
// Base-14 (`save version 21`) layout after the shared TEntityBase header:
//   class version (BitShort, 1), save version byte, install-way byte (encrypted),
//   rigidity byte (encrypted), four plain strings (code / install code /
//   rigidity code / material), four encrypted doubles (thickness / height /
//   segment length / elevation), then `TchExport2::ReadPoly2D` outline.
// The 2D draw method emits only the outline at the stored elevation; the 3D
// method extrudes the same outline by `height` along Z.

import { bump } from '../../core/diagnostics.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { openRecord, readBase6 } from '../../core/base6.ts';
import { readPoly2D } from '../../core/poly2d.ts';
import { compactConsecutive, sweepAngleArc, tessellateOutlineOpen } from '../architecture/slab.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

export interface CeilingScreenData {
  base: number;
  version: number;
  saveVersion: number;
  installWay: number;
  rigity: number;
  code: string;
  installCode: string;
  rigityCode: string;
  material: string;
  thickness: number;
  height: number;
  segmentLength: number;
  elevation: number;
  outline: Poly2D;
  scale: number;
}

export function parseCeilingScreen(
  record: VendorRecord,
  reasons: Map<string, number>,
): CeilingScreenData | null {
  if (!isBase14Record(record)) {
    try {
      const streams = openRecord(record);
      const main = streams.main;
      const base = readBase6(streams);
      const version = main.readBitShort();
      if (version !== 1) {
        bump(reasons, 'vendor.tch.ceilingscreen_unsupported_version');
        return null;
      }
      const saveVersion = main.readByte();
      if (saveVersion < 1) {
        bump(reasons, 'vendor.tch.ceilingscreen_unsupported_version');
        return null;
      }
      const installWay = main.readByte();
      const rigity = main.readByte();
      const code = streams.text.next();
      const installCode = streams.text.next();
      const rigityCode = streams.text.next();
      const material = streams.text.next();
      const thickness = main.readBitDouble();
      const height = main.readBitDouble();
      const segmentLength = main.readBitDouble();
      const elevation = main.readBitDouble();
      if (![thickness, height, segmentLength, elevation].every(Number.isFinite)) {
        bump(reasons, 'vendor.tch.ceilingscreen_geometry_invalid');
        return null;
      }
      const outline = readPoly2D(main, reasons, 'vendor.tch.ceilingscreen', { allowEmpty: true });
      if (!outline) return null;
      if (main.remaining !== 0) {
        bump(reasons, 'vendor.tch.ceilingscreen_layout');
        return null;
      }
      return {
        base: 6, version, saveVersion, installWay, rigity,
        code, installCode, rigityCode, material,
        thickness, height, segmentLength, elevation, outline, scale: base.scale,
      };
    } catch (error) {
      bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
        ? error.message : 'vendor.tch.ceilingscreen_layout');
      return null;
    }
  }
  try {
    const stream = openBase14(record);
    const main = stream.main;
    const version = main.readBitShort();
    if (version !== 1) {
      bump(reasons, 'vendor.tch.ceilingscreen_unsupported_version');
      return null;
    }
    const saveVersion = main.readByte();
    if (saveVersion < 17) {
      bump(reasons, 'vendor.tch.ceilingscreen_unsupported_version');
      return null;
    }
    const installWay = stream.nextInt();
    const rigity = stream.nextInt();
    const code = stream.nextPlain();
    const installCode = stream.nextPlain();
    const rigityCode = stream.nextPlain();
    const material = stream.nextPlain();
    const thickness = stream.nextDouble();
    const height = stream.nextDouble();
    const segmentLength = stream.nextDouble();
    const elevation = stream.nextDouble();
    if (![thickness, height, segmentLength, elevation].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.ceilingscreen_geometry_invalid');
      return null;
    }
    const outline = readPoly2D(main, reasons, 'vendor.tch.ceilingscreen', { allowEmpty: true });
    if (!outline) return null;
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.ceilingscreen_layout');
      return null;
    }
    return {
      base: 14, version, saveVersion, installWay, rigity,
      code, installCode, rigityCode, material,
      thickness, height, segmentLength, elevation,
      outline, scale: stream.scale,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.ceilingscreen_layout');
    return null;
  }
}

export function ceilingScreenPrimitives(
  data: CeilingScreenData,
  _reasons: Map<string, number>,
): Primitive[] {
  const vertices = data.outline.vertices;
  if (vertices.length < 2) return [];
  const points = vertices.map(vertex => ({
    x: vertex.x,
    y: vertex.y,
    z: data.elevation,
  }));
  const hasArc = vertices.some(vertex => Math.abs(vertex.bulge) >= 1e-6);
  if (!hasArc) {
    const outline = [...points];
    if (data.outline.closed) {
      const first = outline[0];
      outline.push({ x: first.x, y: first.y, z: first.z });
    }
    return [{ kind: 0, points: outline }];
  }
  const primitives: Primitive[] = [];
  const edgeCount = data.outline.closed ? vertices.length : vertices.length - 1;
  let run: Point3[] = [];
  for (let index = 0; index < edgeCount; index += 1) {
    const nextIndex = (index + 1) % vertices.length;
    const bulge = vertices[index].bulge;
    if (Math.abs(bulge) >= 1e-6) {
      const arc = sweepAngleArc(points[index], points[nextIndex], bulge);
      if (arc) {
        if (run.length >= 2) primitives.push({ kind: 0, points: run });
        run = [];
        primitives.push(arc);
        continue;
      }
    }
    if (run.length === 0) run.push(points[index]);
    run.push(points[nextIndex]);
  }
  if (run.length >= 2) primitives.push({ kind: 0, points: run });
  return primitives;
}

/** Extruded side faces of the outline between its elevation and elevation + height. */
export function ceilingScreenSpatialPrimitives(
  data: CeilingScreenData,
  reasons: Map<string, number>,
): Primitive[] {
  if (!data.outline.closed || data.outline.vertices.length < 3) {
    bump(reasons, 'vendor.tch.ceilingscreen_spatial_outline_pending');
    return [];
  }
  if (!(data.height > 0) || !Number.isFinite(data.height) ||
      !Number.isFinite(data.elevation)) {
    bump(reasons, 'vendor.tch.ceilingscreen_spatial_height_pending');
    return [];
  }
  const ring = compactConsecutive(tessellateOutlineOpen(data.outline, data.elevation, 4));
  if (ring.length > 1) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) {
      ring.pop();
    }
  }
  if (ring.length < 3) return [];
  const low = data.elevation;
  const high = data.elevation + data.height;
  const faces: Primitive[] = [];
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if (Math.abs(a.x - b.x) < 1e-12 && Math.abs(a.y - b.y) < 1e-12) continue;
    const aLow = { x: a.x, y: a.y, z: low };
    const bLow = { x: b.x, y: b.y, z: low };
    const bHigh = { x: b.x, y: b.y, z: high };
    const aHigh = { x: a.x, y: a.y, z: high };
    faces.push({ kind: 0, points: [aLow, bLow, bHigh, aHigh, aLow] });
  }
  return faces;
}
