// Tianzheng multi-view generation (elevation / section / axonometric).
//
// The decoder used to be plan-only: every parameter builder emitted world-XY
// primitives at the object's own Z, so a TCH wall or column had no readable
// elevation, section or 3D representation. The official workflow produces
// those views from the same parameters; this module does the same for the
// classes whose parameters are already decoded (walls, columns, openings) and
// never invents a body for classes that are still pending.
//
// Views are pure functions of the parameter model:
//
// * `plan`       — the existing 2D decoders (this module returns nothing).
// * `elevation`  — project every vertical edge and every top/bottom edge onto
//                  the plane perpendicular to `angleDeg` (default: looking
//                  along +Y, so the screen runs along world X and Z).
// * `section`    — cut the model with the vertical plane `y = sectionY` and
//                  draw the resulting outline at the cut.
// * `axon`       — isometric projection of the same wireframe.
//
// The result uses the unchanged `YANR` primitive kinds (0/1 segments, 2 arcs,
// 3 circles, 4 text, 5 block inserts); a view pass is just another primitive
// result with the same entity handles, so the host's derived-representation
// path needs no new primitive kind.

import type { Point3 } from '../core/bit-reader.ts';
import {
  decodeOpening,
  openingFrameSegments,
  openingSourceBlockPrimitives,
} from '../entities/architecture/opening.ts';
import type { OpeningData } from '../entities/architecture/opening.ts';
import { parseColumn } from '../entities/architecture/column.ts';
import { parseSlab, slabOcsBasis, slabOcsPoint } from '../entities/architecture/slab.ts';
import { parseVertSlab } from '../entities/architecture/vertslab.ts';
import { parseRail } from '../entities/architecture/rail.ts';
import { railBlockPlacements } from '../entities/architecture/rail.ts';
import type { RailData } from '../entities/architecture/rail.ts';
import { parseStep } from '../entities/architecture/step.ts';
import { parseBalcony } from '../entities/architecture/balcony.ts';
import { parseHandRail } from '../entities/architecture/handrail.ts';
import { handrailWireSegments } from '../entities/architecture/handrail.ts';
import type { HandRailData } from '../entities/architecture/handrail.ts';
import { parseCurtainWall } from '../entities/architecture/curtainwall.ts';
import { mvInsertViewPrimitive, parseMvInsert } from '../entities/architecture/mvinsert.ts';
import type { MvInsertData } from '../entities/architecture/mvinsert.ts';
import { parseWall } from '../entities/architecture/wall.ts';
import { parseWaterTank } from '../entities/water/watertank.ts';
import { parseSumpPitView } from '../entities/water/sumppit.ts';
import { parseCeilingScreen } from '../entities/hvac/ceilingscreen.ts';
import { parseHvacDuct } from '../entities/hvac/hvac.ts';
import { parsePipe } from '../entities/water/pipe.ts';
import { parseRoof } from '../entities/architecture/roof.ts';
import { parseStruBeam } from '../entities/structure/strubeam.ts';
import { parseStruFloorSlab } from '../entities/structure/struslab.ts';
import { parseStruSectStair } from '../entities/structure/strusectstair.ts';
import { parseTrench } from '../entities/water/trench.ts';
import { parseTrenchFitting } from '../entities/water/trenchfitting.ts';
import { parseStruHole } from '../entities/structure/struhole.ts';
import { parseStruStirrup } from '../entities/structure/strustirrup.ts';
import { parseStruHanger } from '../entities/structure/struhanger.ts';
import { parseStruReinBar } from '../entities/structure/strureinbar.ts';
import { parseStruBarBase } from '../entities/structure/strubar.ts';
import { parseStruSymbFocus } from '../entities/structure/strusymbfocus.ts';
import { parseStruWColuSect } from '../entities/structure/struwcolu.ts';
import { parseStruPlainNumber } from '../entities/structure/struplainnumber.ts';
import { parseStruSelfBase } from '../entities/structure/struselfbase.ts';
import { parseStruSymbInsitu } from '../entities/structure/strusymbinsitu.ts';
import { parseReinIndexDim } from '../entities/structure/reindim.ts';
import { parseEvacPath } from '../entities/architecture/evacpath.ts';
import { parseOpeningSlot } from '../entities/architecture/openingslot.ts';
import { parseApron } from '../entities/architecture/apron.ts';
import { parseAscent } from '../entities/architecture/ascent.ts';
import { parseCuspRoof, parseMountRoof } from '../entities/architecture/roof-extra.ts';
import { parseFloorRect } from '../entities/architecture/floorrect.ts';
import { parseSpace } from '../entities/architecture/space.ts';
import { parseAreaRedLine } from '../entities/annotation/arearedline.ts';
import { parseVerticalSection } from '../entities/annotation/verticalsection.ts';
import { parseVerticalSectionFeed } from '../entities/water/verticalsection-feed.ts';
import { parseAirLets } from '../entities/hvac/airlets.ts';
import { parseVentPipe } from '../entities/hvac/ventpipe.ts';
import { parseSectionPathSign } from '../entities/hvac/sectionpathsign.ts';
import { parseEEquipment } from '../entities/electric/eequipment.ts';
import { parseFire } from '../entities/hvac/fire.ts';
import { parseFan } from '../entities/hvac/fan.ts';
import { parseHEquipment } from '../entities/hvac/hequipment.ts';
import { parseWaterAllot } from '../entities/water/waterallot.ts';
import { parsePool } from '../entities/water/pool.ts';
import { parseWell } from '../entities/water/well.ts';
import { parseFireExtinguisher } from '../entities/water/fire-extinguisher.ts';
import { parseRectStair } from '../entities/architecture/stair.ts';
import { parseLandform } from '../entities/architecture/landform.ts';
import { parseWallPatch } from '../entities/architecture/wallpatch.ts';
import { parseRadiator } from '../entities/hvac/radiator.ts';
import { parseSlope } from '../entities/hvac/slope.ts';
import { parsePump } from '../entities/water/pump.ts';
import { parseFlange } from '../entities/water/flange.ts';
import type { CeilingScreenData } from '../entities/hvac/ceilingscreen.ts';
import type { HvacDuct } from '../entities/hvac/hvac.ts';
import type { PipeData } from '../entities/water/pipe.ts';
import type { RoofData } from '../entities/architecture/roof.ts';
import type { StruBeamData } from '../entities/structure/strubeam.ts';
import type { StruFloorSlabData } from '../entities/structure/struslab.ts';
import type { StruSectStairData } from '../entities/structure/strusectstair.ts';
import type { TrenchData } from '../entities/water/trench.ts';
import type { TrenchFittingData } from '../entities/water/trenchfitting.ts';
import type { StruHoleData } from '../entities/structure/struhole.ts';
import type { StruStirrupData } from '../entities/structure/strustirrup.ts';
import type { StruHangerData } from '../entities/structure/struhanger.ts';
import type { StruReinBarData } from '../entities/structure/strureinbar.ts';
import type { StruBarData } from '../entities/structure/strubar.ts';
import type { StruSymbFocusData } from '../entities/structure/strusymbfocus.ts';
import type { StruWColuSectData } from '../entities/structure/struwcolu.ts';
import type { StruPlainNumberData } from '../entities/structure/struplainnumber.ts';
import type { StruSelfBaseData } from '../entities/structure/struselfbase.ts';
import type { StruSymbInsituData } from '../entities/structure/strusymbinsitu.ts';
import type { ReinIndexDimData } from '../entities/structure/reindim.ts';
import type { EvacPathData } from '../entities/architecture/evacpath.ts';
import type { OpeningSlotData } from '../entities/architecture/openingslot.ts';
import type { ApronData } from '../entities/architecture/apron.ts';
import type { AscentData } from '../entities/architecture/ascent.ts';
import type { RoofExtraData } from '../entities/architecture/roof-extra.ts';
import type { FloorRectData } from '../entities/architecture/floorrect.ts';
import type { SpaceData } from '../entities/architecture/space.ts';
import type { AreaRedLineData } from '../entities/annotation/arearedline.ts';
import type { VerticalSectionData } from '../entities/annotation/verticalsection.ts';
import type { VerticalSectionFeedData } from '../entities/water/verticalsection-feed.ts';
import type { AirLetsData } from '../entities/hvac/airlets.ts';
import type { VentPipeData } from '../entities/hvac/ventpipe.ts';
import type { SectionPathSignData } from '../entities/hvac/sectionpathsign.ts';
import type { EEquipmentData } from '../entities/electric/eequipment.ts';
import type { FireData } from '../entities/hvac/fire.ts';
import type { EquipmentBaseData } from '../entities/hvac/equipment-base.ts';
import type { PoolData } from '../entities/water/pool.ts';
import type { WellData } from '../entities/water/well.ts';
import type { FireExtinguisherData } from '../entities/water/fire-extinguisher.ts';
import type { RectStairData } from '../entities/architecture/stair.ts';
import type { LandformData } from '../entities/architecture/landform.ts';
import type { WallPatchData } from '../entities/architecture/wallpatch.ts';
import type { RadiatorData } from '../entities/hvac/radiator.ts';
import type { SlopeData, SlopeNode } from '../entities/hvac/slope.ts';
import type { PumpData } from '../entities/water/pump.ts';
import type { FlangeData } from '../entities/water/flange.ts';
import type { WaterTankData } from '../entities/water/watertank.ts';
import type { SumpPitViewData } from '../entities/water/sumppit.ts';
import {
  fireExtinguisherFromRow, flangeFromRow, pipeFromRow, poolFromRow, pumpFromRow,
  sumpPitFromRow, trenchFittingFromRow, trenchFromRow, waterAllotFromRow,
  verticalSectionFeedFromRow, waterTankFromRow, wellFromRow,
} from '../semantics/domains/water.ts';
import {
  ceilingScreenFromRow, fanFromRow, hEquipmentFromRow, hvacDuctFromRow,
  airLetsFromRow, fireFromRow, radiatorFromRow, sectionPathSignFromRow,
  slopeFromRow, ventPipeFromRow,
} from '../semantics/domains/hvac.ts';
import { eEquipmentFromRow } from '../semantics/domains/electric.ts';
import {
  landformFromRow, mvInsertFromRow, rectStairFromRow, roofFromRow, wallPatchFromRow,
  evacPathFromRow, openingSlotFromRow,
  apronFromRow, ascentFromRow,
  roofExtraFromRow,
  floorRectFromRow,
  spaceFromRow,
  handRailFromRow,
  railFromRow,
} from '../semantics/domains/architecture.ts';
import { areaRedLineFromRow } from '../semantics/domains/annotation.ts';
import { verticalSectionFromRow } from '../semantics/domains/annotation.ts';
import {
  struBeamFromRow, struFloorSlabFromRow, struHoleFromRow, struSectStairFromRow,
  struHangerFromRow, struReinBarFromRow, struStirrupFromRow, struBarFromRow,
  struSymbFocusFromRow, struWColuFromRow, struPlainNumberFromRow,
  struSelfBaseFromRow, struSymbInsituFromRow, reinIndexDimFromRow,
} from '../semantics/domains/structure.ts';
import type { WallData } from '../entities/architecture/wall.ts';
import type { DecodedEntity, Primitive, VendorRecord } from '../abi/types.ts';
import { refHandle } from '../semantics/helpers.ts';
import type { SemanticsRef } from '../semantics/types.ts';
import type { SemanticsRow } from '../semantics/index.ts';

export type TchViewKind = 'plan' | 'elevation' | 'section' | 'axon' | 'spatial';

export interface TchViewOptions {
  kind: TchViewKind;
  /** Elevation/axon horizontal direction in degrees (0 = along +X). */
  angleDeg?: number;
  /** Section plane offset on Y (world units). Required for `section`. */
  sectionY?: number;
}

export interface TchViewResult {
  entities: DecodedEntity[];
  diagnostics: string[];
}

/** View kinds accepted by `decodeView`. */
export const TCH_VIEW_KINDS: readonly TchViewKind[] = ['plan', 'elevation', 'section', 'axon', 'spatial'];

type WallModel = WallData;

interface ColumnModel {
  position: Point3;
  height: number;
  outline: Point3[];
}

interface OpeningModel {
  position: Point3;
  width: number;
  height: number;
  angle: number;
  thickness: number;
  mirror: number;
  kind: number;
  block2d?: bigint;
  block3d?: bigint;
}

