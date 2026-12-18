// Semantics extract/rebuild converters for architecture classes.

import type { VendorRecord } from '../../abi/types.ts';
import type { Poly2D } from '../../core/poly2d.ts';
import { parseApron } from '../../entities/architecture/apron.ts';
import type { ApronData } from '../../entities/architecture/apron.ts';
import { parseArcStair } from '../../entities/architecture/arcstair.ts';
import type { ArcStairData } from '../../entities/architecture/arcstair.ts';
import { parseAscent } from '../../entities/architecture/ascent.ts';
import type { AscentData } from '../../entities/architecture/ascent.ts';
import { parseBalcony } from '../../entities/architecture/balcony.ts';
import type { BalconyData } from '../../entities/architecture/balcony.ts';
import { parseColumn } from '../../entities/architecture/column.ts';
import type { ColumnData } from '../../entities/architecture/column.ts';
import { parseCurtainWall } from '../../entities/architecture/curtainwall.ts';
import type { CurtainWallData } from '../../entities/architecture/curtainwall.ts';
import { parseCurveStair } from '../../entities/architecture/curvestair.ts';
import type { CurveStairData } from '../../entities/architecture/curvestair.ts';
import { parseDormer } from '../../entities/architecture/dormer.ts';
import type { DormerData } from '../../entities/architecture/dormer.ts';
import { parseEvacPath } from '../../entities/architecture/evacpath.ts';
import type { EvacPathData } from '../../entities/architecture/evacpath.ts';
import { parseFloorRect } from '../../entities/architecture/floorrect.ts';
import type { FloorRectData } from '../../entities/architecture/floorrect.ts';
import { parseHandRail } from '../../entities/architecture/handrail.ts';
import type { HandRailData } from '../../entities/architecture/handrail.ts';
import { parseSection } from '../../entities/architecture/section.ts';
import type { SectionData } from '../../entities/architecture/section.ts';
import { parseAutoStair } from '../../entities/architecture/autostair.ts';
import type { AutoStairData } from '../../entities/architecture/autostair.ts';
import { parseCornerStair } from '../../entities/architecture/cornerstair.ts';
import type { CornerStairData } from '../../entities/architecture/cornerstair.ts';
import { parseCrossStair } from '../../entities/architecture/crossstair.ts';
import type { CrossStairData } from '../../entities/architecture/crossstair.ts';
import { parseRectCornerStair } from '../../entities/architecture/rectcornerstair.ts';
import type { RectCornerStairData } from '../../entities/architecture/rectcornerstair.ts';
import { parseTriangleStair } from '../../entities/architecture/trianglestair.ts';
import type { TriangleStairData } from '../../entities/architecture/trianglestair.ts';
import { parseParallelStair } from '../../entities/architecture/parallelstair.ts';
import type { ParallelStairData } from '../../entities/architecture/parallelstair.ts';
import { parseScissorsStair } from '../../entities/architecture/scissorsstair.ts';
import type { ScissorsStairData } from '../../entities/architecture/scissorsstair.ts';
import { parseDoubleMulStair } from '../../entities/architecture/doublemulstair.ts';
import type { DoubleMulStairData } from '../../entities/architecture/doublemulstair.ts';
import { parseMultiStair } from '../../entities/architecture/multistair.ts';
import type { MultiStairData } from '../../entities/architecture/multistair.ts';
import { parseEmptyBody } from '../../entities/architecture/empty-body.ts';
import type { EmptyBodyData } from '../../entities/architecture/empty-body.ts';
import { parseRoad } from '../../entities/architecture/road.ts';
import type { RoadData } from '../../entities/architecture/road.ts';
import { parseLineRoad } from '../../entities/architecture/line-road.ts';
import type { LineRoadData } from '../../entities/architecture/line-road.ts';
import { parseArcRoad } from '../../entities/architecture/arc-road.ts';
import type { ArcRoadData } from '../../entities/architecture/arc-road.ts';
import { parseParking } from '../../entities/architecture/parking.ts';
import type { ParkingData } from '../../entities/architecture/parking.ts';
import { parseLandform } from '../../entities/architecture/landform.ts';
import type { LandformData } from '../../entities/architecture/landform.ts';
import { parseMvInsert } from '../../entities/architecture/mvinsert.ts';
import type { MvInsertData } from '../../entities/architecture/mvinsert.ts';
import { decodeOpening } from '../../entities/architecture/opening.ts';
import type { OpeningData } from '../../entities/architecture/opening.ts';
import { parseOpeningSlot } from '../../entities/architecture/openingslot.ts';
import type { OpeningSlotData } from '../../entities/architecture/openingslot.ts';
import { parseRail } from '../../entities/architecture/rail.ts';
import type { RailData } from '../../entities/architecture/rail.ts';
import { parseCuspRoof, parseMountRoof } from '../../entities/architecture/roof-extra.ts';
import type { RoofExtraData } from '../../entities/architecture/roof-extra.ts';
import { parseRoof } from '../../entities/architecture/roof.ts';
import type { RoofData } from '../../entities/architecture/roof.ts';
import { parseSlab } from '../../entities/architecture/slab.ts';
import type { SlabData } from '../../entities/architecture/slab.ts';
import { parseSpace } from '../../entities/architecture/space.ts';
import type { SpaceData } from '../../entities/architecture/space.ts';
import { parseLineStair, parseRectStair } from '../../entities/architecture/stair.ts';
import type { LineStairData, RectStairData } from '../../entities/architecture/stair.ts';
import { parseStep } from '../../entities/architecture/step.ts';
import type { StepData } from '../../entities/architecture/step.ts';
import { parseVertSlab } from '../../entities/architecture/vertslab.ts';
import type { VertSlabData } from '../../entities/architecture/vertslab.ts';
import { parseWall } from '../../entities/architecture/wall.ts';
import type { WallData } from '../../entities/architecture/wall.ts';
import { parseWallPatch } from '../../entities/architecture/wallpatch.ts';
import type { WallPatchData } from '../../entities/architecture/wallpatch.ts';
import { asParams, asRefs, handleHex, integerFrom, numberFrom, numbersFrom, pointFrom, pointJson, polyFrom, polyJson, refHandle, scaleUnits, segmentJson, segmentsFrom, unitScale } from '../helpers.ts';
import type { ExtractedParams, SemanticsRef, SemanticsRow, SemanticsSource } from '../types.ts';


export function dormerSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseDormer(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      values: data.values.slice(),
      point: pointJson(data.point),
      normal: pointJson(data.normal),
      flag: data.flag,
      label: data.label,
      labelPosition: data.labelPosition ? [data.labelPosition.x, data.labelPosition.y] : null,
      textHeight: data.textHeight,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function ascentSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseAscent(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      textPoint: pointJson(data.textPoint),
      textHeight: data.textHeight,
      direction: data.direction,
      start: [data.start.x, data.start.y],
      end: [data.end.x, data.end.y],
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function roofExtraSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = record.className === 'TCH_CUSPROOF'
    ? parseCuspRoof(record, reasons)
    : parseMountRoof(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      origin: pointJson(data.origin),
      values: data.values.slice(),
      flag: data.flag,
      roofBase: {
        version: data.roofBase.version,
        values: data.roofBase.values.slice(),
        byte: data.roofBase.byte,
        shorts: data.roofBase.shorts.slice(),
        polygons: data.roofBase.polygons.map(polyJson),
      },
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function curveStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCurveStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      stair: {
        type: data.stair.type,
        width: data.stair.width,
        byteA: data.stair.byteA,
        values: data.stair.values.slice(),
        tail: data.stair.tail.slice(),
      },
      width: data.width,
      edges: data.edges.map(edge => ({
        start: pointJson(edge.start),
        end: pointJson(edge.end),
        bulge: edge.bulge,
      })),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function arcStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseArcStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      stair: {
        type: data.stair.type,
        width: data.stair.width,
        byteA: data.stair.byteA,
        values: data.stair.values.slice(),
        tail: data.stair.tail.slice(),
      },
      center: pointJson(data.center),
      values: data.values.slice(),
      outlines: data.outlines.map(polyJson),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function rectStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRectStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale), params: { ...data }, refs: [], base: 6, classVersion: 5,
  };
}


