# tangent-ts

Tianzheng (`TCH_*`) vendor-record decoder plugin for
[yacr](https://github.com/zenglanmu/yacr), the Rust CAD viewer/measurement
system. `tangent` is the English brand name of Tianzheng (天正).

The plugin runs **inside the WebView** as a module script loaded by the host. It
never touches `cad-db`, the filesystem, or Tauri IPC. Its job is to turn the
host's extracted vendor records into display-only derived primitives and,
optionally, to expose read-only `TCH_*` property panels and edit-command
refusals through the registration extension below.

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
block inserts), with `applied` equal to the primitive count.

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

Current coverage against the real `test-tangent-real.dwg` fixture (AC1027, 10,612
vendor records; 9,929 entities / 14,951 primitives). Consuming the shared map
block also fixed 39 `TCH_OPENING` records whose `holeType` row had been read as
an unknown body version, plus one `TCH_COLUMN`; the earlier 9,889 / 14,911
counts are superseded.

| group | classes |
|---|---|
| structure | `TCH_WALL` (straight walls), `TCH_COLUMN`, `TCH_OPENING` (wall cuts, hole jambs, door/window 2D symbol blocks, threshold lines, band windows, composite groups) |
| text | `TCH_TEXT`, `TCH_MTEXT` |
| annotation | `TCH_ELEVATION`, `TCH_ARROW`, `TCH_MULTILEADER`, `TCH_DRAWINGINDEX`, `TCH_DRAWINGNAME`, `TCH_NORTHTHUMB` |
| dimension | `TCH_DIMENSION2`, `TCH_AXIS_LABEL`, `TCH_RADIUSDIM` |
| stair | `TCH_LINESTAIR`, `TCH_RECTSTAIR` |
| symbol / line work | `TCH_SYMB_SECTION`, `TCH_INDEXPOINTER`, `TCH_CORNER_WINDOW`, `TCH_BLOCK_INSERT`, `TCH_RUPTURE`, `TCH_MODI` |
| HVAC | `TCH_DBHVACDUCT` (rectangle + centreline), `TCH_DBHFITTING` (flange, reducer, round/segmented elbow, tee styles 1/3/5/7, cross, lateral/vertical offset), `TCH_HVACDIMENSION` (single text and leader + 2×2 table) |
| HVAC equipment | `TCH_DBHEQUIPMENT` (map-driven symbol blocks), `TCH_EQUIPMENT` / `TCH_PIPEVALVE` (pipe node + block reference) |
| curve | `TCH_CURVEMESH2` (plain points/bulges, closed or open) |

All plain decoders now share `t20.ts` / `base6.ts`: base 6…8, the field bag and
the `TDBXDATAMAP` block are consumed once, then class strings are read inline
from `main` for R2004 and older or from the UTF-16 text stream for R2007+.
T30 cipher bodies (base 9…14) are refused with a stable
`vendor.tch.*_cipher_unsupported` / `*_unsupported_base` reason, never guessed.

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

`TCH_DBHEQUIPMENT` has no upstream reference decoder (MiniCAD stops at the HVAC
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
entities.

Still unsupported and counted explicitly rather than drawn: `TCH_SPACE` (383;
MiniCAD decodes it only from the cipher layout), `TCH_WALL` records that fail
the verified header/arc layout (157), `TCH_OPENING` records with a null wall
(31), `TCH_DIMENSION` (35, the older class;
MiniCAD has no decoder for it either), `TCH_SHEET` (1), `TCH_ERRORMSG` (1), and
two AC1018 `TCH_DBHFITTING` records (one `I4=6` tee style, one branch that
starts outside the main run → `vendor.tch.hvacfitting_tee_style` /
`vendor.tch.hvacfitting_geometry`).
Records whose class body is valid but has no drawable geometry land in
`vendor.tch.no_display`. The result frame carries a coverage proof:
`decoded + unsupported + no_display == record count`; a mismatch emits
`vendor.tch.unaccounted`.

The class text stream starts with a shared `TDBXDATAMAP_BLOCK_BEGIN_ … _END_`
block; `ClassText` skips it once per record so real labels are emitted instead of
the sentinel (verified: 0 sentinel text primitives in the real result frame).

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

Integration/contract tests live in the host repository:

- `apps/desktop-ui/test/vendor-plugin.test.ts` — frame header, token/generation
  echo, records-frame validation, primitive result frame, and the base-6
  `TCH_WALL` / `TCH_COLUMN` decoders.
- `apps/desktop-ui/test/vendor-plugin-semantics.test.ts` — `extractSemantics`
  rows (wall/opening/text/block-insert, unsupported classes) and the
  `decode(YANS)` / `decode(YAND)` primitive equivalence plus frame rejections.
- `apps/desktop-ui/test/vendor-plugin-hvac.test.ts` — HVAC duct/fitting/
  dimension geometry, xdata-map parsing, base 6…8, R2004 inline strings, cipher
  refusal and semantics round-trip.
- `apps/desktop-ui/test/vendor-plugin-curvemesh.test.ts` — `TCH_CURVEMESH2`
  points/bulges, closed/open outlines, cipher refusal and semantics round-trip.
- `apps/desktop-ui/test/vendor-plugin-1018.test.ts` — R2004 inline strings
  (`TCH_TEXT`, `TCH_COLUMN`, wall+opening), merged-map HVAC duct/dimension,
  style-1 leader and riser-degenerate flange `no_display`.
- `apps/desktop-ui/test/vendor-plugin-hvac-equipment.test.ts` — R2004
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