export interface Model {
  walls: Array<{ handle: bigint; data: WallModel }>;
  /** Walls with a non-zero included angle; the projection views render only straight walls for now. */
  curvedWalls: Array<{ handle: bigint; data: WallData }>;
  columns: Array<{ handle: bigint; data: ColumnModel }>;
  openings: Array<{ handle: bigint; data: OpeningModel }>;
  /** Multi-view inserts: the 3D block is used outside the plan view. */
  mvinserts: Array<{ handle: bigint; data: MvInsertData }>;
  /** Slabs contribute their thickness band outside the plan view. */
  slabs: Array<{
    handle: bigint;
    data: { base: Point3[]; height: number; holes?: Point3[][]; normal?: Point3 };
  }>;
  /** Vertical panels contribute their face rectangle outside the plan view. */
  vertslabs: Array<{ handle: bigint; data: { center: Point3; width: number; height: number; baseZ: number } }>;
  /** Railings contribute their native block-array fields outside the plan view. */
  rails: Array<{ handle: bigint; data: RailData }>;
  /** Steps contribute their riser band outside the plan view. */
  steps: Array<{ handle: bigint; data: { base: Point3[]; height: number } }>;
  /** Balconies contribute their slab band and railing line outside plan. */
  balconies: Array<{ handle: bigint; data: { base: Point3[]; thickness: number; railHeight: number } }>;
  /** Handrails contribute their top polyline outside the plan view. */
  handrails: Array<{ handle: bigint; data: HandRailData }>;
  /** Water tanks contribute world-space 3D boxes/cylinders (shapeType 1 box, 0 vertical cylinder, 2 horizontal cylinder) in `spatial`. */
  watertanks: Array<{ handle: bigint; data: WaterTankData }>;
  /** SumpPit plan records contribute an approximate world-space pit box in `spatial`. */
  sumppits: Array<{ handle: bigint; data: SumpPitViewData }>;
  /** Ceiling screens contribute an extruded Poly2D outline in `spatial`. */
  ceilingscreens: Array<{ handle: bigint; data: CeilingScreenData }>;
  /** Pipes and ducts contribute tube/box wireframes outside the plan view. */
  pipes: Array<{ handle: bigint; data: PipeData }>;
  ducts: Array<{ handle: bigint; data: HvacDuct }>;
  roofs: Array<{ handle: bigint; data: RoofData }>;
  beams: Array<{ handle: bigint; data: StruBeamData }>;
  struSlabs: Array<{ handle: bigint; data: StruFloorSlabData }>;
  struSectStairs: Array<{ handle: bigint; data: StruSectStairData }>;
  trenches: Array<{ handle: bigint; data: TrenchData }>;
  equipmentViews: Array<{ handle: bigint; data: MvInsertData }>;
  pools: Array<{ handle: bigint; data: PoolData }>;
  wells: Array<{ handle: bigint; data: WellData }>;
  extinguishers: Array<{ handle: bigint; data: FireExtinguisherData }>;
  rectStairs: Array<{ handle: bigint; data: RectStairData }>;
  landforms: Array<{ handle: bigint; data: LandformData }>;
  wallPatches: Array<{ handle: bigint; data: WallPatchData }>;
  radiators: Array<{ handle: bigint; data: RadiatorData }>;
  slopes: Array<{ handle: bigint; data: SlopeData }>;
  pumps: Array<{ handle: bigint; data: PumpData }>;
  flanges: Array<{ handle: bigint; data: FlangeData }>;
  trenchFittings: Array<{ handle: bigint; data: TrenchFittingData }>;
  struHoles: Array<{ handle: bigint; data: StruHoleData }>;
  airlets: Array<{ handle: bigint; data: AirLetsData }>;
  ventPipes: Array<{ handle: bigint; data: VentPipeData }>;
  sectionPathSigns: Array<{ handle: bigint; data: SectionPathSignData }>;
  eEquipments: Array<{ handle: bigint; data: EEquipmentData }>;
  fires: Array<{ handle: bigint; data: FireData }>;
  struStirrups: Array<{ handle: bigint; data: StruStirrupData }>;
  struHangers: Array<{ handle: bigint; data: StruHangerData }>;
  struReinBars: Array<{ handle: bigint; data: StruReinBarData }>;
  struBars: Array<{ handle: bigint; data: StruBarData }>;
  struSymFocuses: Array<{ handle: bigint; data: StruSymbFocusData }>;
  struWColus: Array<{ handle: bigint; data: StruWColuSectData }>;
  struPlainNumbers: Array<{ handle: bigint; data: StruPlainNumberData }>;
  struSelfBases: Array<{ handle: bigint; data: StruSelfBaseData }>;
  struSymbInsitus: Array<{ handle: bigint; data: StruSymbInsituData }>;
  reinIndexDims: Array<{ handle: bigint; data: ReinIndexDimData }>;
  evacPaths: Array<{ handle: bigint; data: EvacPathData }>;
  openingSlots: Array<{ handle: bigint; data: OpeningSlotData }>;
  aprons: Array<{ handle: bigint; data: ApronData }>;
  ascents: Array<{ handle: bigint; data: AscentData }>;
  roofExtras: Array<{ handle: bigint; data: RoofExtraData }>;
  floorRects: Array<{ handle: bigint; data: FloorRectData }>;
  spaces: Array<{ handle: bigint; data: SpaceData }>;
  areaRedLines: Array<{ handle: bigint; data: AreaRedLineData }>;
  verticalSections: Array<{ handle: bigint; data: VerticalSectionData }>;
  verticalSectionFeeds: Array<{ handle: bigint; data: VerticalSectionFeedData }>;
  diagnostics: string[];
}

const DEG = Math.PI / 180;

/** Build the parameter model from decoded records (one parse per record). */
export function modelFromRecords(records: readonly VendorRecord[]): Model {
  const model: Model = { walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [], slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [], watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [], roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [], equipmentViews: [], pools: [], wells: [], extinguishers: [], rectStairs: [], landforms: [], wallPatches: [], radiators: [], slopes: [], pumps: [], flanges: [], trenchFittings: [], struHoles: [], airlets: [], ventPipes: [], sectionPathSigns: [], eEquipments: [], fires: [], struStirrups: [], struHangers: [], struReinBars: [], struBars: [], struSymFocuses: [], struWColus: [], struPlainNumbers: [], struSelfBases: [], struSymbInsitus: [], reinIndexDims: [], evacPaths: [], openingSlots: [], aprons: [], ascents: [], roofExtras: [], floorRects: [], spaces: [], areaRedLines: [], verticalSections: [], verticalSectionFeeds: [], diagnostics: [] };
  for (const record of records) {
    try {
      switch (record.className) {
        case 'TCH_WALL': {
          const reasons = new Map<string, number>();
          const wall = parseWall(record, reasons);
          if (wall) {
            if (wall.angle === 0) model.walls.push({ handle: record.handle, data: wall });
            else model.curvedWalls.push({ handle: record.handle, data: wall });
          }
          break;
        }
        case 'TCH_CURTAIN_WALL': {
          const reasons = new Map<string, number>();
          const curtain = parseCurtainWall(record, reasons);
          if (curtain) {
            const wall = curtain.wall;
            if (wall.angle === 0) model.walls.push({ handle: record.handle, data: wall });
            else model.curvedWalls.push({ handle: record.handle, data: wall });
          }
          break;
        }
        case 'TCH_COLUMN': {
          const reasons = new Map<string, number>();
          const column = parseColumn(record, reasons);
          if (column) {
            model.columns.push({
              handle: record.handle,
              data: {
                position: column.position,
                height: column.height,
                outline: columnOutline(column.position, column.vertices),
              },
            });
          }
          break;
        }
        case 'TCH_OPENING':
        case 'TCH_WINDOW': {
          const reasons = new Map<string, number>();
          const opening = decodeOpening(record, reasons);
          if (opening) {
            for (const item of openingModels(opening)) {
              model.openings.push({ handle: record.handle, data: item });
            }
          }
          break;
        }
        case 'TCH_WATERTANK': {
          const reasons = new Map<string, number>();
          const tank = parseWaterTank(record, reasons);
          if (tank && (tank.shapeType === 1 || tank.shapeType === 0 || tank.shapeType === 2)) model.watertanks.push({ handle: record.handle, data: tank });
          break;
        }
        case 'TCH_SUMPPIT': {
          const reasons = new Map<string, number>();
          const pit = parseSumpPitView(record, reasons);
          // `ExplodeOrDraw3d` draws the 3D pit body independently of the
          // persisted 2D fixed-view selector (`ViewTyp` 0/1/2); the plan /
          // main-facade / side-elevation switch only belongs to the 2D path.
          if (pit) model.sumppits.push({ handle: record.handle, data: pit });
          break;
        }
        case 'TCH_CEILINGSCREEN': {
          const reasons = new Map<string, number>();
          const screen = parseCeilingScreen(record, reasons);
          if (screen && screen.outline.vertices.length >= 2) {
            model.ceilingscreens.push({ handle: record.handle, data: screen });
          }
          break;
        }
        case 'TCH_PIPE':
        case 'TCH_DOUBLELINEPIPE': {
          const reasons = new Map<string, number>();
          const pipe = parsePipe(record, reasons);
          if (pipe) model.pipes.push({ handle: record.handle, data: pipe });
          break;
        }
        case 'TCH_DBHVACDUCT': {
          const reasons = new Map<string, number>();
          const duct = parseHvacDuct(record, reasons);
          if (duct) model.ducts.push({ handle: record.handle, data: duct });
          break;
        }
        case 'TCH_SLOPEROOF':
        case 'TCH_DUALROOF': {
          const reasons = new Map<string, number>();
          const roof = parseRoof(record, reasons);
          if (roof) model.roofs.push({ handle: record.handle, data: roof });
          break;
        }
        case 'TCH_STRUBEAM': {
          const reasons = new Map<string, number>();
          const beam = parseStruBeam(record, reasons);
          if (beam) model.beams.push({ handle: record.handle, data: beam });
          break;
        }
        case 'TCH_STRU_FLOORSLAB': {
          const reasons = new Map<string, number>();
          const slab = parseStruFloorSlab(record, reasons);
          if (slab) model.struSlabs.push({ handle: record.handle, data: slab });
          break;
        }
        case 'TCH_STRUSECTSTAIR': {
          const reasons = new Map<string, number>();
          const stair = parseStruSectStair(record, reasons);
          if (stair) model.struSectStairs.push({ handle: record.handle, data: stair });
          break;
        }
        case 'TCH_TRENCH': {
          const reasons = new Map<string, number>();
          const trench = parseTrench(record, reasons);
          if (trench) model.trenches.push({ handle: record.handle, data: trench });
          break;
        }
        case 'TCH_FAN':
        case 'TCH_FANCOIL': {
          const reasons = new Map<string, number>();
          const fan = parseFan(record, reasons);
          if (fan) {
            const view = equipmentViewData(fan.base);
            if (view) model.equipmentViews.push({ handle: record.handle, data: view });
          }
          break;
        }
        case 'TCH_WATERALLOT': {
          const reasons = new Map<string, number>();
          const allot = parseWaterAllot(record, reasons);
          if (allot) {
            const view = equipmentViewData(allot.base);
            if (view) model.equipmentViews.push({ handle: record.handle, data: view });
          }
          break;
        }
        case 'TCH_HEQUIPMENT': {
          const reasons = new Map<string, number>();
          const equipment = parseHEquipment(record, reasons);
          if (equipment) {
            const view = equipmentViewData(equipment.base);
            if (view) model.equipmentViews.push({ handle: record.handle, data: view });
          }
          break;
        }
        case 'TCH_POOL': {
          const reasons = new Map<string, number>();
          const pool = parsePool(record, reasons);
          if (pool) model.pools.push({ handle: record.handle, data: pool });
          break;
        }
        case 'TCH_WELL': {
          const reasons = new Map<string, number>();
          const well = parseWell(record, reasons);
          if (well) model.wells.push({ handle: record.handle, data: well });
          break;
        }
        case 'TCH_FIRE_EXTINGUISHER': {
          const reasons = new Map<string, number>();
          const item = parseFireExtinguisher(record, reasons);
          if (item) model.extinguishers.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_RECTSTAIR': {
          const reasons = new Map<string, number>();
          const stair = parseRectStair(record, reasons);
          if (stair) model.rectStairs.push({ handle: record.handle, data: stair });
          break;
        }
        case 'TCH_LANDFORM': {
          const reasons = new Map<string, number>();
          const landform = parseLandform(record, reasons);
          if (landform) model.landforms.push({ handle: record.handle, data: landform });
          break;
        }
        case 'TCH_WALLPATCH':
        case 'TCH_WALL_PATCH': {
          const reasons = new Map<string, number>();
          const patch = parseWallPatch(record, reasons);
          if (patch) model.wallPatches.push({ handle: record.handle, data: patch });
          break;
        }
        case 'TCH_RADIATOR': {
          const reasons = new Map<string, number>();
          const radiator = parseRadiator(record, reasons);
          if (radiator) model.radiators.push({ handle: record.handle, data: radiator });
          break;
        }
        case 'TCH_SLOPE': {
          const reasons = new Map<string, number>();
          const slope = parseSlope(record, reasons);
          if (slope) model.slopes.push({ handle: record.handle, data: slope });
          break;
        }
        case 'TCH_PUMP': {
          const reasons = new Map<string, number>();
          const pump = parsePump(record, reasons);
          if (pump) model.pumps.push({ handle: record.handle, data: pump });
          break;
        }
        case 'TCH_FLANGE': {
          const reasons = new Map<string, number>();
          const flange = parseFlange(record, reasons);
          if (flange) model.flanges.push({ handle: record.handle, data: flange });
          break;
        }
        case 'TCH_TRENCHFITTING': {
          const reasons = new Map<string, number>();
          const fitting = parseTrenchFitting(record, reasons);
          if (fitting) model.trenchFittings.push({ handle: record.handle, data: fitting });
          break;
        }
        case 'TCH_STRU_HOLE': {
          const reasons = new Map<string, number>();
          const hole = parseStruHole(record, reasons);
          if (hole) model.struHoles.push({ handle: record.handle, data: hole });
          break;
        }
        case 'TCH_AIRLETS': {
          const reasons = new Map<string, number>();
          const airlets = parseAirLets(record, reasons);
          if (airlets) model.airlets.push({ handle: record.handle, data: airlets });
          break;
        }
        case 'TCH_VENTPIPE': {
          const reasons = new Map<string, number>();
          const vent = parseVentPipe(record, reasons);
          if (vent) model.ventPipes.push({ handle: record.handle, data: vent });
          break;
        }
        case 'TCH_SECTIONPATHSIGN': {
          const reasons = new Map<string, number>();
          const sign = parseSectionPathSign(record, reasons);
          if (sign) model.sectionPathSigns.push({ handle: record.handle, data: sign });
          break;
        }
        case 'TCH_EEQUIPMENT': {
          const reasons = new Map<string, number>();
          const equip = parseEEquipment(record, reasons);
          if (equip) model.eEquipments.push({ handle: record.handle, data: equip });
          break;
        }
        case 'TCH_FIRE': {
          const reasons = new Map<string, number>();
          const fire = parseFire(record, reasons);
          if (fire) model.fires.push({ handle: record.handle, data: fire });
          break;
        }
        case 'TCH_STRUSTIRRUP': {
          const reasons = new Map<string, number>();
          const stirrup = parseStruStirrup(record, reasons);
          if (stirrup) model.struStirrups.push({ handle: record.handle, data: stirrup });
          break;
        }
        case 'TCH_STRUHANGER': {
          const reasons = new Map<string, number>();
          const hanger = parseStruHanger(record, reasons);
          if (hanger) model.struHangers.push({ handle: record.handle, data: hanger });
          break;
        }
        case 'TCH_STRUREINBAR': {
          const reasons = new Map<string, number>();
          const bar = parseStruReinBar(record, reasons);
          if (bar) model.struReinBars.push({ handle: record.handle, data: bar });
          break;
        }
        case 'TCH_STRUBARBASE': {
          const reasons = new Map<string, number>();
          const bar = parseStruBarBase(record, reasons);
          if (bar) model.struBars.push({ handle: record.handle, data: bar });
          break;
        }
        case 'TCH_STRUSYMBFOCUS': {
          const reasons = new Map<string, number>();
          const focus = parseStruSymbFocus(record, reasons);
          if (focus) model.struSymFocuses.push({ handle: record.handle, data: focus });
          break;
        }
        case 'TCH_STRUWCOLUSECT': {
          const reasons = new Map<string, number>();
          const item = parseStruWColuSect(record, reasons);
          if (item) model.struWColus.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_STRUPLAINNUMBER': {
          const reasons = new Map<string, number>();
          const item = parseStruPlainNumber(record, reasons);
          if (item) model.struPlainNumbers.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_STRUSELFBASE': {
          const reasons = new Map<string, number>();
          const item = parseStruSelfBase(record, reasons);
          if (item) model.struSelfBases.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_STRUSYMBINSITU': {
          const reasons = new Map<string, number>();
          const item = parseStruSymbInsitu(record, reasons);
          if (item) model.struSymbInsitus.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_REIN_INDEX_DIM': {
          const reasons = new Map<string, number>();
          const item = parseReinIndexDim(record, reasons);
          if (item) model.reinIndexDims.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_EVACPATH': {
          const reasons = new Map<string, number>();
          const item = parseEvacPath(record, reasons);
          if (item) model.evacPaths.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_OPENINGSLOT': {
          const reasons = new Map<string, number>();
          const item = parseOpeningSlot(record, reasons);
          if (item) model.openingSlots.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_APRON': {
          const reasons = new Map<string, number>();
          const item = parseApron(record, reasons);
          if (item) model.aprons.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_ASCENT': {
          const reasons = new Map<string, number>();
          const item = parseAscent(record, reasons);
          if (item) model.ascents.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_CUSPROOF': {
          const reasons = new Map<string, number>();
          const item = parseCuspRoof(record, reasons);
          if (item) model.roofExtras.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_MOUNTROOF': {
          const reasons = new Map<string, number>();
          const item = parseMountRoof(record, reasons);
          if (item) model.roofExtras.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_FLOORRECT': {
          const reasons = new Map<string, number>();
          const item = parseFloorRect(record, reasons);
          if (item) model.floorRects.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_SPACE': {
          const reasons = new Map<string, number>();
          const item = parseSpace(record, reasons);
          if (item) model.spaces.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_AREAREDLINE': {
          const reasons = new Map<string, number>();
          const item = parseAreaRedLine(record, reasons);
          if (item) model.areaRedLines.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_VERTICALSECTION': {
          const reasons = new Map<string, number>();
          const item = parseVerticalSection(record, reasons);
          if (item) model.verticalSections.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_VERTICALSECTION_FEED': {
          const reasons = new Map<string, number>();
          const item = parseVerticalSectionFeed(record, reasons);
          if (item) model.verticalSectionFeeds.push({ handle: record.handle, data: item });
          break;
        }
        case 'TCH_SLAB': {
          const reasons = new Map<string, number>();
          const slab = parseSlab(record, reasons);
          if (slab && slab.boundary.vertices.length >= 3) {
            model.slabs.push({
              handle: record.handle,
              data: {
                base: slab.boundary.vertices.map(vertex => ({
                  x: vertex.x, y: vertex.y, z: slab.elevation,
                })),
                height: slab.thickness,
                holes: slab.holes.map(hole => hole.vertices.map(vertex => ({
                  x: vertex.x, y: vertex.y, z: slab.elevation,
                }))),
                normal: slab.normal,
              },
            });
          }
          break;
        }
        case 'TCH_HANDRAIL': {
          const reasons = new Map<string, number>();
          const handrail = parseHandRail(record, reasons);
          if (handrail && handrail.vertices.length >= 2 && handrail.height > 0) {
            model.handrails.push({ handle: record.handle, data: handrail });
          }
          break;
        }
        case 'TCH_BALCONY': {
          const reasons = new Map<string, number>();
          const balcony = parseBalcony(record, reasons);
          if (balcony && balcony.boundary.vertices.length >= 3) {
            const thickness = balcony.values[0] > 0 ? balcony.values[0] : 100;
            model.balconies.push({
              handle: record.handle,
              data: {
                base: balcony.boundary.vertices.map(vertex => ({
                  x: vertex.x, y: vertex.y, z: balcony.elevation,
                })),
                thickness,
                railHeight: balcony.values[2] > 0 ? balcony.values[2] : 0,
              },
            });
          }
          break;
        }
        case 'TCH_STEP': {
          const reasons = new Map<string, number>();
          const step = parseStep(record, reasons);
          if (step && step.boundary.vertices.length >= 3 && step.parameters[1] > 0) {
            model.steps.push({
              handle: record.handle,
              data: {
                base: step.boundary.vertices.map(vertex => ({
                  x: vertex.x, y: vertex.y, z: step.elevation,
                })),
                height: step.parameters[1],
              },
            });
          }
          break;
        }
        case 'TCH_RAIL': {
          const reasons = new Map<string, number>();
          const rail = parseRail(record, reasons);
          if (rail && rail.vertices.length >= 2 && rail.unitWidth > 0) {
            model.rails.push({ handle: record.handle, data: rail });
          }
          break;
        }
        case 'TCH_VERTSLAB': {
          const reasons = new Map<string, number>();
          const panel = parseVertSlab(record, reasons);
          if (panel && panel.width > 0 && panel.height > 0) {
            model.vertslabs.push({
              handle: record.handle,
              data: {
                center: panel.center, width: panel.width, height: panel.height,
                baseZ: panel.base.z,
              },
            });
          }
          break;
        }
        case 'TCH_MVINSERT': {
          const reasons = new Map<string, number>();
          const insert = parseMvInsert(record, reasons);
          if (insert) model.mvinserts.push({ handle: record.handle, data: insert });
          break;
        }
        default:
          break;
      }
    } catch {
      model.diagnostics.push(`vendor.tch.view_parse: ${record.className}`);
    }
  }
  return model;
}

