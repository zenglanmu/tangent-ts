// `TCH_CEILINGSCREEN`: TDbCeilingScreen (tch_PipeBase).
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
import { readPoly2D, poly2dPrimitives } from '../../core/poly2d.ts';
import type { Poly2D } from '../../core/poly2d.ts';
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
  reasons: Map<string, number>,
): Primitive[] {
  return poly2dPrimitives(data.outline, data.elevation, reasons, 'vendor.tch.ceilingscreen');
}
