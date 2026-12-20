// Per-class parameter decoder dispatch (walls/openings stay special).

import type { Primitive, VendorRecord } from '../abi/types.ts';
import { decodeDrawingIndex, decodeDrawingName, decodeNorthThumb } from '../entities/annotation/annotation-symbol.ts';
import { decodeArrow, decodeElevation, decodeMultiLeader } from '../entities/annotation/annotation.ts';
import { areaRedLinePrimitives, parseAreaRedLine } from '../entities/annotation/arearedline.ts';
import { axisPrimitives, decodeAxisLabelNative, parseAxis } from '../entities/annotation/axis.ts';
import { decodeBlockInsert } from '../entities/annotation/block-insert.ts';
import { decodeModi, decodeRupture } from '../entities/annotation/break-line.ts';
import { circleTextPrimitives, parseCircleText } from '../entities/annotation/circletext.ts';
import { composingPrimitives, parseComposing } from '../entities/annotation/composing.ts';
import { coordPrimitives, parseCoord } from '../entities/annotation/coord.ts';
import { cutPrimitives, parseCut } from '../entities/annotation/cut.ts';
import { legacyDimensionPrimitives, parseLegacyDimension } from '../entities/annotation/dimension-old.ts';
import { decodeDimension2, decodeRadiusDim } from '../entities/annotation/dimension.ts';
import { equipDimPrimitives, parseEquipDim } from '../entities/annotation/equipdim.ts';
import { equipmentDimPrimitives, parseEquipmentDim } from '../entities/annotation/equipment-dim.ts';
import { equipDim2Primitives, parseEquipDim2 } from '../entities/annotation/equipment-dim2.ts';
import { decodeCornerWindow, decodeIndexPointer, decodeSection } from '../entities/annotation/index-symbol.ts';
import { insightPrimitives, parseInsight } from '../entities/annotation/insight.ts';
import { errorMsgPrimitives, parseErrorMsg, parsePromptMark, promptMarkPrimitives } from '../entities/annotation/promptmark.ts';
import { parseSheet, sheetPrimitives } from '../entities/annotation/sheet.ts';
import { parseSymmetry, symmetryPrimitives } from '../entities/annotation/symmetry.ts';
import { decodeText } from '../entities/annotation/text.ts';
import { parseVerticalSection, verticalSectionPrimitives } from '../entities/annotation/verticalsection.ts';
import { apronPrimitives, parseApron } from '../entities/architecture/apron.ts';
import { arcStairPrimitives, parseArcStair } from '../entities/architecture/arcstair.ts';
import { ascentPrimitives, parseAscent } from '../entities/architecture/ascent.ts';
import { balconyPrimitives, parseBalcony } from '../entities/architecture/balcony.ts';
import { decodeColumn } from '../entities/architecture/column.ts';
import { curtainWallPrimitives, parseCurtainWall } from '../entities/architecture/curtainwall.ts';
import { curveStairPrimitives, parseCurveStair } from '../entities/architecture/curvestair.ts';
import { dormerPrimitives, parseDormer } from '../entities/architecture/dormer.ts';
import { evacPathPrimitives, parseEvacPath } from '../entities/architecture/evacpath.ts';
import { floorRectPrimitives, parseFloorRect } from '../entities/architecture/floorrect.ts';
import { handRailPrimitives, parseHandRail } from '../entities/architecture/handrail.ts';
import { landformPrimitives, parseLandform } from '../entities/architecture/landform.ts';
import { mvInsertPrimitives, parseMvInsert } from '../entities/architecture/mvinsert.ts';
import { openingSlotPrimitives, parseOpeningSlot } from '../entities/architecture/openingslot.ts';
import { parseRail, railPrimitives } from '../entities/architecture/rail.ts';
import { parseCuspRoof, parseMountRoof, roofExtraPrimitives } from '../entities/architecture/roof-extra.ts';
import { parseRoof, roofPrimitives } from '../entities/architecture/roof.ts';
import { parseSlab, slabPrimitives } from '../entities/architecture/slab.ts';
import { parseSpace, spacePrimitives } from '../entities/architecture/space.ts';
import { decodeLineStair, decodeRectStair } from '../entities/architecture/stair.ts';
import { parseStep, stepPrimitives } from '../entities/architecture/step.ts';
import { parseVertSlab, vertSlabPrimitives } from '../entities/architecture/vertslab.ts';
import { parseWallPatch, wallPatchPrimitives } from '../entities/architecture/wallpatch.ts';
import { cableTrayPrimitives, parseCableTray } from '../entities/electric/cabletray.ts';
import { eEquipmentPrimitives, parseEEquipment } from '../entities/electric/eequipment.ts';
import { eFittingPrimitives, parseEFitting } from '../entities/electric/efit.ts';
import { netShelfPrimitives, parseNetShelf } from '../entities/electric/netshelf.ts';
import { parseWireDim, wireDimPrimitives } from '../entities/electric/wiredim.ts';
import { parseWireDim2, wireDim2Primitives } from '../entities/electric/wiredim2.ts';
import { cableDimPrimitives, parseCableDim } from '../entities/electric/cabledim.ts';
import { cameraPrimitives, parseCamera } from '../entities/general/camera.ts';
import { curveMeshPlainPrimitives, parseCurveMeshPlain } from '../entities/general/curve-mesh-plain.ts';
import { decodeCurveMesh } from '../entities/general/curve-mesh.ts';
import { katanaPrimitives, parseKatana } from '../entities/general/katana.ts';
import { parsePolyCurve, polyCurvePrimitives } from '../entities/general/polycurve.ts';
import { parsePolyMesh, polyMeshPrimitives } from '../entities/general/polymesh.ts';
import { parsePolyMesh2, polyMesh2Primitives } from '../entities/general/polymesh2.ts';
import { parseRect, rectPrimitives } from '../entities/general/rect.ts';
import { parseRegion, regionPrimitives } from '../entities/general/region.ts';
import { parseStake, stakePrimitives } from '../entities/general/stake.ts';
import { interfacesBasePrimitives, parseInterfacesBase } from '../entities/general/interfaces-base.ts';
import { airLetsPrimitives, parseAirLets } from '../entities/hvac/airlets.ts';
import { ceilingScreenPrimitives, parseCeilingScreen } from '../entities/hvac/ceilingscreen.ts';
import { ductNodePrimitives, parseDuctNode } from '../entities/hvac/ductnode.ts';
import { firePrimitives, parseFire } from '../entities/hvac/fire.ts';
import { fanPrimitives, parseFan } from '../entities/hvac/fan.ts';
import { floorPipePrimitives, parseFloorPipe } from '../entities/hvac/floorpipe.ts';
import { decodeHvacDimension, decodeHvacDuct, decodeHvacEquipment, decodeHvacFitting } from '../entities/hvac/hvac.ts';
import { parseRadiator, radiatorPrimitives } from '../entities/hvac/radiator.ts';
import { parseSectionPathSign, sectionPathSignPrimitives } from '../entities/hvac/sectionpathsign.ts';
import { parseSlope, slopePrimitives } from '../entities/hvac/slope.ts';
import { parseVentPipe, ventPipePrimitives } from '../entities/hvac/ventpipe.ts';
import { parseReinIndexDim, reinIndexDimPrimitives } from '../entities/structure/reindim.ts';
import { parseStruBarBase, struBarPrimitives } from '../entities/structure/strubar.ts';
import { parseStruBeam, struBeamPrimitives } from '../entities/structure/strubeam.ts';
import { parseStruHanger, struHangerPrimitives } from '../entities/structure/struhanger.ts';
import { parseStruHole, struHolePrimitives } from '../entities/structure/struhole.ts';
import { parseStruPlainNumber, struPlainNumberPrimitives } from '../entities/structure/struplainnumber.ts';
import { parseStruReinBar, struReinBarPrimitives } from '../entities/structure/strureinbar.ts';
import { parseStruSectStair, struSectStairPrimitives } from '../entities/structure/strusectstair.ts';
import { sectStairPrimitives } from '../entities/architecture/sectstair.ts';
import { parseStruSelfBase, struSelfBasePrimitives } from '../entities/structure/struselfbase.ts';
import { parseStruFloorSlab, struFloorSlabPrimitives } from '../entities/structure/struslab.ts';
import { parseStruStirrup, struStirrupPrimitives } from '../entities/structure/strustirrup.ts';
import { parseStruSymbFocus, struSymbFocusPrimitives } from '../entities/structure/strusymbfocus.ts';
import { parseStruSymbInsitu, struSymbInsituPrimitives } from '../entities/structure/strusymbinsitu.ts';
import { parseStruWColuSect, struWColuSectPrimitives } from '../entities/structure/struwcolu.ts';
import { flangePrimitives, parseFlange } from '../entities/water/flange.ts';
import { parseSumpPitView, sumpPitPrimitives } from '../entities/water/sumppit.ts';
import { decodeEquipment, decodePipe, decodePipeFitting, decodePipeValve } from '../entities/water/pipe.ts';
import { parsePipeLabel, pipeLabelPrimitives } from '../entities/water/pipelabel.ts';
import { parsePipeMultDim, pipeMultDimPrimitives } from '../entities/water/pipemultdim.ts';
import { parsePipeText, pipeTextPrimitives } from '../entities/water/pipetext.ts';
import { parsePool, poolPrimitives } from '../entities/water/pool.ts';
import { parsePump, pumpPrimitives } from '../entities/water/pump.ts';
import { parseTrench, trenchPrimitives } from '../entities/water/trench.ts';
import { parseTrenchFitting, trenchFittingPrimitives } from '../entities/water/trenchfitting.ts';
import { parseVPipeDim, vPipeDimPrimitives } from '../entities/water/vpipedim.ts';
import { parseWaterTank, waterTankPrimitives } from '../entities/water/watertank.ts';
import { parseWell, wellPrimitives } from '../entities/water/well.ts';
import { parseWellDim, wellDimPrimitives } from '../entities/water/welldim.ts';
import { parseWaterAllot, waterAllotPrimitives } from '../entities/water/waterallot.ts';
import { doubleLinePipeReducerPrimitives, parseDoubleLinePipeReducer } from '../entities/water/double-line-reducer.ts';
import { parsePipeNode, pipeNodePrimitives } from '../entities/water/pipe-node.ts';
import { parsePipeAttachment, pipeAttachmentPrimitives } from '../entities/water/pipe-attachment.ts';
import { parseVerticalSectionFeed, verticalSectionFeedPrimitives } from '../entities/water/verticalsection-feed.ts';
import { parsePipePrototype, pipePrototypePrimitives } from '../entities/water/pipe-prototype.ts';
import { parsePipeCanal, pipeCanalPrimitives } from '../entities/water/pipe-canal.ts';
import { parseFireExtinguisher, fireExtinguisherPrimitives } from '../entities/water/fire-extinguisher.ts';
import { parseHvacDimensionEx, hvacDimensionExPrimitives } from '../entities/hvac/hvacdimensionex.ts';
import { parseIdentity, identityPrimitives } from '../entities/hvac/identity.ts';
import { parseSection, sectionPrimitives } from '../entities/architecture/section.ts';
import { parseAutoStair, autoStairPrimitives } from '../entities/architecture/autostair.ts';
import { parseCornerStair, cornerStairPrimitives } from '../entities/architecture/cornerstair.ts';
import { parseCrossStair, crossStairPrimitives } from '../entities/architecture/crossstair.ts';
import { parseRectCornerStair, rectCornerStairPrimitives } from '../entities/architecture/rectcornerstair.ts';
import { parseTriangleStair, triangleStairPrimitives } from '../entities/architecture/trianglestair.ts';
import { parseParallelStair, parallelStairPrimitives } from '../entities/architecture/parallelstair.ts';
import { parseScissorsStair, scissorsStairPrimitives } from '../entities/architecture/scissorsstair.ts';
import { parseDoubleMulStair, doubleMulStairPrimitives } from '../entities/architecture/doublemulstair.ts';
import { parseMultiStair, multiStairPrimitives } from '../entities/architecture/multistair.ts';
import { parseEquRelativeDim, equRelativeDimPrimitives } from '../entities/electric/equrelativedim.ts';
import { parseIndexInsight, indexInsightPrimitives } from '../entities/general/index-insight.ts';
import { parseEmptyBody, emptyBodyPrimitives } from '../entities/architecture/empty-body.ts';
import { parseEdgeComp, edgeCompPrimitives } from '../entities/general/edge-comp.ts';
import { parseUnderlyingSurface, underlyingSurfacePrimitives } from '../entities/water/underlying-surface.ts';
import { parseSmokeControlZone, smokeControlZonePrimitives } from '../entities/hvac/smoke-control-zone.ts';
import { parseRoad, roadPrimitives } from '../entities/architecture/road.ts';
import { parseLineRoad, lineRoadPrimitives } from '../entities/architecture/line-road.ts';
import { parseArcRoad, arcRoadPrimitives } from '../entities/architecture/arc-road.ts';
import { parseParking, parkingPrimitives } from '../entities/architecture/parking.ts';
import { parseIdProcessLine, idProcessLinePrimitives } from '../entities/hvac/id-process-line.ts';
import { parseIdDot, idDotPrimitives } from '../entities/hvac/id-dot.ts';
import { parseEstrm, estrmPrimitives } from '../entities/water/estrm.ts';
import { parsePipeBase, pipeBasePrimitives } from '../entities/water/pipe-base.ts';
import { parseHEquipment, hEquipmentPrimitives } from '../entities/hvac/hequipment.ts';


