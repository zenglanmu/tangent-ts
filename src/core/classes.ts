// Official Tianzheng class registry.
//
// The decoder dispatch used to be a switch with a default branch that treated
// every name outside the list as "text". Real drawings carry the whole T30
// class family (architecture, HVAC, plumbing, electrical, structure), so the
// plugin needs one place that answers three questions per class:
//
// * which product owns it (for diagnostics and coverage reporting),
// * whether this build has a parameter decoder for it, and
// * whether a record of that class is expected to draw anything at all.
//
// A class that is registered but has no decoder is **not** an error: the import
// pass still reads its shared property table (see `attributes.ts`), so the
// panel and the persisted semantics carry the real parameters. Only the derived
// geometry is missing, and that is reported with a stable reason instead of
// being guessed.

/** Tianzheng product line that owns a class. */
export type TchDomain = 'arch' | 'hvac' | 'water' | 'electric' | 'structure' | 'general';

/**
 * Geometry state of a class in this decoder.
 *
 * * `decoded`  — a parameter decoder exists and emits display primitives.
 * * `pending`  — recognized, parameters are readable, geometry is not derived yet.
 * * `none`     — a data/container record that has no drawable body by design.
 */
export type TchGeometryState = 'decoded' | 'pending' | 'none';

export interface TchClassInfo {
  readonly name: string;
  readonly domain: TchDomain;
  readonly geometry: TchGeometryState;
  /** Stable reason code used when a `pending` class is skipped. */
  readonly pendingReason?: string;
}