/**
 * Build the model from persisted semantics rows (reopen path).
 *
 * Only the parameters that the rows carry are used; a row without a decodable
 * body is skipped, exactly like a refused record on the import path.
 */
export function modelFromSemantics(rows: readonly { sourceHandle: bigint; row: SemanticsRow }[]): Model {
  const model: Model = { walls: [], curvedWalls: [], columns: [], openings: [], mvinserts: [], slabs: [], vertslabs: [], rails: [], steps: [], balconies: [], handrails: [], watertanks: [], sumppits: [], ceilingscreens: [], pipes: [], ducts: [], roofs: [], beams: [], struSlabs: [], struSectStairs: [], trenches: [], equipmentViews: [], pools: [], wells: [], extinguishers: [], rectStairs: [], landforms: [], wallPatches: [], radiators: [], slopes: [], pumps: [], flanges: [], trenchFittings: [], struHoles: [], airlets: [], ventPipes: [], sectionPathSigns: [], eEquipments: [], fires: [], struStirrups: [], struHangers: [], struReinBars: [], struBars: [], struSymFocuses: [], struWColus: [], struPlainNumbers: [], struSelfBases: [], struSymbInsitus: [], reinIndexDims: [], evacPaths: [], openingSlots: [], aprons: [], ascents: [], roofExtras: [], floorRects: [], spaces: [], areaRedLines: [], verticalSections: [], verticalSectionFeeds: [], diagnostics: [] };
  for (const entry of rows) {
    const row = entry.row;
    if (row.status !== 'ok' && row.status !== 'partial') continue;
    try {
      if (row.class === 'TCH_WALL') {
        const wall = wallFromParams(row.params);
        if (wall) {
          if (wall.angle === 0) model.walls.push({ handle: entry.sourceHandle, data: wall });
          else model.curvedWalls.push({ handle: entry.sourceHandle, data: wall });
        }
      } else if (row.class === 'TCH_CURTAIN_WALL') {
        const nested = row.params?.wall;
        if (nested && typeof nested === 'object') {
          const wall = wallFromParams(nested as Record<string, unknown>);
          if (wall) {
            if (wall.angle === 0) model.walls.push({ handle: entry.sourceHandle, data: wall });
            else model.curvedWalls.push({ handle: entry.sourceHandle, data: wall });
          }
        }
      } else if (row.class === 'TCH_COLUMN') {
        const column = columnFromParams(row.params);
        if (column) model.columns.push({ handle: entry.sourceHandle, data: column });
      } else if (row.class === 'TCH_OPENING' || row.class === 'TCH_WINDOW') {
        const opening = openingFromParams(row.params, row.refs);
        if (opening) model.openings.push({ handle: entry.sourceHandle, data: opening });
      } else if (row.class === 'TCH_WATERTANK') {
        const tank = waterTankFromRow(row);
        if (tank && (tank.shapeType === 0 || tank.shapeType === 1 || tank.shapeType === 2)) {
          model.watertanks.push({ handle: entry.sourceHandle, data: tank });
        }
      } else if (row.class === 'TCH_SUMPPIT') {
        const pit = sumpPitFromRow(row);
        if (pit) model.sumppits.push({ handle: entry.sourceHandle, data: pit });
      } else if (row.class === 'TCH_MVINSERT') {
        const insert = mvInsertFromRow(row);
        if (insert) model.mvinserts.push({ handle: entry.sourceHandle, data: insert });
      } else if (row.class === 'TCH_CEILINGSCREEN') {
        const screen = ceilingScreenFromRow(row);
        if (screen && screen.outline.vertices.length >= 2) {
          model.ceilingscreens.push({ handle: entry.sourceHandle, data: screen });
        }
      } else if (row.class === 'TCH_PIPE' || row.class === 'TCH_DOUBLELINEPIPE') {
        const pipe = pipeFromRow(row);
        if (pipe) model.pipes.push({ handle: entry.sourceHandle, data: pipe });
      } else if (row.class === 'TCH_DBHVACDUCT') {
        const duct = hvacDuctFromRow(row);
        if (duct) model.ducts.push({ handle: entry.sourceHandle, data: duct });
      } else if (row.class === 'TCH_SLOPEROOF' || row.class === 'TCH_DUALROOF') {
        const roof = roofFromRow(row);
        if (roof) model.roofs.push({ handle: entry.sourceHandle, data: roof });
      } else if (row.class === 'TCH_STRUBEAM') {
        const beam = struBeamFromRow(row);
        if (beam) model.beams.push({ handle: entry.sourceHandle, data: beam });
      } else if (row.class === 'TCH_STRU_FLOORSLAB') {
        const slab = struFloorSlabFromRow(row);
        if (slab) model.struSlabs.push({ handle: entry.sourceHandle, data: slab });
      } else if (row.class === 'TCH_STRUSECTSTAIR') {
        const stair = struSectStairFromRow(row);
        if (stair) model.struSectStairs.push({ handle: entry.sourceHandle, data: stair });
      } else if (row.class === 'TCH_TRENCH') {
        const trench = trenchFromRow(row);
        if (trench) model.trenches.push({ handle: entry.sourceHandle, data: trench });
      } else if (row.class === 'TCH_FAN' || row.class === 'TCH_FANCOIL') {
        const fan = fanFromRow(row);
        if (fan) {
          const view = equipmentViewData(fan.base);
          if (view) model.equipmentViews.push({ handle: entry.sourceHandle, data: view });
        }
      } else if (row.class === 'TCH_WATERALLOT') {
        const allot = waterAllotFromRow(row);
        if (allot) {
          const view = equipmentViewData(allot.base);
          if (view) model.equipmentViews.push({ handle: entry.sourceHandle, data: view });
        }
      } else if (row.class === 'TCH_HEQUIPMENT') {
        const equipment = hEquipmentFromRow(row);
        if (equipment) {
          const view = equipmentViewData(equipment.base);
          if (view) model.equipmentViews.push({ handle: entry.sourceHandle, data: view });
        }
      } else if (row.class === 'TCH_POOL') {
        const pool = poolFromRow(row);
        if (pool) model.pools.push({ handle: entry.sourceHandle, data: pool });
      } else if (row.class === 'TCH_WELL') {
        const well = wellFromRow(row);
        if (well) model.wells.push({ handle: entry.sourceHandle, data: well });
      } else if (row.class === 'TCH_FIRE_EXTINGUISHER') {
        const item = fireExtinguisherFromRow(row);
        if (item) model.extinguishers.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_RECTSTAIR') {
        const stair = rectStairFromRow(row);
        if (stair) model.rectStairs.push({ handle: entry.sourceHandle, data: stair });
      } else if (row.class === 'TCH_LANDFORM') {
        const landform = landformFromRow(row);
        if (landform) model.landforms.push({ handle: entry.sourceHandle, data: landform });
      } else if (row.class === 'TCH_WALLPATCH' || row.class === 'TCH_WALL_PATCH') {
        const patch = wallPatchFromRow(row);
        if (patch) model.wallPatches.push({ handle: entry.sourceHandle, data: patch });
      } else if (row.class === 'TCH_RADIATOR') {
        const radiator = radiatorFromRow(row);
        if (radiator) model.radiators.push({ handle: entry.sourceHandle, data: radiator });
      } else if (row.class === 'TCH_SLOPE') {
        const slope = slopeFromRow(row);
        if (slope) model.slopes.push({ handle: entry.sourceHandle, data: slope });
      } else if (row.class === 'TCH_PUMP') {
        const pump = pumpFromRow(row);
        if (pump) model.pumps.push({ handle: entry.sourceHandle, data: pump });
      } else if (row.class === 'TCH_FLANGE') {
        const flange = flangeFromRow(row);
        if (flange) model.flanges.push({ handle: entry.sourceHandle, data: flange });
      } else if (row.class === 'TCH_TRENCHFITTING') {
        const fitting = trenchFittingFromRow(row);
        if (fitting) model.trenchFittings.push({ handle: entry.sourceHandle, data: fitting });
      } else if (row.class === 'TCH_STRU_HOLE') {
        const hole = struHoleFromRow(row);
        if (hole) model.struHoles.push({ handle: entry.sourceHandle, data: hole });
      } else if (row.class === 'TCH_AIRLETS') {
        const airlets = airLetsFromRow(row);
        if (airlets) model.airlets.push({ handle: entry.sourceHandle, data: airlets });
      } else if (row.class === 'TCH_VENTPIPE') {
        const vent = ventPipeFromRow(row);
        if (vent) model.ventPipes.push({ handle: entry.sourceHandle, data: vent });
      } else if (row.class === 'TCH_SECTIONPATHSIGN') {
        const sign = sectionPathSignFromRow(row);
        if (sign) model.sectionPathSigns.push({ handle: entry.sourceHandle, data: sign });
      } else if (row.class === 'TCH_EEQUIPMENT') {
        const equip = eEquipmentFromRow(row);
        if (equip) model.eEquipments.push({ handle: entry.sourceHandle, data: equip });
      } else if (row.class === 'TCH_FIRE') {
        const fire = fireFromRow(row);
        if (fire) model.fires.push({ handle: entry.sourceHandle, data: fire });
      } else if (row.class === 'TCH_STRUSTIRRUP') {
        const stirrup = struStirrupFromRow(row);
        if (stirrup) model.struStirrups.push({ handle: entry.sourceHandle, data: stirrup });
      } else if (row.class === 'TCH_STRUHANGER') {
        const hanger = struHangerFromRow(row);
        if (hanger) model.struHangers.push({ handle: entry.sourceHandle, data: hanger });
      } else if (row.class === 'TCH_STRUREINBAR') {
        const bar = struReinBarFromRow(row);
        if (bar) model.struReinBars.push({ handle: entry.sourceHandle, data: bar });
      } else if (row.class === 'TCH_STRUBARBASE') {
        const bar = struBarFromRow(row);
        if (bar) model.struBars.push({ handle: entry.sourceHandle, data: bar });
      } else if (row.class === 'TCH_STRUSYMBFOCUS') {
        const focus = struSymbFocusFromRow(row);
        if (focus) model.struSymFocuses.push({ handle: entry.sourceHandle, data: focus });
      } else if (row.class === 'TCH_STRUWCOLUSECT') {
        const item = struWColuFromRow(row);
        if (item) model.struWColus.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_STRUPLAINNUMBER') {
        const item = struPlainNumberFromRow(row);
        if (item) model.struPlainNumbers.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_STRUSELFBASE') {
        const item = struSelfBaseFromRow(row);
        if (item) model.struSelfBases.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_STRUSYMBINSITU') {
        const item = struSymbInsituFromRow(row);
        if (item) model.struSymbInsitus.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_REIN_INDEX_DIM') {
        const item = reinIndexDimFromRow(row);
        if (item) model.reinIndexDims.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_EVACPATH') {
        const item = evacPathFromRow(row);
        if (item) model.evacPaths.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_OPENINGSLOT') {
        const item = openingSlotFromRow(row);
        if (item) model.openingSlots.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_APRON') {
        const item = apronFromRow(row);
        if (item) model.aprons.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_ASCENT') {
        const item = ascentFromRow(row);
        if (item) model.ascents.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_CUSPROOF' || row.class === 'TCH_MOUNTROOF') {
        const item = roofExtraFromRow(row);
        if (item) model.roofExtras.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_FLOORRECT') {
        const item = floorRectFromRow(row);
        if (item) model.floorRects.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_SPACE') {
        const item = spaceFromRow(row);
        if (item) model.spaces.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_AREAREDLINE') {
        const item = areaRedLineFromRow(row);
        if (item) model.areaRedLines.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_VERTICALSECTION') {
        const item = verticalSectionFromRow(row);
        if (item) model.verticalSections.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_VERTICALSECTION_FEED') {
        const item = verticalSectionFeedFromRow(row);
        if (item) model.verticalSectionFeeds.push({ handle: entry.sourceHandle, data: item });
      } else if (row.class === 'TCH_SLAB') {
        const slab = slabFromParams(row.params);
        if (slab) model.slabs.push({ handle: entry.sourceHandle, data: slab });
      } else if (row.class === 'TCH_VERTSLAB') {
        const panel = vertSlabFromParams(row.params);
        if (panel) model.vertslabs.push({ handle: entry.sourceHandle, data: panel });
      } else if (row.class === 'TCH_RAIL') {
        const rail = railFromRow(row);
        if (rail) model.rails.push({ handle: entry.sourceHandle, data: rail });
      } else if (row.class === 'TCH_STEP') {
        const step = stepFromParams(row.params);
        if (step) model.steps.push({ handle: entry.sourceHandle, data: step });
      } else if (row.class === 'TCH_BALCONY') {
        const balcony = balconyFromParams(row.params);
        if (balcony) model.balconies.push({ handle: entry.sourceHandle, data: balcony });
      } else if (row.class === 'TCH_HANDRAIL') {
        const handrail = handRailFromRow(row);
        if (handrail) model.handrails.push({ handle: entry.sourceHandle, data: handrail });
      }
    } catch {
      model.diagnostics.push(`vendor.tch.view_semantics: ${row.class}`);
    }
  }
  return model;
}