export function rectStairFromRow(row: SemanticsRow): RectStairData | null {
  const params = asParams(row.params);
  const numeric = [
    'x', 'y', 'rotation', 'stepHeight', 'treadWidth', 'flightWidth', 'landingWidth',
    'totalWidth', 'railWidth', 'railOffset', 'railExtTop', 'railExtBottom',
    'cutHeight', 'cutAngle', 'textHeight',
  ] as const;
  const values: Record<string, number> = {};
  for (const key of numeric) {
    const value = numberFrom(params[key]);
    if (value === null) return null;
    values[key] = value;
  }
  const steps1 = integerFrom(params.steps1);
  const steps2 = integerFrom(params.steps2);
  const floor = integerFrom(params.floor);
  if (steps1 === null || steps2 === null || floor === null) return null;
  return {
    x: values.x, y: values.y, rotation: values.rotation,
    scale: unitScale(row.units),
    stepHeight: values.stepHeight, treadWidth: values.treadWidth,
    flightWidth: values.flightWidth, landingWidth: values.landingWidth,
    totalWidth: values.totalWidth, steps1, steps2, floor,
    mirror: params.mirror === true,
    railWidth: values.railWidth, railOffset: values.railOffset,
    railExtTop: values.railExtTop, railExtBottom: values.railExtBottom,
    cutHeight: values.cutHeight, cutAngle: values.cutAngle,
    textHeight: values.textHeight,
    showArrows: params.showArrows === true,
    linkedRails: params.linkedRails === true,
    showLanding: params.showLanding === true,
  };
}


export function lineStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseLineStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(100), params: { ...data }, refs: [], base: 6, classVersion: 1,
  };
}


export function lineStairFromRow(row: SemanticsRow): LineStairData | null {
  const params = asParams(row.params);
  const steps = integerFrom(params.steps);
  const breakMode = integerFrom(params.breakMode);
  const breakStart = numberFrom(params.breakStart);
  const breakEnd = numberFrom(params.breakEnd);
  const tread = numberFrom(params.tread);
  const width = numberFrom(params.width);
  const x = numberFrom(params.x);
  const y = numberFrom(params.y);
  const rotation = numberFrom(params.rotation);
  if (steps === null || breakMode === null || breakStart === null || breakEnd === null ||
      tread === null || width === null || x === null || y === null || rotation === null) {
    return null;
  }
  return { steps, breakMode, breakStart, breakEnd, tread, width, x, y, rotation };
}


export function curtainWallSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCurtainWall(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.wall.scale),
    params: {
      start: pointJson(data.wall.start),
      end: pointJson(data.wall.end),
      angle: data.wall.angle,
      left: data.wall.left,
      right: data.wall.right,
      height: data.wall.height,
      joins: data.wall.joins.slice(),
      material: data.wall.material,
      insulation: data.wall.insulation,
      openings: data.wall.openings,
      marker: data.marker,
      values: data.values.slice(),
      flags: data.flags.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function vertSlabSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseVertSlab(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      base: pointJson(data.base),
      center: pointJson(data.center),
      width: data.width,
      height: data.height,
      floorHeight: data.floorHeight,
      flags: data.flags,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function landformSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseLandform(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      boundary: polyJson(data.boundary),
      elevation: data.elevation,
      holes: data.holes.map(hole => ({
        boundary: polyJson(hole.boundary),
        elevation: hole.elevation,
      })),
      tail: data.tail.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function wallPatchSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWallPatch(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      curves: data.curves.map(curve => ({
        start: pointJson(curve.start),
        end: pointJson(curve.end),
        bulge: curve.bulge,
      })),
      value: data.value,
      outline: polyJson(data.outline),
      second: data.second,
      type: data.type,
      tail: data.tail,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function openingSlotSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseOpeningSlot(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      subtype: data.subtype,
      typeA: data.typeA,
      typeB: data.typeB,
      typeC: data.typeC,
      closed: data.closed,
      vertices: data.vertices.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
      })),
      values: data.values.slice(),
      tail: data.tail,
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function apronSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseApron(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.curve.scale),
    params: {
      width: data.width,
      offset: data.offset,
      edgeWidths: data.edgeWidths.slice(),
      material: data.material,
      closed: data.curve.closed,
      vertices: data.curve.vertices.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, bulge: vertex.bulge,
      })),
      normal: pointJson(data.curve.normal),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function mvInsertSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseMvInsert(record, reasons);
  if (!data) return null;
  const refs: SemanticsRef[] = [];
  if (data.block2d !== 0n) refs.push({ role: 'block2d', handle: handleHex(data.block2d), kind: 'block' });
  if (data.block3d !== 0n) refs.push({ role: 'block3d', handle: handleHex(data.block3d), kind: 'block' });
  return {
    status: 'ok',
    units: {},
    params: {
      viewKind: data.viewKind,
      origin: pointJson(data.origin),
      scale: pointJson(data.scale),
      rotation: data.rotation,
    },
    refs,
    base: 6,
    classVersion: data.version,
  };
}


export function balconySemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseBalcony(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      type: data.type,
      elevation: data.elevation,
      boundary: polyJson(data.boundary),
      values: data.values.slice(),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function railSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRail(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      closed: data.closed,
      vertices: data.vertices.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, sweepAngle: vertex.sweepAngle,
      })),
      unitWidth: data.unitWidth,
      initDist: data.initDist,
      flags: data.flags,
    },
    refs: [{ role: 'unit-id', handle: handleHex(data.unitId ?? 0n), kind: 'block' }],
    base: 6, classVersion: data.version,
  };
}


export function roofSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRoof(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      slope: data.slope,
      edges: data.edges.map(edge => ({ point: pointJson(edge.point), slope: edge.slope })),
    },
    refs: [], base: 6, classVersion: data.version,
  };
}


export function slabSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSlab(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      thickness: data.thickness,
      material: data.material,
      elevation: data.elevation,
      boundary: polyJson(data.boundary),
      holes: data.holes.map(polyJson),
      normal: pointJson(data.normal),
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function stepSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseStep(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      type: data.type,
      elevation: data.elevation,
      boundary: polyJson(data.boundary),
      parameters: data.parameters.slice(),
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function handRailSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseHandRail(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      type: data.type,
      closed: data.closed,
      vertices: data.vertices.map(vertex => ({
        x: vertex.x, y: vertex.y, z: vertex.z, sweepAngle: vertex.sweepAngle,
      })),
      width: data.width,
      thickness: data.thickness,
      height: data.height,
      alignment: data.alignment,
      flags: data.flags,
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function evacPathSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseEvacPath(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      width: data.width,
      subtype: data.subtype,
      label: data.label,
      start: pointJson(data.start),
      end: pointJson(data.end),
      flags: data.flags.slice(),
      path: polyJson(data.path),
      extras: data.extras.slice(),
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function floorRectSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseFloorRect(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      labels: data.labels.slice(),
      flags: data.flags.slice(),
      values: data.values.slice(),
      enabled: data.enabled,
      height: data.height,
      first: pointJson(data.first),
      second: pointJson(data.second),
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function spaceSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSpace(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      version: data.version,
      number: data.number,
      name: data.name,
      subtype: data.subtype,
      position: pointJson(data.position),
      labelHeight: data.labelHeight,
      metrics: data.metrics.slice(),
      closed: data.closed,
      vertices: data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, bulge: vertex.bulge })),
    },
    refs: [],
    base: 6,
    classVersion: data.version,
  };
}


