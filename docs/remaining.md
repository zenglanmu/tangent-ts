# Remaining TCH decoder work

The checked-in real-sample fixture corpus (9 files / 11235 frames) still draws at
least one primitive for every class it contains; `TCH_ERRORMSG` is the only
no-geometry data class.

After the T30 V1.0 class-list check (191 registered `TCH_*` classes) the
registry-pending inventory is **0 real classes**:

- structure: none.

The fixture generator (running in AutoCAD 2016 with T30 V1.0) now has a generic
default-instance creation path and produced
one-instance fixtures for the ten entity classes under
an external generated fixture corpus:

- every class has a global-format-21 save (TCH base version 14);
- the global-format-13 legacy save produces base 6 only for `TCH_CORNERSTAIR`,
  `TCH_MULTISTAIR` and `TCH_SCISSORSSTAIR`; the other classes still write base
  14, so base-14 reading remains a prerequisite for decoding them.
- `TCH_SCISSORSSTAIR` default instances crash AutoCAD when displayed in model
  space; the fixture is created invisible.
- `TCH_3DSOLID` is a non-entity object and is persisted in the
  named object dictionary; it is not part of the entity vendor-frame stream.

The earlier inventory's other 22 names (`TCH_FLOORLINE`, `TCH_BOUNDARY`,
`TCH_FLA`, `TCH_DYN`, `TCH_WDTABLE`, `TCH_SOLID`, `TCH_SOLID_PART`,
`TCH_TAB`, `TCH_ASD*`, `TCH_ARC*`/`TCH_ARCH*`, `TCH_LABEL`, `TCH_NUMBER`,
`TCH_SUNANA`) are not registered T30 classes in any T30 product; they
are `_TCH_*` symbol/layer names or command prompts. They were removed from the
pending registry.

The 43 classes added from the T30 class list were generated with the
same `YACRTCHMAKE` flow (`INVISIBLE`, global format 21). The checked-in
generated corpus now has:

- `fixtures/generated/base14_pending.frames.txt` — 10 entity classes
  (stair variants + `TCH_EDGECOMP`) from the earlier generator round;
- `fixtures/generated/base14_missing.frames.txt` — 38 of the 43 classes; 36 open
  the base-14 entity base header (including `TCH_DOUBLELINEPIPEREDUCER`,
  `TCH_FLOORPIPE` and `TCH_PIPECANAL` with non-empty base-14 property tables),
  and 2 (`TCH_IDDOT`, `TCH_IDPROCESSLINE`) start with a different body byte
  instead of base 14;
- 2 classes (`TCH_PSCONFIG`, `TCH_GROUPIDCONFIG`) wrote no vendor entity frame;
- `TCH_MIX_ROAD` is a transient jig helper (no persisted entity). `TCH_ESTRM` and
  `TCH_PIPEBASE` now have generated base-14 fixtures from `YACRTCHESTRM` /
  `YACRTCHPIPEBASE`; their default instance save path is not used.
  `TCH_FIRE_EXTINGUISHER`, `TCH_PARKING`, `TCH_PARKINGSPACE`,
  `TCH_VERTICALSECTION_FEED` succeeded as `HIDDEN` block definitions.

The real registry-pending inventory is now empty. `TCH_ESTRM` and
`TCH_PIPEBASE` have both generated base-14 fixtures and synthetic-body tests;
`TCH_MIX_ROAD` is a transient jig helper and is registered no-display. The
generated EStrm body has zero points, while PipeBase edge/soft-pointer lists are
covered by the synthetic body; remaining display details stay explicit
approximations rather than being guessed.

