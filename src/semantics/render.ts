// YANE/YANS rows -> display primitives (rebuilt, never persisted cuts).

import type { DecodedEntity, Primitive } from '../abi/types.ts';
import { bump, formatCounts } from '../core/diagnostics.ts';
import { buildDrawingIndex, buildDrawingName, buildNorthThumb } from '../entities/annotation/annotation-symbol.ts';
import { buildArrow, buildElevation, buildMultiLeader } from '../entities/annotation/annotation.ts';
import { areaRedLinePrimitives } from '../entities/annotation/arearedline.ts';
import { axisPrimitives, buildAxisLabelNative } from '../entities/annotation/axis.ts';
import { buildModi, buildRupture } from '../entities/annotation/break-line.ts';
import { circleTextPrimitives } from '../entities/annotation/circletext.ts';
import { composingPrimitives } from '../entities/annotation/composing.ts';
import { coordPrimitives } from '../entities/annotation/coord.ts';
import { cutPrimitives } from '../entities/annotation/cut.ts';
import { legacyDimensionPrimitives } from '../entities/annotation/dimension-old.ts';
import { buildDimension, buildRadiusDim } from '../entities/annotation/dimension.ts';
import { equipDimPrimitives } from '../entities/annotation/equipdim.ts';
import { equipmentDimPrimitives } from '../entities/annotation/equipment-dim.ts';
import { equipDim2Primitives } from '../entities/annotation/equipment-dim2.ts';
import { buildCornerWindow, buildIndexPointer, buildSection } from '../entities/annotation/index-symbol.ts';
import { insightPrimitives } from '../entities/annotation/insight.ts';
import { errorMsgPrimitives, promptMarkPrimitives } from '../entities/annotation/promptmark.ts';
import { sheetPrimitives } from '../entities/annotation/sheet.ts';
import { symmetryPrimitives } from '../entities/annotation/symmetry.ts';
import { textRowPrimitives } from '../entities/annotation/text.ts';
import { verticalSectionPrimitives } from '../entities/annotation/verticalsection.ts';
import { apronPrimitives } from '../entities/architecture/apron.ts';
import { arcStairPrimitives } from '../entities/architecture/arcstair.ts';
import { ascentPrimitives } from '../entities/architecture/ascent.ts';
import { balconyPrimitives } from '../entities/architecture/balcony.ts';
import { buildColumn } from '../entities/architecture/column.ts';
import { curtainWallPrimitives } from '../entities/architecture/curtainwall.ts';
import { curveStairPrimitives } from '../entities/architecture/curvestair.ts';
import { dormerPrimitives } from '../entities/architecture/dormer.ts';
import { evacPathPrimitives } from '../entities/architecture/evacpath.ts';
import { floorRectPrimitives } from '../entities/architecture/floorrect.ts';
import { handRailPrimitives } from '../entities/architecture/handrail.ts';
import { landformPrimitives } from '../entities/architecture/landform.ts';
import { mvInsertPrimitives } from '../entities/architecture/mvinsert.ts';
import { openingPrimitives } from '../entities/architecture/opening.ts';
import type { OpeningCut, OpeningData } from '../entities/architecture/opening.ts';
import { openingSlotPrimitives } from '../entities/architecture/openingslot.ts';
import { railPrimitives } from '../entities/architecture/rail.ts';
import { roofExtraPrimitives } from '../entities/architecture/roof-extra.ts';
import { roofPrimitives } from '../entities/architecture/roof.ts';
import { slabPrimitives } from '../entities/architecture/slab.ts';
import { spacePrimitives } from '../entities/architecture/space.ts';
import { buildLineStair, buildRectStair } from '../entities/architecture/stair.ts';
import { stepPrimitives } from '../entities/architecture/step.ts';
import { vertSlabPrimitives } from '../entities/architecture/vertslab.ts';
import { wallPrimitives } from '../entities/architecture/wall.ts';
import type { WallData } from '../entities/architecture/wall.ts';
import { wallPatchPrimitives } from '../entities/architecture/wallpatch.ts';
import { cableTrayPrimitives } from '../entities/electric/cabletray.ts';
import { eEquipmentPrimitives } from '../entities/electric/eequipment.ts';
import { eFittingPrimitives } from '../entities/electric/efit.ts';
import { netShelfPrimitives } from '../entities/electric/netshelf.ts';
import { wireDimPrimitives } from '../entities/electric/wiredim.ts';
import { wireDim2Primitives } from '../entities/electric/wiredim2.ts';
import { cableDimPrimitives } from '../entities/electric/cabledim.ts';
import { equRelativeDimPrimitives } from '../entities/electric/equrelativedim.ts';
import { indexInsightPrimitives } from '../entities/general/index-insight.ts';
import { hEquipmentPrimitives } from '../entities/hvac/hequipment.ts';
import { emptyBodyPrimitives } from '../entities/architecture/empty-body.ts';
import { sectStairPrimitives } from '../entities/architecture/sectstair.ts';
import { edgeCompPrimitives } from '../entities/general/edge-comp.ts';
import { underlyingSurfacePrimitives } from '../entities/water/underlying-surface.ts';
import { smokeControlZonePrimitives } from '../entities/hvac/smoke-control-zone.ts';
import { roadPrimitives } from '../entities/architecture/road.ts';
import { lineRoadPrimitives } from '../entities/architecture/line-road.ts';
import { arcRoadPrimitives } from '../entities/architecture/arc-road.ts';
import { parkingPrimitives } from '../entities/architecture/parking.ts';
import { idProcessLinePrimitives } from '../entities/hvac/id-process-line.ts';
import { idDotPrimitives } from '../entities/hvac/id-dot.ts';
import { estrmPrimitives } from '../entities/water/estrm.ts';
import { pipeBasePrimitives } from '../entities/water/pipe-base.ts';
import { cameraPrimitives } from '../entities/general/camera.ts';
import { interfacesBasePrimitives } from '../entities/general/interfaces-base.ts';
import { curveMeshPlainPrimitives } from '../entities/general/curve-mesh-plain.ts';
import { buildCurveMesh } from '../entities/general/curve-mesh.ts';
import { katanaPrimitives } from '../entities/general/katana.ts';
import { polyCurvePrimitives } from '../entities/general/polycurve.ts';
import { polyMeshPrimitives } from '../entities/general/polymesh.ts';
import { polyMesh2Primitives } from '../entities/general/polymesh2.ts';
import { rectPrimitives } from '../entities/general/rect.ts';
import { regionPrimitives } from '../entities/general/region.ts';
import { stakePrimitives } from '../entities/general/stake.ts';
import { airLetsPrimitives } from '../entities/hvac/airlets.ts';
import { fanPrimitives } from '../entities/hvac/fan.ts';
import { floorPipePrimitives } from '../entities/hvac/floorpipe.ts';
import { ceilingScreenPrimitives } from '../entities/hvac/ceilingscreen.ts';
import { ductNodePrimitives } from '../entities/hvac/ductnode.ts';
import { firePrimitives } from '../entities/hvac/fire.ts';
import { buildHvacDimension, buildHvacDuct, buildHvacEquipment, buildHvacFitting } from '../entities/hvac/hvac.ts';
import { radiatorPrimitives } from '../entities/hvac/radiator.ts';
import { sectionPathSignPrimitives } from '../entities/hvac/sectionpathsign.ts';
import { slopePrimitives } from '../entities/hvac/slope.ts';
import { ventPipePrimitives } from '../entities/hvac/ventpipe.ts';
import { reinIndexDimPrimitives } from '../entities/structure/reindim.ts';
import { struBarPrimitives } from '../entities/structure/strubar.ts';
import { struBeamPrimitives } from '../entities/structure/strubeam.ts';
import { struHangerPrimitives } from '../entities/structure/struhanger.ts';
import { struHolePrimitives } from '../entities/structure/struhole.ts';
import { struPlainNumberPrimitives } from '../entities/structure/struplainnumber.ts';
import { struReinBarPrimitives } from '../entities/structure/strureinbar.ts';
import { struSectStairPrimitives } from '../entities/structure/strusectstair.ts';
import { struSelfBasePrimitives } from '../entities/structure/struselfbase.ts';
import { struFloorSlabPrimitives } from '../entities/structure/struslab.ts';
import { struStirrupPrimitives } from '../entities/structure/strustirrup.ts';
import { struSymbFocusPrimitives } from '../entities/structure/strusymbfocus.ts';
import { struSymbInsituPrimitives } from '../entities/structure/strusymbinsitu.ts';
import { struWColuSectPrimitives } from '../entities/structure/struwcolu.ts';
import { flangePrimitives } from '../entities/water/flange.ts';
import { buildPipe } from '../entities/water/pipe.ts';
import { pipeLabelPrimitives } from '../entities/water/pipelabel.ts';
import { pipeMultDimPrimitives } from '../entities/water/pipemultdim.ts';
import { pipeTextPrimitives } from '../entities/water/pipetext.ts';
import { poolPrimitives } from '../entities/water/pool.ts';
import { pumpPrimitives } from '../entities/water/pump.ts';
import { trenchPrimitives } from '../entities/water/trench.ts';
import { trenchFittingPrimitives } from '../entities/water/trenchfitting.ts';
import { vPipeDimPrimitives } from '../entities/water/vpipedim.ts';
import { waterTankPrimitives } from '../entities/water/watertank.ts';
import { wellPrimitives } from '../entities/water/well.ts';
import { sumpPitPrimitives } from '../entities/water/sumppit.ts';
import { wellDimPrimitives } from '../entities/water/welldim.ts';
import { waterAllotPrimitives } from '../entities/water/waterallot.ts';
import { doubleLinePipeReducerPrimitives } from '../entities/water/double-line-reducer.ts';
import { pipeNodePrimitives } from '../entities/water/pipe-node.ts';
import { pipeAttachmentPrimitives } from '../entities/water/pipe-attachment.ts';
import { verticalSectionFeedPrimitives } from '../entities/water/verticalsection-feed.ts';
import { pipePrototypePrimitives } from '../entities/water/pipe-prototype.ts';
import { pipeCanalPrimitives } from '../entities/water/pipe-canal.ts';
import { fireExtinguisherPrimitives } from '../entities/water/fire-extinguisher.ts';
import { hvacDimensionExPrimitives } from '../entities/hvac/hvacdimensionex.ts';
import { identityPrimitives } from '../entities/hvac/identity.ts';
import { sectionPrimitives } from '../entities/architecture/section.ts';
import { autoStairPrimitives } from '../entities/architecture/autostair.ts';
import { cornerStairPrimitives } from '../entities/architecture/cornerstair.ts';
import { crossStairPrimitives } from '../entities/architecture/crossstair.ts';
import { rectCornerStairPrimitives } from '../entities/architecture/rectcornerstair.ts';
import { triangleStairPrimitives } from '../entities/architecture/trianglestair.ts';
import { parallelStairPrimitives } from '../entities/architecture/parallelstair.ts';
import { scissorsStairPrimitives } from '../entities/architecture/scissorsstair.ts';
import { doubleMulStairPrimitives } from '../entities/architecture/doublemulstair.ts';
import { multiStairPrimitives } from '../entities/architecture/multistair.ts';
import { areaRedLineFromRow, arrowFromRow, axisFromRow, axisLabelFromRow, circleTextFromRow, composingFromRow, coordFromRow, cornerWindowFromRow, cutFromRow, dimension2FromRow, drawingIndexFromRow, drawingNameFromRow, elevationFromRow, equipDim2FromRow, equipDimFromRow, equipmentDimFromRow, errorMsgFromRow, indexPointerFromRow, insightFromRow, legacyDimensionFromRow, modiFromRow, multiLeaderFromRow, northThumbFromRow, promptMarkFromRow, radiusDimFromRow, ruptureFromRow, sectionFromRow, sheetFromRow, symmetryFromRow, verticalSectionFromRow } from './domains/annotation.ts';
import { apronFromRow, arcRoadFromRow, arcStairFromRow, archSectionFromRow, ascentFromRow, autoStairFromRow, balconyFromRow, columnFromRow, cornerStairFromRow, crossStairFromRow, curtainWallFromRow, curveStairFromRow, dormerFromRow, doubleMulStairFromRow, emptyBodyFromRow, evacPathFromRow, floorRectFromRow, handRailFromRow, landformFromRow, lineRoadFromRow, lineStairFromRow, multiStairFromRow, mvInsertFromRow, openingFromRow, openingSlotFromRow, parallelStairFromRow, parkingFromRow, railFromRow, rectCornerStairFromRow, rectStairFromRow, roadFromRow, roofExtraFromRow, roofFromRow, scissorsStairFromRow, slabFromRow, spaceFromRow, stepFromRow, triangleStairFromRow, vertSlabFromRow, wallFromRow, wallPatchFromRow } from './domains/architecture.ts';
import { cableDimFromRow, cableTrayFromRow, eEquipmentFromRow, eFittingFromRow, equRelativeDimFromRow, netShelfFromRow, wireDim2FromRow, wireDimFromRow } from './domains/electric.ts';
import { cameraFromRow, curveMeshFromRow, curveMeshPlainFromRow, edgeCompFromRow, indexInsightFromRow, interfacesBaseFromRow, katanaFromRow, polyCurveFromRow, polyMesh2FromRow, polyMeshFromRow, rectFromRow, regionFromRow, stakeFromRow } from './domains/general.ts';
import { airLetsFromRow, ceilingScreenFromRow, ductNodeFromRow, fanFromRow, fireFromRow, floorPipeFromRow, hEquipmentFromRow, hvacDimensionExFromRow, hvacDimensionFromRow, hvacDuctFromRow, hvacEquipmentFromRow, hvacFittingFromRow, idDotFromRow, idProcessLineFromRow, identityFromRow, radiatorFromRow, sectionPathSignFromRow, slopeFromRow, smokeControlZoneFromRow, ventPipeFromRow } from './domains/hvac.ts';
import { reinIndexDimFromRow, struBarFromRow, struBeamFromRow, struFloorSlabFromRow, struHangerFromRow, struHoleFromRow, struPlainNumberFromRow, struReinBarFromRow, struSectStairFromRow, struSelfBaseFromRow, struStirrupFromRow, struSymbFocusFromRow, struSymbInsituFromRow, struWColuFromRow } from './domains/structure.ts';
import { doubleLinePipeReducerFromRow, estrmFromRow, fireExtinguisherFromRow, flangeFromRow, pipeAttachmentFromRow, pipeBaseFromRow, pipeCanalFromRow, pipeFromRow, pipeNodeFromRow, pipePrototypeFromRow, pipeLabelFromRow, pipeMultDimFromRow, pipeTextFromRow, poolFromRow, pumpFromRow, sumpPitFromRow, trenchFittingFromRow, trenchFromRow, underlyingSurfaceFromRow, vPipeDimFromRow, verticalSectionFeedFromRow, waterAllotFromRow, waterTankFromRow, wellDimFromRow, wellFromRow } from './domains/water.ts';
import { blockPrimitives, sumCounts, textPrimitives } from './helpers.ts';
import type { DecodedSemanticsFrame, RenderedSemantics } from './types.ts';