/** Render one non-plan view; `plan` returns no entities by contract. */
export function renderView(model: Model, options: TchViewOptions): TchViewResult {
  const diagnostics = [...model.diagnostics];
  if (options.kind === 'plan' || options.kind === 'spatial') {
    return { entities: [], diagnostics };
  }
  const segments = new Map<bigint, Point3[]>();
  const sumppitBlocks = new Map<bigint, Primitive[]>();
  const watertankBlocks = new Map<bigint, Primitive[]>();
  let sumppitPumpBlockPending = 0;
  let watertankCoverPending = 0;
  const push = (handle: bigint, points: Point3[]): void => {
    if (points.length < 2) return;
    const list = segments.get(handle);
    if (list) list.push(...points);
    else segments.set(handle, points);
  };

  const project = projector(options);
  if (!project) {
    diagnostics.push('vendor.tch.view_section_plane');
    return { entities: [], diagnostics };
  }

  for (const wall of model.walls) {
    emitPrism(wallPrism(wall.data), options, project, wall.handle, push);
  }
  for (const wall of model.curvedWalls) {
    const prism = curvedWallPrism(wall.data);
    if (prism) emitPrism(prism, options, project, wall.handle, push);
  }
  let slabNormalPending = 0;
  for (const slab of model.slabs) {
    const normal = slab.data.normal;
    const normalMagnitude = normal
      ? Math.hypot(normal.x, normal.y, normal.z) : 0;
    const pendingNormal = !!normal && normalMagnitude > 1e-9 &&
      (Math.abs(normal.x) > 1e-6 || Math.abs(normal.y) > 1e-6 || normal.z <= 0);
    if (pendingNormal) slabNormalPending += 1;
    const basis = pendingNormal ? slabOcsBasis(normal) : null;
    if (basis) {
      emitOrientedPrism(
        slab.data.base.map(point => slabOcsPoint(point, basis)),
        slab.data.height,
        basis.zAxis,
        options,
        project,
        slab.handle,
        push,
      );
    } else {
      emitPrism(slab.data, options, project, slab.handle, push);
    }
    for (const hole of slab.data.holes ?? []) {
      if (basis) {
        emitOrientedPrism(
          hole.map(point => slabOcsPoint(point, basis)),
          slab.data.height,
          basis.zAxis,
          options,
          project,
          slab.handle,
          push,
        );
      } else {
        emitPrism({ base: hole, height: slab.data.height }, options, project, slab.handle, push);
      }
    }
  }
  for (const panel of model.vertslabs) {
    emitPanel(panel.data, project, panel.handle, push);
  }
  const railBlocks = new Map<bigint, Primitive[]>();
  let railProjectionFallback = 0;
  let railProjectionSlopePending = 0;
  for (const rail of model.rails) {
    const blockArray = railBlockPlacements(rail.data);
    if (blockArray !== null) {
      railProjectionSlopePending += blockArray.slopePending;
      railBlocks.set(rail.handle, blockArray.placements.map(placement => ({
        kind: 5,
        block: rail.data.unitId ?? 0n,
        origin: placement.origin,
        scale: { x: placement.scaleX, y: 1, z: 1 },
        rotation: placement.rotation,
      })));
      continue;
    }
    railProjectionFallback += 1;
    emitRail(
      {
        points: rail.data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z })),
        height: rail.data.unitWidth,
      },
      project, rail.handle, push,
    );
  }
  for (const step of model.steps) {
    emitPrism(step.data, options, project, step.handle, push);
  }
  let handrailProjectionFallback = 0;
  for (const handrail of model.handrails) {
    const wire = handrailWireSegments(handrail.data);
    if (wire.length > 0) {
      emitProjectedSegments(wire, options, project, handrail.handle, push);
    } else {
      handrailProjectionFallback += 1;
      emitRail(
        { points: handrail.data.vertices, height: handrail.data.height },
        project, handrail.handle, push,
      );
    }
  }
  for (const balcony of model.balconies) {
    emitPrism(
      { base: balcony.data.base, height: balcony.data.thickness },
      options, project, balcony.handle, push,
    );
    if (balcony.data.railHeight > 0) {
      emitRail(
        { points: balcony.data.base, height: balcony.data.railHeight },
        project, balcony.handle, push,
      );
    }
  }
  for (const column of model.columns) {
    emitPrism(
      { base: column.data.outline.map(point => ({ ...point })), height: column.data.height },
      options, project, column.handle, push,
    );
  }
  for (const tank of model.watertanks) {
    const prism = waterTankViewPrism(tank.data);
    if (prism) emitPrism(prism, options, project, tank.handle, push);
    if ((tank.data.block3dHandle ?? 0n) !== 0n) {
      if (tank.data.shapeType === 0) {
        const center = tank.data.points[0];
        const coverScale = tank.data.dimensions.length * 500;
        watertankBlocks.set(tank.handle, [
          {
            kind: 5,
            block: tank.data.block3dHandle ?? 0n,
            origin: {
              x: center.x, y: center.y,
              z: center.z + (tank.data.dimensions.width + tank.data.dimensions.height) * 1000,
            },
            scale: { x: coverScale, y: coverScale, z: coverScale },
            rotation: 0,
          },
          {
            kind: 5,
            block: tank.data.block3dHandle ?? 0n,
            origin: {
              x: center.x, y: center.y,
              z: center.z + tank.data.dimensions.width * 1000,
            },
            scale: { x: coverScale, y: coverScale, z: -coverScale },
            rotation: 0,
          },
        ]);
      } else if (tank.data.shapeType === 2) {
        watertankCoverPending += 2;
      }
    }
  }
  for (const pit of model.sumppits) {
    const prism = sumpPitViewPrism(pit.data);
    if (prism) emitPrism(prism, options, project, pit.handle, push);
    if (pit.data.pumpVisible && pit.data.pumpCount > 0 &&
        (pit.data.pump3dHandle ?? 0n) !== 0n) {
      const pumpLength = pit.data.pumpLength > 0 ? pit.data.pumpLength : pit.data.pumpPlanLength;
      const pumpWidth = pit.data.pumpWidth > 0 ? pit.data.pumpWidth : pit.data.pumpPlanWidth;
      const pumpHeight = pit.data.pumpHeight > 0 ? pit.data.pumpHeight : pit.data.height;
      if (pumpLength > 0 && pumpWidth > 0 && pumpHeight > 0 &&
          [pumpLength, pumpWidth, pumpHeight, pit.data.angle].every(Number.isFinite)) {
        const blocks: Primitive[] = [];
        const count = Math.min(pit.data.pumpCount, pit.data.pumpPositions.length);
        for (let index = 0; index < count; index += 1) {
          const point = pit.data.pumpPositions[index];
          if (![point.x, point.y, point.z].every(Number.isFinite)) continue;
          blocks.push({
            kind: 5,
            block: pit.data.pump3dHandle ?? 0n,
            origin: { x: point.x, y: point.y, z: point.z },
            scale: { x: pumpLength, y: pumpWidth, z: pumpHeight },
            rotation: pit.data.angle,
          });
        }
        if (blocks.length > 0) {
          sumppitBlocks.set(pit.handle, blocks);
          sumppitPumpBlockPending += blocks.length;
        }
      }
    }
  }
  for (const screen of model.ceilingscreens) {
    const prism = ceilingScreenViewPrism(screen.data);
    if (prism) emitPrism(prism, options, project, screen.handle, push);
  }
  for (const pipe of model.pipes ?? []) {
    emitProjectedSegments(pipeViewSegments(pipe.data), options, project, pipe.handle, push);
  }
  for (const duct of model.ducts ?? []) {
    emitProjectedSegments(ductViewSegments(duct.data), options, project, duct.handle, push);
  }
  for (const roof of model.roofs ?? []) {
    emitProjectedSegments(roofViewSegments(roof.data), options, project, roof.handle, push);
  }
  for (const beam of model.beams ?? []) {
    emitProjectedSegments(beamViewSegments(beam.data), options, project, beam.handle, push);
  }
  for (const slab of model.struSlabs ?? []) {
    emitProjectedSegments(struSlabViewSegments(slab.data), options, project, slab.handle, push);
  }
  for (const stair of model.struSectStairs ?? []) {
    emitProjectedSegments(struSectStairViewSegments(stair.data), options, project, stair.handle, push);
  }
  for (const trench of model.trenches ?? []) {
    emitProjectedSegments(trenchViewSegments(trench.data), options, project, trench.handle, push);
  }
  for (const pool of model.pools ?? []) {
    emitProjectedSegments(poolViewSegments(pool.data), options, project, pool.handle, push);
  }
  for (const well of model.wells ?? []) {
    emitProjectedSegments(wellViewSegments(well.data), options, project, well.handle, push);
  }
  for (const extinguisher of model.extinguishers ?? []) {
    emitProjectedSegments(
      extinguisherViewSegments(extinguisher.data), options, project, extinguisher.handle, push,
    );
  }
  for (const stair of model.rectStairs ?? []) {
    const prism = rectStairViewPrism(stair.data);
    if (prism) emitPrism(prism, options, project, stair.handle, push);
  }
  for (const landform of model.landforms ?? []) {
    emitProjectedSegments(landformViewSegments(landform.data), options, project, landform.handle, push);
  }
  for (const patch of model.wallPatches ?? []) {
    emitProjectedSegments(wallPatchViewSegments(patch.data), options, project, patch.handle, push);
  }
  for (const radiator of model.radiators ?? []) {
    emitProjectedSegments(radiatorViewSegments(radiator.data), options, project, radiator.handle, push);
  }
  for (const slope of model.slopes ?? []) {
    emitProjectedSegments(slopeViewSegments(slope.data), options, project, slope.handle, push);
  }
  for (const pump of model.pumps ?? []) {
    emitProjectedSegments(pumpViewSegments(pump.data), options, project, pump.handle, push);
  }
  for (const flange of model.flanges ?? []) {
    emitProjectedSegments(flangeViewSegments(flange.data), options, project, flange.handle, push);
  }
  for (const fitting of model.trenchFittings ?? []) {
    emitProjectedSegments(trenchFittingViewSegments(fitting.data), options, project, fitting.handle, push);
  }
  for (const hole of model.struHoles ?? []) {
    emitProjectedSegments(struHoleViewSegments(hole.data), options, project, hole.handle, push);
  }
  for (const airlets of model.airlets ?? []) {
    emitProjectedSegments(airletsViewSegments(airlets.data), options, project, airlets.handle, push);
  }
  for (const vent of model.ventPipes ?? []) {
    emitProjectedSegments(ventPipeViewSegments(vent.data), options, project, vent.handle, push);
  }
  for (const sign of model.sectionPathSigns ?? []) {
    emitProjectedSegments(
      sectionPathSignViewSegments(sign.data), options, project, sign.handle, push,
    );
  }
  for (const equip of model.eEquipments ?? []) {
    const prism = eEquipmentViewPrism(equip.data);
    if (prism) emitPrism(prism, options, project, equip.handle, push);
  }
  for (const fire of model.fires ?? []) {
    emitProjectedSegments(fireViewSegments(fire.data), options, project, fire.handle, push);
  }
  for (const stirrup of model.struStirrups ?? []) {
    emitProjectedSegments(
      struStirrupViewSegments(stirrup.data), options, project, stirrup.handle, push,
    );
  }
  for (const hanger of model.struHangers ?? []) {
    emitProjectedSegments(
      struHangerViewSegments(hanger.data), options, project, hanger.handle, push,
    );
  }
  for (const bar of model.struReinBars ?? []) {
    emitProjectedSegments(
      struReinBarViewSegments(bar.data), options, project, bar.handle, push,
    );
  }
  for (const bar of model.struBars ?? []) {
    emitProjectedSegments(struBarViewSegments(bar.data), options, project, bar.handle, push);
  }
  for (const focus of model.struSymFocuses ?? []) {
    emitProjectedSegments(struSymFocusViewSegments(focus.data), options, project, focus.handle, push);
  }
  for (const item of model.struWColus ?? []) {
    emitProjectedSegments(struWColuViewSegments(item.data), options, project, item.handle, push);
  }
  for (const item of model.struPlainNumbers ?? []) {
    emitProjectedSegments(
      struPlainNumberViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.struSelfBases ?? []) {
    emitProjectedSegments(
      struSelfBaseViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.struSymbInsitus ?? []) {
    emitProjectedSegments(
      struSymbInsituViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.reinIndexDims ?? []) {
    emitProjectedSegments(
      reinIndexDimViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.evacPaths ?? []) {
    emitProjectedSegments(
      evacPathViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.openingSlots ?? []) {
    emitProjectedSegments(
      openingSlotViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.aprons ?? []) {
    emitProjectedSegments(apronViewSegments(item.data), options, project, item.handle, push);
  }
  for (const item of model.ascents ?? []) {
    emitProjectedSegments(ascentViewSegments(item.data), options, project, item.handle, push);
  }
  for (const item of model.roofExtras ?? []) {
    emitProjectedSegments(roofExtraViewSegments(item.data), options, project, item.handle, push);
  }
  for (const item of model.floorRects ?? []) {
    emitProjectedSegments(floorRectViewSegments(item.data), options, project, item.handle, push);
  }
  for (const item of model.spaces ?? []) {
    emitProjectedSegments(spaceViewSegments(item.data), options, project, item.handle, push);
  }
  for (const item of model.areaRedLines ?? []) {
    emitProjectedSegments(
      areaRedLineViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.verticalSections ?? []) {
    emitProjectedSegments(
      verticalSectionViewSegments(item.data), options, project, item.handle, push,
    );
  }
  for (const item of model.verticalSectionFeeds ?? []) {
    emitProjectedSegments(
      verticalSectionFeedViewSegments(item.data), options, project, item.handle, push,
    );
  }
  // A section cuts the solid bodies; the opening frames belong to the
  // elevation/axon views where they are visible on the wall face.
  let openingSourceBlockPending = 0;
  const openingBlocks = new Map<bigint, Primitive[]>();
  if (options.kind !== 'section') {
    for (const opening of model.openings) {
      if ((opening.data.block2d ?? 0n) !== 0n || (opening.data.block3d ?? 0n) !== 0n) {
        openingSourceBlockPending += 1;
      }
      const blocks = openingSourceBlockPrimitives(opening.data);
      if (blocks.length > 0) openingBlocks.set(opening.handle, blocks);
      else emitOpening(opening.data, project, opening.handle, push);
    }
  }

  const entities: DecodedEntity[] = [];
  for (const [handle, points] of [...segments.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (points.length >= 2) entities.push({ handle, primitives: [{ kind: 1, points }] });
  }
  // Multi-view inserts contribute their 3D block in every non-plan view.
  for (const insert of model.mvinserts) {
    const primitive = mvInsertViewPrimitive(insert.data);
    if (primitive) entities.push({ handle: insert.handle, primitives: [primitive] });
  }
  for (const equipment of model.equipmentViews ?? []) {
    const primitive = mvInsertViewPrimitive(equipment.data);
    if (primitive) entities.push({ handle: equipment.handle, primitives: [primitive] });
  }
  for (const [handle, primitives] of railBlocks) {
    if (primitives.length > 0) entities.push({ handle, primitives });
  }
  for (const [handle, primitives] of openingBlocks) {
    if (primitives.length > 0) entities.push({ handle, primitives });
  }
  for (const [handle, primitives] of sumppitBlocks) {
    if (primitives.length > 0) entities.push({ handle, primitives });
  }
  for (const [handle, primitives] of watertankBlocks) {
    if (primitives.length > 0) entities.push({ handle, primitives });
  }
  if (railProjectionFallback > 0) {
    diagnostics.push(`vendor.tch.view_rail_fallback: ${railProjectionFallback}`);
  }
  if (railProjectionSlopePending > 0) {
    diagnostics.push(`vendor.tch.view_rail_slope_pending: ${railProjectionSlopePending}`);
  }
  if (handrailProjectionFallback > 0) {
    diagnostics.push(`vendor.tch.view_handrail_fallback: ${handrailProjectionFallback}`);
  }
  if (openingSourceBlockPending > 0) {
    diagnostics.push(`vendor.tch.view_opening_source_block_pending: ${openingSourceBlockPending}`);
  }
  if (sumppitPumpBlockPending > 0) {
    diagnostics.push(`vendor.tch.view_sumppit_pump_block_pending: ${sumppitPumpBlockPending}`);
  }
  if (watertankCoverPending > 0) {
    diagnostics.push(`vendor.tch.view_watertank_cover_3d_pending: ${watertankCoverPending}`);
  }
  if (slabNormalPending > 0) {
    diagnostics.push(`vendor.tch.view_slab_normal_orientation_pending: ${slabNormalPending}`);
  }
  diagnostics.push(`vendor.tch.view_${options.kind}: ${entities.length}`);
  return { entities, diagnostics };
}

// ---------------------------------------------------------------------------
// Model construction helpers
// ---------------------------------------------------------------------------

function openingModel(opening: OpeningData): OpeningModel {
  return {
    position: opening.position,
    width: opening.width,
    height: opening.height,
    angle: opening.angle,
    thickness: opening.thickness,
    mirror: opening.mirror,
    kind: opening.kind,
    block2d: opening.block2d,
    block3d: opening.block3d,
  };
}

/** Flatten a composite opening into its leaf opening models for spatial use. */
export function openingModels(opening: OpeningData): OpeningModel[] {
  if (opening.kind === 8) {
    return opening.parts.flatMap(part => openingModels(part));
  }
  return [openingModel(opening)];
}

function columnOutline(
  position: Point3,
  vertices: ReadonlyArray<{ x: number; y: number; bulge: number }>,
): Point3[] {
  // `TCH_COLUMN` stores absolute world vertices; `position` is the insertion
  // point only (the plan builder draws the vertices unchanged).
  const points: Point3[] = [];
  for (let index = 0; index < vertices.length; index += 1) {
    const vertex = vertices[index];
    points.push({ x: vertex.x, y: vertex.y, z: position.z });
    // Bulges are flattened to their chord midpoint so the view outline keeps
    // the same silhouette without inventing a tessellation density.
    const next = vertices[(index + 1) % vertices.length];
    if (vertex.bulge !== 0) {
      points.push({
        x: (vertex.x + next.x) / 2,
        y: (vertex.y + next.y) / 2,
        z: position.z,
      });
    }
  }
  return points;
}

/** Wall footprint from the same centreline/thickness the plan builder uses. */
export function wallPrism(wall: WallData): { base: Point3[]; height: number } {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const at = (x: number, y: number, side: number, along: number): Point3 => ({
    x: x + nx * side + ux * along,
    y: y + ny * side + uy * along,
    z: wall.start.z,
  });
  return {
    base: [
      at(wall.start.x, wall.start.y, wall.left, 0),
      at(wall.end.x, wall.end.y, wall.left, 0),
      at(wall.end.x, wall.end.y, -wall.right, 0),
      at(wall.start.x, wall.start.y, -wall.right, 0),
    ],
    height: wall.height,
  };
}

/** Sampled arc-band footprint of a curved wall for projected views. */
function curvedWallPrism(wall: WallData): { base: Point3[]; height: number } | null {
  if (wall.angle === 0) return wallPrism(wall);
  const theta = wall.angle;
  const half = Math.abs(theta) / 2;
  const sinHalf = Math.sin(half);
  if (!(sinHalf > 1e-9) || !(wall.length > 0) || !(wall.height > 0)) return null;
  const radius = wall.length / (2 * sinHalf);
  const direction = Math.sign(theta);
  const cx = (wall.start.x + wall.end.x) / 2 -
    ((wall.end.y - wall.start.y) / wall.length) * radius * Math.cos(half) * direction;
  const cy = (wall.start.y + wall.end.y) / 2 +
    ((wall.end.x - wall.start.x) / wall.length) * radius * Math.cos(half) * direction;
  const startAngle = Math.atan2(wall.start.y - cy, wall.start.x - cx);
  const sweep = Math.abs(theta);
  const outer = direction > 0 ? radius + wall.right : radius + wall.left;
  const inner = direction > 0 ? radius - wall.left : radius - wall.right;
  if (![cx, cy, radius, startAngle, sweep, outer, inner].every(Number.isFinite) ||
      !(inner > 1e-6) || !(outer > inner)) return null;
  const base: Point3[] = [];
  const sample = 16;
  for (let index = 0; index <= sample; index += 1) {
    const angle = startAngle + direction * sweep * index / sample;
    base.push({
      x: cx + Math.cos(angle) * outer,
      y: cy + Math.sin(angle) * outer,
      z: wall.start.z,
    });
  }
  for (let index = sample; index >= 0; index -= 1) {
    const angle = startAngle + direction * sweep * index / sample;
    base.push({
      x: cx + Math.cos(angle) * inner,
      y: cy + Math.sin(angle) * inner,
      z: wall.start.z,
    });
  }
  return { base, height: wall.height };
}

function waterTankViewPrism(data: WaterTankData): { base: Point3[]; height: number } | null {
  const dimensions = data.dimensions;
  const halfLength = dimensions.length * 500;
  const halfWidth = dimensions.width * 500;
  const height = dimensions.height * 1000;
  const center = data.points[0];
  if (!(halfLength > 0) || !(halfWidth > 0) || !(height > 0) ||
      ![center.x, center.y, center.z, dimensions.rotation].every(Number.isFinite)) return null;
  const cosine = Math.cos(dimensions.rotation);
  const sine = Math.sin(dimensions.rotation);
  if (data.shapeType === 0 || data.shapeType === 2) {
    const radius = halfLength;
    const sides = 32;
    const base: Point3[] = [];
    for (let index = 0; index < sides; index += 1) {
      const angle = dimensions.rotation + index * (Math.PI * 2 / sides);
      base.push({
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
        z: center.z,
      });
    }
    return { base, height: data.shapeType === 2 ? radius * 2 : height };
  }
  const corner = (x: number, y: number): Point3 => ({
    x: center.x + x * halfLength * cosine - y * halfWidth * sine,
    y: center.y + x * halfLength * sine + y * halfWidth * cosine,
    z: center.z,
  });
  return { base: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], height };
}

function sumpPitViewPrism(data: SumpPitViewData): { base: Point3[]; height: number } | null {
  if (!(data.length > 0) || !(data.width > 0) || !(data.height > 0) ||
      ![data.angle, data.position.x, data.position.y, data.position.z, data.coverOffset].every(Number.isFinite)) {
    return null;
  }
  const cosine = Math.cos(data.angle);
  const sine = Math.sin(data.angle);
  const shift = data.width * 0.5 + data.coverOffset;
  const center = {
    x: data.position.x + sine * shift,
    y: data.position.y - cosine * shift,
    z: data.position.z,
  };
  const halfX = data.length * 0.5;
  const halfY = data.width * 0.5;
  const corner = (x: number, y: number): Point3 => ({
    x: center.x + x * halfX * cosine - y * halfY * sine,
    y: center.y + x * halfX * sine + y * halfY * cosine,
    z: center.z,
  });
  return { base: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], height: data.height };
}

function ceilingScreenViewPrism(data: CeilingScreenData): { base: Point3[]; height: number } | null {
  if (data.outline.vertices.length < 2 || !(data.height > 0)) return null;
  const base = data.outline.vertices.map(vertex => ({
    x: vertex.x, y: vertex.y, z: data.elevation,
  }));
  return base.length >= 3 ? { base, height: data.height } : null;
}

function pipeViewRadius(data: PipeData): number {
  const scale = data.scale > 0 && Number.isFinite(data.scale) ? data.scale : 1;
  if (data.diameter > 0) return data.diameter * scale / 2;
  if (data.width > 0) return data.width * scale / 2;
  if (data.riserRadius > 0) return data.riserRadius * scale;
  return 0;
}

/** Tube/box wireframe segments for a straight pipe run. */
function tubeSegments(start: Point3, end: Point3, radius: number): Array<[Point3, Point3]> {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 1e-9) || ![dx, dy, dz].every(Number.isFinite)) return [];
  const center: Array<[Point3, Point3]> = [[start, end]];
  if (!(radius > 0)) return center;
  const dir = { x: dx / length, y: dy / length, z: dz / length };
  const up = Math.abs(dir.z) < 0.9
    ? { x: 0, y: 0, z: 1 }
    : { x: 1, y: 0, z: 0 };
  const cross = (a: Point3, b: Point3): Point3 => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  });
  const norm = (value: Point3): Point3 => {
    const mag = Math.hypot(value.x, value.y, value.z) || 1;
    return { x: value.x / mag, y: value.y / mag, z: value.z / mag };
  };
  const side = norm(cross(dir, up));
  const top = norm(cross(dir, side));
  const offsets = [side, top, { x: -side.x, y: -side.y, z: -side.z }, { x: -top.x, y: -top.y, z: -top.z }];
  const ring = (base: Point3): Point3[] => offsets.map(offset => ({
    x: base.x + offset.x * radius,
    y: base.y + offset.y * radius,
    z: base.z + offset.z * radius,
  }));
  const a = ring(start);
  const b = ring(end);
  const segments: Array<[Point3, Point3]> = [...center];
  for (let index = 0; index < 4; index += 1) {
    const next = (index + 1) % 4;
    segments.push([a[index], b[index]], [a[index], a[next]], [b[index], b[next]]);
  }
  return segments;
}

export function pipeViewSegments(data: PipeData): Array<[Point3, Point3]> {
  const radius = pipeViewRadius(data);
  if (Math.abs(data.sweep) > 1e-9) {
    const dx = data.end.x - data.start.x;
    const dy = data.end.y - data.start.y;
    const chord = Math.hypot(dx, dy);
    const half = Math.abs(data.sweep) / 2;
    if (chord >= 1e-9 && half > 1e-9) {
      const arcRadius = chord / 2 / Math.sin(half);
      const toCentre = (chord / 2 / Math.tan(half)) * (data.sweep > 0 ? 1 : -1);
      const cx = (data.start.x + data.end.x) / 2 - (dy / chord) * toCentre;
      const cy = (data.start.y + data.end.y) / 2 + (dx / chord) * toCentre;
      const startAngle = Math.atan2(data.start.y - cy, data.start.x - cx);
      const samples = Math.max(4, Math.ceil(Math.abs(data.sweep) / (Math.PI / 18)));
      const points: Point3[] = [];
      for (let index = 0; index <= samples; index += 1) {
        const ratio = index / samples;
        const angle = startAngle + data.sweep * ratio;
        points.push({
          x: cx + Math.cos(angle) * arcRadius,
          y: cy + Math.sin(angle) * arcRadius,
          z: data.start.z + (data.end.z - data.start.z) * ratio,
        });
      }
      const segments: Array<[Point3, Point3]> = [];
      for (let index = 0; index + 1 < points.length; index += 1) {
        segments.push(...tubeSegments(points[index], points[index + 1], radius));
      }
      return segments;
    }
  }
  return tubeSegments(data.start, data.end, radius);
}

export function ductViewSegments(data: HvacDuct): Array<[Point3, Point3]> {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const dz = data.end.z - data.start.z;
  const chord = Math.hypot(dx, dy, dz);
  if (!(chord > 1e-9)) return [];
  const dir = { x: dx / chord, y: dy / chord, z: dz / chord };
  const rawNormal = data.normal ?? { x: 0, y: 0, z: 1 };
  const cross = (a: Point3, b: Point3): Point3 => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  });
  const norm = (value: Point3): Point3 => {
    const length = Math.hypot(value.x, value.y, value.z) || 1;
    return { x: value.x / length, y: value.y / length, z: value.z / length };
  };
  let normal = norm(rawNormal);
  if (Math.hypot(cross(dir, normal).x, cross(dir, normal).y, cross(dir, normal).z) < 1e-6) {
    normal = norm(Math.abs(dir.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 });
  }
  const side = norm(cross(normal, dir));
  const height = data.height !== undefined && data.height > 0 ? data.height : data.width;
  const bulge = data.bulge ?? 0;
  const arcAngle = Math.abs(bulge) > 1e-6 ? 4 * Math.atan(bulge) : 0;
  const round = (data.sectionType ?? 0) === 1;
  const isArc = (data.ductType ?? 1) === 2 || arcAngle !== 0;
  const ring = (center: Point3, radial: Point3): Point3[] => {
    if (round) {
      const sides = 24;
      const radius = data.width / 2;
      const points: Point3[] = [];
      for (let index = 0; index < sides; index += 1) {
        const angle = index * (Math.PI * 2 / sides);
        const cosine = Math.cos(angle) * radius;
        const sine = Math.sin(angle) * radius;
        points.push({
          x: center.x + radial.x * cosine + normal.x * sine,
          y: center.y + radial.y * cosine + normal.y * sine,
          z: center.z + radial.z * cosine + normal.z * sine,
        });
      }
      return points;
    }
    const halfWidth = data.width / 2;
    const halfHeight = height / 2;
    const corner = (sx: number, sy: number): Point3 => ({
      x: center.x + radial.x * halfWidth * sx + normal.x * halfHeight * sy,
      y: center.y + radial.y * halfWidth * sx + normal.y * halfHeight * sy,
      z: center.z + radial.z * halfWidth * sx + normal.z * halfHeight * sy,
    });
    return [corner(1, 1), corner(-1, 1), corner(-1, -1), corner(1, -1)];
  };
  const rings: Point3[][] = [];
  if (!isArc || arcAngle === 0) {
    rings.push(ring(data.start, side));
    rings.push(ring(data.end, side));
  } else {
    const half = Math.abs(arcAngle) / 2;
    const radius = chord / 2 / Math.sin(half);
    const toCentre = (chord / 2 / Math.tan(half)) * (arcAngle > 0 ? 1 : -1);
    const mid = {
      x: (data.start.x + data.end.x) / 2,
      y: (data.start.y + data.end.y) / 2,
      z: (data.start.z + data.end.z) / 2,
    };
    const center = {
      x: mid.x + side.x * toCentre,
      y: mid.y + side.y * toCentre,
      z: mid.z + side.z * toCentre,
    };
    const radialStart = norm({
      x: data.start.x - center.x,
      y: data.start.y - center.y,
      z: data.start.z - center.z,
    });
    const rotate = (value: Point3, angle: number): Point3 => {
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      return {
        x: value.x * cosine + cross(normal, value).x * sine +
          normal.x * (normal.x * value.x + normal.y * value.y + normal.z * value.z) * (1 - cosine),
        y: value.y * cosine + cross(normal, value).y * sine +
          normal.y * (normal.x * value.x + normal.y * value.y + normal.z * value.z) * (1 - cosine),
        z: value.z * cosine + cross(normal, value).z * sine +
          normal.z * (normal.x * value.x + normal.y * value.y + normal.z * value.z) * (1 - cosine),
      };
    };
    const segments = Math.max(2, Math.floor(Math.abs(arcAngle) / 0.261799) + 1);
    for (let index = 0; index <= segments; index += 1) {
      const angle = arcAngle * index / segments;
      const radial = norm(rotate(radialStart, angle));
      const centerPoint = {
        x: center.x + radial.x * Math.abs(radius),
        y: center.y + radial.y * Math.abs(radius),
        z: center.z + radial.z * Math.abs(radius),
      };
      rings.push(ring(centerPoint, radial));
    }
  }
  const segments: Array<[Point3, Point3]> = [];
  for (let row = 0; row < rings.length; row += 1) {
    const current = rings[row];
    for (let column = 0; column < current.length; column += 1) {
      segments.push([current[column], current[(column + 1) % current.length]]);
      if (row + 1 < rings.length) segments.push([current[column], rings[row + 1][column]]);
    }
  }
  return segments;
}

