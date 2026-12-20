// YAND records frame -> YANE semantics rows (parameter extraction).

import type { VendorRecord } from '../abi/types.ts';
import { attributeTypeName, probeAttributes } from '../core/attributes.ts';
import type { Point3 } from '../core/bit-reader.ts';
import { bump } from '../core/diagnostics.ts';
import type { TchAttributeEntry } from '../core/t20.ts';
import { parseEquipment, parsePipeValve } from '../entities/water/pipe.ts';
import { replaceRecordCache } from '../plugin/properties.ts';
import { areaRedLineSemantics, arrowSemantics, axisLabelSemantics, axisSemantics, blockInsertSemantics, circleTextSemantics, composingSemantics, coordSemantics, cornerWindowSemantics, cutSemantics, dimension2Semantics, drawingIndexSemantics, drawingNameSemantics, elevationSemantics, equipDim2Semantics, equipDimSemantics, equipmentDimSemantics, errorMsgSemantics, indexPointerSemantics, insightSemantics, legacyDimensionSemantics, modiSemantics, multiLeaderSemantics, northThumbSemantics, promptMarkSemantics, radiusDimSemantics, ruptureSemantics, sectionSemantics, sheetSemantics, symmetrySemantics, textSemantics, verticalSectionSemantics } from './domains/annotation.ts';
import { apronSemantics, arcRoadSemantics, arcStairSemantics, archSectionSemantics, ascentSemantics, autoStairSemantics, balconySemantics, columnSemantics, cornerStairSemantics, crossStairSemantics, curtainWallSemantics, curveStairSemantics, dormerSemantics, doubleMulStairSemantics, emptyBodySemantics, evacPathSemantics, floorRectSemantics, handRailSemantics, landformSemantics, lineRoadSemantics, lineStairSemantics, multiStairSemantics, mvInsertSemantics, openingSemantics, openingSlotSemantics, parallelStairSemantics, parkingSemantics, railSemantics, rectCornerStairSemantics, rectStairSemantics, roadSemantics, roofExtraSemantics, roofSemantics, scissorsStairSemantics, slabSemantics, spaceSemantics, stepSemantics, triangleStairSemantics, vertSlabSemantics, wallPatchSemantics, wallSemantics } from './domains/architecture.ts';
import { cableDimSemantics, cableTraySemantics, eEquipmentSemantics, eFittingSemantics, equRelativeDimSemantics, netShelfSemantics, wireDim2Semantics, wireDimSemantics } from './domains/electric.ts';
import { cameraSemantics, curveMeshPlainSemantics, curveMeshSemantics, edgeCompSemantics, indexInsightSemantics, interfacesBaseSemantics, katanaSemantics, polyCurveSemantics, polyMesh2Semantics, polyMeshSemantics, rectSemantics, regionSemantics, stakeSemantics } from './domains/general.ts';
import { airLetsSemantics, ceilingScreenSemantics, ductNodeSemantics, fanSemantics, fireSemantics, floorPipeSemantics, hEquipmentSemantics, hvacDimensionExSemantics, hvacDimensionSemantics, hvacDuctSemantics, hvacEquipmentSemantics, hvacFittingSemantics, idDotSemantics, idProcessLineSemantics, identitySemantics, radiatorSemantics, sectionPathSignSemantics, slopeSemantics, smokeControlZoneSemantics, ventPipeSemantics } from './domains/hvac.ts';
import { reinIndexDimSemantics, struBarSemantics, struBeamSemantics, struFloorSlabSemantics, struHangerSemantics, struHoleSemantics, struPlainNumberSemantics, struReinBarSemantics, struSectStairSemantics, struSelfBaseSemantics, struStirrupSemantics, struSymbFocusSemantics, struSymbInsituSemantics, struWColuSemantics } from './domains/structure.ts';
import { blockPlacementSemantics, doubleLinePipeReducerSemantics, estrmSemantics, fireExtinguisherSemantics, flangeSemantics, pipeAttachmentSemantics, pipeBaseSemantics, pipeCanalSemantics, pipeFittingSemantics, pipeLabelSemantics, pipeMultDimSemantics, pipeNodeSemantics, pipePrototypeSemantics, pipeSemantics, pipeTextSemantics, poolSemantics, pumpSemantics, sumpPitSemantics, trenchFittingSemantics, trenchSemantics, underlyingSurfaceSemantics, vPipeDimSemantics, verticalSectionFeedSemantics, waterAllotSemantics, waterTankSemantics, wellDimSemantics, wellSemantics } from './domains/water.ts';
import { decoder, encoder, handleHex, hasNonFinite } from './helpers.ts';
import { MAX_ATTRIBUTES, MAX_SEMANTICS_ROWS, MAX_SEMANTICS_ROW_BYTES, PENDING_GEOMETRY_DIAGNOSTIC, SEMANTICS_DECODER, SEMANTICS_SCHEMA_MAX, UNSUPPORTED_CLASS_DIAGNOSTIC } from './types.ts';
import type { ExtractedParams, SemanticsAttribute, SemanticsFrameRow, SemanticsRef, SemanticsRow, SemanticsSource, SemanticsStatus, SemanticsUnits } from './types.ts';