// ---------------------------------------------------------------------------
// Rendering: rows → primitives
// ---------------------------------------------------------------------------

/**
 * Rebuild the primitives for the rows whose `status` is `ok`, in row order.
 * Unsupported rows add their import-time diagnostics and contribute nothing;
 * wall cuts come from the opening rows, not from persisted polygons.
 */
export function renderSemantics(frame: DecodedSemanticsFrame): RenderedSemantics {
  const decoded = new Map<string, number>();
  const unsupported = new Map<string, number>();
  const noDisplay = new Map<string, number>();
  const reasons = new Map<string, number>();
  const declaredWalls = new Set<bigint>();
  const walls = new Map<bigint, WallData>();
  const wallByIndex = new Map<number, WallData>();
  const openingByIndex = new Map<number, OpeningData>();
  const primitivesByIndex = new Map<number, Primitive[]>();

  // Diagnostics from unsupported/partial rows are preserved verbatim (counted,
  // so 200k identical codes still produce one bounded line).
  for (const entry of frame.rows) {
    for (const code of entry.row.diagnostics ?? []) bump(reasons, code);
    if (entry.row.class === 'TCH_WALL') declaredWalls.add(entry.sourceHandle);
  }

  frame.rows.forEach((entry, index) => {
    const row = entry.row;
    if (row.status === 'partial') {
      // Parameters (attributes) are readable; geometry is not derived yet.
      bump(noDisplay, row.class);
      return;
    }
    if (row.status !== 'ok') {
      bump(unsupported, row.class);
      return;
    }
    switch (row.class) {
      case 'TCH_CEILINGSCREEN': {
        const screen = ceilingScreenFromRow(row);
        if (!screen) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, ceilingScreenPrimitives(screen, reasons));
        return;
      }
      case 'TCH_DORMER': {
        const dormer = dormerFromRow(row);
        if (!dormer) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, dormerPrimitives(dormer, reasons));
        return;
      }
      case 'TCH_WIREDIM2': {
        const dim = wireDim2FromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, wireDim2Primitives(dim));
        return;
      }
      case 'TCH_CABLEDIM': {
        const dim = cableDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, cableDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_EQURELATIVEDIM': {
        const dim = equRelativeDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, equRelativeDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_INDEXINSIGHT': {
        const insight = indexInsightFromRow(row);
        if (!insight) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, indexInsightPrimitives(insight, reasons));
        return;
      }
      case 'TCH_HEQUIPMENT': {
        const equip = hEquipmentFromRow(row);
        if (!equip) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, hEquipmentPrimitives(equip, reasons));
        return;
      }
      case 'TCH_LAYOUTLEGEND':
      case 'TCH_PARKINGSPACE': {
        const body = emptyBodyFromRow(row);
        if (!body) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, emptyBodyPrimitives(body, reasons));
        return;
      }
      case 'TCH_SECT_MSTAIR':
      case 'TCH_SECT_STAIR': {
        const body = emptyBodyFromRow(row);
        if (!body) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, sectStairPrimitives());
        return;
      }
      case 'TCH_ROAD': {
        const road = roadFromRow(row);
        if (!road) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, roadPrimitives(road, reasons));
        return;
      }
      case 'TCH_LINEROAD': {
        const road = lineRoadFromRow(row);
        if (!road) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, lineRoadPrimitives(road, reasons));
        return;
      }
      case 'TCH_ARCROAD': {
        const road = arcRoadFromRow(row);
        if (!road) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, arcRoadPrimitives(road, reasons));
        return;
      }
      case 'TCH_PARKING': {
        const parking = parkingFromRow(row);
        if (!parking) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, parkingPrimitives(parking, reasons));
        return;
      }
      case 'TCH_IDPROCESSLINE': {
        const line = idProcessLineFromRow(row);
        if (!line) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, idProcessLinePrimitives(line, reasons));
        return;
      }
      case 'TCH_IDDOT': {
        const dot = idDotFromRow(row);
        if (!dot) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, idDotPrimitives(dot, reasons));
        return;
      }
      case 'TCH_ESTRM': {
        const strm = estrmFromRow(row);
        if (!strm) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, estrmPrimitives(strm, reasons));
        return;
      }
      case 'TCH_PIPEBASE': {
        const base = pipeBaseFromRow(row);
        if (!base) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeBasePrimitives(base, reasons));
        return;
      }
      case 'TCH_EDGECOMP': {
        const edge = edgeCompFromRow(row);
        if (!edge) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, edgeCompPrimitives(edge, reasons));
        return;
      }
      case 'TCH_UNDERLYINGSURFACE': {
        const surface = underlyingSurfaceFromRow(row);
        if (!surface) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, underlyingSurfacePrimitives(surface, reasons));
        return;
      }
      case 'TCH_SMOKECONTROLZONE': {
        const zone = smokeControlZoneFromRow(row);
        if (!zone) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, smokeControlZonePrimitives(zone, reasons));
        return;
      }
      case 'TCH_INTERFACESOBJ':
      case 'TCH_DBEQUIPMENTBASE':
      case 'TCH_DBFITTINGBASE':
      case 'TCH_DBPARTBASE': {
        const base = interfacesBaseFromRow(row);
        if (!base) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, interfacesBasePrimitives(base, reasons));
        return;
      }
      case 'TCH_PIPENODE': {
        const node = pipeNodeFromRow(row);
        if (!node) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeNodePrimitives(node, reasons));
        return;
      }
      case 'TCH_PIPEATTACHMENT': {
        const attachment = pipeAttachmentFromRow(row);
        if (!attachment) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeAttachmentPrimitives(attachment, reasons));
        return;
      }
      case 'TCH_VERTICALSECTION_FEED': {
        const feed = verticalSectionFeedFromRow(row);
        if (!feed) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, verticalSectionFeedPrimitives(feed, reasons));
        return;
      }
      case 'TCH_PIPEPROTOTYPE': {
        const prototype = pipePrototypeFromRow(row);
        if (!prototype) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipePrototypePrimitives(prototype, reasons));
        return;
      }
      case 'TCH_PIPECANAL': {
        const canal = pipeCanalFromRow(row);
        if (!canal) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeCanalPrimitives(canal, reasons));
        return;
      }
      case 'TCH_FIRE_EXTINGUISHER': {
        const extinguisher = fireExtinguisherFromRow(row);
        if (!extinguisher) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, fireExtinguisherPrimitives(extinguisher, reasons));
        return;
      }
      case 'TCH_ASCENT': {
        const ascent = ascentFromRow(row);
        if (!ascent) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, ascentPrimitives(ascent, reasons));
        return;
      }
      case 'TCH_POOL': {
        const pool = poolFromRow(row);
        if (!pool) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, poolPrimitives(pool, reasons));
        return;
      }
      case 'TCH_CABLETRY': {
        const tray = cableTrayFromRow(row);
        if (!tray) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, cableTrayPrimitives(tray, reasons));
        return;
      }
      case 'TCH_DUCTNODE': {
        const node = ductNodeFromRow(row);
        if (!node) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, ductNodePrimitives(node, reasons));
        return;
      }
      case 'TCH_AIRLETS': {
        const air = airLetsFromRow(row);
        if (!air) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, airLetsPrimitives(air, reasons));
        return;
      }
      case 'TCH_STRUREINBAR': {
        const item = struReinBarFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struReinBarPrimitives(item, reasons));
        return;
      }
      case 'TCH_REIN_INDEX_DIM': {
        const item = reinIndexDimFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, reinIndexDimPrimitives(item, reasons));
        return;
      }
      case 'TCH_STRU_FLOORSLAB': {
        const item = struFloorSlabFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struFloorSlabPrimitives(item, reasons));
        return;
      }
      case 'TCH_STRUSLABHOLE':
      case 'TCH_STRU_HOLE': {
        const item = struHoleFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struHolePrimitives(item, reasons));
        return;
      }
      case 'TCH_STRUSTIRRUP': {
        const item = struStirrupFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struStirrupPrimitives(item, reasons));
        return;
      }
      case 'TCH_STRUSELFBASE': {
        const item = struSelfBaseFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struSelfBasePrimitives(item, reasons));
        return;
      }
      case 'TCH_STRUSYMBINSITU': {
        const item = struSymbInsituFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struSymbInsituPrimitives(item, reasons));
        return;
      }
      case 'TCH_STRUSYMBFOCUS': {
        const item = struSymbFocusFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struSymbFocusPrimitives(item, reasons));
        return;
      }
      case 'TCH_STRU_WCOLUSECT': {
        const item = struWColuFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struWColuSectPrimitives(item, reasons));
        return;
      }
      case 'TCH_STRUSECTSTAIR': {
        const stair = struSectStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struSectStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_STRUBEAM': {
        const beam = struBeamFromRow(row);
        if (!beam) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struBeamPrimitives(beam, reasons));
        return;
      }
      case 'TCH_STRUBARBASE': {
        const bar = struBarFromRow(row);
        if (!bar) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struBarPrimitives(bar, reasons));
        return;
      }
      case 'TCH_STRUHANGER': {
        const hanger = struHangerFromRow(row);
        if (!hanger) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struHangerPrimitives(hanger, reasons));
        return;
      }
      case 'TCH_STRUPLAINNUMBER': {
        const item = struPlainNumberFromRow(row);
        if (!item) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, struPlainNumberPrimitives(item, reasons));
        return;
      }
      case 'TCH_AXIS': {
        const axis = axisFromRow(row);
        if (!axis) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, axisPrimitives(axis, reasons));
        return;
      }
      case 'TCH_KATANA': {
        const katana = katanaFromRow(row);
        if (!katana) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, katanaPrimitives(katana, reasons));
        return;
      }
      case 'TCH_EQUIPDIM': {
        const dim = equipDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, equipDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_EQUIPMENTDIM': {
        const dim = equipmentDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, equipmentDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_EQUIPDIM2': {
        const dim = equipDim2FromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, equipDim2Primitives(dim, reasons));
        return;
      }
      case 'TCH_SECTIONPATHSIGN': {
        const sign = sectionPathSignFromRow(row);
        if (!sign) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, sectionPathSignPrimitives(sign, reasons));
        return;
      }
      case 'TCH_FIRE': {
        const fire = fireFromRow(row);
        if (!fire) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, firePrimitives(fire, reasons));
        return;
      }
      case 'TCH_VERTICALSECTION': {
        const section = verticalSectionFromRow(row);
        if (!section) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, verticalSectionPrimitives(section, reasons));
        return;
      }
      case 'TCH_TRENCH': {
        const trench = trenchFromRow(row);
        if (!trench) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, trenchPrimitives(trench, reasons));
        return;
      }
      case 'TCH_TRENCHFITTING': {
        const fitting = trenchFittingFromRow(row);
        if (!fitting) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, trenchFittingPrimitives(fitting, reasons));
        return;
      }
      case 'TCH_VENTPIPE': {
        const pipe = ventPipeFromRow(row);
        if (!pipe) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, ventPipePrimitives(pipe, reasons));
        return;
      }
      case 'TCH_FAN':
      case 'TCH_FANCOIL': {
        const fan = fanFromRow(row);
        if (!fan) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, fanPrimitives(fan, reasons));
        return;
      }
      case 'TCH_FLOORPIPE': {
        const pipe = floorPipeFromRow(row);
        if (!pipe) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, floorPipePrimitives(pipe, reasons));
        return;
      }
      case 'TCH_WATERALLOT': {
        const allot = waterAllotFromRow(row);
        if (!allot) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, waterAllotPrimitives(allot, reasons));
        return;
      }
      case 'TCH_DOUBLELINEPIPEREDUCER': {
        const reducer = doubleLinePipeReducerFromRow(row);
        if (!reducer) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, doubleLinePipeReducerPrimitives(reducer, reasons));
        return;
      }
      case 'TCH_WELLDIM': {
        const dim = wellDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, wellDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_WELL': {
        const well = wellFromRow(row);
        if (!well) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, wellPrimitives(well, reasons));
        return;
      }
      case 'TCH_PIPEMULTDIM': {
        const dim = pipeMultDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeMultDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_STAKE': {
        const stake = stakeFromRow(row);
        if (!stake) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, stakePrimitives(stake, reasons));
        return;
      }
      case 'TCH_PIPELABEL': {
        const label = pipeLabelFromRow(row);
        if (!label) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeLabelPrimitives(label, reasons));
        return;
      }
      case 'TCH_PIPETEXT': {
        const text = pipeTextFromRow(row);
        if (!text) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pipeTextPrimitives(text, reasons));
        return;
      }
      case 'TCH_CIRCLETEXT': {
        const text = circleTextFromRow(row);
        if (!text) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, circleTextPrimitives(text, reasons));
        return;
      }
      case 'TCH_SUMPPIT': {
        const pit = sumpPitFromRow(row);
        if (!pit) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, sumpPitPrimitives(pit, reasons));
        return;
      }
      case 'TCH_WATERTANK': {
        const tank = waterTankFromRow(row);
        if (!tank) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, waterTankPrimitives(tank, reasons));
        return;
      }
      case 'TCH_PUMP': {
        const pump = pumpFromRow(row);
        if (!pump) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, pumpPrimitives(pump, reasons));
        return;
      }
      case 'TCH_FLANGE': {
        const flange = flangeFromRow(row);
        if (!flange) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, flangePrimitives(flange, reasons));
        return;
      }
      case 'TCH_RADIATOR': {
        const radiator = radiatorFromRow(row);
        if (!radiator) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, radiatorPrimitives(radiator, reasons));
        return;
      }
      case 'TCH_VPIPEDIM': {
        const dim = vPipeDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, vPipeDimPrimitives(dim, reasons));
        return;
      }
      case 'TCH_EFITTING': {
        const fitting = eFittingFromRow(row);
        if (!fitting) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, eFittingPrimitives(fitting, reasons));
        return;
      }
      case 'TCH_EEQUIPMENT': {
        const box = eEquipmentFromRow(row);
        if (!box) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, eEquipmentPrimitives(box, reasons));
        return;
      }
      case 'TCH_WIREDIM': {
        const dim = wireDimFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, wireDimPrimitives(dim));
        return;
      }
      case 'TCH_CUSPROOF':
      case 'TCH_MOUNTROOF': {
        const roof = roofExtraFromRow(row);
        if (!roof) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, roofExtraPrimitives(roof, reasons));
        return;
      }
      case 'TCH_CAMERA': {
        const camera = cameraFromRow(row);
        if (!camera) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, cameraPrimitives(camera, reasons));
        return;
      }
      case 'TCH_REGION': {
        const region = regionFromRow(row);
        if (!region) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, regionPrimitives(region, reasons));
        return;
      }
      case 'TCH_CURVEMESH': {
        const mesh = curveMeshPlainFromRow(row);
        if (!mesh) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, curveMeshPlainPrimitives(mesh, reasons));
        return;
      }
      case 'TCH_POLYMESH2': {
        const mesh = polyMesh2FromRow(row);
        if (!mesh) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, polyMesh2Primitives(mesh, reasons));
        return;
      }
      case 'TCH_COORD': {
        const coord = coordFromRow(row);
        if (!coord) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, coordPrimitives(coord));
        return;
      }
      case 'TCH_TDBINSIGHT': {
        const sight = insightFromRow(row);
        if (!sight) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, insightPrimitives(sight));
        return;
      }
      case 'TCH_POLYMESH': {
        const mesh = polyMeshFromRow(row);
        if (!mesh) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, polyMeshPrimitives(mesh, reasons));
        return;
      }
      case 'TCH_PROMPTMARK': {
        const mark = promptMarkFromRow(row);
        if (!mark) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, promptMarkPrimitives(mark));
        return;
      }
      case 'TCH_ERRORMSG': {
        const mark = errorMsgFromRow(row);
        if (!mark) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, errorMsgPrimitives(mark, reasons));
        return;
      }
      case 'TCH_NETSHELF': {
        const shelf = netShelfFromRow(row);
        if (!shelf) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, netShelfPrimitives(shelf, reasons));
        return;
      }
      case 'TCH_CURVESTAIR': {
        const stair = curveStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, curveStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_ARCSTAIR': {
        const stair = arcStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, arcStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_SLOPE': {
        const slope = slopeFromRow(row);
        if (!slope) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, slopePrimitives(slope, reasons));
        return;
      }
      case 'TCH_RECT': {
        const rect = rectFromRow(row);
        if (!rect) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, rectPrimitives(rect, reasons));
        return;
      }
      case 'TCH_DRAWINGINDEX': {
        const data = drawingIndexFromRow(row);
        if (!data) { bump(reasons, 'vendor.semantics.invalid_params'); bump(unsupported, row.class); return; }
        primitivesByIndex.set(index, buildDrawingIndex(data));
        return;
      }
      case 'TCH_DRAWINGNAME': {
        const data = drawingNameFromRow(row);
        if (!data) { bump(reasons, 'vendor.semantics.invalid_params'); bump(unsupported, row.class); return; }
        primitivesByIndex.set(index, buildDrawingName(data, reasons));
        return;
      }
      case 'TCH_SYMB_SECTION': {
        const data = sectionFromRow(row);
        if (!data) { bump(reasons, 'vendor.semantics.invalid_params'); bump(unsupported, row.class); return; }
        primitivesByIndex.set(index, buildSection(data));
        return;
      }
      case 'TCH_INDEXPOINTER': {
        const data = indexPointerFromRow(row);
        if (!data) { bump(reasons, 'vendor.semantics.invalid_params'); bump(unsupported, row.class); return; }
        primitivesByIndex.set(index, buildIndexPointer(data));
        return;
      }
      case 'TCH_PIPEFITTING': {
        // Valid no-display: the fitting record carries only its node/point and
        // the connected pipes own the visible geometry.
        primitivesByIndex.set(index, []);
        return;
      }
      case 'TCH_CORNER_WINDOW': {
        const data = cornerWindowFromRow(row);
        if (!data) { bump(reasons, 'vendor.semantics.invalid_params'); bump(unsupported, row.class); return; }
        primitivesByIndex.set(index, buildCornerWindow(data));
        return;
      }
      case 'TCH_NORTHTHUMB': {
        const data = northThumbFromRow(row);
        if (!data) { bump(reasons, 'vendor.semantics.invalid_params'); bump(unsupported, row.class); return; }
        primitivesByIndex.set(index, buildNorthThumb(data, reasons));
        return;
      }
      case 'TCH_AXIS_LABEL': {
        const axis = axisLabelFromRow(row);
        if (!axis) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildAxisLabelNative(axis, reasons));
        return;
      }
      case 'TCH_RADIUSDIM': {
        const radius = radiusDimFromRow(row);
        if (!radius) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildRadiusDim(radius, reasons));
        return;
      }
      case 'TCH_MODI': {
        const modi = modiFromRow(row);
        if (!modi) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildModi(modi));
        return;
      }
      case 'TCH_RUPTURE': {
        const rupture = ruptureFromRow(row);
        if (!rupture) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildRupture(rupture));
        return;
      }
      case 'TCH_ARROW': {
        const arrow = arrowFromRow(row);
        if (!arrow) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildArrow(arrow, reasons));
        return;
      }
      case 'TCH_MULTILEADER': {
        const leader = multiLeaderFromRow(row);
        if (!leader) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildMultiLeader(leader, reasons));
        return;
      }
      case 'TCH_DOTE':
      case 'TCH_DOTE_M_M':
      case 'TCH_ELEVATION': {
        const elevation = elevationFromRow(row);
        if (!elevation) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildElevation(elevation, reasons));
        return;
      }
      case 'TCH_RECTSTAIR': {
        const stair = rectStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildRectStair(stair, reasons));
        return;
      }
      case 'TCH_LINESTAIR': {
        const stair = lineStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildLineStair(stair));
        return;
      }
      case 'TCH_DIMENSION2': {
        const dimension = dimension2FromRow(row);
        if (!dimension) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildDimension(dimension, reasons));
        return;
      }
      case 'TCH_DIMENSION':
      case 'TCH_DIM': {
        const dimension = legacyDimensionFromRow(row);
        if (!dimension) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, legacyDimensionPrimitives(dimension, reasons));
        return;
      }
      case 'TCH_SHEET': {
        const sheet = sheetFromRow(row);
        if (!sheet) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, sheetPrimitives(sheet, reasons));
        return;
      }
      case 'TCH_CURTAIN_WALL': {
        const wall = curtainWallFromRow(row);
        if (!wall) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, curtainWallPrimitives(wall, reasons));
        return;
      }
      case 'TCH_VERTSLAB': {
        const slab = vertSlabFromRow(row);
        if (!slab) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, vertSlabPrimitives(slab, reasons));
        return;
      }
      case 'TCH_LANDFORM': {
        const landform = landformFromRow(row);
        if (!landform) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, landformPrimitives(landform, reasons));
        return;
      }
      case 'TCH_WALL_PATCH':
      case 'TCH_WALLPATCH': {
        const patch = wallPatchFromRow(row);
        if (!patch) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, wallPatchPrimitives(patch, reasons));
        return;
      }
      case 'TCH_AREAREDLINE': {
        const redline = areaRedLineFromRow(row);
        if (!redline) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, areaRedLinePrimitives(redline, reasons));
        return;
      }
      case 'TCH_OPENINGSLOT': {
        const slot = openingSlotFromRow(row);
        if (!slot) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, openingSlotPrimitives(slot, reasons));
        return;
      }
      case 'TCH_APRON': {
        const apron = apronFromRow(row);
        if (!apron) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, apronPrimitives(apron, reasons));
        return;
      }
      case 'TCH_COMPOSING': {
        const symbol = composingFromRow(row);
        if (!symbol) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, composingPrimitives(symbol));
        return;
      }
      case 'TCH_SYMMETRY': {
        const symmetry = symmetryFromRow(row);
        if (!symmetry) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, symmetryPrimitives(symmetry, reasons));
        return;
      }
      case 'TCH_MVINSERT': {
        const insert = mvInsertFromRow(row);
        if (!insert) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, mvInsertPrimitives(insert));
        return;
      }
      case 'TCH_BALCONY': {
        const balcony = balconyFromRow(row);
        if (!balcony) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, balconyPrimitives(balcony, reasons));
        return;
      }
      case 'TCH_RAIL': {
        const rail = railFromRow(row);
        if (!rail) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, railPrimitives(rail, reasons));
        return;
      }
      case 'TCH_SLOPEROOF':
      case 'TCH_DUALROOF': {
        const roof = roofFromRow(row);
        if (!roof) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, roofPrimitives(roof, reasons));
        return;
      }
      case 'TCH_POLY_CURVE':
      case 'TCH_PATH_ARRAY': {
        const curve = polyCurveFromRow(row);
        if (!curve) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, polyCurvePrimitives(curve, reasons));
        return;
      }
      case 'TCH_SLAB': {
        const slab = slabFromRow(row);
        if (!slab) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, slabPrimitives(slab, reasons));
        return;
      }
      case 'TCH_STEP': {
        const step = stepFromRow(row);
        if (!step) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, stepPrimitives(step, reasons));
        return;
      }
      case 'TCH_HANDRAIL': {
        const rail = handRailFromRow(row);
        if (!rail) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, handRailPrimitives(rail, reasons));
        return;
      }
      case 'TCH_EVACPATH': {
        const path = evacPathFromRow(row);
        if (!path) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, evacPathPrimitives(path, reasons));
        return;
      }
      case 'TCH_FLOORRECT': {
        const rect = floorRectFromRow(row);
        if (!rect) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, floorRectPrimitives(rect, reasons));
        return;
      }
      case 'TCH_SYMB_CUT':
      case 'TCH_CUT': {
        const cut = cutFromRow(row);
        if (!cut) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, cutPrimitives(cut, reasons));
        return;
      }
      case 'TCH_FIREZONE':
      case 'TCH_SPACE': {
        const space = spaceFromRow(row);
        if (!space) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, spacePrimitives(space, reasons));
        return;
      }
      case 'TCH_COLUMN': {
        const column = columnFromRow(row);
        const primitives = column ? buildColumn(column, reasons) : null;
        if (primitives === null) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_WALL': {
        const wall = wallFromRow(row);
        if (!wall) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        wallByIndex.set(index, wall);
        walls.set(entry.sourceHandle, wall);
        return;
      }
      case 'TCH_OPENING':
      case 'TCH_WINDOW':
      case 'TCH_BAND_WINDOW': {
        const opening = openingFromRow(row);
        if (!opening) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        openingByIndex.set(index, opening);
        return;
      }
      case 'TCH_TEXT':
      case 'TCH_MTEXT':
      case 'TCH_MTEXTNEW': {
        const params = row.params !== null && typeof row.params === 'object' && !Array.isArray(row.params)
          ? row.params as Record<string, unknown>
          : {};
        const primitives = textRowPrimitives(
          params,
          row.class === 'TCH_MTEXT' || row.class === 'TCH_MTEXTNEW',
          reasons,
        );
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_BLOCK_INSERT': {
        const primitives = blockPrimitives(row);
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_DBHVACDUCT': {
        const duct = hvacDuctFromRow(row);
        const primitives = duct ? buildHvacDuct(duct) : null;
        if (primitives === null) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_DBHFITTING': {
        const fitting = hvacFittingFromRow(row);
        if (!fitting) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildHvacFitting(fitting));
        return;
      }
      case 'TCH_HVACDIMENSION': {
        const dimension = hvacDimensionFromRow(row);
        if (!dimension) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildHvacDimension(dimension));
        return;
      }
      case 'TCH_HVACDIMENSIONEX': {
        const dim = hvacDimensionExFromRow(row);
        if (!dim) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, hvacDimensionExPrimitives(dim, reasons));
        return;
      }
      case 'TCH_IDENTITY': {
        const identity = identityFromRow(row);
        if (!identity) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, identityPrimitives(identity, reasons));
        return;
      }
      case 'TCH_Section': {
        const section = archSectionFromRow(row);
        if (!section) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, sectionPrimitives(section, reasons));
        return;
      }
      case 'TCH_AUTOSTAIR': {
        const stair = autoStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, autoStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_CORNERSTAIR': {
        const stair = cornerStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, cornerStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_CROSSSTAIR': {
        const stair = crossStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, crossStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_RECTCORNERSTAIR': {
        const stair = rectCornerStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, rectCornerStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_TRIANGLESTAIR': {
        const stair = triangleStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, triangleStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_PARALLELSTAIR': {
        const stair = parallelStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, parallelStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_SCISSORSSTAIR': {
        const stair = scissorsStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, scissorsStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_DOUBLEMULSTAIR': {
        const stair = doubleMulStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, doubleMulStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_MULTISTAIR': {
        const stair = multiStairFromRow(row);
        if (!stair) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, multiStairPrimitives(stair, reasons));
        return;
      }
      case 'TCH_PIPE':
      case 'TCH_DOUBLELINEPIPE': {
        const pipe = pipeFromRow(row);
        const primitives = pipe ? buildPipe(pipe) : null;
        if (primitives === null) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_EQUIPMENT':
      case 'TCH_PIPEVALVE': {
        const primitives = blockPrimitives(row);
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      case 'TCH_DBHEQUIPMENT': {
        const equipment = hvacEquipmentFromRow(row);
        if (!equipment) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, buildHvacEquipment(equipment));
        return;
      }
      case 'TCH_CURVEMESH2': {
        const mesh = curveMeshFromRow(row);
        const primitives = mesh ? buildCurveMesh(mesh) : null;
        if (!primitives) {
          bump(reasons, 'vendor.semantics.invalid_params');
          bump(unsupported, row.class);
          return;
        }
        primitivesByIndex.set(index, primitives);
        return;
      }
      default:
        bump(reasons, 'vendor.semantics.unsupported_class');
        bump(unsupported, row.class);
    }
  });

  // Wall/opening relationship is recomputed here (never persisted).
  const cuts = new Map<bigint, OpeningCut[]>();
  for (const opening of openingByIndex.values()) {
    if (!declaredWalls.has(opening.wall)) {
      bump(reasons, 'vendor.tch.opening_wall_missing');
      continue;
    }
    if (!walls.has(opening.wall)) {
      bump(reasons, 'vendor.tch.opening_wall_undecoded');
      continue;
    }
    const list = cuts.get(opening.wall);
    if (list) list.push(opening.cut);
    else cuts.set(opening.wall, [opening.cut]);
  }

  const entities: DecodedEntity[] = [];
  frame.rows.forEach((entry, index) => {
    const row = entry.row;
    if (row.status !== 'ok') return;
    let primitives: Primitive[] | null = null;
    const wall = wallByIndex.get(index);
    const opening = openingByIndex.get(index);
    if (wall) {
      primitives = wallPrimitives(wall, cuts.get(entry.sourceHandle) ?? [], reasons);
    } else if (opening) {
      primitives = openingPrimitives(opening, walls, reasons);
    } else {
      primitives = primitivesByIndex.get(index) ?? null;
    }
    if (primitives === null) return; // rejected above; already accounted for
    if (primitives.length === 0) {
      bump(noDisplay, row.class);
      return;
    }
    entities.push({ handle: entry.key, primitives });
    bump(decoded, row.class);
  });

  const messages: string[] = [];
  if (entities.length === 0) messages.push('vendor.decoder_no_supported_entities');
  if (decoded.size > 0) messages.push(`vendor.tch.decoded: ${formatCounts(decoded)}`);
  if (unsupported.size > 0) messages.push(`vendor.tch.unsupported: ${formatCounts(unsupported)}`);
  if (noDisplay.size > 0) messages.push(`vendor.tch.no_display: ${formatCounts(noDisplay)}`);
  const accounted = sumCounts(decoded) + sumCounts(unsupported) + sumCounts(noDisplay);
  if (accounted !== frame.rows.length) {
    messages.push(`vendor.tch.unaccounted: ${frame.rows.length - accounted}`);
  }
  for (const reason of [...reasons.keys()].sort()) {
    messages.push(`${reason}: ${reasons.get(reason) ?? 0}`);
  }
  return { entities, diagnostics: messages };
}