export function roofViewSegments(data: RoofData): Array<[Point3, Point3]> {
  if (data.edges.length < 2) return [];
  const points = data.edges.map(edge => edge.point);
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < points.length; index += 1) {
    segments.push([points[index], points[index + 1]]);
  }
  if (points.length > 2) segments.push([points[points.length - 1], points[0]]);
  return segments;
}

export function beamViewSegments(data: StruBeamData): Array<[Point3, Point3]> {
  return [[data.start, data.end]];
}

function equipmentViewData(base: EquipmentBaseData): MvInsertData | null {
  const block3d = base.block3d !== 0n ? base.block3d : base.block2d;
  if (block3d === 0n) return null;
  const rotation = Math.hypot(base.direction.x, base.direction.y) > 1e-9
    ? Math.atan2(base.direction.y, base.direction.x)
    : 0;
  const sx = (base.flags & 2) !== 0 ? -base.sizeX : base.sizeX;
  const sy = (base.flags & 1) !== 0 ? -base.sizeY : base.sizeY;
  const sz = base.sizeZ > 0 ? base.sizeZ : 1;
  const x = Math.abs(sx) > 1e-9 ? sx : 1;
  const y = Math.abs(sy) > 1e-9 ? sy : 1;
  if (![rotation, x, y, sz].every(Number.isFinite)) return null;
  return {
    version: 0, viewKind: 0,
    block2d: base.block2d, block3d: base.block3d,
    origin: { ...base.location },
    scale: { x, y, z: sz },
    rotation, scaleValue: x,
  };
}

