// Two-pass records decoding: wall/opening cuts, per-class dispatch, diagnostics.

import type { DecodedEntity, Primitive, VendorRecord } from '../abi/types.ts';
import { reader } from '../core/bit-reader.ts';
import { readCipherBody } from '../core/cipher.ts';
import { coverageSummary, tchClassInfo } from '../core/classes.ts';
import { bump, formatCounts } from '../core/diagnostics.ts';
import { decodeOpening, openingPrimitives } from '../entities/architecture/opening.ts';
import type { OpeningCut, OpeningData } from '../entities/architecture/opening.ts';
import { parseWall, wallPrimitives } from '../entities/architecture/wall.ts';
import type { WallData, WallPlanColumn, WallPlanContext } from '../entities/architecture/wall.ts';
import { parseColumn } from '../entities/architecture/column.ts';
import { flangePlanPrimitives, parseFlange } from '../entities/water/flange.ts';
import type { FlangePipeInfo, FlangeViewContext } from '../entities/water/flange.ts';
import { buildPipe, parsePipe, parsePipeFitting, parsePipeValve } from '../entities/water/pipe.ts';
import type { PipeData, PipeFittingData, PipePlanContext, PipePlanValve } from '../entities/water/pipe.ts';
import { parseWell } from '../entities/water/well.ts';
import type { WellData } from '../entities/water/well.ts';
import { parseWellDim, wellDimPrimitives } from '../entities/water/welldim.ts';
import {
  handRailPrimitives, handrailStairClipLines, parseHandRail,
} from '../entities/architecture/handrail.ts';
import { buildLineStair, handrailTraceQuads, parseLineStair } from '../entities/architecture/stair.ts';
import type { HandrailTraceQuad } from '../entities/architecture/stair.ts';
import { parseSlab, slabPrimitives } from '../entities/architecture/slab.ts';
import { MAX_DIAGNOSTICS, RESULT_STATUS_OK, RESULT_STATUS_UNSUPPORTED } from '../abi/constants.ts';
import { buildResult } from '../abi/result.ts';
import { DECODERS } from './decoders.ts';


/**
 * The one export the host calls for decoding. Dispatches on the input magic:
 * `YAND` keeps the ABI v1 records → primitives pass byte-identical, `YANS`
 * rebuilds the same primitives from persisted semantics (ADR 0030 D8).
 */
export const OPENING_CLASSES = new Set(['TCH_OPENING', 'TCH_WINDOW', 'TCH_BAND_WINDOW']);


