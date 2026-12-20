# Pending TCH classes

The following registered T30 classes still have no parameter/geometry decoder. They are real
T30 classes registered in the T30 V1.0 class set used by the project.
The first eleven came from the original pending inventory; the rest were added from the T30
class list so the unimplemented set is explicit in code. The generated corpus has frames
for 50 classes: the ten stair/edge classes (`base14_pending.frames.txt`), 38 frames generated
from the remaining 43 (`base14_missing.frames.txt`), plus the generated
`base14_pipebase.frames.txt` and `base14_estrm.frames.txt`. All 50 have
decoders; the pending inventory is now empty. Two
of the 43 (TCH_PSCONFIG, TCH_GROUPIDCONFIG) produced no vendor entity frame, two failed
generation (default instances hang or crash AutoCAD; see
`fixtures/generated/README.md`), and TCH_3DSOLID is a non-entity object in the named object
dictionary rather than an entity record.
Four of the 38 frames (TCH_FIRE_EXTINGUISHER, TCH_PARKING, TCH_PARKINGSPACE,
TCH_VERTICALSECTION_FEED) came from HIDDEN block definitions after the model-space default
instance could not be saved via the default creation path. TCH_ESTRM and TCH_PIPEBASE now have
generated base-14 fixtures from `YACRTCHESTRM` / `YACRTCHPIPEBASE`; TCH_MIX_ROAD is a transient jig helper (not persisted in DWG).

## arch


## hvac


## water


## electric


## structure

- none

## general
