# Built-in TCH block definitions

Tianzheng entities often draw themselves through a block reference stored in a
handle field (`TCH_OPENING` `block2d`, equipment/valve blocks, multi-view block
inserts). A source DWG normally carries the block definitions; when a handle is
empty or the block definition is absent, the record cannot be drawn from geometry
alone. To close that gap, the project embeds the standard T30 2D symbol block
libraries instead of requiring the source DWG.

## Current embedded set

Generated files: `plugins/tch/src/blocks/builtin.ts` +
`whlib2d.ts` + `polyshape.ts` (395 blocks, 39,635 segments); test:
`vendor-plugin-builtin-blocks.test.ts` (3 tests: library contents, DOOR2D
and WIN2D insert-transform coordinate checks). Source libraries from `C:\Tangent\TArchT30V1\Dwb\`:

| library | entries | sha256 |
|---|---|---|
| `TchSys.DWB` | 14 (2D entries; 3D entries skipped) | `3f0fdebafc594a2920f023b4cb5f38299e2a2af6ff91000ba3c7e718162e2520` |
| `WinLib2D.DWB` | 12 | `22e62d486d310e50b00b692e8266133b674251375aa22402adc796b2bd0d1085` |
| `DorLib2D.DWB` | 154 | `5b8ce615f9ac444719a271d260f126c5029f9f6037fe4ad7495ba2422895a836` |
| `lvtry.DWB` | 79 (of 121 entries; plain geometry only) | `483ce7777a7490f3af1cdfc416b4041fb9e225685c5f0c9d249cbe930e1914bc` |
| `EBalLib.DWB` | 34 | `n/a` |
| `WHLib2D.DWB` | 11 | `10769e6feb9a75534ffb80c3728466e646331a83d4a0cecd470224f2ed688c7f` |
| `PolyShape.DWB` | 91 | `8afec60b87fb3590ff4f66367984ee218a2b156f51ad1dde5311fa32fb4e04e5` |
| `TchSys.DWB` 3D | 6 (wireframe faces/lines) | `3f0fdebafc594a2920f023b4cb5f38299e2a2af6ff91000ba3c7e718162e2520` |

EBalLib entries use the `$EBALLIB$<entry>` prefix (`$EBALLIB$00000011` ...).
Canonical names match the DWG block names: `$TCHSYS$DOOR2D`,
`$TCHSYS$WIN2D`, `$WINLIB2D$00000001`, `$DORLIB2D$00000001`,
`$LVTRY$00000171`, `$WHLIB2D$00000002`, ... Lookup is case-insensitive via
`tchBuiltinBlock(name)`. `src/blocks/tchsys3d.ts` separately embeds the six
TchSys 3D wireframe blocks (`$TCHSYS$DOOR3D`, `DOOR3D/WIN3D/DWIN3D/...`),
for `TCH_OPENING` spatial fallback when `block3d` is missing (DOOR3D for kind0,
WIN3D for kind1/3/4/5, DOOR3D for kind6, two mirrored DOOR3D leaves for kind7).

SumpPit also has a small non-DWB fallback: `SUMP_PUMP_BUILTIN_POINTS`
(`plugins/tch/src/blocks/sumppit-pump.ts`) is a unit-radius pump outline used when a
`TCH_SUMPPIT` pump handle is 0 (`vendor.tch.sumppit_pump_builtin_fallback`).

## Extraction

The DWB container starts with `ArchStar DWG  Library 1.0`, then 32-byte names +
4-byte offsets. Each blob has `AS LZW 1.0 ` + a 16-bit decoded size and its LZW
stream begins at offset 0x28. The stream uses libtiff's old-style (LSW-first,
late width-change) LZW; decoded blobs are ordinary `AC1015` DWGs. Their
model-space `LINE`/`ARC`/`CIRCLE`/`LWPOLYLINE` geometry is converted to local
2D segments. `TWODOOR` contains 100 `Face3D` entities and the `lvtry` entries
contain 384 unsupported entities; those blocks are skipped and marked
`partial: true`.

The data file is generated; do not hand-edit it. `Opening.DWB` entries are TCH
opening instances referencing these same symbol libraries (`$WINLIB2D$...`,
`$DorLib2D$...`, `$WDLIB3D$...`), so they are not needed as block sources.

## Use and boundaries

- `TCH_OPENING` missing `block2d`: kinds 0/6/7 draw the built-in
  `$TCHSYS$DOOR2D` symbol, kinds 1/3/4 draw `$TCHSYS$WIN2D`, transformed with
  the same origin / rotation / non-uniform scale as a block insert. Diagnostics:
  `vendor.tch.opening_builtin_symbol` (kinds 3/4/6/7 also add
  `vendor.tch.opening_kind_symbol_approx`) and, for a partial source block,
  `vendor.tch.builtin_block_partial`.
- `TCH_EQUIPMENT` / `TCH_PIPEVALVE`: when the symbol block handle is empty,
  the record's inline block/class name is looked up in the embedded table and
  the built-in segments are emitted with the same insert transform.
- Composite (`kind=8`) child openings with a missing `partBlock2d` handle keep
  decoding (diagnostic `vendor.tch.opening_group_part_block_missing`) and use
  the same embedded `DOOR2D`/`WIN2D` fallback for their supported symbol kind, so the
  built-in library covers nested parts as well.
- Nonzero block handles still emit kind-5 block references and are resolved by
  the host from the source DWG. This plugin-side embedded table is used only for
  the local `TCH_OPENING` missing-block fallback; host layout stays free of TCH
  block data.
- 3D block libraries (`WDLib3D.DWB`), equipment/valve symbol libraries and
  arbitrary user blocks are not embedded yet.

## Verification

- `cd plugins/tch && npm test`: 503 passed (includes the 3 built-in-block tests).
- The full Rust workspace remains NOT RUN (solidcore git dependency not
  fetchable here). No host-side TCH block table is added.