export function struSlabViewSegments(data: StruFloorSlabData): Array<[Point3, Point3]> {
  if (data.points.length < 2) return [];
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < data.points.length; index += 1) {
    segments.push([data.points[index], data.points[index + 1]]);
  }
  if (data.points.length > 2) segments.push([data.points[data.points.length - 1], data.points[0]]);
  return segments;
}

export function struSectStairViewSegments(data: StruSectStairData): Array<[Point3, Point3]> {
  return [[data.start, data.end]];
}

export function trenchViewSegments(data: TrenchData): Array<[Point3, Point3]> {
  return tubeSegments(data.start, data.end, data.width / 2);
}

function ringSegments(point: Point3, radius: number, sides: number): Array<[Point3, Point3]> {
  if (!(radius > 0) || !(sides >= 3)) return [];
  const ring: Point3[] = [];
  for (let index = 0; index < sides; index += 1) {
    const angle = index * (Math.PI * 2 / sides);
    ring.push({
      x: point.x + Math.cos(angle) * radius,
      y: point.y + Math.sin(angle) * radius,
      z: point.z,
    });
  }
  return ring.map((item, index) => [item, ring[(index + 1) % sides]]);
}

export function poolViewSegments(data: PoolData): Array<[Point3, Point3]> {
  const halfW = data.width / 2;
  const halfH = data.height / 2;
  const p = data.point;
  const corners = [
    { x: p.x - halfW, y: p.y - halfH, z: p.z },
    { x: p.x + halfW, y: p.y - halfH, z: p.z },
    { x: p.x + halfW, y: p.y + halfH, z: p.z },
    { x: p.x - halfW, y: p.y + halfH, z: p.z },
  ];
  return corners.map((item, index) => [item, corners[(index + 1) % 4]]);
}

