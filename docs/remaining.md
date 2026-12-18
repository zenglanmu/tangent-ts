# Remaining TCH decoder work

The checked-in real-sample fixture corpus (8 files / 8052 frames) still draws at
least one primitive for every class it contains; `TCH_ERRORMSG` is the only
no-geometry data class.

After the T30 V1.0 class-dictionary check (191 registered `TCH_*` classes) the
registry-pending inventory is **0 real classes**:

- structure: none.

The generator `YacrTchGen.arx` (VS2012 + ObjectARX 2016, running in AutoCAD
2016 with T30 V1.0) now has a generic `AcRxClass::create()` path and produced
one-instance fixtures for the ten entity classes under
`tangent-re/work/audit2/generated_fixtures/tchgen_pending/`:

- every class has a global-format-21 save (TCH base version 14);
- the global-format-13 legacy save produces base 6 only for `TCH_CORNERSTAIR`,
  `TCH_MULTISTAIR` and `TCH_SCISSORSSTAIR`; the other classes still write base
  14, so base-14 reading remains a prerequisite for decoding them.
- `TCH_SCISSORSSTAIR` default instances crash AutoCAD when displayed in model
  space; the fixture is created invisible (`AcDbEntity::setVisibility`).
- `TCH_3DSOLID` is an `AcDbObject` (not an entity) and is persisted in the
  named object dictionary; it is not part of the entity vendor-frame stream.

The earlier inventory's other 22 names (`TCH_FLOORLINE`, `TCH_BOUNDARY`,
`TCH_FLA`, `TCH_DYN`, `TCH_WDTABLE`, `TCH_SOLID`, `TCH_SOLID_PART`,
`TCH_TAB`, `TCH_ASD*`, `TCH_ARC*`/`TCH_ARCH*`, `TCH_LABEL`, `TCH_NUMBER`,
`TCH_SUNANA`) are not registered AcRx classes in any T30 payload module; they
are `_TCH_*` symbol/layer names or command prompts. They were removed from the
pending registry.

The 43 classes added from the runtime class dictionary were generated with the
same `YACRTCHMAKE` flow (`INVISIBLE`, global format 21). The checked-in
generated corpus now has:

- `fixtures/generated/base14_pending.frames.txt` — 10 entity classes
  (stair variants + `TCH_EDGECOMP`) from the earlier generator round;
- `fixtures/generated/base14_missing.frames.txt` — 38 of the 43 classes; 36 open
  the base-14 TEntityBase header (including `TCH_DOUBLELINEPIPEREDUCER`,
  `TCH_FLOORPIPE` and `TCH_PIPECANAL` with non-empty `TEntityFields` tables),
  and 2 (`TCH_IDDOT`, `TCH_IDPROCESSLINE`) start with a different body byte
  instead of base 14;
- 2 classes (`TCH_PSCONFIG`, `TCH_GROUPIDCONFIG`) wrote no vendor entity frame;
- `TCH_MIX_ROAD` is a transient jig helper (no persisted entity). `TCH_ESTRM` and
  `TCH_PIPEBASE` now have generated base-14 fixtures from `YACRTCHESTRM` /
  `YACRTCHPIPEBASE`; their default `AcRxClass::create()` save path is not used.
  `TCH_FIRE_EXTINGUISHER`, `TCH_PARKING`, `TCH_PARKINGSPACE`,
  `TCH_VERTICALSECTION_FEED` succeeded as `HIDDEN` block definitions.

The real registry-pending inventory is now empty. `TCH_ESTRM` and
`TCH_PIPEBASE` have both generated base-14 fixtures and synthetic-body tests;
`TCH_MIX_ROAD` is a transient jig helper and is registered no-display. The
generated EStrm body has zero points, while PipeBase edge/soft-pointer lists are
covered by the synthetic body; remaining display details stay explicit
approximations rather than being guessed.

Base-14 (`save version 21`) reading is implemented in `src/core/base14.ts` for
the shared TEntityBase header and in `TCH_WALL` (class version 12),
`TCH_COLUMN` (7…10), `TCH_AXIS_LABEL` (7), `TCH_TEXT` (4), `TCH_WATERTANK`
(class version 3, including its `shapeType`/`showType` fixed-view selector) and
the `TCH_SUMPPIT` fixed-view selector, dimensions and three-view outlines. The wall/column/axis
generated base-14 fixtures decode to primitives byte-identical to the legacy
base-6 saves; the generated `TCH_TEXT` fixture decodes its exact text primitive.
TEntityFields and TDBXDATAMAP entries are read and exposed through the shared
attributes channel (pending base-14 classes with populated fields become
`partial`); unsupported field/map types and unknown base-14 class versions are
refused explicitly. `TCH_WATERTANK` rectangular (`shapeType=1`) plan/main-section/left-section
outer-rectangle geometry is implemented; `shapeType=0` plan circles and
`shapeType=2` plan/main/left outer outlines are implemented, while circle-family internal details, the `spatial` cylinder approximations
(shapeType 0/2) remain tracked as explicit approximations. Spatial shape0
WaterTank cover blocks are emitted when a cover handle exists; shape2 cover
rotation remains pending. `TCH_SUMPPIT` spatial/projected pump blocks are emitted
with assumed unit-extent scaling and explicit pending diagnostics; plan cover
outline and coverType1/2 opening/grating lines are implemented, while labels
and remaining inner details remain pending until the dedicated draw methods are
implemented.
T30 `TDbSymbWithText` version 4 is read by `readBase14SymbolBase`;
`TCH_EQUIPMENTDIM` and `TCH_EQUIPDIM2` decode their class-version-2 / 3 field
layouts (two points, labels, dimensions) and emit the base dimension polyline
(`equipmentdim_leader_approx` / `equipdim2_dimension_line_only`). Native
leader circles, text metrics and remaining dimension decorations stay explicit
approximations.
The shared `THDbEquipment` base (TDbPipeNode + TLabelStyle mode-0 doubles +
version-2 equipment fields) is decoded for `TCH_FAN`, `TCH_FANCOIL` and
`TCH_WATERALLOT`; the default fixtures carry no block handle (no display), while
block2d rendering uses stored sizes as unit-extent scales and flags the
assumption.

Current verification (2026-12-17): the vendor test suite **503 passed**; the
pending inventory is tracked in docs/pending.md and checked by
vendor-plugin-registry.test.ts. The generated fixtures are not real samples and
do not count as real-sample evidence.
