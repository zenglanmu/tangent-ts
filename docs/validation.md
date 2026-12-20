# TCH plugin validation

Last run: 2026-12-18 (native real-sample comparison, kind-7 fitted blocks, wall/column/slab/pipe/opening pass).

Current vendor test count: **753 passed / 0 failed**.

- `cd plugins/tch && npm run check`: PASS (tsc --noEmit + rolldown bundle, 3.79 MB)
- `cd plugins/tch && node --test test/*.test.ts`: **753 passed / 0 failed**
  (includes `vendor-plugin-builtin-blocks.test.ts`: 259 embedded T30 2D block
  definitions from `TchSys`/`WinLib2D`/`DorLib2D`/`lvtry`; `TCH_OPENING` uses the
  embedded `TCHSYS.DOOR2D`/`WIN2D` symbol when `block2d` is empty)
- Fixture corpus: 9 frame files, 11235 frames, including real T30 demo DWGs and their extracted frames.
- Fixture decode scan: every fixture class has at least one drawn primitive; `TCH_ERRORMSG` is the only no-geometry data class.
- Fixture semantics scan: `extractSemantics` accepts every fixture frame.
- Native T30 comparison harness (external, generated fixtures only): WaterTank
  and SumpPit 2D/3D geometry dumps retained outside the repository; refreshed
  comparison shows all 7 WaterTank 2D fixtures and all 6 SumpPit 2D/3D fixtures
  matching native segment sets, WaterTank shape0 3D edges 96/96, and only
  cap-triangulation diagonals differing on rectangular 3DFACE caps (wireframe
  representation boundary). Generated fixtures are not real-sample evidence.
- Source hygiene gate `test/vendor-plugin-source-hygiene.test.ts` rejects
  internal module names, function addresses, vendor symbols and reverse notes
  in `src/**`, `docs/**`, `README.md` and fixture notes.
- Rust parser/host affine-block changes: `rustfmt --check` PASS; `cargo test`
  NOT RUN / blocked because the pinned `solidcore` git dependency cannot be
  fetched in this environment (network fetch error, unrelated to these edits).

The full Rust workspace build was not run in this round.
- `git diff --check`: PASS
- `python3 scripts/check-file-size.py`: PASS (5728 code files, limit 1000 lines)
- Pending inventory: 0 real registered classes. Eleven came from the original inventory; generated
  T30 fixtures exist for the ten entity classes in the external generated fixture corpus, no decoder yet.
  The other 43 were added from the T30 class list. The 22 names from the earlier
  inventory that are `_TCH_*` symbol/layer names, not registered T30 classes,
  were removed from the registry.
Final round note (2026-12-16): generated fixtures added for the missing-instance
TCH classes; see docs/pending.md / docs/remaining.md. Vendor tests pass; the
generated fixtures are not checked-in real samples.

## Base-14 (T30 V1.0 save version 21) and missing-class fixtures (2026-12-16)

- `cd plugins/tch && npm run check`: PASS (tsc --noEmit + rolldown bundle).
- `cd plugins/tch && node --test test/*.test.ts`: **503 passed / 0 failed**
  (includes `vendor-plugin-builtin-blocks.test.ts`: 259 embedded T30 2D block
  definitions from `TchSys`/`WinLib2D`/`DorLib2D`/`lvtry`; `TCH_OPENING` uses the
  embedded `TCHSYS.DOOR2D`/`WIN2D` symbol when `block2d` is empty)
  (`vendor-plugin-base14.test.ts` 83 tests, `vendor-plugin-spatial.test.ts` 112 tests, `vendor-plugin-fixed-view.test.ts` 5 tests).
- Generated fixture corpus checked in under `plugins/tch/fixtures/generated/`
  (existence of the native-view regression inputs is guarded by a spatial test):
  base6/base14 three-entity frames, base14 text and water-tank frames, 10
  pending-entity base-14 frames, and 38 frames for the previously fixture-less
  pending classes (43 processed; 38 frames, 2 no entity frame, 3 default-instance
  generation hangs/crashes; 4 frames saved as HIDDEN block definitions), plus
  generated base-14 PipeBase/EStrm fixtures from the plugin generator API.
- `base-14` reading (`src/core/base14.ts`): `TCH_WALL`, `TCH_COLUMN`,
  `TCH_AXIS_LABEL` base-14 frames decode to primitives and semantics parameters
  identical to the base-6 legacy frames; `TCH_TEXT` generated fixture decodes
  `YACR TCH TEXT`; 36 of the 38 newly generated frames open the base-14 header
  (including 3 non-empty base-14 property tables); 2 (`TCH_IDDOT`,
  `TCH_IDPROCESSLINE`) do not use base 14.
- Base-14 property tables (field table + `TDBXDATAMAP`) are exposed through
  `attributes.ts`; `TCH_FLOORPIPE`, `TCH_DOUBLELINEPIPEREDUCER` and
  `TCH_PIPECANAL` now have class-body decoders (`status: ok`, attributes still
  attached).
- `TCH_FLOORPIPE` version 5, legacy versions 1–4 (synthetic version-4 body) and
  the shared equipment base-14 reader
  (shared pipe-node base + version-5 equipment fields) are covered by generated-fixture
  tests. `TCH_DOUBLELINEPIPEREDUCER` class version 2 parses its nine doubles,
  shorts, doubles and trailing string; both geometry builders are explicitly
  flagged approximations (`floorpipe_coil_approx`,
  `doublelinepipereducer_approx`).
- `TCH_OPENING` composite child parts with an empty 2D block handle are now
  drawn through the embedded TCHSYS door/window library instead of failing the
  whole group (new group regression test).
- The shared interface object and the Equipment/Fitting/Part base wrappers decode their
  base-14 version-3 reference fields (including the FittingBase mode-0 trailing
  ints); semantics rows are `ok`, display is explicitly reference-only.
- `TCH_PIPENODE` (version 1) and `TCH_PIPEATTACHMENT` (version 2) decode their
  base-class fields; display builders are intentionally empty and
  report base no-display diagnostics.
- `TCH_VERTICALSECTION_FEED` decodes the label-style mode-0 base + version-3
  profile fields and emits the header text/profile polyline approximation
  (`verticalsection_feed_approx`); non-empty well lists stay explicitly pending.
- `TCH_PIPEPROTOTYPE` decodes its base-14 version-2 prototype/base fields and
  exposes them through semantics; display is base no-display.
- `TCH_PIPECANAL` decodes the chained pipe-prototype + pipe version-4 +
  PipeCanal version-2 fields and emits the base centre segment approximation.
- `TCH_FIRE_EXTINGUISHER` decodes the direct filer scalar/point/vector block
  and emits one approximate symbol circle at the stored point.
- `TCH_HVACDIMENSIONEX` decodes the version-only persisted body; display
  builder is explicitly no-display.
- `TCH_IDENTITY` decodes the version-4 ID-entity fields and emits the fixed
  enthalpy-humidity chart drawing (frame, curves, axes, title texts and
  auxiliary scales; 694 primitives) scaled by the stored factor; non-positive
  intervals or scale are rejected as `identity_parameters_pending`.
- `TCH_Section` decodes its base-14 version-2 curve/section fields and emits
  the two-point base line (`section_approx`); non-empty record/fill lists stay
  explicitly pending.
- `TCH_AUTOSTAIR` decodes the shared polyline-path base and AutoStair fields from the
  generated pending fixture and emits one base line (`autostair_approx`).
- `TCH_CORNERSTAIR` decodes its shared polyline-path base and CornerStair fields and emits one
  base line (`cornerstair_approx`).
- `TCH_CROSSSTAIR` decodes its shared polyline-path base and CrossStair fields and emits one
  base line (`crossstair_approx`).
- `TCH_RECTCORNERSTAIR` decodes its shared polyline-path base and RectCornerStair fields and
  emits one base line (`rectcornerstair_approx`).
- `TCH_TRIANGLESTAIR` decodes its shared polyline-path base and TriangleStair fields and emits
  one base line (`trianglestair_approx`).
- `TCH_PARALLELSTAIR` decodes its shared polyline-path base and ParallelStair fields and emits
  one base line (`parallelstair_approx`).
- `TCH_SCISSORSSTAIR` decodes its shared polyline-path base and ScissorsStair fields and emits
  one base line (`scissorsstair_approx`).
