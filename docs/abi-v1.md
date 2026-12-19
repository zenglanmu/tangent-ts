# ABI v1 binary frames

All fields are little-endian. `u64` is read as `bigint`; coordinates are IEEE-754
`f64`.

## Records frame (host → plugin)

```
u32 magic = 0x59414E44 ("YAND")
u32 abi   = 1
u64 token
u64 generation
u32 record_count
per record:
  u16 class_len, class bytes
  u32 dwg_version          // 1027 = AC1027
  u8  source               // 0 = UnknownEntity, 1 = ProxyEntity
  u64 handle
  u32 main_bits, u32 main_len, main bytes
  u32 text_bits, u32 text_len, text bytes
  u32 handle_bits, u32 handle_len, handle bytes
  u32 main_skip_bits, u32 text_skip_bits, u32 handle_skip_bits
  u32 reference_count, u64 references...
```

`*_skip_bits` is the number of bits the common entity header consumes in each
stream. The plugin starts reading the `TCH_*` class body at those offsets. For
proxy records `main`/`text` already are the class body, so all three skips are 0.

### Optional XDATA trailer

AutoCAD XDATA (decoded entity EED, group 1000 strings per registered
application) lives outside the class streams, so it travels in an optional
trailer after the last record. Frames without the trailer parse unchanged.

```
u32 magic = 0x58444159 ("YADX")
u32 abi   = 1
u32 entry_count
per entry:
  u64 handle
  u32 group_count
  per group:
    u32 name_len, name bytes (UTF-8)
    u32 string_count
    per string: u32 len, UTF-8 bytes
```

An entry's `handle` must name a record in the same frame; duplicate entries or
unknown handles are refused. Each application carries its group-1000 string
values in stored order. The host omits the trailer when no record has XDATA.

## Result frame (plugin → host)

```
u32 magic = 0x59414E52 ("YANR")
u32 abi   = 1
u64 token
u64 generation
u32 status            // 0 ok, 1 unsupported
u32 applied           // must equal the total number of primitives below
u32 diagnostic_count  // <= 16
per diagnostic: u16 len, UTF-8 bytes   // len <= 512
u32 entity_count
per entity:
  u64 handle
  u32 primitive_count
  per primitive:
    u8 kind
    0 = connected lines: u32 point_count, point_count * (f64 x, f64 y, f64 z)
    1 = segments:        u32 point_count (even), point_count * (f64 x, f64 y, f64 z)
    2 = arc:             f64 cx, cy, cz, radius, start_angle, sweep
    3 = circle:          f64 cx, cy, cz, radius
    4 = text:            f64 x, y, z, height, rotation, wrap_width (0 = none),
                         u8 attachment (1..9), u16 text_len, UTF-8 bytes
    5 = block insert:    u64 block_handle, f64 ox, oy, oz,
                         f64 sx, sy, sz, f64 rotation
    6 = affine block:    u64 block_handle, f64 ox, oy, oz,
                         f64 xx, xy, xz, f64 yx, yy, yz, f64 zx, zy, zz
                         (3x3 basis columns; fixed 105-byte payload)
    7 = fitted block:    u64 block_handle, f64 ox, oy, oz,
                         f64 tx, ty, tz, f64 rotation, u8 anchor, u8 flags
                         (fixed 67-byte payload; host measures block extents:
                          positive target fits that world size, non-positive is
                          explicit scale with -1 = unit; anchor 0 origin,
                          1 XY bbox centre, 2 XY bottom-centre; flag bit0
                          makes Y follow fitted X for tall blocks)
```

Limits: records frame <= 64 MiB; result <= 32 MiB; diagnostics <= 16 entries of
<= 512 B; `applied` <= 2,000,000; total primitives <= 2,000,000; points in one
primitive <= 1,000,000. The 32 MiB result cap matches the semantics-frame bound;
full-drawing spatial results for the largest fixtures reach about 6.8 MiB.