/** Classes with a real parameter decoder in this build. */
const DECODED: Readonly<Record<string, TchDomain>> = {
  TCH_WALL: 'arch',
  TCH_CIRCLETEXT: 'general',
  TCH_PIPETEXT: 'water',
  TCH_PIPELABEL: 'water',
  TCH_STAKE: 'general',
  TCH_PIPEMULTDIM: 'water',
  TCH_WELL: 'water',
  TCH_WELLDIM: 'water',
  TCH_VENTPIPE: 'hvac',
  TCH_TRENCHFITTING: 'water',
  TCH_TRENCH: 'arch',
  TCH_POOL: 'water',
  TCH_AIRLETS: 'hvac',
  TCH_DUCTNODE: 'hvac',
  TCH_CABLETRY: 'electric',
  TCH_WALL_PATCH: 'arch',
  TCH_COLUMN: 'arch',
  TCH_OPENING: 'arch',
  TCH_SPACE: 'arch',
  TCH_SLAB: 'arch',
  TCH_STEP: 'arch',
  TCH_HANDRAIL: 'arch',
  TCH_EVACPATH: 'arch',
  TCH_FLOORRECT: 'arch',
  TCH_SYMB_CUT: 'arch',
  TCH_BALCONY: 'arch',
  TCH_RAIL: 'arch',
  TCH_SLOPEROOF: 'arch',
  TCH_DUALROOF: 'arch',
  TCH_POLY_CURVE: 'general',
  TCH_MVINSERT: 'arch',
  TCH_COMPOSING: 'arch',
  TCH_APRON: 'arch',
  TCH_OPENINGSLOT: 'arch',
  TCH_AREAREDLINE: 'arch',
  TCH_WALLPATCH: 'arch',
  TCH_LANDFORM: 'arch',
  TCH_VERTSLAB: 'arch',
  TCH_CURTAIN_WALL: 'arch',
  TCH_SHEET: 'arch',
  TCH_RECT: 'general',
  TCH_SLOPE: 'hvac',
  TCH_ARCSTAIR: 'arch',
  TCH_CURVESTAIR: 'arch',
  TCH_NETSHELF: 'electric',
  TCH_PROMPTMARK: 'general',
  TCH_POLYMESH: 'general',
  TCH_TDBINSIGHT: 'general',
  TCH_COORD: 'hvac',
  TCH_INTERFACESOBJ: 'general',
  TCH_DBEQUIPMENTBASE: 'general',
  TCH_DBFITTINGBASE: 'general',
  TCH_DBPARTBASE: 'general',
  TCH_POLYMESH2: 'general',
  TCH_CURVEMESH: 'general',
  TCH_REGION: 'general',
  TCH_CAMERA: 'general',
  TCH_CUSPROOF: 'arch',
  TCH_WIREDIM: 'electric',
  TCH_ASCENT: 'arch',
  TCH_WIREDIM2: 'electric',
  TCH_DORMER: 'arch',
  TCH_MOUNTROOF: 'arch',
  TCH_SYMMETRY: 'arch',
  TCH_PATH_ARRAY: 'arch',
  TCH_CORNER_WINDOW: 'arch',
  TCH_WINDOW: 'arch',
  TCH_BAND_WINDOW: 'arch',
  TCH_TEXT: 'arch',
  TCH_MTEXT: 'arch',
  TCH_MTEXTNEW: 'arch',
  TCH_DIMENSION: 'arch',
  TCH_BLOCK_INSERT: 'arch',
  TCH_ELEVATION: 'arch',
  TCH_ARROW: 'arch',
  TCH_MULTILEADER: 'arch',
  TCH_DIMENSION2: 'arch',
  TCH_DIM: 'arch',
  TCH_CUT: 'general',
  TCH_AXIS_LABEL: 'arch',
  TCH_RADIUSDIM: 'arch',
  TCH_LINESTAIR: 'arch',
  TCH_RECTSTAIR: 'arch',
  TCH_RUPTURE: 'arch',
  TCH_MODI: 'arch',
  TCH_DRAWINGINDEX: 'arch',
  TCH_DRAWINGNAME: 'arch',
  TCH_NORTHTHUMB: 'arch',
  TCH_SYMB_SECTION: 'arch',
  TCH_INDEXPOINTER: 'arch',
  TCH_DBHVACDUCT: 'hvac',
  TCH_DBHFITTING: 'hvac',
  TCH_HVACDIMENSION: 'hvac',
  TCH_DBHEQUIPMENT: 'hvac',
  TCH_CURVEMESH2: 'general',
  TCH_PIPE: 'water',
  TCH_DOUBLELINEPIPE: 'water',
  TCH_PIPEFITTING: 'water',
  TCH_EQUIPMENT: 'water',
  TCH_PIPEVALVE: 'water',
  TCH_RADIATOR: 'hvac',
  TCH_CEILINGSCREEN: 'hvac',
  TCH_EEQUIPMENT: 'electric',
  TCH_EFITTING: 'electric',
  TCH_PUMP: 'water',
  TCH_VPIPEDIM: 'water',
  TCH_FLANGE: 'water',
  TCH_WATERTANK: 'water',
  TCH_SUMPPIT: 'water',
  TCH_WATERALLOT: 'water',
  TCH_DOUBLELINEPIPEREDUCER: 'water',
  TCH_CABLEDIM: 'electric',
  TCH_PIPENODE: 'water',
  TCH_PIPEATTACHMENT: 'water',
  TCH_VERTICALSECTION_FEED: 'water',
  TCH_PIPEPROTOTYPE: 'water',
  TCH_PIPECANAL: 'water',
  TCH_FIRE_EXTINGUISHER: 'water',
  TCH_HVACDIMENSIONEX: 'hvac',
  TCH_IDENTITY: 'hvac',
  TCH_Section: 'arch',
  TCH_AUTOSTAIR: 'arch',
  TCH_CORNERSTAIR: 'arch',
  TCH_CROSSSTAIR: 'arch',
  TCH_RECTCORNERSTAIR: 'arch',
  TCH_TRIANGLESTAIR: 'arch',
  TCH_PARALLELSTAIR: 'arch',
  TCH_SCISSORSSTAIR: 'arch',
  TCH_DOUBLEMULSTAIR: 'arch',
  TCH_MULTISTAIR: 'arch',
  TCH_EQURELATIVEDIM: 'electric',
  TCH_INDEXINSIGHT: 'general',
  TCH_HEQUIPMENT: 'hvac',
  TCH_LAYOUTLEGEND: 'arch',
  TCH_PARKINGSPACE: 'arch',
  TCH_SECT_MSTAIR: 'arch',
  TCH_SECT_STAIR: 'arch',
  TCH_EDGECOMP: 'general',
  TCH_UNDERLYINGSURFACE: 'water',
  TCH_SMOKECONTROLZONE: 'hvac',
  TCH_ROAD: 'arch',
  TCH_LINEROAD: 'arch',
  TCH_ARCROAD: 'arch',
  TCH_PARKING: 'arch',
  TCH_IDPROCESSLINE: 'hvac',
  TCH_IDDOT: 'hvac',
  TCH_ESTRM: 'water',
  TCH_PIPEBASE: 'water',
  TCH_VERTICALSECTION: 'general',
  TCH_FIREZONE: 'hvac',
  TCH_FIRE: 'hvac',
  TCH_SECTIONPATHSIGN: 'hvac',
  TCH_EQUIPDIM: 'hvac',
  TCH_EQUIPDIM2: 'hvac',
  TCH_EQUIPMENTDIM: 'hvac',
  TCH_FAN: 'hvac',
  TCH_FANCOIL: 'hvac',
  TCH_FLOORPIPE: 'hvac',
  TCH_AXIS: 'hvac',
  TCH_KATANA: 'general',
  TCH_DOTE: 'water',
  TCH_DOTE_M_M: 'water',
  TCH_STRUPLAINNUMBER: 'structure',
  TCH_STRUHANGER: 'structure',
  TCH_STRUBARBASE: 'structure',
  TCH_STRUBEAM: 'structure',
  TCH_STRUSECTSTAIR: 'structure',
  TCH_STRU_WCOLUSECT: 'structure',
  TCH_STRUSYMBFOCUS: 'structure',
  TCH_STRUSYMBINSITU: 'structure',
  TCH_STRUSELFBASE: 'structure',
  TCH_STRUSTIRRUP: 'structure',
  TCH_STRU_HOLE: 'structure',
  TCH_STRUSLABHOLE: 'structure',
  TCH_STRU_FLOORSLAB: 'structure',
  TCH_REIN_INDEX_DIM: 'structure',
  TCH_STRUREINBAR: 'structure',
};