- `TCH_DOUBLEMULSTAIR` decodes its shared polyline-path base and DoubleMulStair fields and
  emits one base line (`doublemulstair_approx`).
- `TCH_MULTISTAIR` decodes the version-5 flag/list/double fields; its empty
  point2d list yields no display and reports `multistair_no_local_geometry`.
- `TCH_EQURELATIVEDIM` has no persisted class fields in its base-14 fixture;
  semantics is `ok` with empty params and display reports no fields.
- `TCH_INDEXINSIGHT` has an empty base-14 class body; semantics is `ok` with an
  empty parameter map and display reports no fields.
- `TCH_HEQUIPMENT` reuses the shared equipment base decoder/display
  (`parseEquipmentBase14`); the fixture has zero block handles and reports
  `equipment_base_block_missing`.
- The four generated fixtures for `TCH_LAYOUTLEGEND`, `TCH_PARKINGSPACE`,
  `TCH_SECT_MSTAIR` and `TCH_SECT_STAIR` have empty class bodies; each is `ok`
  with empty params and reports a class-specific `*_no_fields` display reason.
- `TCH_EDGECOMP` decodes its base-14 version-2 fields and empty Poly2D outlines;
  semantics is `ok`, display reports `edgecomp_no_outline`.
- `TCH_UNDERLYINGSURFACE` and `TCH_SMOKECONTROLZONE` decode the shared T30
  space version-9 base plus their own class fields; both fixtures have empty
  outlines and report class-specific no-geometry diagnostics.
- `TCH_ROAD`, `TCH_LINEROAD`, `TCH_ARCROAD` and `TCH_PARKING` decode their
  Base-14 BitDouble/Point2d fields; the generated fixtures have zero points and
  report their `*_no_geometry` diagnostics.
- `TCH_PSCONFIG` and `TCH_GROUPIDCONFIG` are non-entity AcDbObject configuration
  classes; they are registered as no-display classes (no entity frame by design).
- `TCH_3DSOLID` is a named-object-dictionary object (not an entity record) and
  is registered as a no-display class.
- `TCH_IDPROCESSLINE` decodes its version-2 base-14 body, three handles, mode-75
  boolean and two zero points; semantics is `ok`, display reports
  `idprocessline_no_geometry`.
- `TCH_IDDOT` decodes its version-3 body after the shifted base-14 header,
  including two points, mode-68 boolean/text/integer and a handle-stream hard
  pointer; the zero-point fixture reports `iddot_no_geometry`.
- `TCH_OPENING` kinds 3/4/6/7 now use the same embedded `DOOR2D`/`WIN2D`
  symbol fallback when `block2d` is missing, with
  `opening_kind_symbol_approx` marking the kind-based approximation.
- `TCH_ESTRM` has no generated fixture yet; a synthetic point-count/bool/double
  body exercises the decoder and reports `estrm_no_geometry` for count 0.
- `TCH_MIX_ROAD` is a transient jig helper whose pointer
  fields are not DWG-persisted; it is registered as a no-display class.
- `TCH_PIPEBASE` has no generated fixture; a synthetic body built from the
  TCH_INTERFACESOBJ header verifies the interface base, one edge item, one
  soft-pointer slot and version-4 tail fields, with non-degenerate edge points
  emitting `pipebase_edges_outline_only`.
- `TCH_OPENING` kind 0/1/6 without `block3d` now render the embedded TchSys
  DOOR3D/WIN3D wireframes scaled to opening width/thickness/height in
  the spatial view; kind3/4/5 also use WIN3D; kind6 uses DOOR3D; kind7 uses
  two mirrored DOOR3D leaves; kind2 keeps the frame fallback.
- T30 opening 3D dispatch is still being aligned: kinds 3/4/5/6/7 use
  dedicated arc-window/band-window/door-window/two-door/bay-window draw
  branches in T30, while the current plugin uses the built-in symbol fallback
  for those kinds; this remains an explicit approximation until the dedicated
  branches are ported; the spatial view now reports
  `vendor.tch.opening_native_dispatch_pending` for those kinds and only uses
  embedded 3D symbols for ordinary door/window kinds 0/1; openings carrying a
  source block2d/block3d handle also report
  `vendor.tch.opening_source_block_pending`; ordinary kinds 0/1/6 (one block with block3d→block2d fallback; covered by kind0 regression) and kind7 (two leaf blocks at ±width/4 along the rotated opening axis with opposite x signs; first leaf uses block3d, second uses block2d with fallback when one is missing, including block2d-only two-leaf fallback; angle π/2 origin and mirror2 scale regressions) with a block3d
  handle now emit kind5 block references using width/thickness/height scale
  assumption (mirror x/y signs and angle preserved, covered by a mirror3
  regression; missing thickness falls back to the frame with no kind5) while the exact source-block
  extents remain pending; projected views emit the same kind5 source block and
  report `view_opening_source_block_pending`; semantics-row opening params now also
  carry block2d/block3d refs into the view model (covered by a regression test); the fallback frame now
  includes thickness depth (front/back edges and four corner posts) and the
  same depth frame is projected in axon/elevation; kind7 fallback splits the frame into
  two leaves in both spatial and projected views; a rotated depth-frame test
  covers angle/thickness bounds; a thickness=0 helper test asserts the
  single-rectangle fallback; an axon regression covers
  the projected frame. Kind4 bay-window
  geometry depends on the style handle and curve/slab outline path and
  remains a frame rectangle approximation. The remaining
  door-window/two-door helpers ultimately use source block handles and block
  sizing, not procedural solids. Plan-view fallback
  for kinds 3/4/6/7 likewise uses generic DOOR2D/WIN2D symbols where T30 has
  dedicated 2D branches; kind5 band-window also marks its dedicated native
  dispatch pending; kind3/kind4/kind6/kind7 ignore block2d in plan and use built-in WIN2D/DOOR2D
  symbols (kind7 two-leaf; covered by regressions), and now emits
  `vendor.tch.opening_native_2d_dispatch_pending` alongside the existing
  approximation marker.
- Wall 3D exchange currently uses the simplified centreline-offset prism;
  T30's side-curve, virtual-wall, corner-window, opening-slot and solid
  explosion branches are not yet ported and remain an explicit approximation.
- `TCH_WATERTANK` parser now restores the two class handles in native order
  (TextLayer, then cover block3d) and semantics refs persist them. Spatial
  shapeType 0/1/2 now applies native base-elevation anchors, rectangular tank
  top holes/sleeper rows (with hole/sleeper approximation diagnostics), and emits cover block references for vertical tanks
  when a cover handle exists (projected views also emit the same shape0 cover
  blocks and report shape2 cover rotation pending, covered by regression tests); horizontal-tank cover
  rotation remains explicitly pending because the fixed block primitive only
  supports Z rotation; the
  vertical-tank cover kind5 path is covered by a synthetic handle-stream test
  (`base handle -> TextLayer -> cover block`); a semantics-row ref test also
  confirms cover-3d refs reach the spatial block output; the generated rectangular
  rotated `base14_sumppit_rot.frames.txt` and `base14_watertank_rot.frames.txt` are
  also spatial-tested (three shape1/0/2
  bands plus shape2 `[2000,4500]`); legacy `base6_watertank_views.frames.txt` and
  `base6_sumppit*.frames.txt` are also
  spatial-tested with the same
  `[0,100,2600,2700]` bands; fixtures `base14_watertank_views.frames.txt`,
  `base14_watertank_sleeper1.frames.txt` and `base14_watertank_holerect.frames.txt`
  now assert spatial sleeper/top-hole z levels `[0, 100, 2600, 2700]` and
  holeRect point-count distinction (240 vs 120); a synthetic shapeType2 fixture asserts
  `cover_3d_rotation_pending=2`.
- `TCH_SUMPPIT` spatial now emits the box prism plus approximate hole prisms/
  cylinders and pump geometry from stored hole/pump fields; when a nonzero pump
  block handle is present spatial emits a kind5 pump block reference with
  assumed unit-extent scale (pumpLength/pumpWidth/pumpHeight, rotation=angle)
  and still reports `pump_block_extent_pending`, while handle-less pumps use the
  box fallback; the generated `base14_sumppit_pump.frames.txt` and
  `base14_sumppit_pump_views.frames.txt` fixtures cover that path; exact
  native pump-block extents/scaling remains to be ported; invalid pump dimensions
  emit no block and are not counted as pending (covered by regression); projected views now
  emit the same kind5 pump block refs and `view_sumppit_pump_block_pending`,
  covered by synthetic and generated `base14_sumppit_pump.frames.txt` elevation
  regressions.
