# TCH plugin validation

Last run: 2026-12-16 (final plugin pass).

Current vendor test count: 503 passed / 0 failed.

- `cd plugins/tch && ./node_modules/.bin/tsc --noEmit`: PASS
- `cd plugins/tch && ./node_modules/.bin/rolldown src/index.ts --format esm --platform browser`: PASS
- `cd plugins/tch && node --test test/*.test.ts`: **503 passed / 0 failed**
  (includes `vendor-plugin-builtin-blocks.test.ts`: 259 embedded T30 2D block
  definitions from `TchSys`/`WinLib2D`/`DorLib2D`/`lvtry`; `TCH_OPENING` uses the
  embedded `TCHSYS.DOOR2D`/`WIN2D` symbol when `block2d` is empty)
- Fixture corpus: 8 frame files, 8052 frames, including real T30 demo DWGs and their extracted frames.
- Fixture decode scan: every fixture class has at least one drawn primitive; `TCH_ERRORMSG` is the only no-geometry data class.
- Fixture semantics scan: `extractSemantics` accepts every fixture frame.

The full Rust workspace build was not run in this round.
- `git diff --check`: PASS
- `python3 scripts/check-file-size.py`: PASS (5451 code files after moving plugin tests out of the main test tree, limit 1000 lines)
- Pending inventory: 0 real registered classes. Eleven came from the original inventory; generated
  T30 fixtures exist for the ten entity classes (external artifacts under
  `tangent-re/work/audit2/generated_fixtures/tchgen_pending/`), no decoder yet.
  The other 43 were added from the runtime class dictionary. The 22 names from
  the earlier inventory that are `_TCH_*` symbol/layer names, not registered
  AcRx classes, were removed from the registry.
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
  (including 3 non-empty `TEntityFields` tables); 2 (`TCH_IDDOT`,
  `TCH_IDPROCESSLINE`) do not use base 14.
- Base-14 property tables (`TEntityFields` + `TDBXDATAMAP`) are exposed through
  `attributes.ts`; `TCH_FLOORPIPE`, `TCH_DOUBLELINEPIPEREDUCER` and
  `TCH_PIPECANAL` now have class-body decoders (`status: ok`, attributes still
  attached).
- `TCH_FLOORPIPE` version 5, legacy versions 1–4 (synthetic version-4 body) and
  the shared `TDbEquipment` base-14 reader
  (`TDbPipeNode` + version-5 equipment fields) are covered by generated-fixture
  tests. `TCH_DOUBLELINEPIPEREDUCER` class version 2 parses its nine doubles,
  shorts, doubles and trailing string; both geometry builders are explicitly
  flagged approximations (`floorpipe_coil_approx`,
  `doublelinepipereducer_approx`).
- `TCH_OPENING` composite child parts with an empty 2D block handle are now
  drawn through the embedded TCHSYS door/window library instead of failing the
  whole group (new group regression test).
- `TDbInterfacesObj` and the Equipment/Fitting/Part base wrappers decode their
  base-14 version-3 reference fields (including the FittingBase mode-0 trailing
  ints); semantics rows are `ok`, display is explicitly reference-only.
- `TCH_PIPENODE` (version 1) and `TCH_PIPEATTACHMENT` (version 2) decode their
  base-class fields; display builders are intentionally empty and
  report base no-display diagnostics.
- `TCH_VERTICALSECTION_FEED` decodes the TLabelStyle mode-0 base + version-3
  profile fields and emits the header text/profile polyline approximation
  (`verticalsection_feed_approx`); non-empty well lists stay explicitly pending.
- `TCH_PIPEPROTOTYPE` decodes its base-14 version-2 prototype/base fields and
  exposes them through semantics; display is base no-display.
- `TCH_PIPECANAL` decodes the chained TDbPipePrototype + TDbPipe version-4 +
  PipeCanal version-2 fields and emits the base centre segment approximation.
- `TCH_FIRE_EXTINGUISHER` decodes the direct filer scalar/point/vector block
  and emits one approximate symbol circle at the stored point.
- `TCH_HVACDIMENSIONEX` decodes the version-only persisted body; display
  builder is explicitly no-display.
- `TCH_IDENTITY` decodes the version-4 ID-entity fields and emits the scaled
  24000×24250 frame rectangle (`identity_frame_approx`); other line/title
  helpers stay explicitly approximate.
- `TCH_Section` decodes its base-14 version-2 curve/section fields and emits
  the two-point base line (`section_approx`); non-empty record/fill lists stay
  explicitly pending.