// ---------------------------------------------------------------------------
// Extraction: records → rows
// ---------------------------------------------------------------------------

/** One row per record, in record order. Unknown classes stay unsupported. */
export function extractSemanticsFromRecords(
  records: readonly VendorRecord[],
): SemanticsFrameRow[] {
  if (records.length > MAX_SEMANTICS_ROWS) {
    throw new Error('vendor.semantics.too_many_rows');
  }
  // Equipment decoding rejects a map slot that names another TCH entity; the
  // cache makes the same rule available to the import-time semantics pass.
  replaceRecordCache(records);
  return records.map(record => extractRecord(record));
}


export function extractRecord(record: VendorRecord): SemanticsFrameRow {
  const reasons = new Map<string, number>();
  let parsed: ExtractedParams | null = null;
  try {
    parsed = extractParams(record, reasons);
  } catch (error) {
    // One malformed record must not abort the whole import pass.
    bump(
      reasons,
      error instanceof Error && error.message === 'vendor.truncated'
        ? 'vendor.tch.semantics_truncated'
        : 'vendor.tch.semantics_layout',
    );
  }
  let diagnostics = [...reasons.keys()].sort();
  let attributes: SemanticsAttribute[] = [];
  let probeBase: number | undefined;
  let protectedBody = false;
  let attributeFailure: string | null = null;
  try {
    const probe = probeAttributes(record);
    attributes = toSemanticsAttributes(probe.entries);
    probeBase = probe.base.plainVersion;
    protectedBody = probe.base.protectedBody;
    if (attributes.length >= MAX_ATTRIBUTES) {
      bump(reasons, 'vendor.semantics.attributes_truncated');
      diagnostics = [...reasons.keys()].sort();
    }
  } catch (error) {
    attributeFailure = error instanceof Error ? error.message : 'vendor.tch.attributes_layout';
  }

  const source: SemanticsSource = {
    handle: handleHex(record.handle),
    dwg_version: record.dwgVersion,
    decoder: SEMANTICS_DECODER,
  };
  if (parsed?.base !== undefined) source.tch_base = parsed.base;
  else if (probeBase !== undefined) source.tch_base = probeBase;
  if (parsed?.classVersion !== undefined) source.class_version = parsed.classVersion;
  if (protectedBody) source.protected = true;

  let status: SemanticsStatus = parsed?.status ?? 'unsupported';
  let params: Record<string, unknown> = parsed?.params ?? {};
  let refs: SemanticsRef[] = parsed?.refs ?? [];
  let units: SemanticsUnits = parsed?.units ?? {};
  if (parsed === null) {
    // No class decoder ran. The property table still carries the real
    // parameters (`attributes`), so the row is `partial` rather than claiming
    // the whole record is unreadable; only geometry is missing.
    if (attributes.length > 0) {
      status = 'partial';
      if (diagnostics.length === 0) diagnostics = [PENDING_GEOMETRY_DIAGNOSTIC];
    } else {
      status = 'unsupported';
      if (diagnostics.length === 0) {
        diagnostics = attributeFailure
          ? [UNSUPPORTED_CLASS_DIAGNOSTIC, attributeFailure]
          : [UNSUPPORTED_CLASS_DIAGNOSTIC];
      }
    }
  }
  if (parsed !== null && hasNonFinite(params)) {
    // Non-finite values are refused, never repaired into `null` on the wire.
    status = 'unsupported';
    diagnostics = ['vendor.semantics.non_finite'];
    params = {};
    refs = [];
    units = {};
  }

  let row: SemanticsRow = {
    kind: 'tch',
    class: record.className,
    schema: SEMANTICS_SCHEMA_MAX,
    status,
    diagnostics,
    source,
    units,
    attributes,
    params,
    refs,
  };
  if (encoder.encode(JSON.stringify(row)).byteLength > MAX_SEMANTICS_ROW_BYTES) {
    row = {
      kind: 'tch',
      class: record.className,
      schema: SEMANTICS_SCHEMA_MAX,
      status: 'unsupported',
      diagnostics: ['vendor.semantics.row_too_large'],
      source,
      units: {},
      attributes: [],
      params: {},
      refs: [],
    };
  }
  return { key: record.handle, sourceHandle: record.handle, row };
}