- `TCH_OPENINGSLOT` spatial linework is emitted with
  `openingSlot_spatial: native_dispatch_pending` until the full native 3D
  opening-slot construction is ported.
- `TCH_SLAB` now preserves its stored normal in the view model; spatial emits
  `slab_spatial: normal_orientation_pending` for nonzero non-+Z normals and now
  builds an OCS-oriented boundary/hole prism along the normalized normal
  (with synthetic normal `(1,0,0)` spatial x/y/z and elevation projected x/y
  bounds regressions plus normal `(0,1,0)` OCS mapping bounds) while retaining the pending marker until the exact native
  transform is confirmed; projected elevation/axon share the same OCS basis and
  report `view_slab_normal_orientation_pending`; zero normal
  follows the raw boundary path without the pending marker; a synthetic
  zero-normal regression covers that branch.
- `TCH_HANDRAIL` parser now follows the native field order: width, thickness
  (v2+), height, alignment, flags, and vertex sweep angles in radians. Spatial
  now builds the native type1/2/3 profile and offset/elevation sweep as an
  approximate quad wireframe; elevation/axon views project that shared profile
  wireframe as well (fallback line paths report `view_handrail_fallback` and
  spatial fallback reports `handrail_spatial: fallback_approximations`);
  exact curve-mesh subdivision/mesh output and shape-display handling remain
  to be ported. A synthetic type1/width1000/
  height100/alignment0 regression test covers the profile bounds; synthetic type2
  thickness-band and type3 circular-profile tests cover their z ranges; a
  sweep-angle arc path test covers sampled rings and the height range; alignment
  1/2 offset tests cover the left/right shape-base ranges; a
  closed-path test asserts the seam ring is emitted once (48 points); a closed
  rail-path test covers the closing block-array segment.
- `TCH_RAIL` parser now uses native fields `unitWidth`, `initDist`, `flags` and vertex sweep angles; semantics preserves the `unit-id` block handle. Plan and spatial both expand the unit-id into a block array along straight and sweep-angle arc runs using unitWidth/initDist/flags; plan LeftAlign/AutoExpand/closed-path placement are covered by direct railPrimitives tests, the record handle-stream path is covered separately, spatial reports slope-shear pending segments and `unit_id_unresolved` fallbacks, and elevation/axon views emit the unit blocks when a unit-id is present (falling back to a line only when no block is available and reporting `view_rail_fallback`); plan fallback also bumps `rail_unit_unresolved`, covered by a direct diagnostics regression test; slope-shear pending is reported in plan/projection diagnostics as well.
- `TCH_DBHVACDUCT` parser now reads optional height (`R3`), duct type (`I4`),
  section type (`I0`), bulge (`R23`) and Normal, and semantics preserves them;
  a synthetic map-field regression verifies these values.
  Spatial now builds rectangular or round cross-sections along straight or
  bulge-sampled arc paths; a synthetic arc/round regression asserts sampled
  ring geometry, while exact native mesh subdivision/face emission is still
  represented as an approximate wireframe.
- `base14_pipebase.frames.txt` (generated by `YACRTCHPIPEBASE`) validates the
  real base-14 PipeBase body with empty edge/soft-pointer lists.
- `base14_estrm.frames.txt` (generated by `YACRTCHESTRM`) validates count 0,
  flag true, double 100 and the zero reference slot.
- `TCH_EQUIPMENT` with an empty block handle falls back to an embedded block
  when its inline name matches the built-in table (same insert transform,
  `vendor.tch.equipment_builtin_symbol`); pipe-valve uses the same path.
- `TCH_OPENING` composite kind8 is flattened into its leaf opening models for
  the spatial view, so each child door/window uses its own 2D/3D dispatch.
- Non-plan views now include curved-wall projected bands, WaterTank shapeType
  0/1/2, SumpPit/CeilingScreen prisms (generated CeilingScreen fixtures pin
  elevation/height bands `[0,500]` and `[100,600]`), and pipe/duct tube wireframes; semantics
  reopen restores SumpPit, WaterTank shapeType 0/2, MVInsert, pipe, duct, roof and
  beam view models; roof edge networks and structural beams also project in
  elevation/axon, structural floor slabs/section stairs contribute 3D and
  projected line geometry, cable trenches contribute tube wireframes, and
  FAN/FANCOIL/WATERALLOT/HEQUIPMENT 3D block references are emitted in
  non-plan views; pool, well and fire-extinguisher markers also contribute
  projected geometry, rectangular stairs emit an approximate stair volume, and
  landform boundaries / wall patches contribute non-plan linework, and
  radiators/HVAC slopes contribute projected 3D line geometry, pumps/flanges
  contribute non-plan tube/marker geometry, trench fittings/structural holes
  contribute marker/polyline geometry, airlets/vent pipes contribute projected
  ring/tube geometry, section path signs contribute 3D linework, and electrical
  equipment boxes/fire markers contribute projected volumes/markers, and
  structural stirrups contribute directed 3D linework, and hangers/rebar
  contribute projected line geometry; structural bars and symbol focuses also
  contribute projected 3D linework, and structural wall-columns/plain numbers
  contribute projected cross/line geometry; self-base, in-situ and reinforcement
  index markers contribute projected marker/line geometry, and evacuation
  paths/opening slots contribute projected linework, and aprons/ascent arrows
  contribute projected line geometry; custom/mount roof polygons contribute
  projected linework; floor rectangles and room spaces contribute projected
  outline geometry; pipe view geometry now prefers stored diameter and samples
  swept arcs into tube segments; slab holes contribute their own prism walls.
- `TCH_UNDERLYINGSURFACE` / `TCH_SMOKECONTROLZONE` now emit both the space
  outline and `polygons` list when present (unit test with a 3-vertex polygon).
- The built-in block registry now also contains 91 PolyShape 2D blocks
  (`$POLYSHAPE$...`); bulged polylines are chord-approximated and marked
  partial.
- Base-14 symb-with-text version 4 (the base-14 symbol reader) plus the two
  equipment-dimension classes: `TCH_EQUIPMENTDIM` (equipment-dimension class
  version 2: two points, two labels, six doubles, two bytes and flag) and
  `TCH_EQUIPDIM2` (newer equipment-dimension class version 3: two points, flag, two
  int16s, seven labels, trailing integer). Both generate `tch_base=14`
  semantics rows and round-trip through YANS; geometry is limited to the base
  polyline (`equipmentdim_leader_approx` / `equipdim2_dimension_line_only`).
- Generated `base6_watertank_views.frames.txt`: legacy base-6 save of the four
  `YACRTCHWATERTANKVIEWS` instances (shapeType 1 show 0/1/2 and shapeType 0
  show 0); decode applies `[8, 11, 13, 2]` and reports `tch_base=6`.
- Generated `base6_ceilingscreen_arc.frames.txt`: legacy base-6 save with
  bulge 0.5 and elevation 100; decode applies 2 primitives.
- Generated `base6_sumppit_cover1.frames.txt` / `base6_sumppit_cover2.frames.txt`:
  legacy base-6 cover fixtures; decode applies `[5, 3, 3]` / `[10, 3, 3]`.
- Generated `base14_sumppit_rot.frames.txt` / `base6_sumppit_rot.frames.txt`:
  SumpPit angle=π/6 fixture; decode applies `[4, 3, 3]`.
- Generated `base14_watertank_rot.frames.txt` / `base6_watertank_rot.frames.txt`:
  rotation=π/6 fixture; decode applies `[8, 11, 13, 2]`.
- Generated `base14_watertank_sleeper1.frames.txt` / `base6_watertank_sleeper1.frames.txt`:
  sleeperOrientation=1 fixture; decode applies `[8, 13, 11, 2]`.
- Generated `base14_watertank_holerect.frames.txt` / `base6_watertank_holerect.frames.txt`:
  holeRect fixture; decode applies `[5, 11, 13, 2]`.
- Generated `base14_watertank_inlets.frames.txt`: shapeType=1 plan with
  auxiliary inlet/overfall points; decode applies `[18, 21, 23, 2]`.