export function columnSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseColumn(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: {},
    params: {
      position: pointJson(data.position),
      vertices: data.vertices.map(vertex => ({ x: vertex.x, y: vertex.y, bulge: vertex.bulge })),
      height: data.height,
      planStyle: data.planStyle ?? 0,
      sectionShape: data.sectionShape ?? 0,
      flags: data.flags ?? 0,
      insulationThickness: data.insulationThickness ?? 0,
    },
    refs: [],
    base: data.base ?? 6,
    ...(data.classVersion !== undefined ? { classVersion: data.classVersion } : {}),
  };
}


export function wallSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseWall(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: {
      start: pointJson(data.start),
      end: pointJson(data.end),
      angle: data.angle,
      left: data.left,
      right: data.right,
      height: data.height,
      joins: data.joins.slice(),
      material: data.material,
      insulation: data.insulation,
      openings: data.openings,
      kind: data.kind ?? 0,
      flags: data.flags ?? 0,
    },
    refs: [],
    base: data.base ?? 6,
    ...(data.classVersion !== undefined ? { classVersion: data.classVersion } : {}),
  };
}


export function openingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = decodeOpening(record, reasons);
  if (!data) return null;
  return {
    status: 'ok',
    units: scaleUnits(data.scale),
    params: openingParams(data),
    refs: openingRefs(data),
    base: 6,
    classVersion: data.version,
  };
}


export function openingParams(data: OpeningData): Record<string, unknown> {
  const params: Record<string, unknown> = {
    position: pointJson(data.position),
    width: data.width,
    thickness: data.thickness,
    height: data.height,
    angle: data.angle,
    mirror: data.mirror,
    kind: data.kind,
    flags: data.flags,
    segments: data.segments.map(segmentJson),
    label: data.label,
    labelHeight: data.labelHeight,
  };
  if (data.kind === 4) {
    params.bay = {
      style: data.bayStyle ?? 0,
      depth: data.bayDepth ?? 0,
      width: data.bayWidth ?? 0,
      aux: data.bayAux ?? 0,
      radius: data.bayRadius ?? 0,
    };
  }
  if (data.modeFlags !== undefined && data.modeFlags !== 0) params.modeFlags = data.modeFlags;
  if (data.slabThickness !== undefined && data.slabThickness !== 0) params.slabThickness = data.slabThickness;
  if (data.frameSizeX !== undefined && data.frameSizeX !== 0) params.frameSizeX = data.frameSizeX;
  if (data.frameSizeY !== undefined && data.frameSizeY !== 0) params.frameSizeY = data.frameSizeY;
  if (data.panelWidth !== undefined && data.panelWidth !== 0) params.panelWidth = data.panelWidth;
  if (data.topOffset !== undefined && data.topOffset !== 0) params.topOffset = data.topOffset;
  if (data.versionExtra !== undefined && data.versionExtra !== 0) params.versionExtra = data.versionExtra;
  if (data.parts.length > 0) {
    params.parts = data.parts.map(part => ({
      params: openingParams(part),
      refs: openingRefs(part),
    }));
  }
  return params;
}


export function openingRefs(data: OpeningData): SemanticsRef[] {
  const refs: SemanticsRef[] = [];
  if (data.wall !== 0n) refs.push({ role: 'wall', handle: handleHex(data.wall), kind: 'entity' });
  if (data.block2d !== 0n) refs.push({ role: 'block2d', handle: handleHex(data.block2d), kind: 'block' });
  if (data.block3d !== 0n) refs.push({ role: 'block3d', handle: handleHex(data.block3d), kind: 'block' });
  if (data.style !== 0n) refs.push({ role: 'style', handle: handleHex(data.style), kind: 'entity' });
  return refs;
}


export function dormerFromRow(row: SemanticsRow): DormerData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  const normal = pointFrom(params.normal);
  const textHeight = numberFrom(params.textHeight);
  const labelPosition = numbersFrom(params.labelPosition, 2);
  const values = Array.isArray(params.values)
    ? params.values.map(entry => numberFrom(entry) ?? 0) : [];
  if (!point || !normal || textHeight === null) return null;
  return {
    version: 0, values, point, normal,
    flag: params.flag === true,
    label: typeof params.label === 'string' ? params.label : '',
    labelPosition: labelPosition ? { x: labelPosition[0], y: labelPosition[1] } : null,
    textHeight, scale: unitScale(row.units),
  };
}


export function ascentFromRow(row: SemanticsRow): AscentData | null {
  const params = asParams(row.params);
  const textPoint = pointFrom(params.textPoint);
  const textHeight = numberFrom(params.textHeight);
  const direction = integerFrom(params.direction);
  const start = numbersFrom(params.start, 2);
  const end = numbersFrom(params.end, 2);
  if (!textPoint || textHeight === null || direction === null || !start || !end) return null;
  return {
    version: 0, textPoint, textHeight, direction,
    start: { x: start[0], y: start[1] },
    end: { x: end[0], y: end[1] },
    scale: unitScale(row.units),
  };
}


export function roofExtraFromRow(row: SemanticsRow): RoofExtraData | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const rawBase = params.roofBase;
  const values = Array.isArray(params.values)
    ? params.values.map(entry => numberFrom(entry) ?? 0) : [];
  const flag = integerFrom(params.flag);
  if (!origin || !rawBase || typeof rawBase !== 'object' || flag === null) return null;
  const baseParams = rawBase as Record<string, unknown>;
  const baseValuesRaw = baseParams.values;
  const baseShortsRaw = baseParams.shorts;
  const polygonsRaw = baseParams.polygons;
  if (!Array.isArray(baseValuesRaw) || baseValuesRaw.length !== 3 ||
      !Array.isArray(baseShortsRaw) || baseShortsRaw.length !== 2 ||
      !Array.isArray(polygonsRaw)) return null;
  const polygons: Poly2D[] = [];
  for (const raw of polygonsRaw) {
    const polygon = polyFrom(raw);
    if (!polygon) return null;
    polygons.push(polygon);
  }
  const baseValues = baseValuesRaw.map(entry => numberFrom(entry) ?? 0);
  return {
    version: 0,
    roofBase: {
      version: integerFrom(baseParams.version) ?? 0,
      values: [baseValues[0], baseValues[1], baseValues[2]],
      byte: integerFrom(baseParams.byte) ?? 0,
      shorts: [integerFrom(baseShortsRaw[0]) ?? 0, integerFrom(baseShortsRaw[1]) ?? 0],
      polygons,
    },
    origin, values, flag,
    scale: unitScale(row.units),
  };
}