/** Convert property-table entries into the persisted, JSON-safe row shape. */
export function toSemanticsAttributes(entries: readonly TchAttributeEntry[]): SemanticsAttribute[] {
  const out: SemanticsAttribute[] = [];
  for (const entry of entries) {
    if (out.length >= MAX_ATTRIBUTES) break;
    out.push({
      name: entry.name,
      type: attributeTypeName(entry.type, entry.source),
      value: attributeValue(entry.value),
    });
  }
  return out;
}


export function attributeValue(value: TchAttributeEntry['value']): unknown {
  if (value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === 'number') {
      return (value as number[]).map(item => (Number.isFinite(item) ? item : null));
    }
    return (value as TchAttributeEntry[]).map(item => ({
      name: item.name,
      type: attributeTypeName(item.type, item.source),
      value: attributeValue(item.value),
    }));
  }
  const point = value as Point3;
  if (typeof point.x === 'number' && typeof point.y === 'number') {
    const z = typeof point.z === 'number' ? point.z : 0;
    return [point.x, point.y, z].map(item => (Number.isFinite(item) ? item : null));
  }
  return null;
}


/** P0 coverage. Everything else returns `null` without touching `reasons`. */
export function extractParams(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  switch (record.className) {
    case 'TCH_WALL':
      return wallSemantics(record, reasons);
    case 'TCH_COLUMN':
      return columnSemantics(record, reasons);
    case 'TCH_SPACE':
    case 'TCH_FIREZONE':
      return spaceSemantics(record, reasons);
    case 'TCH_SLAB':
      return slabSemantics(record, reasons);
    case 'TCH_STEP':
      return stepSemantics(record, reasons);
    case 'TCH_HANDRAIL':
      return handRailSemantics(record, reasons);
    case 'TCH_EVACPATH':
      return evacPathSemantics(record, reasons);
    case 'TCH_FLOORRECT':
      return floorRectSemantics(record, reasons);
    case 'TCH_SYMB_CUT':
    case 'TCH_CUT':
      return cutSemantics(record, reasons);
    case 'TCH_BALCONY':
      return balconySemantics(record, reasons);
    case 'TCH_RAIL':
      return railSemantics(record, reasons);
    case 'TCH_SLOPEROOF':
    case 'TCH_DUALROOF':
      return roofSemantics(record, reasons);
    case 'TCH_POLY_CURVE':
    case 'TCH_PATH_ARRAY':
      return polyCurveSemantics(record, reasons);
    case 'TCH_MVINSERT':
      return mvInsertSemantics(record, reasons);
    case 'TCH_COMPOSING':
      return composingSemantics(record, reasons);
    case 'TCH_APRON':
      return apronSemantics(record, reasons);
    case 'TCH_OPENINGSLOT':
      return openingSlotSemantics(record, reasons);
    case 'TCH_AREAREDLINE':
      return areaRedLineSemantics(record, reasons);
    case 'TCH_WALL_PATCH':
    case 'TCH_WALLPATCH':
      return wallPatchSemantics(record, reasons);
    case 'TCH_LANDFORM':
      return landformSemantics(record, reasons);
    case 'TCH_VERTSLAB':
      return vertSlabSemantics(record, reasons);
    case 'TCH_CURTAIN_WALL':
      return curtainWallSemantics(record, reasons);
    case 'TCH_SHEET':
      return sheetSemantics(record, reasons);
    case 'TCH_DIMENSION':
    case 'TCH_DIM':
      return legacyDimensionSemantics(record, reasons);
    case 'TCH_DIMENSION2':
      return dimension2Semantics(record, reasons);
    case 'TCH_LINESTAIR':
      return lineStairSemantics(record, reasons);
    case 'TCH_RECTSTAIR':
      return rectStairSemantics(record, reasons);
    case 'TCH_ELEVATION':
    case 'TCH_DOTE':
    case 'TCH_DOTE_M_M':
      return elevationSemantics(record, reasons);
    case 'TCH_MULTILEADER':
      return multiLeaderSemantics(record, reasons);
    case 'TCH_ARROW':
      return arrowSemantics(record, reasons);
    case 'TCH_RUPTURE':
      return ruptureSemantics(record, reasons);
    case 'TCH_MODI':
      return modiSemantics(record, reasons);
    case 'TCH_RADIUSDIM':
      return radiusDimSemantics(record, reasons);
    case 'TCH_AXIS_LABEL':
      return axisLabelSemantics(record, reasons);
    case 'TCH_DRAWINGINDEX':
      return drawingIndexSemantics(record, reasons);
    case 'TCH_DRAWINGNAME':
      return drawingNameSemantics(record, reasons);
    case 'TCH_NORTHTHUMB':
      return northThumbSemantics(record, reasons);
    case 'TCH_SYMB_SECTION':
      return sectionSemantics(record, reasons);
    case 'TCH_INDEXPOINTER':
      return indexPointerSemantics(record, reasons);
    case 'TCH_CORNER_WINDOW':
      return cornerWindowSemantics(record, reasons);
    case 'TCH_PIPEFITTING':
      return pipeFittingSemantics();
    case 'TCH_RECT':
      return rectSemantics(record, reasons);
    case 'TCH_SLOPE':
      return slopeSemantics(record, reasons);
    case 'TCH_ARCSTAIR':
      return arcStairSemantics(record, reasons);
    case 'TCH_CURVESTAIR':
      return curveStairSemantics(record, reasons);
    case 'TCH_NETSHELF':
      return netShelfSemantics(record, reasons);
    case 'TCH_PROMPTMARK':
      return promptMarkSemantics(record, reasons);
    case 'TCH_ERRORMSG':
      return errorMsgSemantics(record, reasons);
    case 'TCH_POLYMESH':
      return polyMeshSemantics(record, reasons);
    case 'TCH_TDBINSIGHT':
      return insightSemantics(record, reasons);
    case 'TCH_COORD':
      return coordSemantics(record, reasons);
    case 'TCH_POLYMESH2':
      return polyMesh2Semantics(record, reasons);
    case 'TCH_CURVEMESH':
      return curveMeshPlainSemantics(record, reasons);
    case 'TCH_REGION':
      return regionSemantics(record, reasons);
    case 'TCH_CAMERA':
      return cameraSemantics(record, reasons);
    case 'TCH_CUSPROOF':
    case 'TCH_MOUNTROOF':
      return roofExtraSemantics(record, reasons);
    case 'TCH_WIREDIM':
      return wireDimSemantics(record, reasons);
    case 'TCH_EEQUIPMENT':
      return eEquipmentSemantics(record, reasons);
    case 'TCH_EFITTING':
      return eFittingSemantics(record, reasons);
    case 'TCH_VPIPEDIM':
      return vPipeDimSemantics(record, reasons);
    case 'TCH_RADIATOR':
      return radiatorSemantics(record, reasons);
    case 'TCH_FLANGE':
      return flangeSemantics(record, reasons);
    case 'TCH_PUMP':
      return pumpSemantics(record, reasons);
    case 'TCH_WATERTANK':
      return waterTankSemantics(record, reasons);
    case 'TCH_SUMPPIT':
      return sumpPitSemantics(record, reasons);
    case 'TCH_CIRCLETEXT':
      return circleTextSemantics(record, reasons);
    case 'TCH_PIPETEXT':
      return pipeTextSemantics(record, reasons);
    case 'TCH_PIPELABEL':
      return pipeLabelSemantics(record, reasons);
    case 'TCH_STAKE':
      return stakeSemantics(record, reasons);
    case 'TCH_PIPEMULTDIM':
      return pipeMultDimSemantics(record, reasons);
    case 'TCH_WELL':
      return wellSemantics(record, reasons);
    case 'TCH_WELLDIM':
      return wellDimSemantics(record, reasons);
    case 'TCH_VENTPIPE':
      return ventPipeSemantics(record, reasons);
    case 'TCH_FAN':
    case 'TCH_FANCOIL':
      return fanSemantics(record, reasons);
    case 'TCH_FLOORPIPE':
      return floorPipeSemantics(record, reasons);
    case 'TCH_WATERALLOT':
      return waterAllotSemantics(record, reasons);
    case 'TCH_DOUBLELINEPIPEREDUCER':
      return doubleLinePipeReducerSemantics(record, reasons);
    case 'TCH_TRENCHFITTING':
      return trenchFittingSemantics(record, reasons);
    case 'TCH_TRENCH':
      return trenchSemantics(record, reasons);
    case 'TCH_VERTICALSECTION':
      return verticalSectionSemantics(record, reasons);
    case 'TCH_FIRE':
      return fireSemantics(record, reasons);
    case 'TCH_SECTIONPATHSIGN':
      return sectionPathSignSemantics(record, reasons);
    case 'TCH_EQUIPDIM':
      return equipDimSemantics(record, reasons);
    case 'TCH_EQUIPMENTDIM':
      return equipmentDimSemantics(record, reasons);
    case 'TCH_EQUIPDIM2':
      return equipDim2Semantics(record, reasons);
    case 'TCH_KATANA':
      return katanaSemantics(record, reasons);
    case 'TCH_AXIS':
      return axisSemantics(record, reasons);
    case 'TCH_STRUPLAINNUMBER':
      return struPlainNumberSemantics(record, reasons);
    case 'TCH_STRUHANGER':
      return struHangerSemantics(record, reasons);
    case 'TCH_STRUBARBASE':
      return struBarSemantics(record, reasons);
    case 'TCH_STRUBEAM':
      return struBeamSemantics(record, reasons);
    case 'TCH_STRUSECTSTAIR':
      return struSectStairSemantics(record, reasons);
    case 'TCH_STRU_WCOLUSECT':
      return struWColuSemantics(record, reasons);
    case 'TCH_STRUSYMBFOCUS':
      return struSymbFocusSemantics(record, reasons);
    case 'TCH_STRUSYMBINSITU':
      return struSymbInsituSemantics(record, reasons);
    case 'TCH_STRUSELFBASE':
      return struSelfBaseSemantics(record, reasons);
    case 'TCH_STRUSTIRRUP':
      return struStirrupSemantics(record, reasons);
    case 'TCH_STRU_HOLE':
    case 'TCH_STRUSLABHOLE':
      return struHoleSemantics(record, reasons);
    case 'TCH_STRU_FLOORSLAB':
      return struFloorSlabSemantics(record, reasons);
    case 'TCH_REIN_INDEX_DIM':
      return reinIndexDimSemantics(record, reasons);
    case 'TCH_STRUREINBAR':
      return struReinBarSemantics(record, reasons);
    case 'TCH_AIRLETS':
      return airLetsSemantics(record, reasons);
    case 'TCH_CEILINGSCREEN':
      return ceilingScreenSemantics(record, reasons);
    case 'TCH_DUCTNODE':
      return ductNodeSemantics(record, reasons);
    case 'TCH_CABLETRY':
      return cableTraySemantics(record, reasons);
    case 'TCH_POOL':
      return poolSemantics(record, reasons);
    case 'TCH_ASCENT':
      return ascentSemantics(record, reasons);
    case 'TCH_WIREDIM2':
      return wireDim2Semantics(record, reasons);
    case 'TCH_CABLEDIM':
      return cableDimSemantics(record, reasons);
    case 'TCH_EQURELATIVEDIM':
      return equRelativeDimSemantics(record, reasons);
    case 'TCH_INDEXINSIGHT':
      return indexInsightSemantics(record, reasons);
    case 'TCH_HEQUIPMENT':
      return hEquipmentSemantics(record, reasons);
    case 'TCH_EDGECOMP':
      return edgeCompSemantics(record, reasons);
    case 'TCH_UNDERLYINGSURFACE':
      return underlyingSurfaceSemantics(record, reasons);
    case 'TCH_SMOKECONTROLZONE':
      return smokeControlZoneSemantics(record, reasons);
    case 'TCH_LAYOUTLEGEND':
    case 'TCH_PARKINGSPACE':
    case 'TCH_SECT_MSTAIR':
    case 'TCH_SECT_STAIR':
      return emptyBodySemantics(record, reasons);
    case 'TCH_ROAD':
      return roadSemantics(record, reasons);
    case 'TCH_LINEROAD':
      return lineRoadSemantics(record, reasons);
    case 'TCH_ARCROAD':
      return arcRoadSemantics(record, reasons);
    case 'TCH_PARKING':
      return parkingSemantics(record, reasons);
    case 'TCH_IDPROCESSLINE':
      return idProcessLineSemantics(record, reasons);
    case 'TCH_IDDOT':
      return idDotSemantics(record, reasons);
    case 'TCH_ESTRM':
      return estrmSemantics(record, reasons);
    case 'TCH_PIPEBASE':
      return pipeBaseSemantics(record, reasons);
    case 'TCH_INTERFACESOBJ':
    case 'TCH_DBEQUIPMENTBASE':
    case 'TCH_DBFITTINGBASE':
    case 'TCH_DBPARTBASE':
      return interfacesBaseSemantics(record, reasons);
    case 'TCH_PIPENODE':
      return pipeNodeSemantics(record, reasons);
    case 'TCH_PIPEATTACHMENT':
      return pipeAttachmentSemantics(record, reasons);
    case 'TCH_VERTICALSECTION_FEED':
      return verticalSectionFeedSemantics(record, reasons);
    case 'TCH_PIPEPROTOTYPE':
      return pipePrototypeSemantics(record, reasons);
    case 'TCH_PIPECANAL':
      return pipeCanalSemantics(record, reasons);
    case 'TCH_FIRE_EXTINGUISHER':
      return fireExtinguisherSemantics(record, reasons);
    case 'TCH_DORMER':
      return dormerSemantics(record, reasons);
    case 'TCH_SYMMETRY':
      return symmetrySemantics(record, reasons);
    case 'TCH_OPENING':
    case 'TCH_WINDOW':
    case 'TCH_BAND_WINDOW':
      return openingSemantics(record, reasons);
    case 'TCH_TEXT':
    case 'TCH_MTEXT':
    case 'TCH_MTEXTNEW':
      return textSemantics(record, reasons);
    case 'TCH_BLOCK_INSERT':
      return blockInsertSemantics(record, reasons);
    case 'TCH_DBHVACDUCT':
      return hvacDuctSemantics(record, reasons);
    case 'TCH_DBHFITTING':
      return hvacFittingSemantics(record, reasons);
    case 'TCH_HVACDIMENSION':
      return hvacDimensionSemantics(record, reasons);
    case 'TCH_HVACDIMENSIONEX':
      return hvacDimensionExSemantics(record, reasons);
    case 'TCH_IDENTITY':
      return identitySemantics(record, reasons);
    case 'TCH_Section':
      return archSectionSemantics(record, reasons);
    case 'TCH_AUTOSTAIR':
      return autoStairSemantics(record, reasons);
    case 'TCH_CORNERSTAIR':
      return cornerStairSemantics(record, reasons);
    case 'TCH_CROSSSTAIR':
      return crossStairSemantics(record, reasons);
    case 'TCH_RECTCORNERSTAIR':
      return rectCornerStairSemantics(record, reasons);
    case 'TCH_TRIANGLESTAIR':
      return triangleStairSemantics(record, reasons);
    case 'TCH_PARALLELSTAIR':
      return parallelStairSemantics(record, reasons);
    case 'TCH_SCISSORSSTAIR':
      return scissorsStairSemantics(record, reasons);
    case 'TCH_DOUBLEMULSTAIR':
      return doubleMulStairSemantics(record, reasons);
    case 'TCH_MULTISTAIR':
      return multiStairSemantics(record, reasons);
    case 'TCH_CURVEMESH2':
      return curveMeshSemantics(record, reasons);
    case 'TCH_PIPE':
    case 'TCH_DOUBLELINEPIPE':
      return pipeSemantics(record, reasons);
    case 'TCH_EQUIPMENT':
      return blockPlacementSemantics(record, reasons, parseEquipment);
    case 'TCH_PIPEVALVE':
      return blockPlacementSemantics(record, reasons, parsePipeValve);
    case 'TCH_DBHEQUIPMENT':
      return hvacEquipmentSemantics(record, reasons);
    default:
      return null;
  }
}
