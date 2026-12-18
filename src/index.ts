// Vendor-decoding plugin entry (Tianzheng / `TCH_*`), ABI v1.
//
// Public surface loaded by the WebView: records -> primitives (`decode`),
// records -> semantics (`extractSemantics`), multi-view rebuild (`decodeView`)
// and the optional `register` extension. Frame codecs live in `abi/`, shared
// record helpers in `core/`, class decoders in `entities/`, semantics in
// `semantics/`, multi-view projection in `view/`.

import type { DecodedEntity } from './abi/types.ts';
import { clearRecordCache, register, replaceRecordCache } from './plugin/properties.ts';
import type { VendorPluginHost } from './plugin/properties.ts';
import { SEMANTICS_REQUEST_MAGIC, decodeSemanticsFrame, encodeSemanticsFrame, extractSemanticsFromRecords, renderSemantics } from './semantics/index.ts';
import { TCH_VIEW_KINDS, modelFromRecords, modelFromSemantics, renderView } from './view/view.ts';
import { renderSpatial } from './view/spatial.ts';
import type { TchViewKind, TchViewOptions } from './view/view.ts';
import { RECORDS_HEADER_BYTES, RECORDS_MAGIC, RESULT_MAGIC, RESULT_STATUS_OK, RESULT_STATUS_UNSUPPORTED, abiVersion } from './abi/constants.ts';
import { parseRecords } from './abi/records.ts';
import { buildResult, readResultFrame } from './abi/result.ts';
import { decodeRecords } from './decode/records.ts';


/** The plugin surface the host reads from the global registration below. */
export interface VendorPlugin {
  readonly abiVersion: number;
  decode(records: ArrayBuffer): ArrayBuffer;
  /** Import pass: records frame (`YAND`) → semantics frame (`YANE`). */
  extractSemantics(records: ArrayBuffer): ArrayBuffer;
  /**
   * Multi-view pass: rebuild the drawing as elevation / section / axonometric.
   * Optional; hosts that only call `decode` keep the plan view.
   */
  decodeView?(records: ArrayBuffer, kind: string, options?: ViewOptionsLike): ArrayBuffer;
  /** Accepted view kinds, in display order. */
  viewKinds?: readonly string[];
  /** Optional ABI v1 extension; the host calls it once at startup. */
  register?(host: VendorPluginHost): void;
}


export interface ViewOptionsLike {
  /** Elevation/axon horizontal direction in degrees (0 = along +X). */
  angleDeg?: number;
  /** Section plane offset on Y (world units). */
  sectionY?: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __YACR_VENDOR_PLUGIN__: VendorPlugin | undefined;
}

// Optional ABI v1 registration extension. `decode` remains the only required
// entry; hosts that do not call `register` lose only the property panel and the
// edit-command interception, never decoding.
export { register };
export type {
  PluginCommandDecision,
  PluginCommandRequest,
  PluginPropertyGroup,
  PluginPropertyPanel,
  PluginPropertyRow,
  PluginSelection,
  PluginSelectionRow,
  VendorPluginHost,
} from './plugin/properties.ts';


/**
 * The one export the host calls for decoding. Dispatches on the input magic:
 * `YAND` keeps the ABI v1 records → primitives pass byte-identical, `YANS`
 * rebuilds the same primitives from persisted semantics (ADR 0030 D8).
 */
export function decode(records: ArrayBuffer): ArrayBuffer {
  // Cache the parsed records for the optional `properties`/`command` handlers.
  // The views keep the records frame alive; cost is bounded by the 64 MiB
  // records-frame limit. A throw (including a result-frame overflow) leaves the
  // cache empty, so stale handles can never resolve.
  clearRecordCache();
  try {
    if (records.byteLength < 4) throw new Error('vendor.truncated');
    if (new DataView(records).getUint32(0, true) === SEMANTICS_REQUEST_MAGIC) {
      return decodeSemantics(records);
    }
    if (records.byteLength < RECORDS_HEADER_BYTES) {
      throw new Error('vendor.truncated');
    }
    const view = new DataView(records);
    if (view.getUint32(0, true) !== RECORDS_MAGIC) {
      throw new Error('vendor.bad_magic');
    }
    const abi = view.getUint32(4, true);
    if (abi !== abiVersion) {
      throw new Error(`vendor.unsupported_abi: ${abi}`);
    }
    const token = view.getBigUint64(8, true);
    const generation = view.getBigUint64(16, true);
    const recordCount = view.getUint32(24, true);
    const parsed = parseRecords(view, 28, recordCount);
    replaceRecordCache(parsed);
    return decodeRecords(token, generation, parsed);
  } catch (error) {
    clearRecordCache();
    throw error;
  }
}


/**
 * Import-pass semantics extraction (`YAND` → `YANE`). Header and record
 * validation is the same as `decode`; the records cache is left untouched so a
 * `decode`/`extractSemantics` pair keeps the property handlers resolving.
 */
export function extractSemantics(records: ArrayBuffer): ArrayBuffer {
  if (records.byteLength < RECORDS_HEADER_BYTES) {
    throw new Error('vendor.truncated');
  }
  const view = new DataView(records);
  if (view.getUint32(0, true) !== RECORDS_MAGIC) {
    throw new Error('vendor.bad_magic');
  }
  const abi = view.getUint32(4, true);
  if (abi !== abiVersion) {
    throw new Error(`vendor.unsupported_abi: ${abi}`);
  }
  const token = view.getBigUint64(8, true);
  const generation = view.getBigUint64(16, true);
  const recordCount = view.getUint32(24, true);
  const parsed = parseRecords(view, 28, recordCount);
  return encodeSemanticsFrame(token, generation, extractSemanticsFromRecords(parsed));
}


