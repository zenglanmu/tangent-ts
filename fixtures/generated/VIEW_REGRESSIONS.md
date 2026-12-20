# Native-view fixture regression map

These checked-in T30-generated frames are pinned regression inputs for the
multi-view paths. They are intentionally kept alongside the synthetic tests so
future parser/view changes can be checked against the originally generated
records.

| Fixture | Pinned regression | Test file |
|---|---|---|
| `base14_sumppit.frames.txt` | fixed view 0/1/2 frames; native plan/main/side geometry, spatial box + hole + pump levels | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-sumppit-views.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base14_sumppit_pump.frames.txt` | real pump block slots and pump-view handles | `test/vendor-plugin-base14.test.ts` |
| `base14_sumppit_pump_views.frames.txt` | three-view pump handle paths and block placement | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-sumppit-views.test.ts` |
| `base6_sumppit.frames.txt` | legacy base-6 hole/pump data; spatial z levels `[0,350,450,600,1200]` | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base6_sumppit_pump.frames.txt` | legacy base-6 shared pump handle and spatial levels | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_views.frames.txt` | shapeType0/1 fixed views; native plan/main/left counts `[7,11,13,2]`; spatial sleeper/top-hole z levels `[0,100,2600,2700]` | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-watertank-views.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_sleeper1.frames.txt` | sleeper orientation 1 spatial levels | `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_holerect.frames.txt` | holeRect branch spatial levels | `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_type2.frames.txt` | shapeType2 horizontal cylinder, affine cover blocks and fixed views `[4,7,5]` | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-watertank-views.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base6_watertank_views.frames.txt` | legacy base-6 rectangular tank spatial bands `[0,100,2600,2700]` | `test/vendor-plugin-spatial.test.ts` |
| `base14_ceilingscreen.frames.txt` | real closed Poly2D outline and extrusion | `test/vendor-plugin-spatial.test.ts` |
| `base14_ceilingscreen_arc.frames.txt` | arc outline extrusion bands `[100,600]` | `test/vendor-plugin-spatial.test.ts` |
| `base14_pipebase.frames.txt` | base-14 PipeBase body with edge/soft-pointer lists | `test/vendor-plugin-base14.test.ts` |
| `base14_estrm.frames.txt` | base-14 EStrm count/flag/double body | `test/vendor-plugin-base14.test.ts` |
| `base14_watertank_inlets.frames.txt` | native inlet shapes and plan/main/left counts `[29,11,13,2]` | `test/vendor-plugin-watertank-views.test.ts`, `test/vendor-plugin-base14.test.ts` |
| `base14_watertank_holerect.frames.txt` | native hole circle branch and fixed-view counts `[5,11,13,2]` | `test/vendor-plugin-watertank-views.test.ts` |
| `base14_watertank_sleeper1.frames.txt` | native reversed sleeper orientation counts `[7,13,11,2]` | `test/vendor-plugin-watertank-views.test.ts` |
| `base14_watertank_rot.frames.txt` | native rotated fixed views | `test/vendor-plugin-watertank-views.test.ts` |
| `base14_watertank_shape0_sect.frames.txt` | circular tank section branches `[7,7]` | `test/vendor-plugin-watertank-views.test.ts` |
| `base14_sumppit_cover1.frames.txt`, `base14_sumppit_cover2.frames.txt` | native cover opening/grating geometry `[4,12,11]` / `[9,12,11]` | `test/vendor-plugin-sumppit-views.test.ts` |
| `base14_sumppit_water.frames.txt` | native water-level dimension and elevation labels `[3,29,28]` | `test/vendor-plugin-sumppit-views.test.ts` |
| `base14_sumppit_rot.frames.txt` | native rotated plan/main/side geometry | `test/vendor-plugin-sumppit-views.test.ts` |
| real `hvac-vent.frames.txt` | TCH_VENTPIPE / TCH_DBHVACDUCT native mesh/wire geometry | `test/vendor-plugin-duct-views.test.ts` |

Native branches that do not yet have a generated non-zero fixture are covered
by synthetic records in `test/vendor-plugin-spatial.test.ts`:
- WaterTank handle stream and vertical cover block references;
- WaterTank shape0 spatial/projected cover block values, sleeper orientation 0/1
  bounds and shape2 affine cover blocks (kind 6);
- SumpPit pump kind7 fitted block refs (spatial/projected synthetic + base14 pump fixtures);
- Opening source-block refs kind0/1/6/7 in spatial and projection, including
  block3d→block2d ordinary fallback and kind7 leaf handle order; MVInsert
  2D/3D block selection and missing-handle fallbacks;
- duct rectangular, circular, arc and vent-pipe geometry;
- handrail type1 profile bounds and rail unit-block array expansion.
- opening fallback frame thickness / kind7 leaf split in spatial and projection.
- slab OCS oriented boundary/hole prisms in spatial/projection, pending marker and zero-normal raw-boundary behavior.
- rail unit-id missing fallback and affine slope-shear block geometry (kind 6);
- dedicated opening 2D/3D branches (kind6/7 lines+arcs and fitted blocks,
  kind5 band window, kind3 curved/straight arc-window, kind4 bay-window styles);
- wall/column native view geometry: virtual walls, curved wall sides, opening
  frames, fortified columns, arc columns and extrusion edges
  (`test/vendor-plugin-wall-column-views.test.ts`);
- slab/vert-slab normal orientation, holes, thickness and hole-span geometry
  (`test/vendor-plugin-slab-views.test.ts`);
- pipe diameter/config scaling, fitting trim, tube wireframes and 2D vertical/
  horizontal branches (`test/vendor-plugin-pipe-views.test.ts`);
- opening remaining branches (`test/vendor-plugin-opening-remaining.test.ts`);
- kind-7 fitted block protocol and helper (`test/vendor-plugin-block-fit.test.ts`);
- external native real-sample comparison harness results are retained outside
  this repository; generated/real dumps are not product acceptance evidence.
- native pump kind-5 blocks, duct-node 2D/3D branches, HVAC duct/fitting
  wireframes, flange/pipe-fitting geometry, electrical equipment/fitting
  geometry, line/rect stair views, elevation-symbol geometry and radiator
  centre/rotation/length/width/height views have regression tests under
  `test/vendor-plugin-{pump,ductnode,hvac-fittings,flange-fitting,
  electrical-equipment,stair,elevation-symbol,radiator}-views.test.ts`.
- source hygiene gate refusing internal references in plugin code/docs/fixtures.
- result-frame cap boundary (`vendor-plugin-result-frame-cap.test.ts`), real
  watertank/opening frames, double-line pipe, cabletray, verticalsection,
  fitting-3D and radiator regressions.

These fixtures are generated samples, not real drawing samples, and must not be
counted as real-sample evidence.