export function curveStairFromRow(row: SemanticsRow): CurveStairData | null {
  const params = asParams(row.params);
  const stairRaw = params.stair;
  const width = numberFrom(params.width);
  const edgesRaw = params.edges;
  if (!stairRaw || typeof stairRaw !== 'object' || width === null ||
      !Array.isArray(edgesRaw) || edgesRaw.length !== 2) return null;
  const stairParams = stairRaw as Record<string, unknown>;
  const type = integerFrom(stairParams.type);
  const stairWidth = numberFrom(stairParams.width);
  const byteA = integerFrom(stairParams.byteA);
  if (type === null || stairWidth === null || byteA === null) return null;
  const edges: CurveStairData['edges'] = [];
  for (const item of edgesRaw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const start = pointFrom(value.start);
    const end = pointFrom(value.end);
    const bulge = numberFrom(value.bulge);
    if (!start || !end || bulge === null) return null;
    edges.push({ start, end, bulge });
  }
  return {
    stair: {
      version: 0, type, width: stairWidth, byteA,
      values: Array.isArray(stairParams.values)
        ? stairParams.values.map(entry => numberFrom(entry) ?? 0) : [],
      tail: Array.isArray(stairParams.tail)
        ? stairParams.tail.map(entry => numberFrom(entry) ?? 0) : [],
    },
    version: 0, width, edges, scale: unitScale(row.units),
  };
}


export function arcStairFromRow(row: SemanticsRow): ArcStairData | null {
  const params = asParams(row.params);
  const stairRaw = params.stair;
  const center = pointFrom(params.center);
  const values = numbersFrom(params.values, 4);
  const outlinesRaw = params.outlines;
  if (!stairRaw || typeof stairRaw !== 'object' || !center || !values ||
      !Array.isArray(outlinesRaw) || outlinesRaw.length !== 2) return null;
  const stairParams = stairRaw as Record<string, unknown>;
  const type = integerFrom(stairParams.type);
  const width = numberFrom(stairParams.width);
  const byteA = integerFrom(stairParams.byteA);
  if (type === null || width === null || byteA === null) return null;
  const outlineA = polyFrom(outlinesRaw[0]);
  const outlineB = polyFrom(outlinesRaw[1]);
  if (!outlineA || !outlineB) return null;
  return {
    stair: {
      version: 0, type, width, byteA,
      values: Array.isArray(stairParams.values)
        ? stairParams.values.map(entry => numberFrom(entry) ?? 0) : [],
      tail: Array.isArray(stairParams.tail)
        ? stairParams.tail.map(entry => numberFrom(entry) ?? 0) : [],
    },
    version: 0,
    center,
    values: [values[0], values[1], values[2], values[3]],
    outlines: [outlineA, outlineB],
    scale: unitScale(row.units),
  };
}


export function curtainWallFromRow(row: SemanticsRow): CurtainWallData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const left = numberFrom(params.left);
  const right = numberFrom(params.right);
  const height = numberFrom(params.height);
  const joins = numbersFrom(params.joins, 4);
  if (!start || !end || left === null || right === null || height === null || !joins) return null;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length >= 1e-6) || !(height > 0) || left + right <= 0) return null;
  const wall = {
    start, end, left, right, height, joins, length,
    angle: numberFrom(params.angle) ?? 0,
    material: numberFrom(params.material) ?? 0,
    insulation: numberFrom(params.insulation) ?? 0,
    openings: integerFrom(params.openings) ?? 0,
    scale: unitScale(row.units),
  };
  const marker = integerFrom(params.marker);
  const values = numbersFrom(params.values, 6);
  const flagsRaw = params.flags;
  if (marker === null || !values || !Array.isArray(flagsRaw) || flagsRaw.length !== 2) return null;
  const flags: [number, number] = [
    integerFrom(flagsRaw[0]) ?? 0,
    integerFrom(flagsRaw[1]) ?? 0,
  ];
  return {
    version: 0,
    wall,
    marker,
    values: [values[0], values[1], values[2], values[3], values[4], values[5]],
    flags,
  };
}


export function vertSlabFromRow(row: SemanticsRow): VertSlabData | null {
  const params = asParams(row.params);
  const base = pointFrom(params.base);
  const center = pointFrom(params.center);
  const width = numberFrom(params.width);
  const height = numberFrom(params.height);
  const floorHeight = numberFrom(params.floorHeight);
  const flags = integerFrom(params.flags);
  if (!base || !center || width === null || height === null ||
      floorHeight === null || flags === null) return null;
  return {
    version: 0, base, center, width, height, floorHeight, flags,
    scale: unitScale(row.units),
  };
}


export function landformFromRow(row: SemanticsRow): LandformData | null {
  const params = asParams(row.params);
  const boundary = polyFrom(params.boundary);
  const elevation = numberFrom(params.elevation);
  const rawHoles = params.holes;
  const tail = numbersFrom(params.tail, 5);
  if (!boundary || elevation === null || !Array.isArray(rawHoles) || !tail) return null;
  const holes: LandformData['holes'] = [];
  for (const item of rawHoles) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const hole = polyFrom(value.boundary);
    const holeElevation = numberFrom(value.elevation);
    if (!hole || holeElevation === null) return null;
    holes.push({ boundary: hole, elevation: holeElevation });
  }
  return {
    version: 0, boundary, elevation, holes,
    tail: [tail[0], tail[1], tail[2], tail[3], tail[4]],
    scale: unitScale(row.units),
  };
}


export function wallPatchFromRow(row: SemanticsRow): WallPatchData | null {
  const params = asParams(row.params);
  const value = numberFrom(params.value);
  const second = numberFrom(params.second);
  const type = integerFrom(params.type);
  const outline = polyFrom(params.outline);
  const raw = params.curves;
  if (value === null || second === null || type === null || !outline || !Array.isArray(raw)) return null;
  const curves: WallPatchData['curves'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const entry = item as Record<string, unknown>;
    const start = pointFrom(entry.start);
    const end = pointFrom(entry.end);
    if (!start || !end) return null;
    curves.push({ start, end, bulge: numberFrom(entry.bulge) ?? 0 });
  }
  if (curves.length === 0) return null;
  return {
    version: 0, curves, value, outline, second, type,
    tail: integerFrom(params.tail) ?? 0, scale: unitScale(row.units),
  };
}


export function openingSlotFromRow(row: SemanticsRow): OpeningSlotData | null {
  const params = asParams(row.params);
  const subtype = integerFrom(params.subtype);
  const typeA = integerFrom(params.typeA);
  const typeB = integerFrom(params.typeB);
  const typeC = integerFrom(params.typeC);
  const tail = integerFrom(params.tail);
  const raw = params.vertices;
  const values = numbersFrom(params.values, 12);
  if (subtype === null || typeA === null || typeB === null || typeC === null ||
      tail === null || !raw || !Array.isArray(raw) || !values) return null;
  const vertices: OpeningSlotData['vertices'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    const z = numberFrom(value.z);
    if (x === null || y === null || z === null) return null;
    vertices.push({ x, y, z, bulge: numberFrom(value.bulge) ?? 0 });
  }
  if (vertices.length < 2) return null;
  return {
    version: 0, subtype, typeA, typeB, typeC,
    closed: params.closed === true, vertices, values, tail,
    scale: unitScale(row.units),
  };
}


