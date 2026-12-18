// Shared TDbBaseWall field reader for the structure-derived wall classes.
import { bump } from './diagnostics.ts';
import { readBase6, openRecord } from './base6.ts';
import type { T20Streams } from './t20.ts';
import type { VendorRecord } from '../abi/types.ts';
import type { Point3 } from './bit-reader.ts';

export interface BaseWallData { start: Point3; end: Point3; bulge: number; weight: number; value1: number; value2: number; scale: number }

export function parseBaseWall(streams: T20Streams, reasons: Map<string, number>): BaseWallData | null {
  try {
    const main = streams.main;
    const version = main.readByte();
    if (version !== 2) {
      bump(reasons, 'vendor.tch.basewall_unsupported_version');
      return null;
    }
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const bulge = main.readBitDouble();
    const weight = main.readByte();
    const value1 = main.readBitDouble();
    const value2 = main.readBitDouble();
    for (let index = 0; index < 5; index += 1) main.readByte();
    return { start, end, bulge, weight, value1, value2, scale: 1 };
  } catch {
    bump(reasons, 'vendor.tch.basewall_layout');
    return null;
  }
}