The host enforces `applied == primitive_count`. A pass with records that returns
`status=0, applied=0` is rejected as `vendor.empty_success`; `status=1` carrying
primitives is rejected as `vendor.unsupported_with_primitives`. Truncation,
trailing bytes, non-finite coordinates, mismatched magic/ABI/token/generation,
and non-UTF-8 diagnostics are rejected rather than repaired.

## Coverage proof

Every input record must end up in exactly one bucket: decoded, unsupported, or
valid-but-not-drawable (`no_display`). The plugin emits
`vendor.tch.unaccounted` when the three counts do not sum to `record_count`.

## Optional registration extension

ABI stays **1** and neither frame layout changes. The module may additionally
export and expose on `globalThis.__YACR_VENDOR_PLUGIN__`:

```ts
export function register(host: VendorPluginHost): void;
```

The host calls `register` at most once at startup. A missing export, a throwing
`register`, or a handler returning `null` is “no provider”: decoding is never
blocked and the host keeps its built-in property palette / command path.

Events consumed by this plugin:

- `properties(selection)` → `PluginPropertyPanel | null`. The panel carries
  `kind` (record class), `handle` (uppercase hex), and groups
  `identity`, `geometry`, `text` with machine row keys (`identity.class`,
  `identity.handle`, `identity.layer`, `identity.source`,
  `identity.dwg_version`, `identity.record_bytes`, `identity.references`,
  `wall.*`, `column.*`, `text.*`, `opening.*`). The host translates
  `properties.tch.<key>`; unknown keys fall back to the raw key. The plugin
  emits no HTML, DOM, or localized text.
- `command(request)` → `{ handled: true, messageKey } | null`. For a resolved
  TCH record and an edit command (`MOVE`, `COPY`, `ERASE`, `ROTATE`, `SCALE`,
  `MIRROR`, `STRETCH`, `TRIM`, `EXTEND`, `OFFSET`, `EXPLODE`, `ARRAY`,
  `PEDIT`, `FILLET`, `CHAMFER`) it refuses with
  `vendor.editing.unsupported`. Draw commands are not intercepted.
- `cad-status` is optional and unused by this plugin.

Both handlers are synchronous and must not throw; malformed or unknown input
returns `null`. Only a single selection (`count === 1`, `!empty`, non-mixed
`handle` row with a hex u64) is resolved against records cached by the last
`decode`. Multi-selection is pass-through because the wire status carries only
the intersection of selection rows, not a per-entity list.

Numeric panel values use up to 3 decimals with trailing zeros trimmed; points
are `x, y, z`. Non-finite numbers omit the row, and non-numeric fallbacks are
the literal `unknown`.

`decode` caches the parsed `VendorRecord[]` for handle lookup, clears the cache
at the start of every call, and leaves it empty when it throws. Memory is
bounded by the records-frame limit (<= 64 MiB); record streams are views into
that single `ArrayBuffer`, so the frame stays reachable until the next decode
but is not copied.

## Semantics frames (YANE / YANS)

A second namespace, not a change to the ABI v1 records/result pair (ADR 0030
D7/D8). It carries the DWG-version-independent semantics that `.ymodel`
persists in `tables/vendor.json`.

- `extractSemantics(recordsYAND) -> YANE`: import only. The plugin parses the
  same records frame and returns one row per record; it emits no primitives.
- `YANS`: the host builds it from `tables/vendor.json` on reopen and passes it
  to `decode`. `decode` dispatches on the input magic (`YAND` / `YANS`) and
  still returns the existing `YANR` primitive result.
- Both directions use the same little-endian layout (different magic so a
  direction mistake is refused):

```
u32 magic            // 0x59414E45 "YANE" (plugin -> host) or
                     // 0x59414E53 "YANS" (host -> plugin)
u32 abi = 1
u64 token
u64 generation
u32 row_count
per row:
  u64 key            // pass-local key: the source handle on both paths
  u64 source_handle
  u32 row_len, row bytes   // UTF-8 JSON object, see below
```

`row` is the same object the host persists:

```json
{
  "kind": "tch", "class": "TCH_WALL", "schema": 1,
  "status": "ok", "diagnostics": [],
  "source": { "handle": "2F", "dwg_version": 1027, "tch_base": 6,
              "class_version": 1, "decoder": 1, "raw_sha256": "…（可选）" },
  "units": { "scale": 100, "unit": "mm" },
  "attributes": [ { "name": "MATERIAL", "type": "i32", "value": 60 } ],
  "params": { "start": [0, 0, 0], "end": [4000, 0, 0], "left": 120, "right": 120, "height": 3000 },
  "refs": [ { "role": "wall", "entity": "<id>", "handle": "1A2B" } ]
}
```

Rules:

- Rows are bounded (row <= 1 MiB, frame <= 32 MiB, rows <= 200,000); a row that
  exceeds the bound is `status: "unsupported"` with a stable diagnostic, never
  silently dropped.
- `schema` is the vendor semantics version. The plugin refuses a row with
  `schema > max` using `vendor.semantics.unsupported_schema`; it never renders
  an empty success. Within one major, new fields are additive and defaulted;
  renaming/removing a field bumps the major.
- `status: "unsupported"` is not an error: it records a record the decoder
  already refuses. `diagnostics` preserves the import-time reason codes.
- `key` is opaque to the plugin: it is echoed in the primitive result group so
  the host can attach primitives to the right entity. The host resolves the
  pass-local key; the plugin never invents a persistent id.
- The host validates the row count, token/generation, UTF-8 JSON, and bounds
  before writing `tables/vendor.json`. A semantics validation failure is
  reported as `vendor.semantics.*` and does not block the primitive display
  pass or write a partial table.
## Universal attribute table (semantics rows)

`attributes` is not class-specific: `extractSemantics` decodes the shared
`TchBase` field bag and the `TDBXDATAMAP` block for **every** record and writes
the items as `{ name, type, value }`:

| type | value |
|---|---|
| `bool` / `char` / `short` / `long` / `double` | JSON number (bool is `true`/`false`) |
| `text` | string |
| `point2d` | `[x, y]` |
| `point3d` | `[x, y, z]` |
| `handle` | uppercase hex string |
| `bag` | nested array of `{ name, type, value }` |

R2007+ class strings after the shared table are appended as `text.<n>`. A class
without a geometry decoder keeps its parameters: the row is `status: "partial"`
with `vendor.tch.geometry_not_implemented` when attributes were read, and
`status: "unsupported"` with `vendor.tch.semantics_not_implemented` when the
body could not be read at all. `source.protected` is `true` for a base 9…14
protected body, and `source.tch_base` is the plaintext base version.

## Optional multi-view extension

ABI stays **1** and neither frame layout changes. The module may additionally
export and expose on `globalThis.__YACR_VENDOR_PLUGIN__`:

```ts
export function decodeView(
  records: ArrayBuffer,
  kind: 'plan' | 'elevation' | 'section' | 'axon' | 'spatial',
  options?: { angleDeg?: number; sectionY?: number },
): ArrayBuffer;
```

`kind === 'plan'` returns exactly `decode(records)`. `elevation`/`section`/`axon`
rebuild the parameter model (walls, curved walls, columns, doors/windows, slabs,
vertical panels, rails, steps, balconies, handrails, multi-view inserts) from
either a records frame (`YAND`) or a semantics frame (`YANS`) and return the
unchanged `YANR` result frame with screen-space 2D primitives. `spatial` returns
the same model in **world-space 3D** (z = height) while keeping every plan
primitive of classes without a 3D model, so a 3D camera supplies elevation, side,
isometric and orbit views. An unknown kind throws `vendor.tch.view_kind: <kind>`;
`section` without a numeric `sectionY` throws `vendor.tch.view_section_plane`.

> Note: Tianzheng's native T30 multi-view is per-class 2D/3D draw dispatch
> plus object-stored fixed-view selectors (see
> `../docs/tianzheng-views.md`); `elevation`/`section`/`axon` here are an
> optional host-side parameter projection, not a reconstruction of that native
> dispatch.