export function wellViewSegments(data: WellData): Array<[Point3, Point3]> {
  return ringSegments(data.point, data.radius, 16);
}

export function extinguisherViewSegments(data: FireExtinguisherData): Array<[Point3, Point3]> {
  const radius = Number.isFinite(data.double4) && Math.abs(data.double4) > 1e-9
    ? Math.abs(data.double4) : 1;
  return ringSegments(data.point2, radius, 16);
}

export function rectStairViewPrism(data: RectStairData): { base: Point3[]; height: number } | null {
  const maxSteps = Math.max(data.steps1, data.steps2);
  if (!(data.totalWidth > 0) || !(data.stepHeight > 0) || !(data.treadWidth > 0) || !(maxSteps >= 2)) {
    return null;
  }
  const y0 = -data.landingWidth - (maxSteps - 1) * data.treadWidth;
  const local = [
    [0, y0], [data.totalWidth, y0], [data.totalWidth, 0], [0, 0],
  ] as const;
  const cos = Math.cos(data.rotation);
  const sin = Math.sin(data.rotation);
  const base = local.map(([x, y]) => ({
    x: data.x + x * cos - y * sin,
    y: data.y + x * sin + y * cos,
    z: 0,
  }));
  return { base, height: data.stepHeight * maxSteps };
}

function polygonSegments(polygon: { vertices: Array<{ x: number; y: number }> }, elevation: number): Array<[Point3, Point3]> {
  if (polygon.vertices.length < 2) return [];
  const points = polygon.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: elevation }));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < points.length; index += 1) {
    segments.push([points[index], points[index + 1]]);
  }
  if (points.length > 2) segments.push([points[points.length - 1], points[0]]);
  return segments;
}

export function landformViewSegments(data: LandformData): Array<[Point3, Point3]> {
  const segments = polygonSegments(data.boundary, data.elevation);
  for (const hole of data.holes) {
    segments.push(...polygonSegments(hole.boundary, hole.elevation));
  }
  return segments;
}

export function wallPatchViewSegments(data: WallPatchData): Array<[Point3, Point3]> {
  const segments: Array<[Point3, Point3]> = [];
  for (const curve of data.curves) segments.push([curve.start, curve.end]);
  segments.push(...polygonSegments(data.outline, 0));
  return segments;
}

export function radiatorViewSegments(data: RadiatorData): Array<[Point3, Point3]> {
  return tubeSegments(data.start, data.end, data.width / 2);
}

function slopeNodeSegments(node: SlopeNode): Array<[Point3, Point3]> {
  const segments = polygonSegments(node.boundary, node.elevation);
  for (const child of node.children) segments.push(...slopeNodeSegments(child));
  return segments;
}

export function slopeViewSegments(data: SlopeData): Array<[Point3, Point3]> {
  return slopeNodeSegments(data.root);
}

export function pumpViewSegments(data: PumpData): Array<[Point3, Point3]> {
  return tubeSegments(data.start, data.end, data.width / 2);
}

export function flangeViewSegments(data: FlangeData): Array<[Point3, Point3]> {
  const size = 60;
  const p = data.point;
  return [
    [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }],
    [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }],
    [{ x: p.x, y: p.y, z: p.z - size }, { x: p.x, y: p.y, z: p.z + size }],
  ];
}

export function trenchFittingViewSegments(data: TrenchFittingData): Array<[Point3, Point3]> {
  const size = 50;
  const p = data.point;
  return [
    [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }],
    [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }],
  ];
}

export function struHoleViewSegments(data: StruHoleData): Array<[Point3, Point3]> {
  return polygonSegments(
    { vertices: data.points.map(point => ({ x: point.x, y: point.y })) },
    data.points[0]?.z ?? 0,
  );
}

export function airletsViewSegments(data: AirLetsData): Array<[Point3, Point3]> {
  return ringSegments(data.point, data.radius, 16);
}

export function ventPipeViewSegments(data: VentPipeData): Array<[Point3, Point3]> {
  return tubeSegments(data.start, data.end, data.width / 2);
}

export function sectionPathSignViewSegments(data: SectionPathSignData): Array<[Point3, Point3]> {
  const segments: Array<[Point3, Point3]> = [[data.start, data.end]];
  if (data.points.length >= 2) segments.push([data.points[0], data.points[1]]);
  return segments;
}

export function eEquipmentViewPrism(data: EEquipmentData): { base: Point3[]; height: number } | null {
  const dx = data.end.x - data.start.x;
  const dy = data.end.y - data.start.y;
  const length = Math.hypot(dx, dy);
  const height = data.height > 0 ? data.height : data.width;
  if (!(length >= 1e-9) || !(data.width > 0) || !(height > 0)) return null;
  const nx = -dy / length * data.width / 2;
  const ny = dx / length * data.width / 2;
  const z = data.start.z;
  return {
    base: [
      { x: data.start.x + nx, y: data.start.y + ny, z },
      { x: data.end.x + nx, y: data.end.y + ny, z },
      { x: data.end.x - nx, y: data.end.y - ny, z },
      { x: data.start.x - nx, y: data.start.y - ny, z },
    ],
    height,
  };
}

export function fireViewSegments(data: FireData): Array<[Point3, Point3]> {
  const size = 100;
  const p = data.point;
  const corners = [
    { x: p.x - size, y: p.y - size, z: p.z },
    { x: p.x + size, y: p.y - size, z: p.z },
    { x: p.x + size, y: p.y + size, z: p.z },
    { x: p.x - size, y: p.y + size, z: p.z },
  ];
  return [
    ...corners.map((item, index) => [item, corners[(index + 1) % 4]] as [Point3, Point3]),
    [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }],
  ];
}

export function struStirrupViewSegments(data: StruStirrupData): Array<[Point3, Point3]> {
  const p = data.point;
  const d = data.direction;
  const len = Math.hypot(d.x, d.y, d.z);
  if (len > 1e-9) {
    return [[p, {
      x: p.x + d.x / len * data.width,
      y: p.y + d.y / len * data.width,
      z: p.z + d.z / len * data.width,
    }]];
  }
  return [[{ x: p.x - 50, y: p.y, z: p.z }, { x: p.x + 50, y: p.y, z: p.z }]];
}

export function struHangerViewSegments(data: StruHangerData): Array<[Point3, Point3]> {
  const p = data.point;
  const d = data.direction;
  const len = Math.hypot(d.x, d.y, d.z);
  const segments: Array<[Point3, Point3]> = [];
  if (len > 1e-9) {
    segments.push([p, {
      x: p.x + d.x / len * data.width,
      y: p.y + d.y / len * data.width,
      z: p.z + d.z / len * data.width,
    }]);
  }
  if (data.height > 0) segments.push([p, { x: p.x, y: p.y, z: p.z + data.height }]);
  return segments;
}

export function struReinBarViewSegments(data: StruReinBarData): Array<[Point3, Point3]> {
  return polygonSegments(
    { vertices: data.points.map(point => ({ x: point.x, y: point.y })) },
    data.points[0]?.z ?? 0,
  );
}

export function struBarViewSegments(data: StruBarData): Array<[Point3, Point3]> {
  return [[data.start, data.end]];
}

export function struSymFocusViewSegments(data: StruSymbFocusData): Array<[Point3, Point3]> {
  return [[data.start, data.end]];
}

export function struWColuViewSegments(data: StruWColuSectData): Array<[Point3, Point3]> {
  const p = data.point;
  const size = 50;
  return [
    [{ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }],
    [{ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }],
  ];
}

export function struPlainNumberViewSegments(data: StruPlainNumberData): Array<[Point3, Point3]> {
  return [[data.start, data.end]];
}

export function struSelfBaseViewSegments(data: StruSelfBaseData): Array<[Point3, Point3]> {
  const p = data.point;
  return [
    [{ x: p.x - 50, y: p.y, z: p.z }, { x: p.x + 50, y: p.y, z: p.z }],
    [{ x: p.x, y: p.y - 50, z: p.z }, { x: p.x, y: p.y + 50, z: p.z }],
  ];
}

export function struSymbInsituViewSegments(data: StruSymbInsituData): Array<[Point3, Point3]> {
  return [[data.start, data.end]];
}

export function reinIndexDimViewSegments(data: ReinIndexDimData): Array<[Point3, Point3]> {
  const p = data.point;
  return [
    [{ x: p.x - 50, y: p.y, z: p.z }, { x: p.x + 50, y: p.y, z: p.z }],
    [{ x: p.x, y: p.y - 50, z: p.z }, { x: p.x, y: p.y + 50, z: p.z }],
  ];
}

export function evacPathViewSegments(data: EvacPathData): Array<[Point3, Point3]> {
  return [[data.start, data.end], ...polygonSegments(data.path, 0)];
}

export function openingSlotViewSegments(data: OpeningSlotData): Array<[Point3, Point3]> {
  if (data.vertices.length < 2) return [];
  const points = data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, z: vertex.z }));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < points.length; index += 1) {
    segments.push([points[index], points[index + 1]]);
  }
  if (data.closed && points.length > 2) segments.push([points[points.length - 1], points[0]]);
  return segments;
}

export function apronViewSegments(data: ApronData): Array<[Point3, Point3]> {
  if (data.curve.vertices.length < 2) return [];
  const points = data.curve.vertices.map(vertex => ({
    x: vertex.x, y: vertex.y, z: vertex.z,
  }));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < points.length; index += 1) {
    segments.push([points[index], points[index + 1]]);
  }
  if (data.curve.closed && points.length > 2) segments.push([points[points.length - 1], points[0]]);
  return segments;
}

export function ascentViewSegments(data: AscentData): Array<[Point3, Point3]> {
  return [[
    { x: data.start.x, y: data.start.y, z: 0 },
    { x: data.end.x, y: data.end.y, z: 0 },
  ]];
}

export function roofExtraViewSegments(data: RoofExtraData): Array<[Point3, Point3]> {
  const segments: Array<[Point3, Point3]> = [];
  for (const polygon of data.roofBase.polygons) {
    segments.push(...polygonSegments(polygon, 0));
  }
  return segments;
}

export function floorRectViewSegments(data: FloorRectData): Array<[Point3, Point3]> {
  const { first, second } = data;
  const z = first.z;
  const corners = [
    { x: first.x, y: first.y, z },
    { x: second.x, y: first.y, z },
    { x: second.x, y: second.y, z },
    { x: first.x, y: second.y, z },
  ];
  return corners.map((item, index) => [item, corners[(index + 1) % 4]]);
}

export function spaceViewSegments(data: SpaceData): Array<[Point3, Point3]> {
  return polygonSegments(
    { vertices: data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y })) },
    data.position.z,
  );
}

export function areaRedLineViewSegments(data: AreaRedLineData): Array<[Point3, Point3]> {
  if (data.points.length < 2) return [];
  const points = data.points.map(entry => ({ ...entry.point }));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < points.length; index += 1) {
    segments.push([points[index], points[index + 1]]);
  }
  if (data.closed && points.length > 2) segments.push([points[points.length - 1], points[0]]);
  return segments;
}

export function verticalSectionViewSegments(data: VerticalSectionData): Array<[Point3, Point3]> {
  if (data.points.length < 2) return [];
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < data.points.length; index += 1) {
    segments.push([data.points[index], data.points[index + 1]]);
  }
  return segments;
}

export function verticalSectionFeedViewSegments(data: VerticalSectionFeedData): Array<[Point3, Point3]> {
  if (data.points.length < 2) return [];
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index + 1 < data.points.length; index += 1) {
    segments.push([data.points[index], data.points[index + 1]]);
  }
  return segments;
}

function emitProjectedSegments(
  segments: Array<[Point3, Point3]>,
  options: TchViewOptions,
  project: Projector,
  handle: bigint,
  push: (handle: bigint, points: Point3[]) => void,
): void {
  for (const [from, to] of segments) {
    if (options.kind === 'section') {
      const sectionY = options.sectionY as number;
      if ((from.y < sectionY && to.y < sectionY) ||
          (from.y > sectionY && to.y > sectionY)) continue;
      const dy = to.y - from.y;
      const t = Math.abs(dy) < 1e-9 ? 0 : (sectionY - from.y) / dy;
      if (t < 0 || t > 1) continue;
      const point = project({
        x: from.x + (to.x - from.x) * t,
        y: sectionY,
        z: from.z + (to.z - from.z) * t,
      });
      push(handle, [
        { x: point.x, y: point.y, z: 0 },
        { x: point.x, y: point.y, z: 0 },
      ]);
      continue;
    }
    const a = project(from);
    const b = project(to);
    push(handle, [
      { x: a.x, y: a.y, z: 0 },
      { x: b.x, y: b.y, z: 0 },
    ]);
  }
}