export function decodeRecords(
  token: bigint,
  generation: bigint,
  records: readonly VendorRecord[],
): ArrayBuffer {
  const decoded = new Map<string, number>();
  const unsupported = new Map<string, number>();
  const noDisplay = new Map<string, number>();
  const pending = new Map<string, number>();
  const reasons = new Map<string, number>();
  const walls = new Map<VendorRecord, WallData>();
  const wallByHandle = new Map<bigint, WallData>();
  const wallHandles = new Set<bigint>();
  const decodedWallHandles = new Set<bigint>();
  const openings: Array<{ wall: bigint; cut: OpeningCut }> = [];
  const openingsByRecord = new Map<VendorRecord, OpeningData>();
  const working = records.map(unprotectRecord);
  const handrailClips = working.some(record => record.className === 'TCH_HANDRAIL')
    ? handrailStairClipLines(working)
    : [];
  const handrailTraces: HandrailTraceQuad[] = [];
  if (working.some(record => record.className === 'TCH_HANDRAIL')) {
    for (const record of working) {
      if (record.className !== 'TCH_HANDRAIL') continue;
      try {
        const rail = parseHandRail(record, new Map());
        if (rail) handrailTraces.push(...handrailTraceQuads(rail));
      } catch {
        // Invalid handrails are reported by their own decoder in phase 2.
      }
    }
  }
  for (const record of working) {
    if (record.className === 'TCH_WALL') wallHandles.add(record.handle);
  }

  // Phase 1: parse walls and openings; walls are rebuilt after all cuts are known.
  for (const record of working) {
    if (record.className === 'TCH_WALL') {
      try {
        const data = parseWall(record, reasons);
        if (data) {
          walls.set(record, data);
          wallByHandle.set(record.handle, data);
          decodedWallHandles.add(record.handle);
        }
      } catch (error) {
        bump(reasons, failure('vendor.tch.wall', error));
      }
    } else if (OPENING_CLASSES.has(record.className)) {
      try {
        const opening = decodeOpening(record, reasons);
        if (opening) {
          openings.push({ wall: opening.wall, cut: opening.cut });
          openingsByRecord.set(record, opening);
        } else {
          bump(unsupported, record.className);
        }
      } catch (error) {
        bump(unsupported, record.className);
        bump(reasons, failure('vendor.tch.opening', error));
      }
    }
  }

  const byWall = new Map<bigint, OpeningCut[]>();
  for (const opening of openings) {
    if (!wallHandles.has(opening.wall)) {
      bump(reasons, 'vendor.tch.opening_wall_missing');
      continue;
    }
    if (!decodedWallHandles.has(opening.wall)) {
      bump(reasons, 'vendor.tch.opening_wall_undecoded');
      continue;
    }
    const list = byWall.get(opening.wall);
    if (list) list.push(opening.cut);
    else byWall.set(opening.wall, [opening.cut]);
  }

  // Flange plan geometry needs the adjacent double-line pipe fields.
  const flangePipes = new Map<bigint, FlangePipeInfo>();
  if (working.some(record => record.className === 'TCH_FLANGE')) {
    for (const record of working) {
      if (record.className !== 'TCH_PIPE' && record.className !== 'TCH_DOUBLELINEPIPE') continue;
      try {
        const pipe = parsePipe(record, new Map());
        if (!pipe || !pipe.doubleLine) continue;
        if (!(pipe.width > 0) || !(pipe.flangeOuter !== undefined && pipe.flangeOuter > 0) ||
            !(pipe.flangeThickness !== undefined && pipe.flangeThickness > 0)) continue;
        if (![pipe.width, pipe.flangeOuter, pipe.flangeThickness].every(Number.isFinite)) continue;
        flangePipes.set(record.handle, {
          width: pipe.width,
          outerDiameter: pipe.flangeOuter,
          thickness: pipe.flangeThickness,
        });
      } catch {
        // Invalid pipes are reported by their own decoder in phase 2.
      }
    }
  }
  const flangeContext: FlangeViewContext = { pipes: flangePipes };

  // Wall plan join/column clipping needs the outlines of the connected
  // columns and the decoded neighbor walls.
  const wallColumns = new Map<bigint, WallPlanColumn>();
  if (wallByHandle.size > 0) {
    for (const record of working) {
      if (record.className !== 'TCH_COLUMN') continue;
      try {
        const column = parseColumn(record, new Map());
        if (column) wallColumns.set(record.handle, { vertices: column.vertices });
      } catch {
        // Invalid columns are reported by their own decoder in phase 2.
      }
    }
  }
  const wallPlanContext: WallPlanContext = { walls: wallByHandle, columns: wallColumns };

  // Well dimensions print the two elevation fields of their attached well.
  const wellsByHandle = new Map<bigint, WellData>();
  if (working.some(record => record.className === 'TCH_WELLDIM')) {
    for (const record of working) {
      if (record.className !== 'TCH_WELL') continue;
      try {
        const well = parseWell(record, new Map());
        if (well) wellsByHandle.set(record.handle, well);
      } catch {
        // Invalid wells are reported by their own decoder in phase 2.
      }
    }
  }

  // Pipe plan geometry needs adjacent valve hide widths and fitting nodes.
  const planValves = new Map<bigint, PipePlanValve>();
  const planFittings = new Map<bigint, PipeFittingData>();
  const planPipes = new Map<bigint, PipeData>();
  const pipePlanRecords = working.filter(record =>
    record.className === 'TCH_PIPE' || record.className === 'TCH_DOUBLELINEPIPE');
  if (pipePlanRecords.length > 0) {
    for (const record of pipePlanRecords) {
      try {
        const pipe = parsePipe(record, new Map());
        if (pipe) planPipes.set(record.handle, pipe);
      } catch {
        // Invalid pipes are reported by their own decoder in phase 2.
      }
    }
    for (const record of working) {
      if (record.className === 'TCH_PIPEVALVE') {
        try {
          const placement = parsePipeValve(record, new Map());
          if (placement && placement.hideHalfWidth !== undefined) {
            planValves.set(record.handle, {
              handle: record.handle,
              point: placement.origin,
              hideHalfWidth: placement.hideHalfWidth,
            });
          }
        } catch {
          // The valve decoder reports its own failure in phase 2.
        }
      } else if (record.className === 'TCH_PIPEFITTING') {
        try {
          const fitting = parsePipeFitting(record, new Map());
          if (fitting) planFittings.set(record.handle, fitting);
        } catch {
          // The fitting decoder reports its own failure in phase 2.
        }
      }
    }
  }

  // Phase 2: emit entities in record order.
  const entities: DecodedEntity[] = [];
  for (const record of working) {
    try {
      let primitives: Primitive[] | null = null;
      if (record.className === 'TCH_WALL') {
        const data = walls.get(record);
        if (!data) {
          // Already explained by a `vendor.tch.wall_*` reason in phase 1; the
          // record still has no display, so it belongs to the refused bucket.
          bump(unsupported, 'TCH_WALL');
          continue;
        }
        primitives = wallPrimitives(
          data, byWall.get(record.handle) ?? [], reasons, wallPlanContext);
      } else if (OPENING_CLASSES.has(record.className)) {
        const opening = openingsByRecord.get(record);
        if (!opening) continue;
        primitives = openingPrimitives(opening, wallByHandle, reasons);
      } else if (record.className === 'TCH_FLANGE') {
        const flange = parseFlange(record, reasons);
        primitives = flange ? flangePlanPrimitives(flange, reasons, flangeContext) : null;
      } else if (record.className === 'TCH_PIPE' || record.className === 'TCH_DOUBLELINEPIPE') {
        const pipe = parsePipe(record, reasons);
        if (!pipe) {
          primitives = null;
        } else {
          const context: PipePlanContext = {
            valves: planValves.size > 0 ? planValves : undefined,
            fittings: planFittings.size > 0 ? planFittings : undefined,
            pipes: planPipes.size > 0 ? planPipes : undefined,
            pipeHandle: record.handle,
          };
          primitives = buildPipe(pipe, reasons, context);
        }
      } else if (record.className === 'TCH_WELLDIM') {
        const dim = parseWellDim(record, reasons);
        primitives = dim
          ? wellDimPrimitives(dim, reasons, dim.attachedWell !== undefined
            ? wellsByHandle.get(dim.attachedWell) : undefined)
          : null;
      } else if (record.className === 'TCH_HANDRAIL') {
        const rail = parseHandRail(record, reasons);
        primitives = rail ? handRailPrimitives(rail, reasons, handrailClips) : null;
      } else if (record.className === 'TCH_LINESTAIR') {
        const stair = parseLineStair(record, reasons);
        primitives = stair ? buildLineStair(stair, handrailTraces) : null;
      } else if (record.className === 'TCH_SLAB') {
        const slab = parseSlab(record, reasons);
        primitives = slab ? slabPrimitives(slab, reasons, handrailTraces) : null;
      } else {
        const decoder = DECODERS[record.className];
        if (decoder === undefined) {
          // Registered class without a geometry decoder (or a data container):
          // the attribute table is still decoded by the semantics pass, so the
          // record is valid-but-not-drawable, never "unsupported garbage".
          const info = tchClassInfo(record.className);
          if (info.geometry === 'pending') {
            bump(pending, record.className);
            bump(reasons, `vendor.tch.geometry_pending.${info.domain}`);
          }
          bump(noDisplay, record.className);
          continue;
        }
        primitives = decoder(record, reasons);
      }
      // Every record lands in exactly one bucket: it produced display
      // primitives, it is valid but draws nothing (for example a revision-cloud
      // or arrow record with no usable vertices), or it is refused. The
      // coverage line below proves the three buckets add up to the record count.
      if (primitives === null) {
        bump(unsupported, record.className);
        continue;
      }
      if (primitives.length === 0) {
        bump(noDisplay, record.className);
        continue;
      }
      entities.push({ handle: record.handle, primitives });
      bump(decoded, record.className);
    } catch (error) {
      // A decoder that throws refused the record: it belongs to the
      // `unsupported` bucket so the coverage proof still adds up.
      bump(unsupported, record.className);
      bump(reasons, failure(failurePrefix(record.className), error));
    }
  }

  const applied = entities.reduce((sum, entity) => sum + entity.primitives.length, 0);
  const status = entities.length > 0 ? RESULT_STATUS_OK : RESULT_STATUS_UNSUPPORTED;
  const diagnostics = buildDiagnostics(
    entities.length,
    working.length,
    decoded,
    unsupported,
    noDisplay,
    pending,
    reasons,
  );
  return buildResult(token, generation, status, applied, entities, diagnostics);
}