/**
 * Records that are valid but have no drawable body of their own.
 *
 * `TCH_PIPEFITTING` is decoded (its geometry is drawn by the connected
 * `TCH_PIPE` records); the data containers below only carry parameters for
 * other objects, and `TCH_ERRORMSG` is an audit record.
 */
const NO_DISPLAY: Readonly<Record<string, TchDomain>> = {
  TCH_ERRORMSG: 'general',
  TCH_WALL_DATA: 'arch',
  TCH_COLU_DATA: 'arch',
  TCH_SLAB_DATA: 'arch',
  TCH_BEAM_DATA: 'arch',
  TCH_DBCONFIG: 'general',
  TCH_DBDETAIL: 'arch',
  TCH_3DSOLID: 'arch',
  TCH_MIX_ROAD: 'arch',
  TCH_DBDETAILMANAGER: 'arch',
  TCH_DBBUILDING: 'arch',
  TCH_DBBUILDINGMANAGER: 'arch',
  TCH_DBBUILDMANAGER: 'arch',
  TCH_DBPSCONFIG: 'water',
  TCH_PSCONFIG: 'water',
  TCH_KERNAL: 'general',
  TCH_KEY: 'general',
  TCH_S: 'general',
  TCH_PR: 'general',
  TCH_PROTEC_ENTITY: 'general',
  TCH_PROTECT_ENTITY: 'general',
  TCH_HIDE_GROUP: 'general',
  TCH_GROUPIDCONFIG: 'general',
  TCH_MASK: 'general',
  TCH_WIPEOUT: 'general',
  TCH_TESTSECTIONLINE: 'general',
  TCH_TESTSECTIONPLANE: 'general',
  TCH_STRUEXENTSZONETABLE: 'structure',
  TCH_GROUP: 'arch',
  TCH_STRUNODEPOINT: 'structure',
};

