// `TCH_PIPECANAL` (TDbPipeCanal, T30 ).
//
// TDbPipe base (TDbPipePrototype + TDbPipe version 4 fields) then
// TDbPipeCanal class version 2:
//   dataVersion, three doubles, hard pointer (handle stream), double, two
//   ushorts and a plain trailing string.
// The native 2D and 3D draws skip the canal when the prototype centre line is
// degenerate in XY (both |dx| and |dy| below 1e-6); the default generated
// fixture takes that branch. Otherwise the native 2D draw renders the canal
// centre line / type-specific box; this decoder exposes all fields and emits
// the prototype start→end base segment with `vendor.tch.pipecanal_approx`.

import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { isBase14Record, openBase14 } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import { readPipePrototypeBase14 } from './pipe-prototype.ts';
import type { PipePrototypeData } from './pipe-prototype.ts';

export interface PipeCanalData {
  prototype: PipePrototypeData;
  pipeVersion: number;
  pipeDataVersion: number;
  pipeDoubles1: number[];
  pipeUshort: number;
  pipeName: string;
  pipeDoubles2: number[];
  pipeDouble3: number;
  pipeName2: string;
  pipeName3: string;
  pipeExtras: Array<[string, number]>;
  classVersion: number;
  dataVersion: number;
  doubles: number[];
  double4: number;
  ushorts: number[];
  name: string;
  scale: number;
  base: number;
}

export function parsePipeCanal(
  record: VendorRecord,
  reasons: Map<string, number>,
): PipeCanalData | null {
  if (!isBase14Record(record)) {
    bump(reasons, 'vendor.tch.pipecanal_unsupported_base');
    return null;
  }
  try {
    const stream = openBase14(record);
    const prototype = readPipePrototypeBase14(stream, reasons);
    if (!prototype) return null;
    const main = stream.main;
    const pipeVersion = main.readByte();
    if (pipeVersion < 3 || pipeVersion >= 5) {
      bump(reasons, 'vendor.tch.pipecanal_unsupported_version');
      return null;
    }
    const pipeDataVersion = main.readByte();
    if (pipeDataVersion < 17) {
      bump(reasons, 'vendor.tch.pipecanal_unsupported_version');
      return null;
    }
    const pipeDoubles1 = [
      stream.nextDouble(), stream.nextDouble(),
      stream.nextDouble(), stream.nextDouble(),
    ];
    const pipeUshort = stream.nextInt();
    const pipeName = stream.nextPlain();
    const pipeDoubles2 = [stream.nextDouble(), stream.nextDouble()];
    const pipeDouble3 = stream.nextDouble();
    const pipeName2 = stream.nextPlain();
    let pipeName3 = '';
    const pipeExtras: Array<[string, number]> = [];
    if (pipeVersion > 3) {
      pipeName3 = stream.nextPlain();
      const count = stream.nextInt();
      if (count < 0 || count > 4096) {
        bump(reasons, 'vendor.tch.pipecanal_layout');
        return null;
      }
      for (let index = 0; index < count; index += 1) {
        const name = stream.nextPlain();
        const value = stream.nextInt();
        pipeExtras.push([name, value]);
      }
    }
    const classVersion = main.readByte();
    if (classVersion !== 2) {
      bump(reasons, 'vendor.tch.pipecanal_unsupported_version');
      return null;
    }
    const dataVersion = main.readByte();
    if (dataVersion < 17) {
      bump(reasons, 'vendor.tch.pipecanal_unsupported_version');
      return null;
    }
    const doubles = [
      stream.nextDouble(), stream.nextDouble(), stream.nextDouble(),
    ];
    const double4 = stream.nextDouble();
    const ushorts = [stream.nextInt(), stream.nextInt()];
    const name = stream.nextPlain();
    if (main.remaining !== 0 || stream.text.reader.remaining !== 0) {
      bump(reasons, 'vendor.tch.pipecanal_layout');
      return null;
    }
    if (![...pipeDoubles1, ...pipeDoubles2, pipeDouble3,
      ...doubles, double4].every(Number.isFinite) ||
        !Number.isInteger(pipeUshort) ||
        !ushorts.every(Number.isInteger) ||
        !pipeExtras.every(([, value]) => Number.isInteger(value))) {
      bump(reasons, 'vendor.tch.pipecanal_geometry_invalid');
      return null;
    }
    return {
      prototype, pipeVersion, pipeDataVersion,
      pipeDoubles1, pipeUshort, pipeName, pipeDoubles2, pipeDouble3,
      pipeName2, pipeName3, pipeExtras,
      classVersion, dataVersion, doubles, double4, ushorts, name,
      scale: stream.scale, base: 14,
    };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.pipecanal_layout');
    return null;
  }
}

export function pipeCanalPrimitives(
  data: PipeCanalData,
  reasons: Map<string, number>,
): Primitive[] {
  const start = data.prototype.start;
  const end = data.prototype.end;
  if (![start, end].every(point =>
    [point.x, point.y, point.z].every(Number.isFinite))) {
    bump(reasons, 'vendor.tch.pipecanal_geometry_invalid');
    return [];
  }
  if (Math.abs(end.x - start.x) < 1e-6 &&
      Math.abs(end.y - start.y) < 1e-6) {
    bump(reasons, 'vendor.tch.pipecanal_zero_length');
    return [];
  }
  bump(reasons, 'vendor.tch.pipecanal_approx');
  return [{ kind: 0, points: [start, end] }];
}