Base-14 (`save version 21`) reading is implemented in `src/core/base14.ts` for
the shared base-14 entity header and in `TCH_WALL` (class version 12),
`TCH_COLUMN` (7…10), `TCH_AXIS_LABEL` (7), `TCH_TEXT` (4), `TCH_WATERTANK`
(class version 3, including its `shapeType`/`showType` fixed-view selector) and
the `TCH_SUMPPIT` fixed-view selector, dimensions and three-view outlines. The wall/column/axis
generated base-14 fixtures decode to primitives byte-identical to the legacy
base-6 saves; the generated `TCH_TEXT` fixture decodes its exact text primitive.
Base-14 property-table and data-map entries are read and exposed through the shared
attributes channel (pending base-14 classes with populated fields become
`partial`); unsupported field/map types and unknown base-14 class versions are
refused explicitly. `TCH_WATERTANK` fixed 2D views now follow the native dumps:
rectangular plan/main-section/left-section, shapeType2 fixed views and circular
shapeType0 plan/sections match native primitive counts and coordinates
(`vendor-plugin-watertank-views.test.ts`); shapeType2 covers use kind-6 affine
horizontal-axis blocks. Spatial WaterTank uses the native 8-sided circular wall
plus leg/support prisms and the native rectangular box/hole/sleeper wireframe
(cap-triangulation diagonals are a wireframe representation boundary). `TCH_SUMPPIT`
plan/main/side fixed views match the native dumps, including cover opening/grating
lines, hole projections, pump symbol lines and water-level dimension labels;
spatial 3D emits the native downward pit box, cover face and upward hole box.
SumpPit pump blocks use fitted block references (kind 7, host measures block
extents; 2D center/bottom-center anchors and 3D center anchor) and the
water-level elevation symbols now emit native triangle/baseline/text geometry
with the two-step auto-fit scale; remaining text metric assumption is tracked by
`sumppit_water_level_dim_text_metrics_assumed`. TCH_OPENING kinds 3–7 use
dedicated native branches: kind6/7 lines+arcs and fitted 3D door/window blocks,
kind5 band window, kind4 bay-window styles 2/3/4 with side slabs and 3D glass/
frame extrusion, kind3 curved/straight-wall arc-window extrusion; remaining
pending are bay style 1, curved-wall bay 2D clipping, frame3d miter geometry,
band-window 3D side branches and generic elevation flags branches.
TCH_WALL/TCH_COLUMN native geometry is aligned for virtual walls, curved wall
sides, opening frames, fortified columns, arc columns and extrusion edges, with
pending insulation/profile/attached-wall/shell branches. TCH_SLAB/TCH_VERTSLAB
align normal orientation, holes, thickness and hole-span geometry, with pending
dispersion-unit/zero-normal/vert-slab bulge branches. TCH_PIPE aligns
diameter/config scaling, fitting trim, tube wireframes and vertical/horizontal
2D branches; TCH_FLANGE/TCH_PIPEFITTING now emit native 2D flanges/arcs and 3D
annular/tube wireframes, with pending >3-interface, non-90°/reducing and
non-default branches. TCH_PUMP now emits native kind-5 block references;
TCH_RADIATOR uses the stored centre/rotation/length/width/height rectangle and
3D box; TCH_DUCTNODE/TCH_DBHVACDUCT/TCH_DBHFITTING implement native duct node
2D/3D branches and rectangular flange/elbow wireframes, with pending round
fittings, reducer/tee/cross/offset 3D and unverified duct-node styles;
TCH_EEQUIPMENT/TCH_EFITTING emit native blocks/arm polylines and elbow
outlines/3D faces where verified, with pending tee/other 3D branches;
TCH_LINESTAIR implements native 2D treads/break/cut clipping and 3D faces,
with pending ascent/open-side/handrail child branches. TCH_VENTPIPE/TCH_DBHVACDUCT
now emit native-style mesh wireframes and expose height/section/arc fields;
legacy cipher/base-14 duct bodies remain explicit refusals.
TCH_WATERTANK real water-pump geometry now matches the native plan rectangle
and 3D shell/top-hole/sleeper edge sets (including cap diagonals and degenerate
sleepers); TCH_PIPE/TCH_DOUBLELINEPIPE now emit native valve-break/clipped
plan curves, riser open arcs, double-line offset edges and flange-trimmed 3D
tubes; TCH_CABLETRY emits native stored-edge plan geometry and U-channel/rail/
rung spatial wireframes; TCH_VERTICALSECTION emits native scale/ground/pipe/
well/table geometry and text (hatch/scale arrow/table-tail pending);
TCH_OPENING real records take the fixed last-eight handle slots and emit
native 2D block scale/label text; TCH_EFITTING gains Tee 2D and Style 0/1
elbow/tee 3D faces while HVAC elbow arcs are exact (other fitting 3D pending);
TCH_RECTSTAIR/TCH_LINESTAIR implement native child geometry, ascent/handrail
boxes and rect-stair floor/rail paths (curvemesh handrail pending); TCH_RADIATOR
plan geometry is flattened to z=0 like the native polyline. The result-frame cap
is raised to 32 MiB in both plugin and host, so large full-drawing spatial
decodes no longer fail; text/hatch/table-tail branches remain pending.
Round 5: TCH_IDENTITY now emits the native fixed title-block chart (694
primitives/123 texts); TCH_WALL legacy base-4 tail fields and real-sample 3D
face triangulation edges are aligned (2D origin-ray quirk remains pending);
TCH_STEP parses the real stepped outline and emits native plan lines/arcs plus
3D side wireframes (cap triangulation pending); TCH_WELL/TCH_WELLDIM emit native
symbol blocks, 8-side shafts and dimension baselines/text; TCH_PIPEFITTING
handles adjacent pipe endpoints, non-90/reducing/collinear branches and meter
units; TCH_EFITTING Style 2 elbow/tee 3D faces are complete; TCH_RECTSTAIR floor
0/1 handrail curvemesh is aligned; TCH_RADIATOR adds native cap diagonals; HVAC
DBHFITTING/DBHVACDUCT 2D origin-ray branches, VENTPIPE 2D/3D and AIRLETS block
references are aligned. Remaining pending includes TCH_OPENING native debug
rand() line, TCH_LINESTAIR 43f1 side split, one TCH_CABLETRY helper endpoint, TCH
SLAB/WALL_PATCH, turn/curved branches, etc.
Round 6: TCH_PIPE/TCH_DOUBLELINEPIPE add linked-pipe intersection breaks and
vertical-section meter-unit 3D; TCH_SPACE/TCH_SHEET implement native room
labels/3D faces and version-4 table geometry/text; TCH_ARROW/TCH_ELEVATION/
TCH_SYMB_SECTION align native 2D/text and suppress plan-only spatial output;
TCH_SLAB/TCH_WALL_PATCH align real 2D/3D edge sets; TCH_RAIL/TCH_HANDRAIL/
TCH_CURVEMESH align unit handles, sweeps and mesh edges; TCH_MTEXT/TCH_TEXT/
TCH_AXIS_LABEL implement native word/run splitting, extent crosses and bubble
text; TCH_AUTOSTAIR/TCH_DOUBLEMULSTAIR match generated fixtures; TCH_COLUMN
adds cap diagonals; TCH_RADIATOR diagonal orientation follows rotation quadrant.
Remaining includes wall 2D linked wall/column clipping, dimension native
geometry dump, other generated stairs, TCH_STEP cap triangulation, TCH_RAIL
slope anonymous block expansion, TCH_SHEET non-v4 branches and text metric
assumptions.
Round 7: TCH_HANDRAIL 2D stair clipping and TCH_CURVEMESH 2D/3D edge sets are
exact; TCH_RAIL slope units depend on DWG anonymous block definitions absent in
TCH frames (pending). Generated stair family now matches for SCISSORS/PARALLEL/
RECTCORNER/CORNER/CROSS/TRIANGLE/MULTI/SECT_STAIR/SECT_MSTAIR (2D/3D). TCH_STEP
cap/hole subtraction triangulation reaches exact 3D edge sets. TCH_SPACE native
polygon splitting cap triangulation is exact (3148 included). TCH_TEXT real
samples and empty texts, TCH_AXIS_LABEL bubble profiles match native positions;
TCH_STAKE/NORTHTHUMB/ERRORMSG/RUPTURE/VPIPEDIM/TRENCHFITTING/MULTILEADER spatial
handling are aligned. TCH_VERTICALSECTION adds scale arrows/labels, table tail
and the six closed hatch boundary loops (290 prims/52 texts; 240/240 segments;
nested marker pending). Misc pending: COMPOSING/
COORD/DRAWINGNAME raw-double/text layout, TRENCH and DBHEQUIPMENT 3D.
Round 8: clean neutralized (debug-global=1) comparison shows 105 segment_match/
13 mismatch; raw/origin-artifact differences resolved for pipes/openings. TCH_WALL
2D decodes six class slots and clips/extents against neighbor walls/columns; TCH_SLAB
2D trace clipping, TCH_LINESTAIR/RECTSTAIR/CABLETRY neutral 2D exact; TCH_EFITTING,
DBHFITTING and DBHVACDUCT use true neutral 2D world geometry; TCH_DIMENSION2 emits
only definition-line segments matching native DIMLINE, TCH_PIPEMULTDIM emits native
lines/ticks/text; COMPOSING/COORD/DRAWINGNAME/TRENCH/DBHEQUIPMENT aligned;
MULTILEADER upper-text anchor pending font metrics. Remaining major: TCH_RAIL slope
anonymous block faces (external DWG block table), TCH_STEP/other pending branches,
dimension style/extension offsets, MULTILEADER text anchor, and generated stair
non-default parameter branches.
Round 9: generated Section/CeilingScreen arc/EquipmentDim/DoubleLinePipeReducer/
CableDim aligned; INDEXINSIGHT/IDDOT/IDPROCESSLINE/EDGECOMP implemented
(plugin_zero cleared); TCH_TRENCH neutral 2D exact; PIPEMULTDIM remaining 2 tick
rounding segments, MULTILEADER upper-text anchor and VPIPEDIM serial suffix are
frame-external pending; PARALLELSTAIR/RECTCORNERSTAIR aggregate pending frames
aligned.
Round 10: TCH_EQUIPDIM2/FLOORPIPE/PIPECANAL zero-branch generated fixtures
match native 0 geometry (degraded/empty data early-exit branches);
TCH_PIPEMULTDIM tick intersection order and pipe endpoints align exactly;
TCH_MULTILEADER upper-text anchor and TCH_VPIPEDIM serial suffix are confirmed
frame-external (font metrics/XDATA) and stay pending. TCH_RAIL slope faces are
verified as host block-table expansion (anonymous blocks absent from TCH frames).
Round 11: clean neutral comparison has zero mismatches (133 segment_match,
28 no_geometry). Radiator wall/TEXT, community WELL 3D suppression, water-pump
DIMENSION2, MULTILEADER upper-text anchors and VPIPEDIM pipe serial XDATA are
aligned. The host now carries entity XDATA strings in an optional YADX records
frame trailer (decoded from acadrust extended data) so the plugin can resolve
PIPE-SERIAL without fabricating data; old frames parse unchanged.
Round 12: strict comparison now covers arcs, circles, bulge-expanded POLY
segments and HATCH boundaries, and it still reports zero mismatches (133
segment_match / 28 no_geometry). Column plan circles, circletext radius scale
and plan-only suppression, bulge-arc symbols (IDDOT/CABLEDIM/EQUIPMENTDIM/
CEILINGSCREEN/INDEXINSIGHT), and vertical-section hatch boundary loops are
aligned; no pending/approx diagnostics remain in the final comparison.
The T30 symb-with-text base version 4 is read by the base-14 symbol reader;
`TCH_EQUIPMENTDIM` and `TCH_EQUIPDIM2` decode their class-version-2 / 3 field
layouts (two points, labels, dimensions) and emit the base dimension polyline
(`equipmentdim_leader_approx` / `equipdim2_dimension_line_only`). Native
leader circles, text metrics and remaining dimension decorations stay explicit
approximations.
The shared equipment base (shared pipe-node base + label-style mode-0 doubles +
version-2 equipment fields) is decoded for `TCH_FAN`, `TCH_FANCOIL` and
`TCH_WATERALLOT`; the default fixtures carry no block handle (no display), while
block2d rendering uses stored sizes as unit-extent scales and flags the
assumption.

Current verification (2026-12-18): the vendor test suite **753 passed**; the
pending inventory is tracked in docs/pending.md and checked by
vendor-plugin-registry.test.ts. The generated fixtures are not real samples and
do not count as real-sample evidence.