- `TCH_AUTOSTAIR` decodes the TDbPolyPathEnt+AutoStair fields from the
  generated pending fixture and emits one base line (`autostair_approx`).
- `TCH_CORNERSTAIR` decodes its TDbPolyPathEnt+CornerStair fields and emits one
  base line (`cornerstair_approx`).
- `TCH_CROSSSTAIR` decodes its TDbPolyPathEnt+CrossStair fields and emits one
  base line (`crossstair_approx`).
- `TCH_RECTCORNERSTAIR` decodes its TDbPolyPathEnt+RectCornerStair fields and
  emits one base line (`rectcornerstair_approx`).
- `TCH_TRIANGLESTAIR` decodes its TDbPolyPathEnt+TriangleStair fields and emits
  one base line (`trianglestair_approx`).
- `TCH_PARALLELSTAIR` decodes its TDbPolyPathEnt+ParallelStair fields and emits
  one base line (`parallelstair_approx`).
- `TCH_SCISSORSSTAIR` decodes its TDbPolyPathEnt+ScissorsStair fields and emits
  one base line (`scissorsstair_approx`).
- `TCH_DOUBLEMULSTAIR` decodes its TDbPolyPathEnt+DoubleMulStair fields and
  emits one base line (`doublemulstair_approx`).
- `TCH_MULTISTAIR` decodes the version-5 flag/list/double fields; its empty
  point2d list yields no display and reports `multistair_no_local_geometry`.
- `TCH_EQURELATIVEDIM` has no persisted class fields in its base-14 fixture;
  semantics is `ok` with empty params and display reports no fields.
- `TCH_INDEXINSIGHT` has an empty base-14 class body; semantics is `ok` with an
  empty parameter map and display reports no fields.
- `TCH_HEQUIPMENT` reuses the THDbEquipment base decoder/display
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
- `TCH_MIX_ROAD` is a transient jig helper (`CMixRoadForJig`) whose pointer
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
  geometry depends on the style handle/GetPolyCurve/GetVertSlabPoly path and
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
  native DrawPumpBlock extents/scaling remains to be ported; invalid pump dimensions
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
  exact TDbCurveMesh subdivision/mesh output and shape-display handling remain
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
  ring geometry, while exact native DrawMesh subdivision/face emission is still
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
- `TCH_UNDERLYINGSURFACE` / `TCH_SMOKECONTROLZONE` now emit both the TdSpace
  outline and `polygons` list when present (unit test with a 3-vertex polygon).
- The built-in block registry now also contains 91 PolyShape 2D blocks
  (`$POLYSHAPE$...`); bulged polylines are chord-approximated and marked
  partial.
- Base-14 `TDbSymbWithText` version 4 (`readBase14SymbolBase`) plus the two
  equipment-dimension classes: `TCH_EQUIPMENTDIM` (TDbEquipmentDim class
  version 2: two points, two labels, six doubles, two bytes and flag) and
  `TCH_EQUIPDIM2` (TDbEquipDimNew class version 3: two points, flag, two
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
  showType=1/2 instances; decode applies `[6, 6]` for the DrawCircleSect0
  Length×Height frame, two 300-sagitta arcs and three rest/support rectangles.
- Generated `base14_watertank_type2.frames.txt`: three real shapeType=2 fixtures
  (showType 0/1/2); decode applies `[4, 6, 5]` (plan = height×length rectangle + two inner TDbRects; main-section = rectangle + two side arcs + optional top nameplate + two quarter bottom supports; left-section = circle + nameplate + three marker lines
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
  their outer TDbRect/circle outlines (`vendor.tch.watertank_circle_plan2_outline_only`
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
  TDbRect (concentric + 2*coverOffset when coverFactor=1). Plan pump blocks are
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
  are not real-sample evidence; the fixtures generated in `tangent-re` are
  external artifacts.

## Source structure refactor (2026-12-16)

- `cd plugins/tch && npm run check`: PASS (tsc --noEmit + rolldown bundle)
- `cd plugins/tch && node --test test/*.test.ts`: **503 passed / 0 failed**
  (includes `vendor-plugin-builtin-blocks.test.ts`: 259 embedded T30 2D block
  definitions from `TchSys`/`WinLib2D`/`DorLib2D`/`lvtry`; `TCH_OPENING` uses the
  embedded `TCHSYS.DOOR2D`/`WIN2D` symbol when `block2d` is empty)
- Full parent `npm test` and the Rust workspace build: NOT RUN.