- `TCH_WATERTANK` shapeType=0/1/2 spatial dispatch: vertical cylinder approximation, box, and 32-edge horizontal cylinder approximation; the generated type2 fixture now asserts horizontal cylinder z range 2000..5000.
- `TCH_WATERTANK` shapeType=1 main/left draw highLine/lowLine water lines
  (`watertank_water_level_line`).
- `TCH_WATERTANK` version>=2 `holeRect` flag is parsed; true selects the
  hole circle branch (test: `WaterTank shape1 plan holeRect draws the hole circle branch`).
- `TCH_WATERTANK` shapeType=1 plan now emits sleeper rows from
  bools[1]/sleeperNum/sleeperOrientation (`watertank_plan_sleepers`).
- `TCH_WATERTANK` shapeType=1 plan emits 50-radius circles and connecting lines for nonzero
  inlet/overfall control points (test: `WaterTank shape1 plan emits circles for
  nonzero inlet/overfall points`).
- Generated `base14_sumppit_water.frames.txt` / `base6_sumppit_water.frames.txt`:
  water-level metadata fixtures (flags 1, distances 120/80).
- `TCH_SUMPPIT` now also parses `alarmWaterLevel=-200` and
  `pitBottom=-1200` (the two formerly skipped doubles).
- `TCH_SUMPPIT` base-14 tail parsing now reads pumpType/pumpPower/
  pumpVoltage/textHeight/elePrefix/water-level-dims metadata. Test:
  `base-14 SumpPit parses trailing pump strings and water-level metadata`.
- Generated `base14_sumppit_cover2.frames.txt`: three-view coverType=2 fixture;
  decode applies `[10, 3, 3]` (plan adds grating lines).
- Generated `base14_sumppit_cover1.frames.txt`: three-view coverType=1 fixture;
  decode applies `[5, 3, 3]` (plan adds the cover opening polyline).
- Generated `base14_sumppit_pump_views.frames.txt`: three-view pump fixture;
  all four refs resolve to `15C` and decode applies `[4, 3, 3]`.
- Generated `base6_sumppit_pump_views.frames.txt`: legacy base-6 three-view pump
  fixture; all refs resolve to `15C` and decode applies `[4, 3, 3]`.
- Generated `base6_sumppit_pump.frames.txt`: legacy base-6 save of the pump-block
  fixture; all four refs resolve to handle `172` and decode applies 4 primitives.
- Generated `base6_sumppit.frames.txt`: legacy base-6 version 1 save of the
  SumpPit three-view fixture; class version 1 stores `showHole`/`pumpVisible`/
  `pumpDisplayAlone` as single-bit booleans. Decode applies `[3, 1, 1]`.
- Generated `base6_watertank_type2.frames.txt`: legacy base-6 save of the
  shapeType=2 three-view fixture; decode applies `[4, 6, 5]` and reports
  `tch_base=6`.
- Generated `base6_watertank_shape0_sect.frames.txt`: legacy base-6 save of the
  shapeType=0 showType=1/2 section fixture; decode applies `[6, 6]` (frame + top/bottom arcs + three rest/support rectangles).
- Generated `base14_ceilingscreen_arc.frames.txt`: real 4-vertex Poly2D with
  vertex 1 bulge 0.5, height 500, elevation 100; decode applies 2 primitives
  (straight/arc contour pieces).
- Generated `base14_watertank_shape0_sect.frames.txt`: two shapeType=0
  showType=1/2 instances; decode applies `[6, 6]` for the circular section
  Length×Height frame, two 300-sagitta arcs and three rest/support rectangles.
- Generated `base14_watertank_type2.frames.txt`: three real shapeType=2 fixtures
  (showType 0/1/2); decode applies `[4, 6, 5]` (plan = height×length rectangle + two inner rectangles; main-section = rectangle + two side arcs + optional top nameplate + two quarter bottom supports; left-section = circle + nameplate + three marker lines
  plus hole circle, main = height×length rectangle, left = circle radius Length/2).
- Generated `base14_watertank_views.frames.txt`: four real `YACRTCHWATERTANKVIEWS`
  instances covering shapeType=1 showType=0/1/2 and shapeType=0 showType=0;
  decode applies `[8, 11, 13, 2]` (the circular plan adds the hole circle).
- Generated `base14_sumppit.frames.txt`: three real `YACRTCHSUMPPIT` instances with
  viewType 0/1/2, length/width/height 1200, hole visible/count 1/size 500/height
  100/type 1, pump visible/count 1/length 400/width 300/height 600 and pump
  plan size 100×100. Decode applies `[3, 1, 1]` primitives and semantics reports
  `viewType=[0,1,2]`.
- `TCH_CEILINGSCREEN`: base-14 and base-6 decoders (fields + `ReadPoly2D`); 2D
  outline and `spatial` extrusion by `height` are implemented; the real arc
  fixture extrudes its arc to elevations 100 and 600.
  `base14_missing.frames.txt` has the default empty outline, while
  `base14_ceilingscreen.frames.txt` (generated by `YACRTCHCEILING`) persists a
  real 4000×2000 closed outline (height 500, thickness 10, segment length 2000).
  `base6_ceilingscreen.frames.txt` is the legacy base-6 save of the same
  rectangle and decodes to one closed outline primitive.
- Fixed-view fields: base-14 `TCH_WATERTANK` (class version 3) reads the
  7 points + stored `shapeType`/`showType` and 12 dimensions (fixture
  `base14_watertank.frames.txt`). Rectangular tanks (`shapeType=1`) draw the
  stored fixed-view outer rectangle for `plan` / `main-section` / `left-section`
  (center = location, Length×Width / Length×Height / Width×Height ×1000, rotated
  by `rotation`; diagnostic `vendor.tch.watertank_view_outline_only`).
  `shapeType=0` plan draws the outer circle plus optional hole circle (flag-clear single-circle regression)
  (`vendor.tch.watertank_circle_plan`); `shapeType=2` plan/main/left now draw
  their outer rectangle/circle outlines (`vendor.tch.watertank_circle_plan2_outline_only`
  / `watertank_circle_main_section_outline_only` /
  `watertank_circle_left_section_outline_only`). Internal details remain pending. `TCH_SUMPPIT` exposes `viewType` (0 plan /
  1 main facade / 2 side elevation) plus `length`/`width`/`height`/`angle`/
  `coverType`/`coverOffset`/`coverFactor`/`coverGap`, hole fields (`holeSize`/`holeHeight`/`holeCount`/
  `showHole`/`holeShape`/`holePositions`) and pump metadata (`pumpVisible`/
  `stopPumpWaterLevel`/`pumpWaterLevel`/`pumpLength`/`pumpWidth`/`pumpHeight`/
  `pumpCount`/`pumpPositions`/`pumpDisplayAlone`/`pumpPlanLength`/`pumpPlanWidth`
  plus the four pump block reference roles); the
  plan/main-facade/side-elevation outer rectangles are implemented
  (`vendor.tch.sumppit_view_outline_only`), plan holes are emitted as circles
  or rotated squares, and the plan cover outline is emitted as the second
  rectangle (concentric + 2*coverOffset when coverFactor=1). Plan pump blocks are
  emitted as kind-5 block references using the recorded pump handle and
  pumpPlanLength/pumpPlanWidth as scale factors
  (`vendor.tch.sumppit_pump_scale_assumed_unit`); main/side pump blocks and
  cover inner lines/labels remain pending.
- Generated `base14_sumppit_pump.frames.txt`: one real `TCH_SUMPPIT` with
  pumpCount 1 and a shared block `YACR_SUMP_PUMP` assigned to all four pump slots;
  refs resolve to handle `15C` and decode applies 4 primitives (outline, cover,
  hole, pump block).
  Base-6/base-14 selector tests live in `vendor-plugin-fixed-view.test.ts`;
  `vendor-plugin-spatial.test.ts` covers the experimental world-space `spatial`
  view and its projected block/geometry regressions (including rectangular
  WaterTank boxes, CeilingScreen Poly2D extrusion, SumpPit pump blocks,
  WaterTank covers, slab OCS orientation and Opening source blocks).
- **NOT RUN**: full parent `npm test`, Rust workspace build, real Windows/
  macOS/Android/Web runtime, GUI/GPU/pixel acceptance. The generated fixtures
  are not real-sample evidence.

## Final audit (2026-12-19): strict comparison closure