/** Unprotected copy of one record, or the original when it is not a cipher body. */
export function unprotectRecord(record: VendorRecord): VendorRecord {
  const version = record.main[record.mainSkipBits >>> 3] ?? 0;
  if (version < 9 || version > 14) return record;
  try {
    const main = reader(record.main, record.mainBits, record.mainSkipBits);
    const body = readCipherBody(main);
    return {
      ...record,
      main: body.bytes,
      mainBits: body.bits,
      mainSkipBits: 0,
    };
  } catch {
    return record;
  }
}


/** Stable diagnostic prefix for one class; unknown classes keep their name. */
export function failurePrefix(className: string): string {
  switch (className) {
    case 'TCH_WALL': return 'vendor.tch.wall';
    case 'TCH_COLUMN': return 'vendor.tch.column';
    case 'TCH_OPENING':
    case 'TCH_WINDOW':
    case 'TCH_BAND_WINDOW': return 'vendor.tch.opening';
    case 'TCH_ELEVATION': return 'vendor.tch.elevation';
    case 'TCH_ARROW': return 'vendor.tch.arrow';
    case 'TCH_MULTILEADER': return 'vendor.tch.multileader';
    case 'TCH_DIMENSION2': return 'vendor.tch.dimension';
    case 'TCH_AXIS_LABEL': return 'vendor.tch.axis';
    case 'TCH_RADIUSDIM': return 'vendor.tch.radiusdim';
    case 'TCH_LINESTAIR': return 'vendor.tch.linestair';
    case 'TCH_RECTSTAIR': return 'vendor.tch.rectstair';
    case 'TCH_RUPTURE': return 'vendor.tch.rupture';
    case 'TCH_MODI': return 'vendor.tch.modi';
    case 'TCH_DRAWINGINDEX': return 'vendor.tch.drawingindex';
    case 'TCH_DRAWINGNAME': return 'vendor.tch.drawingname';
    case 'TCH_NORTHTHUMB': return 'vendor.tch.norththumb';
    case 'TCH_BLOCK_INSERT': return 'vendor.tch.block_insert';
    case 'TCH_SYMB_SECTION': return 'vendor.tch.section';
    case 'TCH_INDEXPOINTER': return 'vendor.tch.indexpointer';
    case 'TCH_CORNER_WINDOW': return 'vendor.tch.cornerwindow';
    case 'TCH_DBHVACDUCT': return 'vendor.tch.hvacduct';
    case 'TCH_DBHFITTING': return 'vendor.tch.hvacfitting';
    case 'TCH_HVACDIMENSION': return 'vendor.tch.hvacdimension';
    case 'TCH_CURVEMESH2': return 'vendor.tch.curvemesh';
    case 'TCH_PIPE':
    case 'TCH_DOUBLELINEPIPE': return 'vendor.tch.pipe';
    case 'TCH_PIPEFITTING': return 'vendor.tch.pipefitting';
    case 'TCH_EQUIPMENT': return 'vendor.tch.equipment';
    case 'TCH_PIPEVALVE': return 'vendor.tch.pipevalve';
    case 'TCH_DBHEQUIPMENT': return 'vendor.tch.dbhequipment';
    default: return 'vendor.tch.text';
  }
}