export function apronFromRow(row: SemanticsRow): ApronData | null {
  const params = asParams(row.params);
  const width = numberFrom(params.width);
  const offset = numberFrom(params.offset);
  const material = integerFrom(params.material);
  const normal = pointFrom(params.normal);
  const raw = params.vertices;
  const edgeRaw = params.edgeWidths;
  if (width === null || offset === null || material === null || !normal ||
      !Array.isArray(raw) || !Array.isArray(edgeRaw)) return null;
  const vertices: ApronData['curve']['vertices'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    const z = numberFrom(value.z);
    if (x === null || y === null || z === null) return null;
    vertices.push({ x, y, z, bulge: numberFrom(value.bulge) ?? 0 });
  }
  if (vertices.length < 2) return null;
  return {
    version: 0, width, offset,
    edgeWidths: edgeRaw.map(entry => numberFrom(entry) ?? 0),
    material,
    curve: {
      version: 0, closed: params.closed === true, vertices, normal,
      scale: unitScale(row.units),
    },
  };
}


export function mvInsertFromRow(row: SemanticsRow): MvInsertData | null {
  const params = asParams(row.params);
  const viewKind = integerFrom(params.viewKind);
  const origin = pointFrom(params.origin);
  const scale = pointFrom(params.scale);
  const rotation = numberFrom(params.rotation);
  if (viewKind === null || !origin || !scale || rotation === null) return null;
  const refs = row.refs ?? [];
  const find = (role: string): bigint => {
    const ref = refs.find(candidate => candidate.role === role);
    return ref ? BigInt(`0x${ref.handle}`) : 0n;
  };
  return {
    version: 0,
    viewKind,
    block2d: find('block2d'),
    block3d: find('block3d'),
    origin,
    scale,
    rotation,
    scaleValue: scale.x,
  };
}


export function balconyFromRow(row: SemanticsRow): BalconyData | null {
  const params = asParams(row.params);
  const type = integerFrom(params.type);
  const elevation = numberFrom(params.elevation);
  const boundary = polyFrom(params.boundary);
  const values = numbersFrom(params.values, 4);
  if (type === null || elevation === null || !boundary || !values) return null;
  return {
    version: 0, type, elevation, boundary,
    values: [values[0], values[1], values[2], values[3]],
    scale: unitScale(row.units),
  };
}


export function railFromRow(row: SemanticsRow): RailData | null {
  const params = asParams(row.params);
  const legacyValues = params.values === undefined ? null : numbersFrom(params.values, 2);
  const unitWidth = numberFrom(params.unitWidth) ?? legacyValues?.[0] ?? null;
  const initDist = numberFrom(params.initDist) ?? legacyValues?.[1] ?? null;
  const flags = integerFrom(params.flags) ?? integerFrom(params.mode) ?? 0;
  const raw = params.vertices;
  if (unitWidth === null || initDist === null || !Array.isArray(raw)) return null;
  const vertices: RailData['vertices'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    const z = numberFrom(value.z);
    if (x === null || y === null || z === null) return null;
    vertices.push({
      x, y, z,
      sweepAngle: numberFrom(value.sweepAngle) ?? numberFrom(value.bulge) ?? 0,
    });
  }
  if (vertices.length < 2) return null;
  return {
    version: 0, closed: params.closed === true, vertices,
    unitWidth, initDist, flags,
    unitId: refHandle(row.refs, 'unit-id'),
    scale: unitScale(row.units),
  };
}


export function roofFromRow(row: SemanticsRow): RoofData | null {
  const params = asParams(row.params);
  const slope = numberFrom(params.slope);
  const raw = params.edges;
  if (slope === null || !Array.isArray(raw)) return null;
  const edges: RoofData['edges'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const point = pointFrom(value.point);
    const edgeSlope = numberFrom(value.slope);
    if (!point || edgeSlope === null) return null;
    edges.push({ point, slope: edgeSlope });
  }
  if (edges.length < 2) return null;
  return { version: 0, slope, edges, roofBase: null, scale: unitScale(row.units) };
}


export function slabFromRow(row: SemanticsRow): SlabData | null {
  const params = asParams(row.params);
  const thickness = numberFrom(params.thickness);
  const material = integerFrom(params.material);
  const elevation = numberFrom(params.elevation);
  const boundary = polyFrom(params.boundary);
  const normal = pointFrom(params.normal);
  if (thickness === null || material === null || elevation === null || !boundary || !normal) return null;
  const holes: Poly2D[] = [];
  if (params.holes !== undefined) {
    if (!Array.isArray(params.holes)) return null;
    for (const raw of params.holes) {
      const hole = polyFrom(raw);
      if (!hole) return null;
      holes.push(hole);
    }
  }
  return { version: 0, thickness, material, elevation, boundary, holes, normal, scale: unitScale(row.units) };
}


export function stepFromRow(row: SemanticsRow): StepData | null {
  const params = asParams(row.params);
  const type = integerFrom(params.type);
  const elevation = numberFrom(params.elevation);
  const boundary = polyFrom(params.boundary);
  const values = numbersFrom(params.parameters, 2);
  if (type === null || elevation === null || !boundary || !values) return null;
  return {
    version: 0, type, elevation, boundary,
    parameters: [values[0], values[1]], scale: unitScale(row.units),
  };
}


export function handRailFromRow(row: SemanticsRow): HandRailData | null {
  const params = asParams(row.params);
  const type = integerFrom(params.type);
  const width = numberFrom(params.width);
  const thickness = numberFrom(params.thickness) ?? 0;
  const height = numberFrom(params.height);
  const alignment = integerFrom(params.alignment) ?? 0;
  const flags = integerFrom(params.flags) ?? 0;
  const raw = params.vertices;
  if (type === null || width === null || height === null || !Array.isArray(raw)) return null;
  const vertices: HandRailData['vertices'] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    const z = numberFrom(value.z);
    if (x === null || y === null || z === null) return null;
    vertices.push({
      x, y, z,
      sweepAngle: numberFrom(value.sweepAngle) ?? numberFrom(value.bulge) ?? 0,
    });
  }
  if (vertices.length < 2) return null;
  return {
    version: 0, type, closed: params.closed === true, vertices,
    width, thickness, height, alignment, flags,
    scale: unitScale(row.units),
  };
}


export function evacPathFromRow(row: SemanticsRow): EvacPathData | null {
  const params = asParams(row.params);
  const width = numberFrom(params.width);
  const subtype = integerFrom(params.subtype);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const path = polyFrom(params.path);
  const extras = numbersFrom(params.extras, 2);
  const flagsRaw = params.flags;
  if (width === null || subtype === null || !start || !end || !path || !extras) return null;
  if (!Array.isArray(flagsRaw) || flagsRaw.length !== 3) return null;
  const flags: [boolean, boolean, boolean] = [
    flagsRaw[0] === true, flagsRaw[1] === true, flagsRaw[2] === true,
  ];
  return {
    version: 0, width, subtype,
    label: typeof params.label === 'string' ? params.label : '',
    start, end, flags, path, extras: [extras[0], extras[1]],
    scale: unitScale(row.units),
  };
}


export function floorRectFromRow(row: SemanticsRow): FloorRectData | null {
  const params = asParams(row.params);
  const labels = params.labels;
  const flagsRaw = params.flags;
  const values = numbersFrom(params.values, 3);
  const height = numberFrom(params.height);
  const first = pointFrom(params.first);
  const second = pointFrom(params.second);
  if (!Array.isArray(labels) || labels.length !== 2 ||
      !Array.isArray(flagsRaw) || flagsRaw.length !== 2 ||
      !values || height === null || !first || !second) return null;
  const flags: [number, number] = [integerFrom(flagsRaw[0]) ?? 0, integerFrom(flagsRaw[1]) ?? 0];
  return {
    version: 0,
    labels: [typeof labels[0] === 'string' ? labels[0] : '', typeof labels[1] === 'string' ? labels[1] : ''],
    flags, values: [values[0], values[1], values[2]],
    enabled: params.enabled !== false, height, first, second,
    scale: unitScale(row.units),
  };
}