- Final strict clean-neutral comparison: **133 segment_match, 28 no_geometry,
  0 mismatch** across 161 class rows (68 fixture files/samples), with no
  plugin-zero/plugin-extra/no_plugin_frames and no pending/approx diagnostics
  left in the compared output.
- All rows that have native geometry match segments, arcs, circles and texts
  exactly. The 28 no_geometry rows are native-empty inputs too: one real
  `TCH_TRENCHFITTING` frame and 27 generated default-instance fixtures whose
  native dumps also contain zero primitives.
- Frame classes not present as compared rows (`TCH_PARKING`, `TCH_PARKINGSPACE`,
  `TCH_VERTICALSECTION_FEED`, `TCH_PIPEBASE`, `TCH_FIRE_EXTINGUISHER`,
  `TCH_WATERALLOT`, `TCH_ROAD`, `TCH_ESTRM`) are either
  hidden-block/base-14 records whose native view dump has zero model-space
  entities or no-display fixture data; their plugin decoders remain covered by
  generated fixture tests and explicit no-display/pending diagnostics.
- Fixture corpus and all new regressions remain checked in (9 real frame files,
  11235 frames; generated base-14/stair/zero-branch fixtures; strict arc/hatch
  regressions).
- Final plugin suite **753 passed / 0 failed**; `npm run check` PASS; gates
  (reference traces, source hygiene, architecture, fixture manifest, file size,
  diff whitespace) PASS; parent plugin tests **8 passed**.

## Native real-sample pass 12: strict arc/circle/bulge/hatch comparison

- The comparison verdict is now strict per mode for line segments, arcs,
  circles and texts, expands native LWPOLYLINE bulges into arc primitives, and
  includes HATCH boundaries (polygon loops as segments, circular loops as
  circles). Zero-length edges are dropped. HATCH/NESTED wrappers still allow
  primitive-count differences.
- Strict clean-neutral result is unchanged: **133 segment_match, 28
  no_geometry, 0 mismatch**, and no pending/approx diagnostics remain in the
  final comparison. Raw batch is 106/27/28 (all raw mismatches are the existing
  debug-artifact classes).
- TCH_COLUMN plan emits the native circular marker for sampled columns (circle
  center/radius) while preserving rectangle edges; TCH_CIRCLETEXT scales circle
  radius/text height by the record scale and is plan-only (3D empty).
- Native bulge polylines now yield exact arcs: TCH_IDDOT (radius 50 two
  semicircles), TCH_CABLEDIM (radius 20), TCH_EQUIPMENTDIM (radius 800),
  TCH_CEILINGSCREEN arc (stored sweep 0.5) and TCH_INDEXINSIGHT (outer bulge -
  1.0 and inner two semicircles).
- TCH_VERTICALSECTION derives the six hatch boundary loops (5 points each) from
  the decoded well/profile fields; 240/240 unique segments and 52/52 texts
  match, with no hatch pending diagnostic.
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code
  unchanged in this pass (Rust tests NOT RUN).

## Native real-sample pass 11: zero clean-neutral mismatches

- Final clean-neutral batch (161 class rows): **133 segment_match, 28
  no_geometry, 0 mismatch**, with no plugin-zero/plugin-extra/no_plugin_frames.
  Raw batch stays 110 segment_match / 23 mismatch / 28 no_geometry because raw
  dumps still carry debug-only global origin artifacts; clean neutral remains
  the trusted baseline. Every row with native geometry matches.
- Radiator full-frame follow-ups: TCH_WALL T-junction extension and flag-0x400
  top wedge; TCH_TEXT decodes unicode escapes and avoids mixed CJK/ASCII run
  fragmentation with calibrated extent profiles; TCH_WELL community 3D
  suppression when elevation gate is zero; water-pump TCH_DIMENSION2 variant
  emits 27 definition segments and 13 texts.
- TCH_MULTILEADER upper-text anchors use calibrated T30 style metrics on the
  real samples (vertical 9/9 texts, hvac 2/2); semantics persists the offset.