export function failure(prefix: string, error: unknown): string {
  return isTruncated(error) ? `${prefix}_truncated` : `${prefix}_layout`;
}


export function isTruncated(error: unknown): boolean {
  return error instanceof Error && error.message === 'vendor.truncated';
}


export function buildDiagnostics(
  entityCount: number,
  recordCount: number,
  decoded: Map<string, number>,
  unsupported: Map<string, number>,
  noDisplay: Map<string, number>,
  pending: Map<string, number>,
  reasons: Map<string, number>,
): string[] {
  const messages: string[] = [];
  if (entityCount === 0) messages.push('vendor.decoder_no_supported_entities');
  if (pending.size > 0) messages.push(`vendor.tch.classes: ${coverageSummary()}`);
  if (decoded.size > 0) messages.push(`vendor.tch.decoded: ${formatCounts(decoded)}`);
  if (unsupported.size > 0) messages.push(`vendor.tch.unsupported: ${formatCounts(unsupported)}`);
  if (noDisplay.size > 0) messages.push(`vendor.tch.no_display: ${formatCounts(noDisplay)}`);
  if (pending.size > 0) messages.push(`vendor.tch.geometry_pending: ${formatCounts(pending)}`);
  const sum = (counts: Map<string, number>): number => {
    let total = 0;
    for (const value of counts.values()) total += value;
    return total;
  };
  const accounted = sum(decoded) + sum(unsupported) + sum(noDisplay);
  if (accounted !== recordCount) {
    messages.push(`vendor.tch.unaccounted: ${recordCount - accounted}`);
  }
  for (const reason of [...reasons.keys()].sort()) {
    messages.push(`${reason}: ${reasons.get(reason) ?? 0}`);
  }
  return messages.slice(0, MAX_DIAGNOSTICS);
}