export function roofDecoder(record: VendorRecord, reasons: Map<string, number>): Primitive[] | null {
  const roof = parseRoof(record, reasons);
  return roof ? roofPrimitives(roof, reasons) : null;
}


/** Per-class parameter decoders (the two wall/opening passes stay special). */
export const DECODERS: Readonly<Record<string, (record: VendorRecord, reasons: Map<string, number>) => Primitive[] | null>> = {
  TCH_COLUMN: decodeColumn,
  TCH_CAMERA: (record, reasons) => {
    const camera = parseCamera(record, reasons);
    return camera ? cameraPrimitives(camera, reasons) : null;
  },
  TCH_REGION: (record, reasons) => {
    const region = parseRegion(record, reasons);
    return region ? regionPrimitives(region, reasons) : null;
  },
  TCH_CURVEMESH: (record, reasons) => {
    const mesh = parseCurveMeshPlain(record, reasons);
    return mesh ? curveMeshPlainPrimitives(mesh, reasons) : null;
  },
  TCH_POLYMESH2: (record, reasons) => {
    const mesh = parsePolyMesh2(record, reasons);
    return mesh ? polyMesh2Primitives(mesh, reasons) : null;
  },
  TCH_COORD: (record, reasons) => {
    const coord = parseCoord(record, reasons);
    return coord ? coordPrimitives(coord) : null;
  },
  TCH_TDBINSIGHT: (record, reasons) => {
    const sight = parseInsight(record, reasons);
    return sight ? insightPrimitives(sight) : null;
  },
  TCH_POLYMESH: (record, reasons) => {
    const mesh = parsePolyMesh(record, reasons);
    return mesh ? polyMeshPrimitives(mesh, reasons) : null;
  },
  TCH_PROMPTMARK: (record, reasons) => {
    const mark = parsePromptMark(record, reasons);
    return mark ? promptMarkPrimitives(mark) : null;
  },
  TCH_ERRORMSG: (record, reasons) => {
    const mark = parseErrorMsg(record, reasons);
    return mark ? errorMsgPrimitives(mark, reasons) : null;
  },
  TCH_NETSHELF: (record, reasons) => {
    const shelf = parseNetShelf(record, reasons);
    return shelf ? netShelfPrimitives(shelf, reasons) : null;
  },
  TCH_CURVESTAIR: (record, reasons) => {
    const stair = parseCurveStair(record, reasons);
    return stair ? curveStairPrimitives(stair, reasons) : null;
  },
  TCH_ARCSTAIR: (record, reasons) => {
    const stair = parseArcStair(record, reasons);
    return stair ? arcStairPrimitives(stair, reasons) : null;
  },
  TCH_SLOPE: (record, reasons) => {
    const slope = parseSlope(record, reasons);
    return slope ? slopePrimitives(slope, reasons) : null;
  },
  TCH_RECT: (record, reasons) => {
    const rect = parseRect(record, reasons);
    return rect ? rectPrimitives(rect, reasons) : null;
  },
  TCH_SHEET: (record, reasons) => {
    const sheet = parseSheet(record, reasons);
    return sheet ? sheetPrimitives(sheet, reasons) : null;
  },
  TCH_CURTAIN_WALL: (record, reasons) => {
    const wall = parseCurtainWall(record, reasons);
    return wall ? curtainWallPrimitives(wall, reasons) : null;
  },
  TCH_VERTSLAB: (record, reasons) => {
    const slab = parseVertSlab(record, reasons);
    return slab ? vertSlabPrimitives(slab, reasons) : null;
  },
  TCH_LANDFORM: (record, reasons) => {
    const landform = parseLandform(record, reasons);
    return landform ? landformPrimitives(landform, reasons) : null;
  },
  TCH_WALL_PATCH: (record, reasons) => {
    const patch = parseWallPatch(record, reasons);
    return patch ? wallPatchPrimitives(patch, reasons) : null;
  },
  TCH_WALLPATCH: (record, reasons) => {
    const patch = parseWallPatch(record, reasons);
    return patch ? wallPatchPrimitives(patch, reasons) : null;
  },
  TCH_AREAREDLINE: (record, reasons) => {
    const redline = parseAreaRedLine(record, reasons);
    return redline ? areaRedLinePrimitives(redline, reasons) : null;
  },
  TCH_OPENINGSLOT: (record, reasons) => {
    const slot = parseOpeningSlot(record, reasons);
    return slot ? openingSlotPrimitives(slot, reasons) : null;
  },
  TCH_APRON: (record, reasons) => {
    const apron = parseApron(record, reasons);
    return apron ? apronPrimitives(apron, reasons) : null;
  },
  TCH_COMPOSING: (record, reasons) => {
    const symbol = parseComposing(record, reasons);
    return symbol ? composingPrimitives(symbol) : null;
  },
  TCH_SYMMETRY: (record, reasons) => {
    const symmetry = parseSymmetry(record, reasons);
    return symmetry ? symmetryPrimitives(symmetry, reasons) : null;
  },
  TCH_MVINSERT: (record, reasons) => {
    const insert = parseMvInsert(record, reasons);
    return insert ? mvInsertPrimitives(insert) : null;
  },
  TCH_BALCONY: (record, reasons) => {
    const balcony = parseBalcony(record, reasons);
    return balcony ? balconyPrimitives(balcony, reasons) : null;
  },
  TCH_RAIL: (record, reasons) => {
    const rail = parseRail(record, reasons);
    return rail ? railPrimitives(rail, reasons) : null;
  },
  TCH_SLOPEROOF: roofDecoder,
  TCH_DUALROOF: roofDecoder,
  TCH_DORMER: (record, reasons) => {
    const dormer = parseDormer(record, reasons);
    return dormer ? dormerPrimitives(dormer, reasons) : null;
  },
  TCH_WIREDIM2: (record, reasons) => {
    const dim = parseWireDim2(record, reasons);
    return dim ? wireDim2Primitives(dim) : null;
  },
  TCH_ASCENT: (record, reasons) => {
    const ascent = parseAscent(record, reasons);
    return ascent ? ascentPrimitives(ascent, reasons) : null;
  },
  TCH_WIREDIM: (record, reasons) => {
    const dim = parseWireDim(record, reasons);
    return dim ? wireDimPrimitives(dim) : null;
  },
  TCH_CUSPROOF: (record, reasons) => {
    const roof = parseCuspRoof(record, reasons);
    return roof ? roofExtraPrimitives(roof, reasons) : null;
  },
  TCH_MOUNTROOF: (record, reasons) => {
    const roof = parseMountRoof(record, reasons);
    return roof ? roofExtraPrimitives(roof, reasons) : null;
  },
  TCH_POLY_CURVE: (record, reasons) => {
    const curve = parsePolyCurve(record, reasons);
    return curve ? polyCurvePrimitives(curve, reasons) : null;
  },
  TCH_PATH_ARRAY: (record, reasons) => {
    const curve = parsePolyCurve(record, reasons);
    return curve ? polyCurvePrimitives(curve, reasons) : null;
  },
  TCH_SLAB: (record, reasons) => {
    const slab = parseSlab(record, reasons);
    return slab ? slabPrimitives(slab, reasons) : null;
  },
  TCH_STEP: (record, reasons) => {
    const step = parseStep(record, reasons);
    return step ? stepPrimitives(step, reasons) : null;
  },
  TCH_HANDRAIL: (record, reasons) => {
    const rail = parseHandRail(record, reasons);
    return rail ? handRailPrimitives(rail, reasons) : null;
  },
  TCH_EVACPATH: (record, reasons) => {
    const path = parseEvacPath(record, reasons);
    return path ? evacPathPrimitives(path, reasons) : null;
  },
  TCH_FLOORRECT: (record, reasons) => {
    const rect = parseFloorRect(record, reasons);
    return rect ? floorRectPrimitives(rect, reasons) : null;
  },
  TCH_SYMB_CUT: (record, reasons) => {
    const cut = parseCut(record, reasons);
    return cut ? cutPrimitives(cut, reasons) : null;
  },
  // `TCH_CUT` is the older spelling of the same section-cut symbol.
  TCH_CUT: (record, reasons) => {
    const cut = parseCut(record, reasons);
    return cut ? cutPrimitives(cut, reasons) : null;
  },
  TCH_SPACE: (record, reasons) => {
    const space = parseSpace(record, reasons);
    return space ? spacePrimitives(space, reasons) : null;
  },
  TCH_TEXT: decodeText,
  TCH_MTEXT: decodeText,
  // `TCH_MTEXTNEW` is the T30 spelling of the same text body; validation is
  // inside the text decoder.
  TCH_MTEXTNEW: decodeText,
  TCH_ELEVATION: decodeElevation,
  TCH_ARROW: decodeArrow,
  TCH_MULTILEADER: decodeMultiLeader,
  TCH_DIMENSION2: decodeDimension2,
  // Legacy `TCH_DIMENSION` shares the dimension body; the decoder validates
  // the version and field layout, so a different body is refused, not guessed.
  // `TCH_DIM` is the older spelling of the legacy dimension body.
  TCH_DIM: (record, reasons) => {
    const dimension = parseLegacyDimension(record, reasons);
    return dimension ? legacyDimensionPrimitives(dimension, reasons) : null;
  },
  TCH_DIMENSION: (record, reasons) => {
    // Some TCH_DIMENSION records use the TCH_DIMENSION2 class-body layout
    // (class-body version 3); try that layout first and keep the legacy body
    // as the fallback for the older version 1…4 layout.
    const probe = new Map<string, number>();
    let variant: Primitive[] | null = null;
    try {
      variant = decodeDimension2(record, probe);
    } catch {
      variant = null;
    }
    if (variant) {
      for (const [key, value] of probe) {
        reasons.set(key, (reasons.get(key) ?? 0) + value);
      }
      return variant;
    }
    const dimension = parseLegacyDimension(record, reasons);
    return dimension ? legacyDimensionPrimitives(dimension, reasons) : null;
  },
  TCH_AXIS_LABEL: decodeAxisLabelNative,
  TCH_RADIUSDIM: decodeRadiusDim,
  TCH_LINESTAIR: decodeLineStair,
  TCH_RECTSTAIR: decodeRectStair,
  TCH_RUPTURE: decodeRupture,
  TCH_MODI: decodeModi,
  TCH_DRAWINGINDEX: decodeDrawingIndex,
  TCH_DRAWINGNAME: decodeDrawingName,
  TCH_NORTHTHUMB: decodeNorthThumb,
  TCH_BLOCK_INSERT: decodeBlockInsert,
  TCH_SYMB_SECTION: decodeSection,
  TCH_INDEXPOINTER: decodeIndexPointer,
  TCH_CORNER_WINDOW: decodeCornerWindow,
  TCH_DBHVACDUCT: decodeHvacDuct,
  TCH_DBHFITTING: decodeHvacFitting,
  TCH_HVACDIMENSION: decodeHvacDimension,
  TCH_CURVEMESH2: decodeCurveMesh,
  TCH_PIPE: decodePipe,
  TCH_STRUREINBAR: (record, reasons) => {
    const item = parseStruReinBar(record, reasons);
    return item ? struReinBarPrimitives(item, reasons) : null;
  },
  TCH_REIN_INDEX_DIM: (record, reasons) => {
    const item = parseReinIndexDim(record, reasons);
    return item ? reinIndexDimPrimitives(item, reasons) : null;
  },
  TCH_STRU_FLOORSLAB: (record, reasons) => {
    const item = parseStruFloorSlab(record, reasons);
    return item ? struFloorSlabPrimitives(item, reasons) : null;
  },
  TCH_STRUSLABHOLE: (record, reasons) => {
    const item = parseStruHole(record, reasons);
    return item ? struHolePrimitives(item, reasons) : null;
  },
  TCH_STRU_HOLE: (record, reasons) => {
    const item = parseStruHole(record, reasons);
    return item ? struHolePrimitives(item, reasons) : null;
  },
  TCH_STRUSTIRRUP: (record, reasons) => {
    const item = parseStruStirrup(record, reasons);
    return item ? struStirrupPrimitives(item, reasons) : null;
  },
  TCH_STRUSELFBASE: (record, reasons) => {
    const item = parseStruSelfBase(record, reasons);
    return item ? struSelfBasePrimitives(item, reasons) : null;
  },
  TCH_STRUSYMBINSITU: (record, reasons) => {
    const item = parseStruSymbInsitu(record, reasons);
    return item ? struSymbInsituPrimitives(item, reasons) : null;
  },
  TCH_STRUSYMBFOCUS: (record, reasons) => {
    const item = parseStruSymbFocus(record, reasons);
    return item ? struSymbFocusPrimitives(item, reasons) : null;
  },
  TCH_STRU_WCOLUSECT: (record, reasons) => {
    const item = parseStruWColuSect(record, reasons);
    return item ? struWColuSectPrimitives(item, reasons) : null;
  },
  TCH_STRUSECTSTAIR: (record, reasons) => {
    const stair = parseStruSectStair(record, reasons);
    return stair ? struSectStairPrimitives(stair, reasons) : null;
  },
  TCH_STRUBEAM: (record, reasons) => {
    const beam = parseStruBeam(record, reasons);
    return beam ? struBeamPrimitives(beam, reasons) : null;
  },
  TCH_STRUBARBASE: (record, reasons) => {
    const bar = parseStruBarBase(record, reasons);
    return bar ? struBarPrimitives(bar, reasons) : null;
  },
  TCH_STRUHANGER: (record, reasons) => {
    const hanger = parseStruHanger(record, reasons);
    return hanger ? struHangerPrimitives(hanger, reasons) : null;
  },
  TCH_STRUPLAINNUMBER: (record, reasons) => {
    const item = parseStruPlainNumber(record, reasons);
    return item ? struPlainNumberPrimitives(item, reasons) : null;
  },
  TCH_AXIS: (record, reasons) => {
    const axis = parseAxis(record, reasons);
    return axis ? axisPrimitives(axis, reasons) : null;
  },
  TCH_KATANA: (record, reasons) => {
    const katana = parseKatana(record, reasons);
    return katana ? katanaPrimitives(katana, reasons) : null;
  },
  TCH_DOTE: decodeElevation,
  TCH_DOTE_M_M: decodeElevation,
  TCH_EQUIPDIM: (record, reasons) => {
    const dim = parseEquipDim(record, reasons);
    return dim ? equipDimPrimitives(dim, reasons) : null;
  },
  TCH_EQUIPMENTDIM: (record, reasons) => {
    const dim = parseEquipmentDim(record, reasons);
    return dim ? equipmentDimPrimitives(dim, reasons) : null;
  },
  TCH_EQUIPDIM2: (record, reasons) => {
    const dim = parseEquipDim2(record, reasons);
    return dim ? equipDim2Primitives(dim, reasons) : null;
  },
  TCH_SECTIONPATHSIGN: (record, reasons) => {
    const sign = parseSectionPathSign(record, reasons);
    return sign ? sectionPathSignPrimitives(sign, reasons) : null;
  },
  TCH_FIRE: (record, reasons) => {
    const fire = parseFire(record, reasons);
    return fire ? firePrimitives(fire, reasons) : null;
  },
  TCH_FIREZONE: (record, reasons) => {
    const space = parseSpace(record, reasons);
    return space ? spacePrimitives(space, reasons) : null;
  },
  TCH_VERTICALSECTION: (record, reasons) => {
    const section = parseVerticalSection(record, reasons);
    return section ? verticalSectionPrimitives(section, reasons) : null;
  },
  TCH_TRENCH: (record, reasons) => {
    const trench = parseTrench(record, reasons);
    return trench ? trenchPrimitives(trench, reasons) : null;
  },
  TCH_TRENCHFITTING: (record, reasons) => {
    const fitting = parseTrenchFitting(record, reasons);
    return fitting ? trenchFittingPrimitives(fitting, reasons) : null;
  },
  TCH_VENTPIPE: (record, reasons) => {
    const vent = parseVentPipe(record, reasons);
    return vent ? ventPipePrimitives(vent, reasons) : null;
  },
  TCH_FAN: (record, reasons) => {
    const fan = parseFan(record, reasons);
    return fan ? fanPrimitives(fan, reasons) : null;
  },
  TCH_FANCOIL: (record, reasons) => {
    const fan = parseFan(record, reasons);
    return fan ? fanPrimitives(fan, reasons) : null;
  },
  TCH_WATERALLOT: (record, reasons) => {
    const allot = parseWaterAllot(record, reasons);
    return allot ? waterAllotPrimitives(allot, reasons) : null;
  },
  TCH_FLOORPIPE: (record, reasons) => {
    const pipe = parseFloorPipe(record, reasons);
    return pipe ? floorPipePrimitives(pipe, reasons) : null;
  },
  TCH_DOUBLELINEPIPEREDUCER: (record, reasons) => {
    const reducer = parseDoubleLinePipeReducer(record, reasons);
    return reducer ? doubleLinePipeReducerPrimitives(reducer, reasons) : null;
  },
  TCH_CABLEDIM: (record, reasons) => {
    const dim = parseCableDim(record, reasons);
    return dim ? cableDimPrimitives(dim, reasons) : null;
  },
  TCH_PIPENODE: (record, reasons) => {
    const node = parsePipeNode(record, reasons);
    return node ? pipeNodePrimitives(node, reasons) : null;
  },
  TCH_PIPEATTACHMENT: (record, reasons) => {
    const attachment = parsePipeAttachment(record, reasons);
    return attachment ? pipeAttachmentPrimitives(attachment, reasons) : null;
  },
  TCH_VERTICALSECTION_FEED: (record, reasons) => {
    const feed = parseVerticalSectionFeed(record, reasons);
    return feed ? verticalSectionFeedPrimitives(feed, reasons) : null;
  },
  TCH_PIPEPROTOTYPE: (record, reasons) => {
    const prototype = parsePipePrototype(record, reasons);
    return prototype ? pipePrototypePrimitives(prototype, reasons) : null;
  },
  TCH_PIPECANAL: (record, reasons) => {
    const canal = parsePipeCanal(record, reasons);
    return canal ? pipeCanalPrimitives(canal, reasons) : null;
  },
  TCH_FIRE_EXTINGUISHER: (record, reasons) => {
    const extinguisher = parseFireExtinguisher(record, reasons);
    return extinguisher ? fireExtinguisherPrimitives(extinguisher, reasons) : null;
  },
  TCH_HVACDIMENSIONEX: (record, reasons) => {
    const dim = parseHvacDimensionEx(record, reasons);
    return dim ? hvacDimensionExPrimitives(dim, reasons) : null;
  },
  TCH_IDENTITY: (record, reasons) => {
    const identity = parseIdentity(record, reasons);
    return identity ? identityPrimitives(identity, reasons) : null;
  },
  TCH_Section: (record, reasons) => {
    const section = parseSection(record, reasons);
    return section ? sectionPrimitives(section, reasons) : null;
  },
  TCH_AUTOSTAIR: (record, reasons) => {
    const stair = parseAutoStair(record, reasons);
    return stair ? autoStairPrimitives(stair, reasons) : null;
  },
  TCH_CORNERSTAIR: (record, reasons) => {
    const stair = parseCornerStair(record, reasons);
    return stair ? cornerStairPrimitives(stair, reasons) : null;
  },
  TCH_CROSSSTAIR: (record, reasons) => {
    const stair = parseCrossStair(record, reasons);
    return stair ? crossStairPrimitives(stair, reasons) : null;
  },
  TCH_RECTCORNERSTAIR: (record, reasons) => {
    const stair = parseRectCornerStair(record, reasons);
    return stair ? rectCornerStairPrimitives(stair, reasons) : null;
  },
  TCH_TRIANGLESTAIR: (record, reasons) => {
    const stair = parseTriangleStair(record, reasons);
    return stair ? triangleStairPrimitives(stair, reasons) : null;
  },
  TCH_PARALLELSTAIR: (record, reasons) => {
    const stair = parseParallelStair(record, reasons);
    return stair ? parallelStairPrimitives(stair, reasons) : null;
  },
  TCH_SCISSORSSTAIR: (record, reasons) => {
    const stair = parseScissorsStair(record, reasons);
    return stair ? scissorsStairPrimitives(stair, reasons) : null;
  },
  TCH_DOUBLEMULSTAIR: (record, reasons) => {
    const stair = parseDoubleMulStair(record, reasons);
    return stair ? doubleMulStairPrimitives(stair, reasons) : null;
  },
  TCH_MULTISTAIR: (record, reasons) => {
    const stair = parseMultiStair(record, reasons);
    return stair ? multiStairPrimitives(stair, reasons) : null;
  },
  TCH_EQURELATIVEDIM: (record, reasons) => {
    const dim = parseEquRelativeDim(record, reasons);
    return dim ? equRelativeDimPrimitives(dim, reasons) : null;
  },
  TCH_INDEXINSIGHT: (record, reasons) => {
    const insight = parseIndexInsight(record, reasons);
    return insight ? indexInsightPrimitives(insight, reasons) : null;
  },
  TCH_LAYOUTLEGEND: (record, reasons) => {
    const body = parseEmptyBody(record, reasons, 'vendor.tch.layoutlegend');
    return body ? emptyBodyPrimitives(body, reasons) : null;
  },
  TCH_PARKINGSPACE: (record, reasons) => {
    const body = parseEmptyBody(record, reasons, 'vendor.tch.parkingspace');
    return body ? emptyBodyPrimitives(body, reasons) : null;
  },
  TCH_SECT_MSTAIR: (record, reasons) => {
    const body = parseEmptyBody(record, reasons, 'vendor.tch.sectmstair');
    return body ? sectStairPrimitives() : null;
  },
  TCH_SECT_STAIR: (record, reasons) => {
    const body = parseEmptyBody(record, reasons, 'vendor.tch.sectstair');
    return body ? sectStairPrimitives() : null;
  },
  TCH_EDGECOMP: (record, reasons) => {
    const edge = parseEdgeComp(record, reasons);
    return edge ? edgeCompPrimitives(edge, reasons) : null;
  },
  TCH_UNDERLYINGSURFACE: (record, reasons) => {
    const surface = parseUnderlyingSurface(record, reasons);
    return surface ? underlyingSurfacePrimitives(surface, reasons) : null;
  },
  TCH_SMOKECONTROLZONE: (record, reasons) => {
    const zone = parseSmokeControlZone(record, reasons);
    return zone ? smokeControlZonePrimitives(zone, reasons) : null;
  },
  TCH_ROAD: (record, reasons) => {
    const road = parseRoad(record, reasons);
    return road ? roadPrimitives(road, reasons) : null;
  },
  TCH_LINEROAD: (record, reasons) => {
    const road = parseLineRoad(record, reasons);
    return road ? lineRoadPrimitives(road, reasons) : null;
  },
  TCH_ARCROAD: (record, reasons) => {
    const road = parseArcRoad(record, reasons);
    return road ? arcRoadPrimitives(road, reasons) : null;
  },
  TCH_PARKING: (record, reasons) => {
    const parking = parseParking(record, reasons);
    return parking ? parkingPrimitives(parking, reasons) : null;
  },
  TCH_IDPROCESSLINE: (record, reasons) => {
    const line = parseIdProcessLine(record, reasons);
    return line ? idProcessLinePrimitives(line, reasons) : null;
  },
  TCH_IDDOT: (record, reasons) => {
    const dot = parseIdDot(record, reasons);
    return dot ? idDotPrimitives(dot, reasons) : null;
  },
  TCH_ESTRM: (record, reasons) => {
    const strm = parseEstrm(record, reasons);
    return strm ? estrmPrimitives(strm, reasons) : null;
  },
  TCH_PIPEBASE: (record, reasons) => {
    const base = parsePipeBase(record, reasons);
    return base ? pipeBasePrimitives(base, reasons) : null;
  },
  TCH_HEQUIPMENT: (record, reasons) => {
    const equip = parseHEquipment(record, reasons);
    return equip ? hEquipmentPrimitives(equip, reasons) : null;
  },
  TCH_INTERFACESOBJ: (record, reasons) => {
    const base = parseInterfacesBase(record, reasons, 'interfaces');
    return base ? interfacesBasePrimitives(base, reasons) : null;
  },
  TCH_DBEQUIPMENTBASE: (record, reasons) => {
    const base = parseInterfacesBase(record, reasons, 'equipment');
    return base ? interfacesBasePrimitives(base, reasons) : null;
  },
  TCH_DBFITTINGBASE: (record, reasons) => {
    const base = parseInterfacesBase(record, reasons, 'fitting');
    return base ? interfacesBasePrimitives(base, reasons) : null;
  },
  TCH_DBPARTBASE: (record, reasons) => {
    const base = parseInterfacesBase(record, reasons, 'part');
    return base ? interfacesBasePrimitives(base, reasons) : null;
  },
  TCH_WELLDIM: (record, reasons) => {
    const dim = parseWellDim(record, reasons);
    return dim ? wellDimPrimitives(dim, reasons) : null;
  },
  TCH_POOL: (record, reasons) => {
    const pool = parsePool(record, reasons);
    return pool ? poolPrimitives(pool, reasons) : null;
  },
  TCH_CABLETRY: (record, reasons) => {
    const tray = parseCableTray(record, reasons);
    return tray ? cableTrayPrimitives(tray, reasons) : null;
  },
  TCH_DUCTNODE: (record, reasons) => {
    const node = parseDuctNode(record, reasons);
    return node ? ductNodePrimitives(node, reasons) : null;
  },
  TCH_CEILINGSCREEN: (record, reasons) => {
    const screen = parseCeilingScreen(record, reasons);
    return screen ? ceilingScreenPrimitives(screen, reasons) : null;
  },
  TCH_AIRLETS: (record, reasons) => {
    const air = parseAirLets(record, reasons);
    return air ? airLetsPrimitives(air, reasons) : null;
  },
  TCH_WELL: (record, reasons) => {
    const well = parseWell(record, reasons);
    return well ? wellPrimitives(well, reasons) : null;
  },
  TCH_PIPEMULTDIM: (record, reasons) => {
    const dim = parsePipeMultDim(record, reasons);
    return dim ? pipeMultDimPrimitives(dim, reasons) : null;
  },
  TCH_STAKE: (record, reasons) => {
    const stake = parseStake(record, reasons);
    return stake ? stakePrimitives(stake, reasons) : null;
  },
  TCH_PIPELABEL: (record, reasons) => {
    const label = parsePipeLabel(record, reasons);
    return label ? pipeLabelPrimitives(label, reasons) : null;
  },
  TCH_PIPETEXT: (record, reasons) => {
    const text = parsePipeText(record, reasons);
    return text ? pipeTextPrimitives(text, reasons) : null;
  },
  TCH_CIRCLETEXT: (record, reasons) => {
    const text = parseCircleText(record, reasons);
    return text ? circleTextPrimitives(text, reasons) : null;
  },
  TCH_SUMPPIT: (record, reasons) => {
    const pit = parseSumpPitView(record, reasons);
    return pit ? sumpPitPrimitives(pit, reasons) : null;
  },
  TCH_WATERTANK: (record, reasons) => {
    const tank = parseWaterTank(record, reasons);
    return tank ? waterTankPrimitives(tank, reasons) : null;
  },
  TCH_PUMP: (record, reasons) => {
    const pump = parsePump(record, reasons);
    return pump ? pumpPrimitives(pump, reasons) : null;
  },
  TCH_FLANGE: (record, reasons) => {
    const flange = parseFlange(record, reasons);
    return flange ? flangePrimitives(flange, reasons) : null;
  },
  TCH_RADIATOR: (record, reasons) => {
    const radiator = parseRadiator(record, reasons);
    return radiator ? radiatorPrimitives(radiator, reasons) : null;
  },
  TCH_VPIPEDIM: (record, reasons) => {
    const dim = parseVPipeDim(record, reasons);
    return dim ? vPipeDimPrimitives(dim, reasons) : null;
  },
  TCH_EFITTING: (record, reasons) => {
    const fitting = parseEFitting(record, reasons);
    return fitting ? eFittingPrimitives(fitting, reasons) : null;
  },
  TCH_EEQUIPMENT: (record, reasons) => {
    const box = parseEEquipment(record, reasons);
    return box ? eEquipmentPrimitives(box, reasons) : null;
  },
  TCH_DOUBLELINEPIPE: decodePipe,
  TCH_PIPEFITTING: decodePipeFitting,
  TCH_EQUIPMENT: decodeEquipment,
  TCH_PIPEVALVE: decodePipeValve,
  TCH_DBHEQUIPMENT: decodeHvacEquipment,
};