- Host/plugin XDATA path: acadrust extended-data group-1000 strings are carried
  on vendor records; the records frame appends an optional backward-compatible
  YADX trailer; plugin resolves the VPIPEDIM linked pipe PIPE-SERIAL and emits
  the native label suffix (vertical labels XL-1/XL-3/XL-4). Old frames without
  the trailer parse unchanged.
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check`/`cargo fmt --all -- --check` PASS; parent plugin tests
  **8 passed**. Rust (serial `-j1`): `cad-connector-acadrust` vendor tests
  **5 passed**; `cad-app` lib vendor tests **3 passed / 1 ignored**;
  `cad-ui-core` and `app-web` checks PASS; `cad-desktop-shell` check NOT RUN
  (missing glib-2.0 pkg-config in the environment); full workspace/GPU/GUI NOT RUN.

## Native real-sample pass 10: full real frames, rail block expansion, small gaps

- Full real frames are now checked in for radiator-demo (3510 frames; was only
  the 378 radiator frames), community-wastewater (51 frames) and generated
  tch_text_base6 (1 frame); fixture manifest/test counts updated (9 files /
  11235 real frames). no_plugin_frames drops from 10 to 0.
- TCH_RAIL 3D slope anonymous-block refs were validated by expanding host block
  definitions from the sample DWG (`*U9/*U11` geometry extracted outside the
  repo into rail_block_geometry.json); 768/768 shared segments and the class
  becomes segment_match. Comparison now handles native BLOCK and plugin kind5/6
  block refs.
- TCH_EQUIPDIM2/FLOORPIPE/PIPECANAL generated zero-data early-exit branches match
  native 0 geometry; plugin_extra_geometry reaches 0.
- TCH_PIPEMULTDIM tick intersection uses native operation order and pipe
  endpoints; 20/20 segments and 15/15 texts match.
- New full-frame coverage exposes four additional real mismatches to follow up:
  radiator TCH_WALL/TCH_TEXT and community-wastewater TCH_WELL, plus
  water-pump TCH_DIMENSION2; remaining external-data rows are multileader text
  anchors and vpipedim serial suffix.
- Latest results (161 class rows): raw batch **104 segment_match, 29 mismatch,
  28 no_geometry**; clean neutral batch **126 segment_match, 7 mismatch, 28
  no_geometry** (no plugin_zero/no plugin_extra/no_plugin_frames). Remaining
  clean-neutral mismatches: TCH_WALL/TCH_TEXT radiator, TCH_WELL community,
  TCH_DIMENSION2 water-pump, TCH_MULTILEADER vertical/hvac, TCH_VPIPEDIM mep.
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code
  unchanged (Rust tests NOT RUN).

## Native real-sample pass 9: remaining generated/zero/small diffs

- TCH_Section, TCH_CEILINGSCREEN arc, TCH_EQUIPMENTDIM, TCH_DOUBLELINEPIPEREDUCER
  and TCH_CABLEDIM align native generated fixtures 2D/3D (including plan-only 3D
  suppression where native is 0).
- TCH_INDEXINSIGHT, TCH_IDDOT, TCH_IDPROCESSLINE and TCH_EDGECOMP now emit their
  verified native geometry; all five plugin-zero rows become segment matches
  (plugin_zero_geometry count reaches 0).
- TCH_TRENCH neutral 2D/3D edge sets match; TCH_PIPEMULTDIM retains 2 tick
  rounding-boundary segments, TCH_MULTILEADER upper-text anchors and
  TCH_VPIPEDIM serial suffix remain frame-external pending.
- Aggregate pending fixture frames for PARALLELSTAIR/RECTCORNERSTAIR align with
  their native variants.
- Latest clean-neutral batch (161 rows): **118 segment_match, 5 mismatch, 25
  no_geometry, 10 no_plugin_frames, 3 plugin_extra_geometry** (no plugin-zero).
  Remaining mismatch rows are frame-external/representation-boundary only:
  TCH_RAIL@mep (external anonymous block table), TCH_PIPEMULTDIM (2 tick
  rounding segments), TCH_MULTILEADER vertical/hvac (font-metric upper anchors),
  TCH_VPIPEDIM (pipe serial XDATA).
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code
  unchanged (Rust tests NOT RUN).

## Native real-sample pass 8: neutral baseline, walls, dimensions, true-2D fittings

- Debug-neutralized comparison mode now uses NEUTRALIZE 1 dumps directly (no
  residual origin filter); this is the trusted baseline. Raw batch: 87
  segment_match / 31 mismatch; **clean neutral batch: 105 segment_match / 13
  mismatch** (25 no_geometry, 10 no_plugin_frames, 5 plugin_zero_geometry, 3
  plugin_extra_geometry).
- TCH_WALL 2D decodes six class handle slots, suppresses caps at connected
  walls, extends sides to neighbor wall intersections and clips against
  start/end column polygons; real neutral circletext/mep/electrical wall 2D
  segments match while 3D stays exact.
- TCH_SLAB 2D handrail trace clipping, TCH_LINESTAIR 43f1 split, TCH_RECTSTAIR
  electrical 2D/3D, and TCH_CABLETRY neutral 2D match all real matched handles.
- TCH_EFITTING, TCH_DBHFITTING and TCH_DBHVACDUCT emit true neutral world 2D
  geometry (closed outline/tick/center lines and edge-on rectangle segments),
  while 3D remains exact.
- TCH_DIMENSION2 outputs definition-line segments matching native DIMLINE
  (4/10, 10/23, 7/17 primitives/segments) and TCH_PIPEMULTDIM emits native
  lines/ticks/text (35 prims, 15 texts); 3D suppression matches native 0.
- TCH_COMPOSING/COORD/DRAWINGNAME/TRENCH/DBHEQUIPMENT align real neutral frames
  (TRENCH 2D/3D edge sets exact, DBHEQUIPMENT 3D 12/12 segments).
- TCH_MULTILEADER remains text-limited (upper-text anchor/font metrics pending);
  TCH_VPIPEDIM serial suffix pending; TCH_RAIL slope faces require external
  anonymous block definitions.
- Remaining neutral mismatches are 13 rows: TCH_RAIL, generated pending fixture
  aggregate rows, TCH_PIPEMULTDIM (4 segs), TCH_MULTILEADER z texts,
  TCH_Section/CEILINGSCREEN/EQUIPMENTDIM/DOUBLELINEPIPEREDUCER/CABLEDIM
  generated, TCH_TRENCH (4 segs), TCH_VPIPEDIM (3 texts).
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code
  unchanged (Rust tests NOT RUN).

## Native real-sample pass 7: handrail, stair family, step caps, space caps, text, misc

- TCH_HANDRAIL 2D stair break-chord clipping is aligned; TCH_CURVEMESH 2D/3D
  remains exact. TCH_RAIL 2D and flat blocks are exact; slope-unit face
  expansion depends on DWG anonymous block definitions absent from TCH frames
  and is explicitly pending.
- Generated stair family now matches native fixtures for SCISSORS/PARALLEL/
  RECTCORNER/CORNER/CROSS/TRIANGLE/MULTI and SECT_STAIR/SECT_MSTAIR (2D/3D edge
  sets), including zero-geometry cross/triangle suppression.
- TCH_STEP implements the native outer-minus-inner cap/hole subtraction and
  triangulation: real mep 2D 14/14 and 3D 179/179 unique segments.
- TCH_SPACE@circletext reproduces native polygon cleanup/clockwise/max-x-start/
  split-diagonal triangulation (3148 42-face result); TCH_SHEET stays exact.
- TCH_TEXT/TCH_AXIS_LABEL align real and empty-text geometry/text positions and
  the mep 0.8R bubble profile; TCH_MTEXT stays 92/92 text fragments.
- TCH_STAKE/NORTHTHUMB/ERRORMSG/RUPTURE/VPIPEDIM/TRENCHFITTING/MULTILEADER are
  aligned or plan-only suppressed; COMPOSING/COORD/DRAWINGNAME retain explicit
  raw-double/text-layout pending.
- TCH_VERTICALSECTION adds scale arrows/labels, table tail rows and the six
  closed five-vertex hatch boundary loops: 240/240 segments and 52/52 texts
  match (1 nested marker primitive pending).
- Comparison harness adds NEUTRALIZE debug-global dumps and DIMLINE geometry for
  dimensions. Latest results (161 rows):
  - raw batch: **81 segment_match, 37 mismatch, 25 no_geometry, 10
    no_plugin_frames, 5 plugin_zero_geometry, 3 plugin_extra_geometry**;
  - debug-neutralized batch: **79 segment_match, 39 mismatch** (29 rows change;
    12 raw matches were debug origin-ray false positives, including DBHFITTING,
    DBHVACDUCT, CABLETRY@mep, AXIS_LABEL generated, EFITTING, AUTOSTAIR,
    DOUBLEMULSTAIR, SCISSORSSTAIR).
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code
  unchanged (Rust tests NOT RUN).

## Native real-sample pass 6: pipes, space/sheet, annotations, rail, text, stairs

- TCH_PIPE/TCH_DOUBLELINEPIPE add linked-pipe intersection breaks and
  vertical-section meter-unit 3D inference; all real TCH_PIPE 3D edge sets now
  match (municipal 4416/4416, vertical 120/120). Remaining 2D segment differences
  are the native debug-global (0,0,0) start-ray artifact; plugin keeps true
  starts and the finding is documented.
- TCH_SPACE/TCH_SHEET implement native room labels/3D faces and version-4 sheet
  borders/dividers/merged-column clipping/title and cell texts; mep TCH_SPACE,
  circletext/municipal TCH_SHEET reach segment match.
- TCH_ARROW/TCH_ELEVATION/TCH_SYMB_SECTION implement native 2D/text geometry and
  suppress plan-only spatial output; these classes reach segment match on real
  samples.
- TCH_SLAB/TCH_WALL_PATCH align real 2D/3D edge sets (mep TCH_SLAB 3D 198/198
  shared; TCH_WALL_PATCH segment match); TCH_RAIL/TCH_HANDRAIL/TCH_CURVEMESH
  align handles, 2D offsets and 3D sweeps (mep TCH_CURVEMESH segment match).
- TCH_MTEXT/TCH_TEXT/TCH_AXIS_LABEL implement native word/run splitting, extent
  crosses and bubble text; circletext TCH_MTEXT 92/92 texts, generated base14
  text segment match.
- TCH_AUTOSTAIR/TCH_DOUBLEMULSTAIR match generated fixtures (137/137 and 38/38
  plan segments, 102/102 spatial edges); TCH_COLUMN cap diagonals and
  TCH_RADIATOR quadrant-aware diagonals remove residual edge differences.
- Latest external batch comparison (161 rows, zero batch decode errors):
  **59 segment_match, 55 mismatch, 20 no_geometry, 10 no_plugin_frames, 9
  plugin_zero_geometry, 8 plugin_extra_geometry** (round 5: 36 / 78).
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code
  unchanged (Rust tests NOT RUN).

## Native real-sample pass 5: title block, wall, step, well, fittings, HVAC (2026-12-18)

- TCH_IDENTITY now emits the native fixed title-block chart: 694 primitives
  and 123 texts with 797/797 segments and all text positions matched; the old
  single-frame approximation is removed. Non-positive parameter branches keep
  an explicit pending diagnostic.
- TCH_WALL legacy base-4 tail fields/width/joins are decoded; real-sample 3D
  wall face triangulation edges match the native unique edge sets (circletext,
  mep, electrical). Native 2D origin-ray quirks, curved walls, non-uniform
  opening heights and join clipping keep explicit pending.
- TCH_STEP parses the real stepped outline and emits native plan LINE/ARC
  geometry plus 3D side wireframes; cap/hole triangulation remains pending.
- TCH_WELL/TCH_WELLDIM emit native symbol blocks, 8-side shafts, dimension
  baselines and elevation texts; municipal/vertical-section 3D and WELLDIM 2D
  differences are cleared.
- TCH_PIPEFITTING adds adjacent-pipe endpoint projection, non-90/reducing/
  collinear branches and meter-unit inference; real-sample 3D edge sets match.
- TCH_EFITTING Style 2 elbow/tee 3D prisms and mitered webs are complete;
  electrical/mep TCH_EFITTING reach segment match.
- TCH_RECTSTAIR floor 0/1 handrail curvemesh sweep is aligned; TCH_RADIATOR
  gains native cap diagonals; TCH_DBHFITTING/TCH_DBHVACDUCT 2D native rays,
  TCH_VENTPIPE 2D/3D and TCH_AIRLETS block references are aligned.
- TCH_OPENING's extra native line was identified as a debug rand()-gated
  branch and is intentionally not fabricated; TCH_LINESTAIR 43f1 split point
  and one TCH_CABLETRY helper endpoint remain explicit pending.
- Latest external batch comparison (161 rows, zero batch decode errors):
  **78 mismatch, 36 segment_match, 20 no_geometry, 10 no_plugin_frames, 9
  plugin_zero_geometry, 8 plugin_extra_geometry** (from 94/20 at round 4).
  New segment matches include TCH_IDENTITY, TCH_EFITTING, TCH_RECTSTAIR
  mep/circletext, TCH_RADIATOR, TCH_WELL/TCH_WELLDIM, TCH_PIPEFITTING,
  TCH_DBHFITTING/TCH_DBHVACDUCT, TCH_VENTPIPE and TCH_AIRLETS.
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  source-hygiene/reference-trace/architecture/fixture-manifest/file-size/
  `git diff --check` gates PASS; parent plugin tests **8 passed**. Rust code was
  unchanged this round (Rust tests NOT RUN).

## Native real-sample pass 4: result cap, pipes, stairs, trays, sections, openings (2026-12-18)

- Result-frame cap raised from 4 MiB to 32 MiB in both plugin ABI constants and
  the Rust host result parser (still bounded by pre-allocation length check,
  base64 pre-check, entity/primitive/point counters and exact EOF). Circletext
  spatial output is now 4.25 MiB and water-well 6.81 MiB; both decode without
  `vendor.result_too_large`. Rust `cad-ui-core` vendor tests: 20 passed / 0
  failed / 1 ignored.
- TCH_PIPE/TCH_DOUBLELINEPIPE: valve-break and visible-window plan curves,
  vertical riser open arcs, double-line offset edges/text and flange-trimmed 3D
  tubes; water-pump double-line 2D 66/66 prims and 3D 24/24 edges, municipal
  2D 12/12 and 3D 4416/4416 shared. Cross-pipe break and meter-unit config
  remain explicit pending.
- TCH_RECTSTAIR/TCH_LINESTAIR: native child geometry, ascent 3D, handrail boxes,
  rect-stair floor/rail paths; mep line-stair 3D 573/573 edges, rect-stair 2D
  exact on real samples; handrail curvemesh remains pending.
- TCH_CABLETRY: stored-edge plan geometry and U-channel/rail/rung spatial
  wireframes; electrical 2D 53/53 prims and 3D 644/644 shared, mep exact.
- TCH_VERTICALSECTION: native scale/ground/pipe/well/table geometry and text;
  2D 269 prims/50 texts vs native 291/52, 3D suppressed plan-only; hatch,
  scale arrows and table tail remain explicit pending.
- TCH_OPENING: real records use the fixed last-eight handle slots, native 2D
  block scales/mirror sign and label text; real mep/electrical block and label
  regressions added. Native extra LINE and unit-fit 3D scale remain pending.
- TCH_EFITTING/HVAC fitting 3D: Tee 2D and Style 0/1 elbow/tee faces, exact
  hvac elbow arc stations; Style 2 and HVAC reducer/tee/cross/offset 3D pending.
- TCH_WATERTANK real water-pump 2D 84/84 and 3D 112/112 shared edges;
  TCH_RADIATOR plan polylines now at z=0 like native.
- New tests: result-frame-cap, radiator-views, watertank-real-views,
  doublelinepipe-views, cabletray-views, verticalsection-views,
  fitting-3d-views, opening-real-frames. Verification: plugin suite
  **753 passed / 0 failed**; `npm run check` PASS; source-hygiene/reference-trace/
  architecture/manifest/file-size/`git diff --check` gates PASS.


Latest external batch comparison after these changes (161 class rows, zero batch
decode errors): **94 mismatch, 20 no_geometry, 20 segment_match, 10
no_plugin_frames, 9 plugin_zero_geometry, 8 plugin_extra_geometry**; 8
context-driven row changes remain (TCH_FLANGE water-pump mismatch->segment_match,
4 TCH_PIPEFITTING rows, double-line/pipe plan primitive counts). New segment
matches: TCH_WATERTANK@water-pump, TCH_CABLETRY@mep, TCH_LINESTAIR@circletext,
TCH_EFITTING@mep, TCH_PIPEFITTING@mep/circletext (alongside existing
TCH_PUMP/TCH_EEQUIPMENT/TCH_DUCTNODE/TCH_FLANGE).
## Native comparison batch mode and view alignment pass 3 (2026-12-18)

- External comparison harness now supports whole-drawing batch plugin decode
  and recursive native child expansion: 161 class rows compare cleanly (99
  mismatch, 20 no_geometry, 14 segment_match, 10 no_plugin_frames, 10
  plugin_zero_geometry, 8 plugin_extra_geometry), with single-record reference
  outputs retained. 293 nested child primitives are expanded; remaining
  `GEOMETRY not_dumped` leaf primitives are 0. Before the result-frame cap was
  raised to 32 MiB (see the section below), whole-drawing spatial decode of the
  largest samples exceeded the 4 MiB plugin result frame limit
  (`vendor.result_too_large`); those rows are marked and use single-record
  references. The recurring 2D origin-anchored lines were confirmed as native
  output, not a harness transform artifact.
- TCH_PUMP now decodes equipment block handles and emits native kind-5 block
  references in 2D/3D; TCH_DUCTNODE decodes the native interface/makeup fields
  and emits node-type line/elbow/tee 2D outlines plus flange/elbow/tee 3D
  face wireframes, with explicit pending for unverified node types.
- TCH_DBHVACDUCT/TCH_DBHFITTING decode cached tails and runtime fields, emit
  native duct/fitting 2D/3D wireframes (rectangular flange ring and elbow
  tubes), with pending reducer/tee/cross/offset and round branches.
- TCH_FLANGE/TCH_PIPEFITTING decode adjacent pipe/interface context and emit
  native 2D flange/elbow/corner geometry and 3D annular/tube wireframes;
  context-unresolved single records fall back with explicit diagnostics.
  TCH_FLANGE water-pump plan/spatial geometry now matches the native segments
  (135 plan primitives across the matched frames; 3D unique edges 1080/1080).
- TCH_EEQUIPMENT/TCH_EFITTING decode class maps and emit native blocks/arms,
  elbow outlines and equipment 3D faces where verified; tee/other 3D branches
  remain pending.
- TCH_LINESTAIR/TCH_RECTSTAIR implement native 2D treads/break/cut clipping and
  3D line-stair faces, with pending ascent/open-side/handrail child branches
  and rect-stair child primitives.
- TCH_ELEVATION and SumpPit water-level elevation symbols emit native
  triangle/baseline/text geometry and two-step auto-fit scaling; the remaining
  text metric assumption carries `sumppit_water_level_dim_text_metrics_assumed`.
- TCH_RADIATOR now uses the stored centre/rotation/length/width/height and
  emits the native plan rectangle and 3D box rather than the old start/end
  approximation.
- New/extended tests: `vendor-plugin-pump-views.test.ts`,
  `vendor-plugin-ductnode-views.test.ts`,
  `vendor-plugin-hvac-fittings-views.test.ts`,
  `vendor-plugin-flange-fitting-views.test.ts`,
  `vendor-plugin-electrical-equipment-views.test.ts`,
  `vendor-plugin-stair-views.test.ts`,
  `vendor-plugin-elevation-symbol.test.ts`,
  `vendor-plugin-radiator-views.test.ts`.
- Verification: plugin suite **753 passed / 0 failed**; `npm run check` PASS;
  `git diff --check` PASS; reference-trace/source-hygiene/architecture/
  fixture-manifest/file-size gates PASS.

## Native real-sample comparison, fitted blocks and class view alignment (2026-12-18)

- External native geometry comparison now covers nine real demo DWGs and 60
  generated fixture drawings: 11,234 TCH entities surveyed, 359 real entities
  dumped in 2D/3D, 161 class-by-class rows compared. Text and elevation
  primitives are dumped as `TCHTEXT`/`TCHELEV`; raw/parsed dumps, scripts and
  the full report are retained outside this repository. Generated/real dumps
  are comparison evidence only, not product acceptance.
- ABI v1 parser extension adds kind 7 (fitted block, fixed 67-byte payload:
  block handle, origin, target size, Z rotation, anchor mode and flags). The
  host measures the referenced block's local geometry extents: positive target
  components fit that world size, non-positive components are explicit scale
  (`-1` = unit), anchors are origin/XY-centre/XY-bottom-centre, and flag bit 0
  makes Y follow fitted X for tall blocks. Plugin encode/decode, Rust parse,
  scene expansion, picking and measurement matches are updated with tests.
- SumpPit pump blocks now use fitted block references in plan/main/side and 3D
  instead of assumed unit scaling; degenerate extents fall back to unit scale
  instead of reproducing the native near-zero-extent huge scale artifact.
- Opening kind 6/7 3D door/window blocks use fitted blocks (block3d mode 0,
  block2d mode 1, reference-line midpoint, Y-follow-X); kind 4 bay-window
  styles 2/3/4, side slabs and 3D glass/frame extrusion are implemented; kind 3
  curved/straight-wall arc-window extrusion is implemented. Remaining: bay
  style 1, curved-wall bay 2D clipping, frame 3D miter and band-window 3D side
  branches.
- TCH_WALL/TCH_COLUMN: virtual-wall centre line, curved-wall side curves/arcs,
  opening frame edges, fortified/zero-height/arc columns and extrusion edges;
  remaining: insulation thickness, profile branches, attached-wall clipping and
  column shell branches.
- TCH_SLAB/TCH_VERTSLAB: normal branch selection, boundary/hole extrusion,
  signed thickness, hole-span geometry and vertical-slab plane/hole handling;
  remaining: dispersion-unit, zero-normal and vert-slab bulge branches.
- TCH_PIPE: diameter/config scaling, fitting endpoint trim, 8/90-segment tube
  wireframes and vertical/horizontal 2D branches; remaining: document PS-config,
  broken curves, vertical open-arc nodes and base-14 pipe bodies.
- New plugin tests: `vendor-plugin-block-fit.test.ts`,
  `vendor-plugin-opening-remaining.test.ts`, `vendor-plugin-wall-column-views.test.ts`,
  `vendor-plugin-slab-views.test.ts`, `vendor-plugin-pipe-views.test.ts`.
- Verification: plugin suite **594 passed / 0 failed**; `npm run check` PASS;
  `git diff --check` PASS; architecture/manifest/file-size/reference-trace gates
  PASS. Rust `cad-ui-core` vendor tests **20 passed / 0 failed / 1 ignored**;
  `cad-app` lib vendor tests **18 passed / 0 failed / 2 ignored** (`-j1`).

## T30 native view alignment and affine blocks (2026-12-18)

- WaterTank fixed views now match the native 2D dumps: rectangular plan/main/left
  counts `[7, 11, 13, 2]` (inlets `[29, 11, 13, 2]`, holeRect `[5, 11, 13, 2]`,
  sleeper1 `[7, 13, 11, 2]`), shapeType2 `[4, 7, 5]`, shapeType0 sections
  `[7, 7]`; inlet lines/rects, water-level ticks, sleeper frames, hole holds and
  tooltip offsets follow the native geometry. New test:
  `vendor-plugin-watertank-views.test.ts`; base14/fixed-view expectations updated.
- SumpPit plan/main/side now follow the native fixed views: plan `[3, 12, 11]`
  (cover1 `[4, 12, 11]`, cover2 `[9, 12, 11]`, water `[3, 29, 28]`); plan pumps
  are gated by a valid handle, main/side always emit the three pump symbol lines,
  water-level dimension labels use native rows, and elevation symbols remain
  explicitly pending. Spatial SumpPit 3D now emits the native downward pit box,
  cover face and upward hole box edges (pump block scale extents documented as
  pending). New test: `vendor-plugin-sumppit-views.test.ts`.
- TCH_OPENING kinds 3..7 use dedicated 2D/3D branches: kind6/7 emit native
  lines/arcs, kind5 emits band-window geometry, kind3 is pending for wall arcs,
  kind4 is pending for bay-window style geometry; generic WIN2D/DOOR2D/DOOR3D
  substitutions were removed. New test: `vendor-plugin-opening-native-views.test.ts`.
- TCH_VENTPIPE and TCH_DBHVACDUCT now expose native height/section/arc fields and
  generate native-style row×column wireframes (5×2 rectangular, 24-side round,
  arc segments, vent-pipe boxes/cylinders). New test:
  `vendor-plugin-duct-views.test.ts`.
- ABI v1 parser extension adds primitive kind 6 (fixed 105-byte affine block:
  block handle, origin and 3×3 basis columns). Host parsing, scene assembly,
  picking/measure matches and plugin encode/decode support it. Rail block arrays
  on slopes emit kind 6 shear blocks instead of a pending diagnostic; WaterTank
  shapeType2 covers use kind 6 horizontal-axis rotations. New test:
  `vendor-plugin-block-affine.test.ts`.
- WaterTank circular 3D views use the native 8-sided cylinder wall plus native
  leg/support prisms; rectangular sleeper/tank/hole 3D edges match native except
  for native 3DFACE cap-triangulation diagonals (wireframe representation).
- Internal module/function/address references were removed from plugin source,
  docs and fixture notes; `test/vendor-plugin-source-hygiene.test.ts` enforces
  the gate.
- Verification: `npm run check` PASS; `node --test test/*.test.ts` **554 passed**
  / 0 failed; `git diff --check` PASS. External native T30 geometry comparison
  retained outside the repository (generated fixtures only). Rust host tests
  NOT RUN: pinned `solidcore` git dependency fetch is blocked in this environment;
  `rustfmt --check` PASS on the changed Rust files.

## Source structure refactor (2026-12-16)

- `cd plugins/tch && npm run check`: PASS (tsc --noEmit + rolldown bundle)
- `cd plugins/tch && node --test test/*.test.ts`: **503 passed / 0 failed**
  (includes `vendor-plugin-builtin-blocks.test.ts`: 259 embedded T30 2D block
  definitions from `TchSys`/`WinLib2D`/`DorLib2D`/`lvtry`; `TCH_OPENING` uses the
  embedded `TCHSYS.DOOR2D`/`WIN2D` symbol when `block2d` is empty)
- Full parent `npm test` and the Rust workspace build: NOT RUN.

## Result-frame cap raised to 32 MiB (2026-12-18)

- Full-drawing spatial `decodeView(records, 'spatial')` exceeded the 4 MiB
  plugin result-frame limit (`vendor.result_too_large`) for the two largest
  real-sample frame fixtures. Measured batch result sizes with the new cap:
  `circletext` (3,249 records) -> plan 285,252 B / 2,737 primitives, spatial
  4,457,880 B / 3,327 primitives (182,350 points, 3,020 entity groups);
  `water-well` (804 records) -> plan 72,968 B / 1,300 primitives, spatial
  7,144,755 B / 854 primitives (297,006 points, 784 entity groups). Across the
  eight real frame fixtures the largest spatial result is 7,144,755 B
  (6.814 MiB); the other six are below 1.7 MiB.
- `MAX_RESULT_BYTES` is now 32 MiB in both the plugin ABI constants and the
  host result parser, matching the semantics-frame bound. The cap remains
  bounded: base64 input is pre-checked at `MAX_RESULT_BYTES * 4 / 3 + 8`,
  parsing still enforces `MAX_ENTITY_GROUPS` (200,000), `MAX_PRIMITIVE_COUNT` /
  `MAX_APPLIED` (2,000,000), `MAX_PRIMITIVE_POINTS` (1,000,000), diagnostics
  and exact EOF, and `u32` count fields bound any single entity/primitive
  count well below the frame cap.
- New tests: `test/vendor-plugin-result-frame-cap.test.ts` (32 MiB constant,
  >4 MiB frame encode/parse, >32 MiB refusal before allocation); Rust
  `a_result_over_4_mib_settles_and_validates_as_extra_view` (settle and extra
  spatial-view base64 paths accept a 4,320,005 B frame) and
  `the_result_frame_byte_cap_is_exact_and_bounded` (exact cap accepted by the
  size gate, cap+1 and oversized base64 refused).
- Verification: plugin suite **633 passed / 0 failed**; `npm run check` PASS;
  `cad-ui-core` vendor tests **20 passed / 0 failed / 1 ignored**;
  `cargo check -p cad-ui-core --locked -j1` PASS. Full workspace tests and
  comparison-table regeneration: NOT RUN (outside this change).