/** `YANS` → the unchanged `YANR` primitive result frame. */
export function decodeSemantics(frame: ArrayBuffer): ArrayBuffer {
  const decoded = decodeSemanticsFrame(frame);
  const rendered = renderSemantics(decoded);
  const applied = rendered.entities.reduce(
    (sum, entity) => sum + entity.primitives.length,
    0,
  );
  const status = rendered.entities.length > 0 ? RESULT_STATUS_OK : RESULT_STATUS_UNSUPPORTED;
  return buildResult(
    decoded.token,
    decoded.generation,
    status,
    applied,
    rendered.entities,
    rendered.diagnostics,
  );
}


/**
 * Multi-view pass: rebuild the drawing as elevation, section or axonometric.
 *
 * `plan` is byte-for-byte the normal `decode` result (the parameter decoders
 * already draw the plan). The other kinds take the same records or semantics
 * rows, build the parameter model and project it — no new primitive kind and no
 * host-side geometry.
 */
export function decodeView(
  records: ArrayBuffer,
  kind: string,
  options: ViewOptionsLike = {},
): ArrayBuffer {
  const viewKind = kind as TchViewKind;
  if (!TCH_VIEW_KINDS.includes(viewKind)) {
    throw new Error(`vendor.tch.view_kind: ${kind}`);
  }
  if (viewKind === 'plan') return decode(records);
  if (records.byteLength < 4) throw new Error('vendor.truncated');
  if (viewKind === 'spatial') {
    // The world-space representation keeps every non-model plan primitive
    // (text, dimensions, symbols, equipment, …) and replaces only the classes
    // that have a 3D parameter model. The host's 3D camera provides elevation,
    // side, isometric and orbit views without re-decoding per camera.
    const plan = readResultFrame(decode(records));
    const magic = new DataView(records).getUint32(0, true);
    let model;
    if (magic === SEMANTICS_REQUEST_MAGIC) {
      model = modelFromSemantics(decodeSemanticsFrame(records).rows);
    } else {
      if (records.byteLength < RECORDS_HEADER_BYTES) throw new Error('vendor.truncated');
      const view = new DataView(records);
      if (view.getUint32(0, true) !== RECORDS_MAGIC) throw new Error('vendor.bad_magic');
      const abi = view.getUint32(4, true);
      if (abi !== abiVersion) throw new Error(`vendor.unsupported_abi: ${abi}`);
      model = modelFromRecords(parseRecords(view, 28, view.getUint32(24, true)));
    }
    const spatial = renderSpatial(model);
    const entities = [
      ...plan.entities.filter(entity => !spatial.replaced.has(entity.handle)),
      ...spatial.entities,
    ].sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
    const applied = entities.reduce((sum, entity) => sum + entity.primitives.length, 0);
    const status = entities.length > 0 ? RESULT_STATUS_OK : RESULT_STATUS_UNSUPPORTED;
    return buildResult(
      plan.token, plan.generation, status, applied, entities,
      [...plan.diagnostics, ...spatial.diagnostics],
    );
  }
  const viewOptions: TchViewOptions = {
    kind: viewKind,
    angleDeg: options.angleDeg,
    sectionY: options.sectionY,
  };
  if (viewKind === 'section' && typeof options.sectionY !== 'number') {
    throw new Error('vendor.tch.view_section_plane');
  }

  const magic = new DataView(records).getUint32(0, true);
  if (magic === SEMANTICS_REQUEST_MAGIC) {
    const decoded = decodeSemanticsFrame(records);
    const rendered = renderView(modelFromSemantics(decoded.rows), viewOptions);
    return buildViewResult(decoded.token, decoded.generation, rendered.entities, rendered.diagnostics);
  }
  if (records.byteLength < RECORDS_HEADER_BYTES) throw new Error('vendor.truncated');
  const view = new DataView(records);
  if (view.getUint32(0, true) !== RECORDS_MAGIC) throw new Error('vendor.bad_magic');
  const abi = view.getUint32(4, true);
  if (abi !== abiVersion) throw new Error(`vendor.unsupported_abi: ${abi}`);
  const token = view.getBigUint64(8, true);
  const generation = view.getBigUint64(16, true);
  const recordCount = view.getUint32(24, true);
  const parsed = parseRecords(view, 28, recordCount);
  const rendered = renderView(modelFromRecords(parsed), viewOptions);
  return buildViewResult(token, generation, rendered.entities, rendered.diagnostics);
}


export function buildViewResult(
  token: bigint,
  generation: bigint,
  entities: readonly DecodedEntity[],
  diagnostics: readonly string[],
): ArrayBuffer {
  const applied = entities.reduce((sum, entity) => sum + entity.primitives.length, 0);
  const status = entities.length > 0 ? RESULT_STATUS_OK : RESULT_STATUS_UNSUPPORTED;
  return buildResult(token, generation, status, applied, entities, diagnostics);
}

// The host loads this file with a `<script type="module">` (the same pattern as
// the canvas bootstrap): a module script cannot hand its exports to the page, so
// it registers the plugin surface on a stable global. The host validates the
// shape before calling it.
globalThis.__YACR_VENDOR_PLUGIN__ = {
  abiVersion,
  decode,
  extractSemantics,
  decodeView,
  viewKinds: TCH_VIEW_KINDS,
  register,
};

// ABI v1 constants and the result-frame builder remain part of the public surface.
export { abiVersion, RECORDS_MAGIC, RESULT_MAGIC };
export { buildResult };