/**
 * The remaining official class names.
 *
 * Every entry is a real `TCH_*` class registered by the T30 kernel. They are
 * grouped by product so the import report can say which family is still
 * waiting for a parameter decoder; the attribute table is decoded for all of
 * them today.
 *
 * The earlier inventory also listed `TCH_FLOORLINE`, `TCH_BOUNDARY`,
 * `TCH_FLA`, `TCH_DYN`, `TCH_WDTABLE`, `TCH_SOLID`, `TCH_SOLID_PART`,
 * `TCH_TAB`, the `TCH_ASD*` family and the legacy `TCH_ARC*`/`TCH_ARCH*`/
 * `TCH_LABEL`/`TCH_NUMBER`/`TCH_SUNANA` names. A T30 V1.0 class-dictionary
 * dump and a scan of every T30 product payload module show those are not
 * registered AcRx classes: the binaries only carry the symbol/layer names
 * `_TCH_ASD`, `_TCH_SUNANA`, `_TCH_ARCH`, ... and `TCH_BOUNDARY` is a command
 * prompt. They cannot appear as vendor records, so they are not counted as
 * pending classes here.
 */
const PENDING: Readonly<Record<TchDomain, readonly string[]>> = {
  arch: [
  ],
  hvac: [],
  water: [],
  electric: [],
  structure: [],
  general: [],
};

function buildRegistry(): Map<string, TchClassInfo> {
  const registry = new Map<string, TchClassInfo>();
  for (const [name, domain] of Object.entries(DECODED)) {
    registry.set(name, { name, domain, geometry: 'decoded' });
  }
  for (const [name, domain] of Object.entries(NO_DISPLAY)) {
    registry.set(name, { name, domain, geometry: 'none' });
  }
  for (const domain of Object.keys(PENDING) as TchDomain[]) {
    for (const name of PENDING[domain]) {
      if (registry.has(name)) continue;
      registry.set(name, {
        name,
        domain,
        geometry: 'pending',
        pendingReason: `vendor.tch.geometry_pending.${domain}`,
      });
    }
  }
  return registry;
}

const REGISTRY = buildRegistry();

/** Every official class this build recognizes, sorted by name. */
export const TCH_CLASS_NAMES: readonly string[] = [...REGISTRY.keys()].sort();

/** `true` for any name in the official TCH namespace. */
export function isTchClassName(name: string): boolean {
  return name.startsWith('TCH_');
}

/**
 * Info for one class; an unknown `TCH_*` name is reported as a pending
 * general class rather than silently falling through to the text decoder.
 */
export function tchClassInfo(name: string): TchClassInfo {
  const known = REGISTRY.get(name);
  if (known) return known;
  return { name, domain: 'general', geometry: 'pending', pendingReason: 'vendor.tch.geometry_pending.general' };
}

/** `true` when the class has a parameter decoder in this build. */
export function hasGeometryDecoder(name: string): boolean {
  return tchClassInfo(name).geometry === 'decoded';
}

/** One line per domain: decoded / pending / none counts. */
export function coverageSummary(): string {
  const counts = new Map<TchDomain, { decoded: number; pending: number; none: number }>();
  for (const info of REGISTRY.values()) {
    const entry = counts.get(info.domain) ?? { decoded: 0, pending: 0, none: 0 };
    entry[info.geometry] += 1;
    counts.set(info.domain, entry);
  }
  const parts: string[] = [];
  for (const domain of [...counts.keys()].sort()) {
    const entry = counts.get(domain);
    if (!entry) continue;
    parts.push(`${domain}=${entry.decoded}/${entry.pending}/${entry.none}`);
  }
  return parts.join(' ');
}

/** Pending classes of one domain (used by the import diagnostics). */
export function pendingClasses(domain: TchDomain): readonly string[] {
  const names: string[] = [];
  for (const info of REGISTRY.values()) {
    if (info.domain === domain && info.geometry === 'pending') names.push(info.name);
  }
  return names.sort();
}