interface Projector {
  (point: Point3): { x: number; y: number };
}

/**
 * Project world points into the view plane. `section` keeps world X as the
 * horizontal axis; elevation/axon rotate by the requested azimuth.
 */
function projector(options: TchViewOptions): Projector | null {
  const angle = (options.angleDeg ?? 0) * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  if (options.kind === 'elevation') {
    return point => ({ x: point.x * cos + point.y * sin, y: point.z });
  }
  if (options.kind === 'axon') {
    const c = Math.cos(30 * DEG);
    const s = Math.sin(30 * DEG);
    return point => ({
      x: (point.x * cos + point.y * sin - (-point.x * sin + point.y * cos)) * c,
      y: point.z + (point.x * cos + point.y * sin + (-point.x * sin + point.y * cos)) * s,
    });
  }
  if (options.kind === 'section') {
    if (typeof options.sectionY !== 'number' || !Number.isFinite(options.sectionY)) return null;
    return point => ({ x: point.x, y: point.z });
  }
  return null;
}

/**
 * Emit the projected edges of one prism.
 *
 * Every base vertex contributes a vertical edge; the bottom and top outlines
 * are closed. `section` instead intersects the prism with the section plane
 * and emits the vertical cut lines plus the top/bottom cut spans.
 */
function emitPrism(
  prism: { base: Point3[]; height: number },
  options: TchViewOptions,
  project: Projector,
  handle: bigint,
  push: (handle: bigint, points: Point3[]) => void,
): void {
  const { base, height } = prism;
  if (base.length < 3 || !(height > 0)) return;
  const zBottom = base[0].z;
  const zTop = zBottom + height;
  if (options.kind === 'section') {
    const sectionY = options.sectionY as number;
    const cuts: number[] = [];
    for (let index = 0; index < base.length; index += 1) {
      const a = base[index];
      const b = base[(index + 1) % base.length];
      if ((a.y <= sectionY && b.y >= sectionY) || (a.y >= sectionY && b.y <= sectionY)) {
        const t = Math.abs(b.y - a.y) < 1e-9 ? 0 : (sectionY - a.y) / (b.y - a.y);
        cuts.push(a.x + (b.x - a.x) * t);
      }
    }
    if (cuts.length >= 2) {
      const left = Math.min(...cuts);
      const right = Math.max(...cuts);
      push(handle, [
        { x: left, y: zBottom, z: 0 }, { x: right, y: zBottom, z: 0 },
        { x: left, y: zTop, z: 0 }, { x: right, y: zTop, z: 0 },
        { x: left, y: zBottom, z: 0 }, { x: left, y: zTop, z: 0 },
        { x: right, y: zBottom, z: 0 }, { x: right, y: zTop, z: 0 },
      ]);
    }
    return;
  }

  const projected: Array<{ x: number; y: number }> = [];
  for (const point of base) projected.push(project(point));
  const bottom = projected.map(point => ({ x: point.x, y: zBottom, z: 0 }));
  const top = projected.map(point => ({ x: point.x, y: zTop, z: 0 }));
  for (let index = 0; index < projected.length; index += 1) {
    const next = (index + 1) % projected.length;
    push(handle, [bottom[index], bottom[next]]);
    push(handle, [top[index], top[next]]);
    push(handle, [bottom[index], top[index]]);
  }
}

function emitOrientedPrism(
  base: Point3[],
  height: number,
  direction: Point3,
  options: TchViewOptions,
  project: Projector,
  handle: bigint,
  push: (handle: bigint, points: Point3[]) => void,
): void {
  if (base.length < 3 || !(height > 0)) return;
  const top = base.map(point => ({
    x: point.x + direction.x * height,
    y: point.y + direction.y * height,
    z: point.z + direction.z * height,
  }));
  const segments: Array<[Point3, Point3]> = [];
  for (let index = 0; index < base.length; index += 1) {
    const next = (index + 1) % base.length;
    segments.push([base[index], base[next]], [top[index], top[next]], [base[index], top[index]]);
  }
  emitProjectedSegments(segments, options, project, handle, push);
}

function emitOpening(
  opening: OpeningModel,
  project: Projector,
  handle: bigint,
  push: (handle: bigint, points: Point3[]) => void,
): void {
  for (const [from, to] of openingFrameSegments(opening)) {
    const a = project(from);
    const b = project(to);
    push(handle, [
      { x: a.x, y: a.y, z: 0 },
      { x: b.x, y: b.y, z: 0 },
    ]);
  }
}

// ---------------------------------------------------------------------------
// Semantics-row parameter readers
// ---------------------------------------------------------------------------

function balconyFromParams(
  params: Record<string, unknown>,
): { base: Point3[]; thickness: number; railHeight: number } | null {
  const boundary = params.boundary;
  const elevation = params.elevation;
  const values = params.values;
  if (!boundary || typeof boundary !== 'object' || typeof elevation !== 'number') return null;
  if (!Array.isArray(values) || values.length < 4) return null;
  const thickness = typeof values[0] === 'number' && values[0] > 0 ? values[0] : 100;
  const railHeight = typeof values[2] === 'number' && values[2] > 0 ? values[2] : 0;
  const vertices = (boundary as { vertices?: unknown }).vertices;
  if (!Array.isArray(vertices) || vertices.length < 3) return null;
  const base: Point3[] = [];
  for (const item of vertices) {
    if (!item || typeof item !== 'object') return null;
    const vertex = item as { x?: unknown; y?: unknown };
    if (typeof vertex.x !== 'number' || typeof vertex.y !== 'number') return null;
    base.push({ x: vertex.x, y: vertex.y, z: elevation });
  }
  return { base, thickness, railHeight };
}

function stepFromParams(
  params: Record<string, unknown>,
): { base: Point3[]; height: number } | null {
  const boundary = params.boundary;
  const elevation = params.elevation;
  const parameters = params.parameters;
  if (!boundary || typeof boundary !== 'object' || typeof elevation !== 'number') return null;
  if (!Array.isArray(parameters) || parameters.length < 2) return null;
  const height = parameters[1];
  if (typeof height !== 'number' || !(height > 0)) return null;
  const vertices = (boundary as { vertices?: unknown }).vertices;
  if (!Array.isArray(vertices) || vertices.length < 3) return null;
  const base: Point3[] = [];
  for (const item of vertices) {
    if (!item || typeof item !== 'object') return null;
    const vertex = item as { x?: unknown; y?: unknown };
    if (typeof vertex.x !== 'number' || typeof vertex.y !== 'number') return null;
    base.push({ x: vertex.x, y: vertex.y, z: elevation });
  }
  return { base, height };
}

function emitRail(
  rail: { points: Point3[]; height: number },
  project: Projector,
  handle: bigint,
  push: (handle: bigint, points: Point3[]) => void,
): void {
  const points: Point3[] = [];
  for (const point of rail.points) {
    const projected = project(point);
    if (!Number.isFinite(projected.x)) continue;
    points.push({ x: projected.x, y: point.z + rail.height, z: 0 });
  }
  push(handle, points);
}

function emitPanel(
  panel: { center: Point3; width: number; height: number; baseZ: number },
  project: Projector,
  handle: bigint,
  push: (handle: bigint, points: Point3[]) => void,
): void {
  const half = panel.width / 2;
  const left = project({ x: panel.center.x - half, y: panel.center.y, z: panel.baseZ });
  const right = project({ x: panel.center.x + half, y: panel.center.y, z: panel.baseZ });
  if (!Number.isFinite(left.x) || !Number.isFinite(right.x)) return;
  const z0 = panel.baseZ;
  const z1 = panel.baseZ + panel.height;
  const x0 = left.x;
  const x1 = right.x;
  push(handle, [{ x: x0, y: z0, z: 0 }, { x: x1, y: z0, z: 0 }]);
  push(handle, [{ x: x0, y: z1, z: 0 }, { x: x1, y: z1, z: 0 }]);
  push(handle, [{ x: x0, y: z0, z: 0 }, { x: x0, y: z1, z: 0 }]);
  push(handle, [{ x: x1, y: z0, z: 0 }, { x: x1, y: z1, z: 0 }]);
}

function vertSlabFromParams(
  params: Record<string, unknown>,
): { center: Point3; width: number; height: number; baseZ: number } | null {
  const centerRaw = params.center;
  const baseRaw = params.base;
  const width = params.width;
  const height = params.height;
  if (!centerRaw || typeof centerRaw !== 'object' || !baseRaw || typeof baseRaw !== 'object') return null;
  if (typeof width !== 'number' || !(width > 0) || typeof height !== 'number' || !(height > 0)) return null;
  const center = centerRaw as { x?: unknown; y?: unknown; z?: unknown };
  const base = baseRaw as { z?: unknown };
  if (typeof center.x !== 'number' || typeof center.y !== 'number' ||
      typeof center.z !== 'number' || typeof base.z !== 'number') return null;
  return {
    center: { x: center.x, y: center.y, z: center.z },
    width, height, baseZ: base.z,
  };
}

function slabFromParams(
  params: Record<string, unknown>,
): { base: Point3[]; height: number; holes: Point3[][]; normal?: Point3 } | null {
  const boundary = params.boundary;
  const thickness = params.thickness;
  const elevation = params.elevation;
  if (!boundary || typeof boundary !== 'object') return null;
  if (typeof thickness !== 'number' || !Number.isFinite(thickness) || thickness <= 0) return null;
  if (typeof elevation !== 'number' || !Number.isFinite(elevation)) return null;
  const vertices = (boundary as { vertices?: unknown }).vertices;
  if (!Array.isArray(vertices) || vertices.length < 3) return null;
  const base: Point3[] = [];
  for (const item of vertices) {
    if (!item || typeof item !== 'object') return null;
    const vertex = item as { x?: unknown; y?: unknown };
    if (typeof vertex.x !== 'number' || typeof vertex.y !== 'number') return null;
    if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) return null;
    base.push({ x: vertex.x, y: vertex.y, z: elevation });
  }
  const holes: Point3[][] = [];
  if (params.holes !== undefined) {
    if (!Array.isArray(params.holes)) return null;
    for (const raw of params.holes) {
      if (!raw || typeof raw !== 'object') return null;
      const rawVertices = (raw as { vertices?: unknown }).vertices;
      if (!Array.isArray(rawVertices) || rawVertices.length < 3) return null;
      const hole: Point3[] = [];
      for (const item of rawVertices) {
        if (!item || typeof item !== 'object') return null;
        const vertex = item as { x?: unknown; y?: unknown };
        if (typeof vertex.x !== 'number' || typeof vertex.y !== 'number') return null;
        if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) return null;
        hole.push({ x: vertex.x, y: vertex.y, z: elevation });
      }
      holes.push(hole);
    }
  }
  const normal = pointParam(params.normal) ?? undefined;
  return { base, height: thickness, holes, normal };
}

function wallFromParams(params: Record<string, unknown>): WallData | null {
  const start = pointParam(params.start);
  const end = pointParam(params.end);
  const left = numberParam(params.left);
  const right = numberParam(params.right);
  const height = numberParam(params.height);
  if (!start || !end || left === null || right === null || height === null) return null;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length > 1e-9) || !(height > 0) || left + right <= 0) return null;
  return {
    start, end, left, right, height,
    joins: [0, 0, 0, 0],
    openings: numberParam(params.openings) ?? 0,
    length,
    angle: numberParam(params.angle) ?? 0,
    material: numberParam(params.material) ?? 0,
    insulation: numberParam(params.insulation) ?? 0,
    scale: 100,
  };
}

function columnFromParams(params: Record<string, unknown>): ColumnModel | null {
  const position = pointParam(params.position);
  const height = numberParam(params.height);
  const raw = params.vertices;
  if (!position || height === null || !(height > 0) || !Array.isArray(raw)) return null;
  const vertices: Array<{ x: number; y: number; bulge: number }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const record = item as Record<string, unknown>;
    const x = numberParam(record.x);
    const y = numberParam(record.y);
    if (x === null || y === null) return null;
    vertices.push({ x, y, bulge: numberParam(record.bulge) ?? 0 });
  }
  if (vertices.length < 3) return null;
  return { position, height, outline: columnOutline(position, vertices) };
}

function openingFromParams(
  params: Record<string, unknown>,
  refs?: SemanticsRef[],
): OpeningModel | null {
  const position = pointParam(params.position);
  const width = numberParam(params.width);
  const height = numberParam(params.height);
  if (!position || width === null || height === null) return null;
  if (!(width > 0) || !(height > 0)) return null;
  return {
    position, width, height, angle: numberParam(params.angle) ?? 0,
    thickness: numberParam(params.thickness) ?? 0,
    mirror: numberParam(params.mirror) ?? 0,
    kind: numberParam(params.kind) ?? 0,
    block2d: refHandle(refs, 'block2d'),
    block3d: refHandle(refs, 'block3d'),
  };
}

function pointParam(value: unknown): Point3 | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const [x, y, z] = value;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null;
  if (![x, y, z].every(Number.isFinite)) return null;
  return { x, y, z };
}

function numberParam(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Primitive count of one view result (used by the result frame builder). */
export function viewPrimitiveCount(entities: readonly DecodedEntity[]): number {
  return entities.reduce((sum, entity) => sum + entity.primitives.length, 0);
}

/** Primitive list helper for tests: segments of one entity. */
export function segmentPoints(entity: DecodedEntity): Point3[] {
  for (const primitive of entity.primitives) {
    if (primitive.kind === 1) return primitive.points;
  }
  return [];
}
