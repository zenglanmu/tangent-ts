# tangent-ts

Tianzheng (`TCH_*`) vendor-record decoder plugin for
[yacr](https://github.com/zenglanmu/yacr), the Rust CAD viewer/measurement
system. `tangent` is the English brand name of Tianzheng (天正).

The plugin runs **inside the WebView** as a module script loaded by the host. It
never touches `cad-db`, the filesystem, or Tauri IPC. Its job is to turn the
host's extracted vendor records into display-only derived primitives and,
optionally, to expose read-only `TCH_*` property panels and edit-command
refusals through the registration extension below.

## Project layout

The source is layered so each module has one job:

```
src/
  index.ts        ABI v1 entry: decode / extractSemantics / decodeView / register
  abi/            frame contract: magic constants, records parsing, result encoding, value types
  core/           shared record readers (bit reader, base6/t20 helpers, attributes, registry, geometry)
  decode/         two-pass records dispatch (decoders.ts) and records-frame decode loop
  entities/       one module per TCH class decoder + display builder, grouped by product domain:
                  architecture/ annotation/ hvac/ water/ electric/ structure/ general/
  semantics/      YANE/YANS frame codec, extraction, rendering, and per-domain extract/rebuild converters
  view/           multi-view projection (elevation / section / axonometric)
  plugin/         optional registration extension (property panels, edit-command refusal)
```

`index.ts` is the only public entry the host bundle loads; everything else is
an internal module. `scripts/build-vendor-plugin.sh` bundles that entry with
rolldown into one ES module.

## Contract (ABI v1)

```ts
export const abiVersion: 1;
export function decode(records: ArrayBuffer): ArrayBuffer;
/** Import pass: records frame (`YAND`) -> semantics frame (`YANE`). */
export function extractSemantics(records: ArrayBuffer): ArrayBuffer;

// Optional extension; hosts that do not call it keep only `decode`.
export function register(host: VendorPluginHost): void;
```

The built module also registers itself on
`globalThis.__YACR_VENDOR_PLUGIN__ = { abiVersion, decode, extractSemantics, register }`;
the host validates that global before use.

The binary frames are specified in [docs/abi-v1.md](docs/abi-v1.md). The result
frame contains entity groups and primitives (lines/segments/arcs/circles/text/
block inserts, affine block references and fitted block references), with `applied` equal to the primitive count.

## Semantics frames (ADR 0030 D7/D8)

`extractSemantics(YAND) -> YANE` is the import pass for `tables/vendor.json`: one
row per record, carrying **source parameters** instead of display primitives.
`decode` dispatches on the input magic, so `decode(YANS) -> YANR` rebuilds the
same primitive result from those rows on reopen. `YANE`/`YANS` are a second
namespace: the ABI v1 records/result pair is unchanged.

- P0 classes: `TCH_WALL`, `TCH_OPENING` (including composite `parts` and
  wall/2D-block/3D-block/style refs), `TCH_TEXT`/`TCH_MTEXT`,
  `TCH_BLOCK_INSERT` (origin/scale/rotation/normal plus the block ref), the
  HVAC rows (`TCH_DBHVACDUCT`, `TCH_DBHFITTING`, `TCH_HVACDIMENSION`) and
  `TCH_CURVEMESH2` (points/bulges/closed).
- Every other class is `status: "unsupported"` with
  `vendor.tch.semantics_not_implemented` and empty `params`; nothing is guessed
  and P1 can extend coverage without changing the frame.
- Cut wall polygons are never persisted: `renderSemantics` recomputes the
  wall/opening cuts from the opening rows, so deleting an opening updates the
  wall.
- Limits: row <= 1 MiB, frame <= 32 MiB, rows <= 200,000. Truncation, trailing
  bytes, wrong magic, ABI/token/generation mismatch, non-UTF-8 rows and
  `schema > 1` (`vendor.semantics.unsupported_schema`) are refused, never
  repaired. A row that would exceed a bound is downgraded to `status:
  "unsupported"` with a stable diagnostic instead of being dropped.

## Optional registration extension

`register(host)` is synchronous and installs two handlers:

- `properties(selection) -> PluginPropertyPanel | null` — a read-only descriptor
  for the host's property dock. `null` passes through to the built-in palette.
- `command(request) -> { handled: true, messageKey } | null` — `null` lets the
  command through. The plugin refuses the stable edit set (`MOVE`, `COPY`,
  `ERASE`, `ROTATE`, `SCALE`, `MIRROR`, `STRETCH`, `TRIM`, `EXTEND`, `OFFSET`,
  `EXPLODE`, `ARRAY`, `PEDIT`, `FILLET`, `CHAMFER`) when the selection resolves
  to a decoded TCH record; draw commands are never intercepted.

`cad-status` is not required by this plugin, and registration failures are not
fatal (the host behaves as if no provider exists). Both handlers never throw:
malformed or unknown input returns `null`.

Only a **single** selection (`count === 1`, `!empty`) whose `handle` row is a
plain uppercase/lowercase hex u64 is resolved. Multi-selection, missing handles,
`none`, and handles absent from the last decoded records all pass through. The
wire status carries only the intersection of selection rows, not a per-entity
list, so multi-selection panels are a documented limitation.

Panels are display-only: `kind` is the record class, `handle` is uppercase hex,
and groups (`identity`, `geometry`, `text`) carry machine row keys such as
`wall.height` / `text.content`. The host translates `properties.tch.<key>` and
renders the values; the plugin emits no DOM, no HTML and no Chinese literals.
Numeric values use up to 3 decimals with trailing zeros trimmed (`x, y, z` for
points). Non-finite numeric values omit that row; non-numeric fallbacks use the
literal `unknown`.

`decode` caches the parsed `VendorRecord[]` in module scope so these handlers can
resolve a handle. The cache is cleared at the start of every `decode` and left
empty on any throw. Memory is bounded by the records-frame limit (<= 64 MiB):
stream fields are `Uint8Array` views into that frame, so the cache keeps the
buffer alive until the next `decode` but copies no payload bytes.

## Coverage

Per-domain status and the reason each pending class is not decoded yet live in
[`docs/coverage.md`](docs/coverage.md).

Current coverage against the real `test-tangent-real.dwg` fixture (AC1027, 10,612
vendor records; 9,929 entities / 14,951 primitives). Consuming the shared map
block also fixed 39 `TCH_OPENING` records whose `holeType` row had been read as
an unknown body version, plus one `TCH_COLUMN`; the earlier 9,889 / 14,911
counts are superseded.

| group | classes |
|---|---|
| structure | `TCH_WALL` (straight and arc walls), `TCH_COLUMN`, `TCH_OPENING` (wall cuts, hole jambs, door/window 2D symbol blocks, threshold lines, band windows, composite groups) |
| rooms / floors | `TCH_SPACE` (closed boundary, room number/name, metric block), `TCH_SLAB` (outline + holes + elevation), `TCH_STEP`, `TCH_FLOORRECT` |
| rails / paths | `TCH_HANDRAIL`, `TCH_RAIL`, `TCH_EVACPATH`, `TCH_POLY_CURVE`, `TCH_PATH_ARRAY`, `TCH_SYMB_CUT` |
| balconies / roofs | `TCH_BALCONY`, `TCH_SLOPEROOF`, `TCH_DUALROOF`, `TCH_CUSPROOF`, `TCH_MOUNTROOF`, `TCH_DORMER` (label) |
| multi-view | `TCH_MVINSERT` (2D block in plan, 3D block in elevation/section/axonometric); walls (including curtain walls), columns, openings and slabs contribute prisms/bands, vertical slabs contribute their face rectangle, railings their top line, steps their riser band, balconies their slab band + railing, handrails their top line |
| annotation symbols | `TCH_COMPOSING` (label + leader), `TCH_SYMMETRY` (axis line) |
| site | `TCH_APRON` (apron polyline + widths) |
| openings | `TCH_OPENINGSLOT` (path + slot enums) |
| redlines | `TCH_AREAREDLINE` (labelled area boundary) |
| wall finish | `TCH_WALLPATCH` (curve list + outline) |
| terrain | `TCH_LANDFORM` (boundary + holes at their elevations) |
| vertical slabs | `TCH_VERTSLAB` (panel footprint + heights) |
| curtain walls | `TCH_CURTAIN_WALL` (wall body + grid parameters) |
| tables / sheets | `TCH_SHEET` (columns, rows, ranges, cells, title; cell borders + text) |
| primitives | `TCH_RECT` (rotated rectangle) |
| HVAC annotations | `TCH_SLOPE` (boundary + nested slope polygons at elevations) |
| electrical | `TCH_NETSHELF` (cable tray path + width/height), `TCH_WIREDIM` / `TCH_WIREDIM2` (wire runs + labels), `TCH_EEQUIPMENT` (equipment box), `TCH_EFITTING` (fitting box) |
| 3D wireframe | `TCH_POLYMESH` / `TCH_POLYMESH2` / `TCH_CURVEMESH` (mesh outlines, base path, curve path) |
| regions | `TCH_REGION` (boundary + label) |
| camera | `TCH_CAMERA` (sight line position→target) |
| annotations | `TCH_PROMPTMARK` (free text marker), `TCH_TDBINSIGHT` (sight-line label), `TCH_COORD` (coordinate leader + label) |
| aliases | `TCH_DIM` → legacy dimension body, `TCH_CUT` → section-cut symbol |
| text | `TCH_TEXT`, `TCH_MTEXT` |
| annotation | `TCH_ELEVATION`, `TCH_ARROW`, `TCH_MULTILEADER`, `TCH_DRAWINGINDEX`, `TCH_DRAWINGNAME`, `TCH_NORTHTHUMB` |
| dimension | `TCH_DIMENSION2`, `TCH_AXIS_LABEL`, `TCH_RADIUSDIM` |
| stair | `TCH_LINESTAIR`, `TCH_RECTSTAIR`, `TCH_ARCSTAIR`, `TCH_CURVESTAIR`, `TCH_ASCENT` |
| symbol / line work | `TCH_SYMB_SECTION`, `TCH_INDEXPOINTER`, `TCH_CORNER_WINDOW`, `TCH_BLOCK_INSERT`, `TCH_RUPTURE`, `TCH_MODI` |
| HVAC | `TCH_DBHVACDUCT` (rectangle + centreline), `TCH_DBHFITTING` (flange, reducer, round/segmented elbow, tee styles 1/3/5/7, cross, lateral/vertical offset), `TCH_HVACDIMENSION` (single text and leader + 2×2 table) |
| HVAC equipment | `TCH_DBHEQUIPMENT` (map-driven symbol blocks), `TCH_EQUIPMENT` / `TCH_PIPEVALVE` (pipe node + block reference) |
| curve | `TCH_CURVEMESH2` (plain points/bulges, closed or open) |

Real replay of the AC1015 T30 samples (`readT20Base` base 5):

| sample / class | drawn | notes |
|---|---:|---|
| electrical sample `TCH_WALL` | 74/74 | base-5 header |
| electrical sample `TCH_TEXT` | 9/9 | inline strings |
| `天正MEP协同` `TCH_WALL` | 256/284 | 28 geometry-invalid |
| `天正MEP协同` `TCH_PIPE` | 241/241 | |
| `天正MEP协同` `TCH_COLUMN` | 99/99 | |
| `天正MEP协同` `TCH_SPACE` | 44/44 | |
| `双排吊架演示用例` `TCH_CABLETRY` | 555/555 | base-5 edges + map fallback |
| `采暖平面图+系统图+原理图` `TCH_RADIATOR` | 378/378 | shared pipe-node + label-style base |
| `小区污水计算` `TCH_WELL` | 26/26 | shared equipment + label-style base |
| `7版空调风管平面` `TCH_AIRLETS` | 32/32 | type byte + five doubles |
| `7版空调风管平面` `TCH_DUCTNODE` | 64/64 | version 2 key + makeup fallbacks |
| `天正MEP协同` `TCH_HANDRAIL` | 20/20 | shared polyline-path base + handrail fields |
| `7版空调风管平面` `TCH_VENTPIPE` | 64/64 | shared pipe-prototype + duct base |

Real replay of the core building frames (AC1027, standalone `decode`):

| class | records | drawn | notes |
|---|---:|---:|---|
| `TCH_WALL` | 4682 | 4535 | 147 mark-0x40 walls (`wall_mark_unsupported`) |
| `TCH_COLUMN` | 1001 | 1001 | |
| `TCH_SPACE` | 383 | 383 | 1 NaN metric repaired (`space_metrics_nan`) |
| `TCH_TEXT` | 876 | 870 | 6 empty labels (`text_empty`) |
| `TCH_MTEXT` | 382 | 339 | 43 empty labels (`text_empty`) |
| `TCH_SHEET` | 1 | 1 | 820 primitives |
| `TCH_BLOCK_INSERT` | 220 | 220 | |
| `TCH_CORNER_WINDOW` | 2 | 2 | 12 primitives |
| `TCH_SYMB_SECTION` | 5 | 5 | 20 primitives |

Real replay of the annotation-symbol frames (AC1027, standalone `decode`, status 0):

| class | records | drawn | primitives |
|---|---:|---:|---:|
| `TCH_ELEVATION` | 358 | 358 | 716 |
| `TCH_ARROW` | 164 | 138 | 403 |
| `TCH_MULTILEADER` | 127 | 127 | 596 |
| `TCH_RUPTURE` | 140 | 140 | 140 |
| `TCH_MODI` | 44 | 44 | 1209 |
| `TCH_DRAWINGINDEX` | 5 | 5 | 10 |
| `TCH_INDEXPOINTER` | 5 | 5 | 38 |
| `TCH_NORTHTHUMB` | 1 | 1 | 2 |
| `TCH_RADIUSDIM` | 11 | 11 | 33 |
| `TCH_DIMENSION2` | 173 | 173 | 1807 |
| `TCH_OPENING` | 1804 | 1804 | 1814 |
| `TCH_LINESTAIR` | 116 | 116 | 116 |
| `TCH_RECTSTAIR` | 54 | 54 | 255 |

Real replay of the HVAC fixture (`test-tangent-hvac.dwg`, AC1018, standalone `decode`):

| class | records | drawn | primitives | notes |
|---|---:|---:|---:|---|
| `TCH_PIPE` | 803 | 803 | 803 | |
| `TCH_PIPEVALVE` | 8 | 8 | 8 | |
| `TCH_EQUIPMENT` | 46 | 46 | 46 | |
| `TCH_HVACDIMENSION` | 210 | 210 | 420 | |
| `TCH_MULTILEADER` | 121 | 121 | 878 | |
| `TCH_DBHVACDUCT` | 736 | 657 | 1314 | 79 zero-length/vertical no-display |
| `TCH_DBHFITTING` | 1160 | 1126 | 3997 | 34 no-display, 2 unsupported styles |
| `TCH_DBHEQUIPMENT` | 617 | 601 | 1212 | 16 pipe-only no-display |
| `TCH_PIPEFITTING` | 1148 | 0 | 0 | valid no-display (fitting symbols are not in the record) |

The 26 non-drawing `TCH_ARROW` records carry a short outline (<2 vertices) and
report `vendor.tch.arrow_short_outline` + `no_display`. Standalone opening replay reports
`opening_wall_missing` because the host wall map is not staged in this probe;
the host pass supplies it.

All plain decoders now share `t20.ts` / `base6.ts`: base 5…8 (version 5 is the R2000-era header without the `TDBXDATAMAP` block), the field bag and
the `TDBXDATAMAP` block are consumed once, then class strings are read inline
from `main` for R2004 and older or from the UTF-16 text stream for R2007+.
T30 cipher bodies (base 9…13) are refused with a stable
`vendor.tch.*_cipher_unsupported` / `*_unsupported_base` reason, never guessed.

**T30 V1.0 `save version 21` (base version 14)** is a separate serialization,
not the old protected body: `core/base14.ts` reads the two version bytes, the
Layout2Wcs GUID text (base-26 code-unit pairs; GUID digits 15/19/2 carry the
per-object field mode), the mode-derived encrypted field strings (XOR + base-26
code units with two inserted digits and a reversed string), the main-stream
base-14 property-table count and the `TDBXDATAMAP` block. Class readers then continue
with the class version byte and the encrypted field stream. `TCH_WALL` (class
version 12), `TCH_COLUMN` (7…10) and `TCH_AXIS_LABEL` (7) decode the base-14
geometry; their primitives and semantics parameters are byte-identical to the
legacy base-6 save of the same three generated entities. A non-empty
base-14 property-table payload is refused with `vendor.tch.base14_fields` (never
guessed), and base-14 records of classes without a base-14 class reader stay
unsupported instead of falling back to the base-6 layout. Evidence comes from
the generated fixtures under `fixtures/generated/` (see its README); they are
not real-sample evidence.

The real `test-tangent-hvac.dwg` fixture is **AC1018 (R2004)** with 5,366 vendor
records. The plugin now decodes 4,089 entities / 9,656 primitives (the earlier
3,434 / 8,616 counts predate equipment support):

| group | decoded |
|---|---|
| text / annotation | `TCH_TEXT` 286, `TCH_MTEXT` 61, `TCH_ARROW` 16, `TCH_MULTILEADER` 121, `TCH_DIMENSION2` 106, `TCH_DRAWINGNAME` 25, `TCH_RUPTURE` 23 |
| HVAC | `TCH_DBHVACDUCT` 657 (+79 vertical risers with no plan rectangle → `no_display`), `TCH_DBHFITTING` 1,126 (+32 riser flanges/other no-display), `TCH_HVACDIMENSION` 210 |
| HVAC equipment | `TCH_DBHEQUIPMENT` 601 (986 symbol block inserts), `TCH_EQUIPMENT` 46, `TCH_PIPEVALVE` 8; 16 `TCH_DBHEQUIPMENT` FQZHN branch joints are valid with `no_display` (all 16 sit exactly on a `TCH_PIPE` endpoint) |
| pipe | `TCH_PIPE` 803 (line/arc/riser circle + diameter label); `TCH_PIPEFITTING` 1,148 validated as `no_display` (the connected pipes own the visible geometry) |

R2004 HVAC/equipment records merge the base and class maps into the single block
after the bag; the class decoder uses that map and consumes a short
version/edge tail. `TCH_HVACDIMENSION` style 1 in this sample is the same
single-line label as style 0 plus a leader to `Pt7` (style 4 keeps the 2×2
table). `TCH_PIPE` / `TCH_PIPEFITTING` now decode.

`TCH_DBHEQUIPMENT` has no upstream reference decoder (the upstream reference decoder stops at the HVAC
duct/fitting classes). The plugin decodes it from the AC1018 sample's T20 map:
`Pt0` is the insertion point, `Vt5`/`Vt6` are the symbol frame, and the
`Id3`/`Id4`/`Id5` map slots are symbol block handles (deduplicated; a slot that
names another `TCH_*` record is skipped — a guard that does not trigger in the
real sample, where the FP-238 record's bag handles precede the map slots).
The surviving 30-bit tail is three `BitShort`s `1, 2, 1`. Plan-view symbols use
`atan2(Vt5.y, Vt5.x)`; vertical-plane wall grilles (`Vt5` = world Z) use the
horizontal `Vt6` normal so the block width follows the wall (10 wall grilles;
counted as `vendor.tch.dbhequipment_vertical_plane`). 478 of 617 outlets
sit within half a duct width of a duct centreline, and every emitted block handle
resolves to an imported block record.

`TCH_EQUIPMENT` / `TCH_PIPEVALVE` (R2004) share the pipe-node prefix but carry
one **inline class-name string after the version byte** before the geometry
fields; the earlier decoder skipped only the R2007+ text-slot count, so all 46
equipment and 8 valve records failed `*_layout`. Reading that string inline
restores both classes (valve field order: version → name → scale → pivot →
boolean → quadrant → version-2 scaleY/three doubles/boolean).

All three equipment classes are persisted through `extractSemantics` /
`decode(YANS)`, so save/reopen keeps their block display. The AC1027 fixture
carries none of the HVAC/pipe classes, so their AC1027 contract tests are
synthetic; the AC1018 sample provides the real inline/merged-map, equipment and
pipe evidence.

`TCH_BLOCK_INSERT` and the door/window symbols emit a block reference by
**source handle** (kind 5); the host resolves it through
`DrawingDatabase::block_by_source_handle` and expands the imported block. All 40
distinct handles in the real fixture resolve to imported blocks that have
entities. When a door/window record has no 2D block handle, `TCH_OPENING` now
falls back to the embedded `TCHSYS.DOOR2D`/`WIN2D` 2D block definitions
(`src/blocks/builtin.ts`, sourced from the T30
`TchSys`/`WinLib2D`/`DorLib2D`/`lvtry` DWB libraries).

Real replay of the added classes: all 383 `TCH_SPACE` records parse with the
official layout (base 6, subtype, label point, number/name strings, ten metrics,
closed outline); a real space emits a 7-point boundary plus the room name and
number. 5 of 35 legacy dimensions emit a segment line, 30 are label-only
`no_display`.

On the real AC1027 fixture all 4,682 wall records were replayed through the
plugin: 4,535 decode (including 10 arc walls that emit 20 arc primitives and
their end caps), 147 keep the verified header-mismatch refusal. Elevation and
axonometric passes on a real wall frame return `status=0`.

Arc walls are decoded from the same protected geometry block: the included
angle gives the centre, the two faces are the concentric arcs at `R - left` /
`R + right`, and openings cut angular intervals. A wall with an angle outside
`(0, 2π)` is still refused with `vendor.tch.wall_arc_unsupported`.

`TCH_SPACE` body records are **plain base 6** in the real AC1027 sample (the
earlier "cipher-only" note came from the reference decoder, not the file). The
plugin reads the shared table and the remaining class text strings, so a room
now yields `text.0 = "2421"`, `text.1 = "排烟机房"` (and `ROOM` style) as
`status: "partial"` attributes even though its boundary geometry is not derived
yet. `TCH_SHEET` and `TCH_ERRORMSG` also parse as base 6; the old
`TCH_DIMENSION` / `TCH_MTEXTNEW` classes are routed through the
`TCH_DIMENSION2` / `TCH_MTEXT` bodies, which validate the version and refuse a
different layout instead of guessing.

Still unsupported geometry (parameters/attributes still decode):

- `TCH_VERTSLAB`, `TCH_ASCENT`, `TCH_SYMB_COMPOSING`, `TCH_WALLPATCH`,
  `TCH_CURTAIN_WALL`;
- `TCH_SHEET` (1 real record; grid style + column/row/cell tables not ported);
- the legacy `TCH_DIMENSION`: **35 of 35** real records now draw (65 primitives).
  20 are angular dimensions (centre + start angle + sweep + two radii → arc +
  "30°" label), 5 carry a segment list, and 10 are linear dimensions stored as
  point + direction + measured length (flags `0x80` → line + label);
- the remaining building families (other stair variants, window/band-window,
  apron/dormer/landform/fla/symmetry/group/dyn/tab/wdtable/camera, 3D solids
  and meshes), the HVAC/plumbing/electrical/structure classes in
  `classes.ts`'s pending list, and two AC1018 `TCH_DBHFITTING` records
  (one `I4=6` tee style, one branch that starts outside the main run →
  `vendor.tch.hvacfitting_tee_style` / `vendor.tch.hvacfitting_geometry`).
Records whose class body is valid but has no drawable geometry land in
`vendor.tch.no_display`. The result frame carries a coverage proof:
`decoded + unsupported + no_display == record count`; a mismatch emits
`vendor.tch.unaccounted`.

The class text stream starts with a shared `TDBXDATAMAP_BLOCK_BEGIN_ … _END_`
block; `ClassText` skips it once per record so real labels are emitted instead of
the sentinel (verified: 0 sentinel text primitives in the real result frame).

## Class registry and universal property table

`classes.ts` registers **every** official `TCH_*` class (architecture, HVAC,
plumbing, electrical, structure and the shared data records) with its product
domain and one of three geometry states: `decoded`, `pending`, or `none` (a
data/container record). Dispatch is a table lookup, so a registered class
without a geometry decoder is reported as `no_display` plus
`vendor.tch.geometry_pending.<domain>` — it is never treated as an unknown
text record and never falls through to a guessed decoder. The result frame also
carries `vendor.tch.classes: arch=… electric=… hvac=… structure=… water=…`
(decoded/pending/none per domain) whenever a pass has pending classes.

`attributes.ts` reads the shared property table for **every** class, not only
the ones with a display decoder:

- base 6…8 bodies directly; base 9…13 through `cipher.ts`; base 14 is the T30
  V1.0 save-version-21 layout owned by `base14.ts` (not a cipher body), with its
  base-14 property-table entries (source `bag`) and `TDBXDATAMAP` entries (source `map`);
- the base field bag and the `TDBXDATAMAP` block with all value types
  (bool/char/short/long/double/text/point2d/point3d/handle/nested bag);
- handle-valued items paired with the record's handle stream in slot order
  (lead handles → bag → map);
- the remaining class text-stream strings as `text.<n>` for R2007+ records.

`extractSemantics` persists that table in the existing `attributes` array (an
additive use of schema 1) and marks a class without a geometry decoder
`status: "partial"` when it read attributes, or `"unsupported"` when it could
not read the body. The property panel shows the same table for any single TCH
selection as the `attributes` group plus `identity.tch_base` /
`identity.attributes`. This is where non-display parameters (equipment model,
room number/name, style records) become visible. Real examples:
`TCH_DBHEQUIPMENT` exposes `S3="送风"`, `S4="风口"`, `S5="双层百叶风口"`,
`R27=1043`, `R28=800`, `Id3/Id4/Id5` symbol handles and `Pt0/Vt5/Vt6` frames;
`TCH_SPACE` exposes `text.0="2421"`, `text.1="排烟机房"`, `text.5="ROOM"`.

`cipher.ts` implements the T30 protected body (base 9…14): the same
mark/key/nibble-swap transformation the wall's 84-byte geometry block uses,
tried against the three observed framings (byte length, bit length, rest of the
stream). A candidate is accepted only when the unprotected body starts with a
valid base 6…8 header; otherwise the record is refused with
`vendor.tch.cipher_layout` / `vendor.tch.cipher_protection`.

## Multi-view pass

`decodeView(frame, kind, options?)` is an optional ABI v1 extension (the
records/result frames are unchanged). The view kinds are:

| kind | result |
|---|---|
| `plan` | exactly `decode(frame)` |
| `elevation` | wall/column prisms projected onto the plane perpendicular to `angleDeg` (default: along +Y), opening frames included |
| `section` | the same prisms cut at `sectionY`, emitting the cut outline |
| `axon` | isometric projection of the same wireframe |
| `spatial` | world-space 3D edges for the 3D parameter model (walls, curved walls, columns, doors/windows, slabs, vertical panels, rails, steps, balconies, handrails, multi-view inserts) with all non-model plan primitives kept |

> **Architecture note (2026-12-16):** Tianzheng's own T30 behavior does not use a
> generic projection/section engine for all classes. Each class implements its
> own 2D/3D draw dispatch, and a few
> classes (`TCH_SUMPPIT`, `TCH_WATERTANK`, …) store a fixed view selector in the
> object and dispatch to dedicated plan / main-facade / side-elevation or
> main-section / left-section drawing routines
> methods. `decodeView`'s projected `elevation`/`section`/`axon` kinds are a
> host-side parameter projection — useful only as an optional analytic view, not
> a reconstruction of Tianzheng's native multi-view. Do not use solidcore for
> generic section cuts. See `docs/tianzheng-views.md` for the behavioral spec
> and the per-class plan; `spatial` (world-space 3D) is the current exploratory
> 3D counterpart to the native 3D draw path.

The model is built from the **persisted parameters** (walls, columns, openings,
slabs, …), so an elevation/section is recomputed on every call — no cached
projection is stored, and a pending class contributes nothing. The projected
kinds (`elevation`/`section`/`axon`) return screen-space 2D primitives; `spatial`
returns true world coordinates (z = height) so the host's 3D camera renders
elevation, side, isometric and orbit views without re-decoding per camera.
Host-side wiring for the optional spatial snapshot is still exploratory and has
not been compile/runtime verified; the plan fallback remains the default.

## Build

```bash
npm ci
npm run check      # tsc --noEmit + rolldown bundle
# or
npm run typecheck
npm run build      # -> dist/index.js (single ES module)
```

`dist/` is build output and is not committed.

## Using it from yacr

The host expects this repository as a git submodule at `plugins/tch`:

```bash
git submodule add https://github.com/zenglanmu/tangent-ts.git plugins/tch
```

yacr's `scripts/build-vendor-plugin.sh` bundles `plugins/tch/src/index.ts` with
its own `rolldown` into `plugins/tch/dist/index.js` and copies that single ES
module to `apps/desktop-ui/public/plugins/tch.js`, which every carrier's Vite
build embeds as `dist/plugins/tch.js`. The host only assumes the build command
above and the ABI v1 contract; it does not import plugin source at runtime.

## Tests and evidence

Tests and test helpers live in this plugin subproject (`test/`):

- `plugins/tch/test/vendor-plugin.test.ts` — frame header, token/generation
  echo, records-frame validation, primitive result frame, and the base-6
  `TCH_WALL` / `TCH_COLUMN` decoders.
- `plugins/tch/test/vendor-plugin-base14.test.ts` — generated base-14
  `TCH_WALL` / `TCH_AXIS_LABEL` / `TCH_COLUMN` / `TCH_TEXT` decode to the same
  primitives and semantics parameters as their base-6 saves; `TCH_WATERTANK`
  reads class version 3 and its fixed-view selector; `TCH_SUMPPIT` exposes its
  stored `viewType`/dimensions and has a plan outline; the ten generated pending-entity
  fixtures all open the base-14 header.
- `plugins/tch/test/vendor-plugin-spatial.test.ts` — the experimental
  world-space `spatial` view (straight/curved walls, non-model plan fallback,
  `TCH_WINDOW` frames).
- `plugins/tch/test/vendor-plugin-builtin-blocks.test.ts` — embedded T30 2D
  standard 2D block library (`TchSys`/`WinLib2D`/`DorLib2D`/`lvtry`, 259 blocks) and
  `TCH_OPENING` missing-handle fallback.
- `plugins/tch/test/vendor-plugin-fixed-view.test.ts` — persisted fixed-view
  fields (`TCH_WATERTANK` rectangular plan/main-section/left-section outlines,
  `TCH_SUMPPIT` base-6 `viewType`/dimensions and plan outline).
- `plugins/tch/test/vendor-plugin-semantics.test.ts` — `extractSemantics`
  rows (wall/opening/text/block-insert, unsupported classes) and the
  `decode(YANS)` / `decode(YAND)` primitive equivalence plus frame rejections.
- `plugins/tch/test/vendor-plugin-hvac.test.ts` — HVAC duct/fitting/
  dimension geometry, xdata-map parsing, base 6…8, R2004 inline strings, cipher
  refusal and semantics round-trip.
- `plugins/tch/test/vendor-plugin-curvemesh.test.ts` — `TCH_CURVEMESH2`
  points/bulges, closed/open outlines, cipher refusal and semantics round-trip.
- `plugins/tch/test/vendor-plugin-1018.test.ts` — R2004 inline strings
  (`TCH_TEXT`, `TCH_COLUMN`, wall+opening), merged-map HVAC duct/dimension,
  style-1 leader and riser-degenerate flange `no_display`.
- `plugins/tch/test/vendor-plugin-attributes.test.ts` — universal property
  table for a pending class, protected-body unprotection/refusal, elevation and
  section projection, plan equivalence and unknown view-kind refusal.
- `plugins/tch/test/vendor-plugin-hvac-equipment.test.ts` — R2004
  `TCH_DBHEQUIPMENT` map/handle-slot decoding (deduplicated symbol blocks,
  pipe-only `no_display`, vertical-plane grille rotation), the inline class-name
  slot of `TCH_EQUIPMENT` / `TCH_PIPEVALVE`, and the three classes' YANS
  round-trip.
- `apps/desktop-ui/test/stacking-regression.test.ts` — display ordering with
  vendor-derived primitives.

These tests import the plugin source directly, so they keep running against
whatever revision the submodule points at.

Runtime evidence is bounded: the full scene was loaded by a real-GPU Linux
`native-below` run (Quadro P620, Vulkan) with `test-tangent-real.dwg`. Windows,
macOS, Android, and Web remain compile/contract only. Synthetic fixtures and
software rendering are not evidence of vendor compatibility, real-GPU behavior,
or performance.

## Scope and limitations

- This is not a general DWG decoder. It decodes only vendor records that the
  host already extracted and validated; missing cached geometry cannot be
  recovered by the plugin.
- Unknown layouts are reported as `vendor.tch.*` diagnostics, never guessed into
  drawable geometry.
- Geometry produced here is a display-only derived representation. `cad-db`
  remains the single source of truth.

## License

AGPL-3.0-only, same as yacr. See [LICENSE](LICENSE).

## Current decoder status (2026-12-16)

Coverage summary (`coverageSummary()`, decoded/pending/none):

| domain | decoded | pending | no geometry |
|---|---:|---:|---:|
| arch | 76 | 0 | 12 |
| hvac | 27 | 0 | 0 |
| water | 30 | 0 | 2 |
| electric | 8 | 0 | 0 |
| structure | 15 | 0 | 2 |
| general | 22 | 0 | 13 |

All checked-in real-sample fixture classes draw at least one primitive except
`TCH_ERRORMSG` (a no-geometry data class). The pending set is now explicit: 54
real T30 classes without a parameter decoder. Eleven came from the original
inventory (generated fixture DWGs/frames exist for the stair variants, the edge
component and the non-entity 3D solid class); the other 43 were added from
the T30 class list so untouched classes are visible in code. The
earlier inventory's symbol/layer names were removed after confirming they are
not registered classes. See [docs/pending.md](docs/pending.md).
