// `TCH_VPIPEDIM`: vertical pipe dimension (TDbVPipeDim).
//
// Official order: TDbSymbWithText (base header + byte version + style handle,
// scale/height + optional second handle + colour index) then TDbVPipeDim's
// byte version. Version <2 stores two BitShorts, two points, a direction,
// two doubles, a handle and the label string.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { reader } from '../../core/bit-reader.ts';
import { cachedRecord } from '../../plugin/properties.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import type { Point3 } from '../../core/bit-reader.ts';

export interface VPipeDimData {
  version: number;
  dimType: number;
  subType: number;
  start: Point3;
  turn: Point3;
  direction: Point3;
  first: number;
  second: number;
  label: string;
  scale: number;
  /** Soft pointer to the linked pipe (last class handle slot), when present. */
  pipeHandle?: bigint;
  /** AutoCAD XDATA `PIPE-SERIAL` string on the linked pipe, when available. */
  pipeSerial?: string;
}

const PIPE_SERIAL_APPLICATION = 'PIPE-SERIAL';

function readHandleSlots(record: VendorRecord): bigint[] {
  const out: bigint[] = [];
  try {
    const stream = reader(record.handleStream, record.handleBits, record.handleSkipBits);
    while (stream.remaining >= 8 && out.length < 64) {
      const before = stream.position;
      try {
        out.push(stream.readHandle(record.handle));
      } catch {
        break;
      }
      if (stream.position <= before) break;
    }
  } catch {
    // A missing or malformed handle stream leaves the linked pipe unresolved.
  }
  return out;
}

/**
 * Group-1000 strings of the linked pipe's `PIPE-SERIAL` XDATA application.
 * The serial lives on the pipe entity, not on the dimension record.
 */
function pipeSerialFor(pipeHandle: bigint | undefined): string | undefined {
  if (pipeHandle === undefined || pipeHandle === 0n) return undefined;
  const pipe = cachedRecord(pipeHandle);
  if (!pipe) return undefined;
  if (pipe.className !== 'TCH_PIPE' && pipe.className !== 'TCH_DOUBLELINEPIPE') return undefined;
  for (const group of pipe.xdata ?? []) {
    if (group.application !== PIPE_SERIAL_APPLICATION) continue;
    for (const value of group.strings) {
      if (value.length > 0) return value;
    }
  }
  return undefined;
}

export function parseVPipeDim(record: VendorRecord, reasons: Map<string, number>): VPipeDimData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
    const symbolVersion = main.readByte();
    if (symbolVersion < 1 || symbolVersion > 4) {
      bump(reasons, 'vendor.tch.vpipedim_unsupported_version');
      return null;
    }
    if (symbolVersion === 4) {
      bump(reasons, 'vendor.tch.vpipedim_cipher_unsupported');
      return null;
    }
    // TDbSymbWithText: style handle (handle stream) + text height.
    main.readBitDouble();
    if (symbolVersion >= 2) {
      main.readBitDouble();
      // second hard-pointer handle, handle stream only
    }
    main.readBitShort(); // colour index
    const version = main.readByte();
    if (version < 1 || version > 2) {
      bump(reasons, 'vendor.tch.vpipedim_unsupported_version');
      return null;
    }
    if (version === 2) {
      const key = main.readByte();
      if (key >= 16) {
        bump(reasons, 'vendor.tch.vpipedim_cipher_unsupported');
        return null;
      }
    }
    const dimType = main.readBitShort();
    const subType = main.readBitShort();
    const start = main.read3BitDouble();
    const turn = main.read3BitDouble();
    const direction = main.read3BitDouble();
    const first = main.readBitDouble();
    const second = main.readBitDouble();
    // soft-pointer handle is in the handle stream
    const label = streams.text.next();
    if (![start.x, start.y, start.z, turn.x, turn.y, turn.z,
      direction.x, direction.y, direction.z, first, second].every(Number.isFinite)) {
      bump(reasons, 'vendor.tch.vpipedim_geometry_invalid');
      return null;
    }
    const handles = readHandleSlots(record);
    const linked = handles.length > 0 ? handles[handles.length - 1] : undefined;
    const pipeHandle = linked !== undefined && linked !== 0n ? linked : undefined;
    const pipeSerial = pipeSerialFor(pipeHandle);
    return {
      version, dimType, subType, start, turn, direction, first, second, label, scale,
      ...(pipeHandle !== undefined ? { pipeHandle } : {}),
      ...(pipeSerial !== undefined ? { pipeSerial } : {}),
    };
  } catch {
    bump(reasons, 'vendor.tch.vpipedim_layout');
    return null;
  }
}

export function vPipeDimPrimitives(data: VPipeDimData, reasons: Map<string, number>): Primitive[] {
  const out: Primitive[] = [];
  const span = Math.hypot(data.turn.x - data.start.x, data.turn.y - data.start.y);
  if (span > 1e-9) out.push({ kind: 1, points: [data.start, data.turn] });
  const scale = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 1;
  const dl = Math.hypot(data.direction.x, data.direction.y);
  const ux = dl > 1e-12 ? data.direction.x / dl : 1;
  const uy = dl > 1e-12 ? data.direction.y / dl : 0;
  const length = Math.max(0, data.first) * scale;
  const end = { x: data.turn.x + ux * length, y: data.turn.y + uy * length, z: data.turn.z };
  if (length > 1e-9) out.push({ kind: 1, points: [data.turn, end] });
  if (data.label) {
    const height = 3.5 * scale;
    const offset = 0.2 * height;
    const rotation = Math.atan2(uy, ux);
    const label = data.pipeSerial !== undefined && data.pipeSerial.length > 0
      ? `${data.label}-${data.pipeSerial}`
      : data.label;
    if (data.pipeSerial === undefined) {
      bump(reasons, 'vendor.tch.vpipedim_pipe_serial_pending');
    }
    out.push({
      kind: 4, text: label,
      origin: { x: end.x - uy * offset, y: end.y + ux * offset, z: data.turn.z },
      height, rotation: rotation < 0 ? rotation + Math.PI * 2 : rotation,
      wrapWidth: 0, attachment: 9,
    });
  }
  if (out.length === 0) bump(reasons, 'vendor.tch.vpipedim_no_display');
  return out;
}
