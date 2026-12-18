# Native-view fixture regression map

These checked-in T30-generated frames are pinned regression inputs for the
multi-view paths. They are intentionally kept alongside the synthetic tests so
future parser/view changes can be checked against the originally generated
records.

| Fixture | Pinned regression | Test file |
|---|---|---|
| `base14_sumppit.frames.txt` | fixed view 0/1/2 frames; spatial box + hole + pump levels and diagnostics | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base14_sumppit_pump.frames.txt` | real pump block slots and pump-view handles | `test/vendor-plugin-base14.test.ts` |
| `base14_sumppit_pump_views.frames.txt` | three-view pump handle paths | `test/vendor-plugin-base14.test.ts` |
| `base6_sumppit.frames.txt` | legacy base-6 hole/pump data; spatial z levels `[0,350,450,600,1200]` | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base6_sumppit_pump.frames.txt` | legacy base-6 shared pump handle and spatial levels | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_views.frames.txt` | shapeType0/1 fixed views; spatial sleeper/top-hole z levels `[0,100,2600,2700]` | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_sleeper1.frames.txt` | sleeper orientation 1 spatial levels | `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_holerect.frames.txt` | holeRect branch spatial levels | `test/vendor-plugin-spatial.test.ts` |
| `base14_watertank_type2.frames.txt` | shapeType2 horizontal cylinder and fixed views | `test/vendor-plugin-base14.test.ts`, `test/vendor-plugin-spatial.test.ts` |
| `base6_watertank_views.frames.txt` | legacy base-6 rectangular tank spatial bands `[0,100,2600,2700]` | `test/vendor-plugin-spatial.test.ts` |
| `base14_ceilingscreen.frames.txt` | real closed Poly2D outline and extrusion | `test/vendor-plugin-spatial.test.ts` |
| `base14_ceilingscreen_arc.frames.txt` | arc outline extrusion bands `[100,600]` | `test/vendor-plugin-spatial.test.ts` |
| `base14_pipebase.frames.txt` | base-14 PipeBase body with edge/soft-pointer lists | `test/vendor-plugin-base14.test.ts` |
| `base14_estrm.frames.txt` | base-14 EStrm count/flag/double body | `test/vendor-plugin-base14.test.ts` |

Native branches that do not yet have a generated non-zero fixture are covered
by synthetic records in `test/vendor-plugin-spatial.test.ts`:
- WaterTank handle stream and vertical cover block references;
- WaterTank shape0 spatial/projected cover block values, sleeper orientation 0/1
  bounds and shape2 cover pending;
- WaterTank shapeType2 pending horizontal cover rotation;
- SumpPit pump kind5 block refs (spatial/projected synthetic + base14 pump fixtures);
- Opening source-block refs kind0/1/6/7 in spatial and projection, including
  block3d→block2d ordinary fallback and kind7 leaf handle order; MVInsert
  2D/3D block selection and missing-handle fallbacks;
- duct rectangular, circular and bulge-arc spatial geometry;
- handrail type1 profile bounds and rail unit-block array expansion.
- opening fallback frame thickness / kind7 leaf split in spatial and projection.
- slab OCS oriented boundary/hole prisms in spatial/projection, pending marker and zero-normal raw-boundary behavior.
- rail unit-id missing fallback and slope-shear pending diagnostics.

These fixtures are generated samples, not real drawing samples, and must not be
counted as real-sample evidence.