export function spaceFromRow(row: SemanticsRow): SpaceData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const labelHeight = numberFrom(params.labelHeight);
  const raw = params.vertices;
  const number = typeof params.number === 'string' ? params.number : '';
  const name = typeof params.name === 'string' ? params.name : '';
  if (!position || labelHeight === null || !(labelHeight > 0) || !Array.isArray(raw)) return null;
  const vertices: Array<{ x: number; y: number; bulge: number }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    if (x === null || y === null) return null;
    vertices.push({ x, y, bulge: numberFrom(value.bulge) ?? 0 });
  }
  if (vertices.length < 3) return null;
  const metrics = numbersFrom(params.metrics, 10) ?? [];
  return {
    version: integerFrom(params.version) ?? integerFrom(row.source?.class_version) ?? 0,
    subtype: integerFrom(params.subtype) ?? 0,
    position,
    number,
    name,
    metrics,
    closed: params.closed === true,
    vertices,
    labelHeight,
    scale: unitScale(row.units),
  };
}


export function columnFromRow(row: SemanticsRow): ColumnData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const height = numberFrom(params.height);
  const raw = params.vertices;
  if (!position || height === null || height <= 0 || !Array.isArray(raw)) return null;
  const vertices: Array<{ x: number; y: number; bulge: number }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const value = item as Record<string, unknown>;
    const x = numberFrom(value.x);
    const y = numberFrom(value.y);
    if (x === null || y === null) return null;
    vertices.push({ x, y, bulge: numberFrom(value.bulge) ?? 0 });
  }
  if (vertices.length < 2) return null;
  return {
    position, vertices, height,
    planStyle: integerFrom(params.planStyle) ?? 0,
    sectionShape: integerFrom(params.sectionShape) ?? 0,
    flags: integerFrom(params.flags) ?? 0,
    insulationThickness: numberFrom(params.insulationThickness) ?? 0,
  };
}


export function wallFromRow(row: SemanticsRow): WallData | null {
  const params = asParams(row.params);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  const left = numberFrom(params.left);
  const right = numberFrom(params.right);
  const height = numberFrom(params.height);
  const joins = numbersFrom(params.joins, 4);
  if (!start || !end || left === null || right === null || height === null || !joins) {
    return null;
  }
  if (left < 0 || right < 0 || height <= 0) return null;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length >= 1e-6)) return null;
  return {
    start,
    end,
    left,
    right,
    height,
    joins,
    length,
    angle: numberFrom(params.angle) ?? 0,
    material: numberFrom(params.material) ?? 0,
    insulation: numberFrom(params.insulation) ?? 0,
    openings: integerFrom(params.openings) ?? 0,
    kind: integerFrom(params.kind) ?? 0,
    flags: integerFrom(params.flags) ?? 0,
    scale: unitScale(row.units),
  };
}


export function openingFromRow(row: SemanticsRow): OpeningData | null {
  const params = asParams(row.params);
  const position = pointFrom(params.position);
  const width = numberFrom(params.width);
  if (!position || width === null || width <= 0) return null;
  const segments = segmentsFrom(params.segments);
  if (segments === null) return null;
  const parts = openingPartsFromRow(row, params);
  if (parts === null) return null;
  const source = row.source as SemanticsSource | undefined;
  let bayStyle: number | undefined;
  let bayDepth: number | undefined;
  let bayWidth: number | undefined;
  let bayAux: number | undefined;
  let bayRadius: number | undefined;
  if (params.bay !== null && typeof params.bay === 'object' && !Array.isArray(params.bay)) {
    const bay = params.bay as Record<string, unknown>;
    const style = numberFrom(bay.style);
    const depth = numberFrom(bay.depth);
    const widthValue = numberFrom(bay.width);
    const aux = numberFrom(bay.aux);
    const radius = numberFrom(bay.radius);
    if (style !== null && depth !== null && widthValue !== null && aux !== null && radius !== null) {
      bayStyle = style;
      bayDepth = depth;
      bayWidth = widthValue;
      bayAux = aux;
      bayRadius = radius;
    }
  }
  const panelWidth = numberFrom(params.panelWidth);
  const topOffset = numberFrom(params.topOffset);
  const versionExtra = numberFrom(params.versionExtra);
  const modeFlags = numberFrom(params.modeFlags);
  const slabThickness = numberFrom(params.slabThickness);
  const frameSizeX = numberFrom(params.frameSizeX);
  const frameSizeY = numberFrom(params.frameSizeY);
  return {
    wall: refHandle(row.refs, 'wall'),
    cut: { x: position.x, y: position.y, width },
    block2d: refHandle(row.refs, 'block2d'),
    block3d: refHandle(row.refs, 'block3d'),
    style: refHandle(row.refs, 'style'),
    kind: integerFrom(params.kind) ?? 0,
    mirror: integerFrom(params.mirror) ?? 0,
    angle: numberFrom(params.angle) ?? 0,
    width,
    thickness: numberFrom(params.thickness) ?? 0,
    height: numberFrom(params.height) ?? 0,
    position,
    version: typeof source?.class_version === 'number' ? source.class_version : 0,
    label: typeof params.label === 'string' ? params.label : '',
    labelHeight: numberFrom(params.labelHeight) ?? 0,
    labelX: 0,
    labelY: 0,
    flags: integerFrom(params.flags) ?? 0,
    ...(panelWidth !== null ? { panelWidth } : {}),
    ...(topOffset !== null ? { topOffset } : {}),
    ...(versionExtra !== null ? { versionExtra } : {}),
    ...(bayStyle !== undefined
      ? { bayStyle, bayDepth, bayWidth, bayAux, bayRadius }
      : {}),
    ...(modeFlags !== null ? { modeFlags } : {}),
    ...(slabThickness !== null ? { slabThickness } : {}),
    ...(frameSizeX !== null ? { frameSizeX } : {}),
    ...(frameSizeY !== null ? { frameSizeY } : {}),
    segments,
    parts,
    scale: unitScale(row.units),
  };
}


/** Composite (`parts`) children reuse the same param/ref shape one level down. */
export function openingPartsFromRow(
  row: SemanticsRow,
  params: Record<string, unknown>,
): OpeningData[] | null {
  if (params.parts === undefined) return [];
  if (!Array.isArray(params.parts)) return null;
  const parts: OpeningData[] = [];
  for (const raw of params.parts) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const part = raw as { params?: unknown; refs?: unknown };
    const partRow: SemanticsRow = {
      ...row,
      params: asParams(part.params),
      refs: asRefs(part.refs),
    };
    const opening = openingFromRow(partRow);
    if (!opening) return null;
    parts.push(opening);
  }
  return parts;
}

