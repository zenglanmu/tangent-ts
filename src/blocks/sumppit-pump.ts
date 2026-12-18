// Built-in fallback symbol for `TCH_SUMPPIT` plan pump blocks when the source
// block handle is 0.  TCH pump blocks are normally supplied by the source DWG;
// this unit-circle symbol keeps the plan visible when that reference is gone.
// Coordinates are local (unit radius 0.5); the SumpPit decoder scales them to
// the recorded pump plan dimensions.
export const SUMP_PUMP_BUILTIN_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0], [0.46194, 0.19134], [0.35355, 0.35355], [0.19134, 0.46194],
  [0, 0.5], [-0.19134, 0.46194], [-0.35355, 0.35355], [-0.46194, 0.19134],
  [-0.5, 0], [-0.46194, -0.19134], [-0.35355, -0.35355], [-0.19134, -0.46194],
  [0, -0.5], [0.19134, -0.46194], [0.35355, -0.35355], [0.46194, -0.19134],
];