export function archSectionSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseSection(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      name: data.name, double1: data.double1, double2: data.double2,
      origin: pointJson(data.origin), recordCount: data.recordCount,
      fillCount: data.fillCount, toggle1: data.toggle1, toggle2: data.toggle2,
      style: data.style, toggle3: data.toggle3,
      start: pointJson(data.start), end: pointJson(data.end),
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function archSectionFromRow(row: SemanticsRow): SectionData | null {
  const params = asParams(row.params);
  const origin = pointFrom(params.origin);
  const start = pointFrom(params.start);
  const end = pointFrom(params.end);
  if (!origin || !start || !end) return null;
  return {
    version: integerFrom(params.version) ?? 2,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    name: typeof params.name === 'string' ? params.name : '',
    double1: numberFrom(params.double1) ?? 0,
    double2: numberFrom(params.double2) ?? 0,
    origin,
    recordCount: integerFrom(params.recordCount) ?? 0,
    fillCount: integerFrom(params.fillCount) ?? 0,
    toggle1: integerFrom(params.toggle1) ?? 0,
    toggle2: integerFrom(params.toggle2) ?? 0,
    style: typeof params.style === 'string' ? params.style : '',
    toggle3: integerFrom(params.toggle3) ?? 0,
    start, end,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function autoStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseAutoStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), byte1: data.byte1,
      doubles2: data.doubles2.slice(),
      tailByte: data.tailByte, tailLong: data.tailLong,
      tailDouble: data.tailDouble, tailByte2: data.tailByte2,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function autoStairFromRow(row: SemanticsRow): AutoStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 7) ?? [0, 0, 0, 0, 0, 0, 0],
    byte1: integerFrom(params.byte1) ?? 0,
    doubles2: numbersFrom(params.doubles2, 9) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0],
    tailByte: integerFrom(params.tailByte) ?? 0,
    tailLong: integerFrom(params.tailLong) ?? 0,
    tailDouble: numberFrom(params.tailDouble) ?? 0,
    tailByte2: integerFrom(params.tailByte2) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function cornerStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCornerStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(),
      byte1: data.byte1, byte2: data.byte2, double1: data.double1,
      byte3: data.byte3, byte4: data.byte4,
      doubles2: data.doubles2.slice(), int16: data.int16,
      doubles3: data.doubles3.slice(), uint32: data.uint32,
      doubles4: data.doubles4.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function cornerStairFromRow(row: SemanticsRow): CornerStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 7) ?? [0, 0, 0, 0, 0, 0, 0],
    byte1: integerFrom(params.byte1) ?? 0,
    byte2: integerFrom(params.byte2) ?? 0,
    double1: numberFrom(params.double1) ?? 0,
    byte3: integerFrom(params.byte3) ?? 0,
    byte4: integerFrom(params.byte4) ?? 0,
    doubles2: numbersFrom(params.doubles2, 4) ?? [0, 0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    doubles3: numbersFrom(params.doubles3, 2) ?? [0, 0],
    uint32: integerFrom(params.uint32) ?? 0,
    doubles4: numbersFrom(params.doubles4, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function crossStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseCrossStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), byte1: data.byte1,
      doubles2: data.doubles2.slice(), bytes: data.bytes.slice(),
      doubles3: data.doubles3.slice(), int16: data.int16,
      doubles4: data.doubles4.slice(), uint32: data.uint32,
      doubles5: data.doubles5.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function crossStairFromRow(row: SemanticsRow): CrossStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 7) ?? [0, 0, 0, 0, 0, 0, 0],
    byte1: integerFrom(params.byte1) ?? 0,
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    bytes: numbersFrom(params.bytes, 3) ?? [0, 0, 0],
    doubles3: numbersFrom(params.doubles3, 3) ?? [0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    doubles4: numbersFrom(params.doubles4, 2) ?? [0, 0],
    uint32: integerFrom(params.uint32) ?? 0,
    doubles5: numbersFrom(params.doubles5, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function rectCornerStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRectCornerStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), bytes1: data.bytes1.slice(),
      doubles2: data.doubles2.slice(), bytes2: data.bytes2.slice(),
      doubles3: data.doubles3.slice(), int16: data.int16,
      double1: data.double1, uint32: data.uint32,
      doubles4: data.doubles4.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function rectCornerStairFromRow(row: SemanticsRow): RectCornerStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 13) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bytes1: numbersFrom(params.bytes1, 4) ?? [0, 0, 0, 0],
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    bytes2: numbersFrom(params.bytes2, 3) ?? [0, 0, 0],
    doubles3: numbersFrom(params.doubles3, 4) ?? [0, 0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    double1: numberFrom(params.double1) ?? 0,
    uint32: integerFrom(params.uint32) ?? 0,
    doubles4: numbersFrom(params.doubles4, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function triangleStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseTriangleStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), byte1: data.byte1,
      doubles2: data.doubles2.slice(), bytes: data.bytes.slice(),
      doubles3: data.doubles3.slice(), int16: data.int16,
      doubles4: data.doubles4.slice(), uint32: data.uint32,
      doubles5: data.doubles5.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function triangleStairFromRow(row: SemanticsRow): TriangleStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 5) ?? [0, 0, 0, 0, 0],
    byte1: integerFrom(params.byte1) ?? 0,
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    bytes: numbersFrom(params.bytes, 2) ?? [0, 0],
    doubles3: numbersFrom(params.doubles3, 3) ?? [0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    doubles4: numbersFrom(params.doubles4, 2) ?? [0, 0],
    uint32: integerFrom(params.uint32) ?? 0,
    doubles5: numbersFrom(params.doubles5, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function parallelStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseParallelStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), bytes1: data.bytes1.slice(),
      doubles2: data.doubles2.slice(), bytes2: data.bytes2.slice(),
      doubles3: data.doubles3.slice(), int16: data.int16,
      doubles4: data.doubles4.slice(), uint32: data.uint32,
      doubles5: data.doubles5.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function parallelStairFromRow(row: SemanticsRow): ParallelStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 8) ?? [0, 0, 0, 0, 0, 0, 0, 0],
    bytes1: numbersFrom(params.bytes1, 2) ?? [0, 0],
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    bytes2: numbersFrom(params.bytes2, 3) ?? [0, 0, 0],
    doubles3: numbersFrom(params.doubles3, 4) ?? [0, 0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    doubles4: numbersFrom(params.doubles4, 2) ?? [0, 0],
    uint32: integerFrom(params.uint32) ?? 0,
    doubles5: numbersFrom(params.doubles5, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function scissorsStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseScissorsStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), bytes1: data.bytes1.slice(),
      doubles2: data.doubles2.slice(), bytes2: data.bytes2.slice(),
      doubles3: data.doubles3.slice(), int16: data.int16,
      doubles4: data.doubles4.slice(), uint32: data.uint32,
      doubles5: data.doubles5.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function scissorsStairFromRow(row: SemanticsRow): ScissorsStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 5) ?? [0, 0, 0, 0, 0],
    bytes1: numbersFrom(params.bytes1, 2) ?? [0, 0],
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    bytes2: numbersFrom(params.bytes2, 3) ?? [0, 0, 0],
    doubles3: numbersFrom(params.doubles3, 4) ?? [0, 0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    doubles4: numbersFrom(params.doubles4, 2) ?? [0, 0],
    uint32: integerFrom(params.uint32) ?? 0,
    doubles5: numbersFrom(params.doubles5, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function doubleMulStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseDoubleMulStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      polyVersion: data.polyVersion, polyDataVersion: data.polyDataVersion,
      version: data.version, dataVersion: data.dataVersion,
      point: pointJson(data.point),
      doubles1: data.doubles1.slice(), bytes1: data.bytes1.slice(),
      doubles2: data.doubles2.slice(), bytes2: data.bytes2.slice(),
      doubles3: data.doubles3.slice(), int16: data.int16,
      doubles4: data.doubles4.slice(), uint32: data.uint32,
      doubles5: data.doubles5.slice(), trailingByte: data.trailingByte,
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function doubleMulStairFromRow(row: SemanticsRow): DoubleMulStairData | null {
  const params = asParams(row.params);
  const point = pointFrom(params.point);
  if (!point) return null;
  return {
    polyVersion: integerFrom(params.polyVersion) ?? 3,
    polyDataVersion: integerFrom(params.polyDataVersion) ?? 21,
    version: integerFrom(params.version) ?? 1,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    point,
    doubles1: numbersFrom(params.doubles1, 8) ?? [0, 0, 0, 0, 0, 0, 0, 0],
    bytes1: numbersFrom(params.bytes1, 3) ?? [0, 0, 0],
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    bytes2: numbersFrom(params.bytes2, 3) ?? [0, 0, 0],
    doubles3: numbersFrom(params.doubles3, 4) ?? [0, 0, 0, 0],
    int16: integerFrom(params.int16) ?? 0,
    doubles4: numbersFrom(params.doubles4, 4) ?? [0, 0, 0, 0],
    uint32: integerFrom(params.uint32) ?? 0,
    doubles5: numbersFrom(params.doubles5, 3) ?? [0, 0, 0],
    trailingByte: integerFrom(params.trailingByte) ?? 0,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function multiStairSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseMultiStair(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      version: data.version, dataVersion: data.dataVersion,
      flag: data.flag, byte1: data.byte1, byte2: data.byte2,
      points: data.points.map(([x, y]) => [x, y]),
      doubles1: data.doubles1.slice(), doubles2: data.doubles2.slice(),
      byte3: data.byte3, flag2: data.flag2, bytes: data.bytes.slice(),
      doubles3: data.doubles3.slice(),
    },
    refs: [], base: data.base, classVersion: data.version,
  };
}

export function multiStairFromRow(row: SemanticsRow): MultiStairData | null {
  const params = asParams(row.params);
  const points: Array<[number, number]> = [];
  if (Array.isArray(params.points)) {
    for (const raw of params.points) {
      if (!Array.isArray(raw) || raw.length !== 2) continue;
      const x = numberFrom(raw[0]);
      const y = numberFrom(raw[1]);
      if (x === null || y === null) return null;
      points.push([x, y]);
    }
  }
  return {
    version: integerFrom(params.version) ?? 5,
    dataVersion: integerFrom(params.dataVersion) ?? 21,
    flag: integerFrom(params.flag) ?? 0,
    byte1: integerFrom(params.byte1) ?? 0,
    byte2: integerFrom(params.byte2) ?? 0,
    points,
    doubles1: numbersFrom(params.doubles1, 11) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    doubles2: numbersFrom(params.doubles2, 2) ?? [0, 0],
    byte3: integerFrom(params.byte3) ?? 0,
    flag2: integerFrom(params.flag2) ?? 0,
    bytes: Array.isArray(params.bytes)
      ? params.bytes.map(entry => integerFrom(entry) ?? 0)
      : [],
    doubles3: numbersFrom(params.doubles3, 5) ?? [0, 0, 0, 0, 0],
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

function emptyBodyPrefix(className: string): string | null {
  switch (className) {
    case 'TCH_LAYOUTLEGEND': return 'vendor.tch.layoutlegend';
    case 'TCH_PARKINGSPACE': return 'vendor.tch.parkingspace';
    case 'TCH_SECT_MSTAIR': return 'vendor.tch.sectmstair';
    case 'TCH_SECT_STAIR': return 'vendor.tch.sectstair';
    default: return null;
  }
}

export function emptyBodySemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const prefix = emptyBodyPrefix(record.className);
  if (!prefix) return null;
  const data = parseEmptyBody(record, reasons, prefix);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {}, refs: [], base: data.base, classVersion: 0,
  };
}

export function emptyBodyFromRow(row: SemanticsRow): EmptyBodyData | null {
  const prefix = emptyBodyPrefix(row.class);
  if (!prefix) return null;
  return {
    prefix,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function roadSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseRoad(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: { double1: Number.isFinite(data.double1) ? data.double1 : null },
    refs: [], base: data.base, classVersion: 0,
  };
}

export function roadFromRow(row: SemanticsRow): RoadData | null {
  const params = asParams(row.params);
  return {
    double1: typeof params.double1 === 'number' ? params.double1 : Number.NaN,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

function point2Array(point: { x: number; y: number }): [number, number] {
  return [point.x, point.y];
}

function point2FromArray(value: unknown): { x: number; y: number } | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const x = numberFrom(value[0]);
  const y = numberFrom(value[1]);
  return x === null || y === null ? null : { x, y };
}

export function lineRoadSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseLineRoad(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      double1: Number.isFinite(data.double1) ? data.double1 : null,
      points: data.points.map(point2Array),
    },
    refs: [], base: data.base, classVersion: 0,
  };
}

export function lineRoadFromRow(row: SemanticsRow): LineRoadData | null {
  const params = asParams(row.params);
  const points = Array.isArray(params.points)
    ? params.points.map(point2FromArray)
    : [];
  if (points.length !== 2 || points.some(point => !point)) return null;
  return {
    double1: typeof params.double1 === 'number' ? params.double1 : Number.NaN,
    points: points as Array<{ x: number; y: number }>,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function arcRoadSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseArcRoad(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      double1: Number.isFinite(data.double1) ? data.double1 : null,
      points: data.points.map(point2Array),
    },
    refs: [], base: data.base, classVersion: 0,
  };
}

export function arcRoadFromRow(row: SemanticsRow): ArcRoadData | null {
  const params = asParams(row.params);
  const points = Array.isArray(params.points)
    ? params.points.map(point2FromArray)
    : [];
  if (points.length !== 3 || points.some(point => !point)) return null;
  return {
    double1: typeof params.double1 === 'number' ? params.double1 : Number.NaN,
    points: points as Array<{ x: number; y: number }>,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}

export function parkingSemantics(
  record: VendorRecord,
  reasons: Map<string, number>,
): ExtractedParams | null {
  const data = parseParking(record, reasons);
  if (!data) return null;
  return {
    status: 'ok', units: scaleUnits(data.scale),
    params: {
      points: data.points.map(point2Array),
      bools: data.bools.slice(),
      double1: Number.isFinite(data.double1) ? data.double1 : null,
      lastPoint: point2Array(data.lastPoint),
    },
    refs: [], base: data.base, classVersion: 0,
  };
}

export function parkingFromRow(row: SemanticsRow): ParkingData | null {
  const params = asParams(row.params);
  const points = Array.isArray(params.points)
    ? params.points.map(point2FromArray)
    : [];
  const lastPoint = point2FromArray(params.lastPoint);
  if (points.length !== 5 || points.some(point => !point) || !lastPoint) return null;
  const bools = Array.isArray(params.bools)
    ? params.bools.slice(0, 3).map(value => value === true)
    : [false, false, false];
  return {
    points: points as Array<{ x: number; y: number }>,
    bools,
    double1: typeof params.double1 === 'number' ? params.double1 : Number.NaN,
    lastPoint,
    scale: unitScale(row.units),
    base: row.source.tch_base ?? 14,
  };
}
