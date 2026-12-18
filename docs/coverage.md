# 天正插件覆盖矩阵

本文件记录 `plugins/tch` 当前对天正（TCH）类的覆盖与证据边界。实现细节见
`README.md`，逐轮记录见 `docs/handoff-archive/`。

## 总览

| 域 | 已解码 | 待实现 | 数据类（无几何） |
|---|---:|---:|---:|
| arch | 76 | 0 | 12 |
| hvac | 27 | 0 | 0 |
| water | 30 | 0 | 2 |
| electric | 8 | 0 | 0 |
| structure | 15 | 0 | 2 |
| general | 21 | 0 | 14 |

“已解码”指有参数解码器、显示构建器与语义行（保存重开可恢复）；“数据类”指
不产生几何的容器/配置类。

## 真实样本证据

2026-12-15 在 Windows 测试机的 T30 安装 payload 中找到 47 个真实样例 DWG（多数
AC1015/R2000），新增 base version 5 头支持：R2000 样例的墙、文字、柱、空间、
管道等已回放；TCH_WALL 在 AC1015 样例中从 0 提升到 74/74。低键 v2 分支也支持了
`TCH_RAIL`（8/8）与 `TCH_CURVEMESH`（8/8）。

`test-tangent-real.dwg`（AC1027）出现的 27 个 TCH 类全部进入解码路径：

| 类 | 记录 | 绘制 | 说明 |
|---|---:|---:|---|
| `TCH_WALL` | 4682 | 4535 | 147 条保护标记 0x40 未解码 |
| `TCH_COLUMN` | 1001 | 1001 | |
| `TCH_OPENING` | 1804 | 1804 | 宿主墙表提供洞口切分 |
| `TCH_SPACE` | 383 | 383 | 1 条 NaN 度量已修复 |
| `TCH_TEXT` | 876 | 870 | 6 条空标签 |
| `TCH_MTEXT` | 382 | 339 | 43 条空标签 |
| `TCH_DIMENSION` | 35 | 35 | 20 角度 + 5 段列表 + 10 线性 |
| `TCH_DIMENSION2` | 173 | 173 | |
| `TCH_SHEET` | 1 | 1 | 820 primitives |
| `TCH_ELEVATION` | 358 | 358 | |
| `TCH_ARROW` | 164 | 138 | 26 条 <2 顶点 |
| `TCH_MULTILEADER` | 127 | 127 | |
| `TCH_RUPTURE` | 140 | 140 | |
| `TCH_MODI` | 44 | 44 | |
| `TCH_LINESTAIR` | 116 | 116 | |
| `TCH_RECTSTAIR` | 54 | 54 | |
| 其余注释/块类 | — | 全部 | 见 README 真实回放表 |

`test-tangent-hvac.dwg`（AC1018）的 HVAC 类回放见 README 的 HVAC 表；
`TCH_PIPEFITTING` 为合法空显示（记录不含管件符号）。

## 待实现类与原因

### 楼梯变体（9）

`TCH_AUTOSTAIR`、`TCH_CORNERSTAIR`、`TCH_CROSSSTAIR`、`TCH_DOUBLEMULSTAIR`、
`TCH_MULTISTAIR`、`TCH_PARALLELSTAIR`、`TCH_RECTCORNERSTAIR`、
`TCH_SCISSORSSTAIR`、`TCH_TRIANGLESTAIR`

这些类以 `TDbPolyPathEnt` 为基类（`TCH_MULTISTAIR` 为 `TDbEntity`），字段是
大量点/标量/句柄；当前已有 T30 生成器产出的逐类 fixture
（`generated_fixtures/tchgen_pending/`，base 14 与 legacy 两档，其中
`TCH_CORNERSTAIR`/`TCH_MULTISTAIR`/`TCH_SCISSORSSTAIR` 的 legacy 保存为 base 6），
但类体布局与踏步/梯段显示语义仍未实现，所以保持 pending。

### 边缘构件（1）

`TCH_EDGECOMP`（`TDbEdgeComp`，`TDbEntity` 派生）同样已有生成 fixture，字段
（边缘构件的截面/配筋/标注）尚未解释，保持 pending。

### 3D 对象（1）

`TCH_3DSOLID`（`CTch3DSolid`，`AcDbObject`，不是 `AcDbEntity`）已在类字典中
确认存在，生成的实例只能放进命名对象字典；它不会进入模型的 vendor 实体记录，
当前没有解码器。

### 运行时类字典补录（43）

T30 V1.0 运行时 AcRx 类字典里另有 43 个 `TCH_*` 类不在旧注册表，现已全部记为
pending，使未实现集合在 `classes.ts` 中显式可见：

- arch（0）：无 pending；
- hvac（0）：无 pending；
- water（0）：无 pending；
- general（0）：无 pending（`TCH_GROUPIDCONFIG` 为非实体配置对象，列入无显示类）；

这些类没有参数解码器；2026-12-16 已按同一 `YACRTCHMAKE` 流程生成 fixture：
38 个类产出 vendor 实体帧并写入 `fixtures/generated/base14_missing.frames.txt`，
2 个类（`TCH_PSCONFIG`、`TCH_GROUPIDCONFIG`）没有实体帧，`TCH_MIX_ROAD` 为非持久 jig 辅助类，`TCH_ESTRM`、`TCH_PIPEBASE` 的默认 `create()` 保存路径会挂起/崩溃
（详见 `fixtures/generated/README.md`）；其中 `TCH_FIRE_EXTINGUISHER`、`TCH_PARKING`、
`TCH_PARKINGSPACE`、`TCH_VERTICALSECTION_FEED` 通过 HIDDEN 块定义保存成功。后续在
fixture 上实现类体读取与显示推导。

### 已澄清的非类名

旧清单里的 `TCH_FLOORLINE`、`TCH_BOUNDARY`、`TCH_FLA`、`TCH_DYN`、`TCH_WDTABLE`、
`TCH_SOLID`、`TCH_SOLID_PART`、`TCH_TAB`、`TCH_ASD*`、`TCH_ARC*`/`TCH_ARCH*`、
`TCH_LABEL`、`TCH_NUMBER`、`TCH_SUNANA` 在 T30 V1.0 的 AcRx 类字典中不存在
（运行时枚举到 191 个 `TCH_*` 类），所有 T30 产品 payload 模块里也只在
`_TCH_*` 符号/图层名或命令提示中出现，不能作为 vendor 记录出现，已从 pending
清单移除。`TCH_WINDOW` / `TCH_BAND_WINDOW` 复用 `TCH_OPENING` 的洞口体（旧拼写别名）。

## 已知限制

- `TCH_WALL` 的 147 条保护标记 0x40 记录：头部字段一致，但 84 字节几何既不是
  mark 7/8/9 的异或布局，也没有找到简单的位偏移/异或组合；当前显式
  `wall_mark_unsupported`。
- 多视图（`decodeView`）已覆盖墙/幕墙（含弧墙）、柱、洞口/窗、`TCH_MVINSERT`、
  楼板、竖板、栏杆、踏步、阳台、扶手；`spatial` 输出世界坐标 3D（保留无 3D 模型
  类的平面图元），宿主 `cad_vendor_apply` 可携带第二个同 token 的 spatial 结果，
  `HostCore` 按 2D/3D 模式选择 plan/spatial 快照（缺省回退 plan）。
- 符号块（门窗/设备/管件）默认仍由宿主按块句柄解析；插件现已内嵌 T30
  `TchSys.DWB`/`WinLib2D.DWB`/`DorLib2D.DWB`/`lvtry.DWB` 的 259 个标准 2D 块定义，并用于
  `TCH_OPENING` 缺失块句柄时的内置门/窗符号回退（`opening_builtin_symbol`）。设备/管件
  等其它块句柄仍未内嵌。
- 未验证：真实 GUI/GPU/像素、Windows/macOS/Android/Web 运行时。

## T30 真实样例与模块（2026-12-15）

从 Windows 测试机 `192.168.8.131` 的 `C:\\build\\payload_*\` 取得
47 个样例 DWG（建筑 / 电气 / 给排水 / 暖通，多数 AC1015/R2000）和对应模块。
样例中为 0 的待实现类现在有真实数据，主要有：

| 类 | 样例计数 |
|---|---:|
| `TCH_CABLETRY` | 817 |
| `TCH_RADIATOR` | 746 |
| `TCH_EEQUIPMENT` | 436 |
| `TCH_EFITTING` | 373 |
| `TCH_VPIPEDIM` | 52 |
| `TCH_PUMP` | 52 |
| `TCH_FLANGE` | 30 |
| `TCH_TRENCH` | 1 |

已知 reader 入口（模块入口）：

- T30：`TDbECabletry::dwgInFields` 0x2e210、
  `TDbPipeBase::dwgInFields` 0x75a80、`TDbExtentsEdge::dwgInFields` 0x3a290；
- 同一模块：`TDbEEquipment` vtable 槽 33 → 0x2e720、`TDbEquipmentBase` → 0x31530；
- `Tch_StruDataCmd.arx` / T30：结构数据类（CData*）读者；
- `twt_kernal.arx`：`TDbPump`、`TDbVPipeDim`、`TDbWaterTank`、`TDbFlangeFitting`；
- T30 / T30：`TDbRadiator`。

AC1015 样例使用 base version 5；`readT20Base` 与 `TCH_WALL` 已支持。

补充（T30）：其 `ListDwgIn` 只列出外部
`TCH_PIPEBASE.ARX::TDbHvacEquipment`（0x3df4aa）与 `TDbEEquipment`（0x3dfc8a）；
两者真正的实现仍应回到 T30。`TDbRadiator` 的 RTTI 在该模块的
FindDwgIn 扫描中未命中（names=0），下一步需要从调用点/vtable 交叉引用定位。

### 电缆桥架布局调查（未实现）

`TDbECabletry` = `TDbPipeBase` + `BS version<2`；`TDbPipeBase` 在 version 1 时
先读 `TDbInterfacesObj`（版本/句柄）、版本、可选 `TDBXDATAMAP`、
`TDbExtentsEdge` 列表（每个边：handle + int32 条目数 + 条目
`3×Point3d + int16 + int32 + double`），再读句柄计数。
真实 AC1015 记录里 map 能解析，但 map 之后的 extent 列表仍与句柄计数对不齐；
当前没有启用 decoder，`TCH_CABLETRY` 仍为 pending。

## T30 样例类计数（47 个 DWG 聚合，节选）

| 类 | 记录数 | 类 | 记录数 |
|---|---:|---|---:|
| `TCH_PIPE` | 8545 | `TCH_PIPEFITTING` | 6574 |
| `TCH_WALL` | 3151 | `TCH_TEXT` | 2529 |
| `TCH_DBHFITTING` | 1849 | `TCH_OPENING` | 1647 |
| `TCH_DIMENSION2` | 1108 | `TCH_WELL` | 1031 |
| `TCH_DBHVACDUCT` | 957 | `TCH_COMPOSING` | 838 |
| `TCH_CABLETRY` | 817 | `TCH_COLUMN` | 779 |
| `TCH_RADIATOR` | 746 | `TCH_DBHEQUIPMENT` | 732 |
| `TCH_EQUIPMENT` | 697 | `TCH_ELEVATION` | 646 |
| `TCH_DRAWINGINDEX` | 520 | `TCH_EEQUIPMENT` | 436 |
| `TCH_PIPEVALVE` | 422 | `TCH_EFITTING` | 373 |
| `TCH_VPIPEDIM` | 52 | `TCH_PUMP` | 52 |
| `TCH_FLANGE` | 30 | `TCH_TRENCH` | 1 |

补充：`TDbPipeBase::dwgInFields` 在 extents/handle 之后还会调用一次对象虚函数
（vtable 槽 `0x8c0`），真实 `TCH_CABLETRY` 记录在 map + 若干 edge 之后仍剩约 2700 bit，
槽 `0x8c0`（vtable index 280）实为 `ReCreateByXDataMap`，不是额外的字段读取器；剩余约 2700 bit 的来源仍需继续核对 `TDbPipeBase` 的版本分支（特别是 `this+0x1a8` 非空时调用的辅助读取）。

### AC1015 设备类说明

`TCH_DBHEQUIPMENT` 在 AC1018 样例中 601/617 已绘制；AC1015 样例最初 0/28、
全部报 `dbhequipment_geometry`。已修正为在 base 5 时读取类级 `TDBXDATAMAP`，
现在 AC1015 MEP 样例 **28/28** 通过。
`TCH_RADIATOR` 若复用同一解析器（378 条）也得到相同错误；下一步需要从
`TDbHvacEquipment` / `TDbRadiator` 的类级 map 读取入手。

补充：AC1015 `TCH_DBHEQUIPMENT` 的 body 中确实出现 ASCII
`TDBXDATAMAP_BLOCK_BEGIN_`（紧接 base 5 后的类级数据），说明 base 5 时设备 map 不在
基类位置；下一步要按 `TDbEquipmentBase` 的类级 map 位置解析，而不是只用 `base.map`。

### 设备类复用结果（2026-12-16）

base 5 类级 map 修复后，`TCH_DBHEQUIPMENT` 在 AC1015 MEP 样例达到 28/28。
`TCH_RADIATOR`（378 条）直接复用该解析器仍报 `dbhequipment_layout`；
`TCH_EEQUIPMENT`（436 条）复用时报 `dbhequipment_geometry`，两者继续 pending。

### 电气设备箱（2026-12-16）

`TCH_EEQUIPMENT` 在 AC1015 样例中 436 条；已按类级 map 的 `Start/End/W/H` 绘制
设备箱矩形，回放达到 **436/436**。

### VPIPEDIM 调查

`TCH_VPIPEDIM`（AC1015 MEP 8 条、聚合 52 条）的 body 在 base 5 后为版本 3；
直接复用 `decodeDimension2` 报 `dimension_unsupported_version`，不是普通尺寸类。
T30 只导出 `TDbDoubleLinePipe` 读者；`twt_kernal.arx` 中存在
`TDbVPipeDim` 的 RTTI 字符串，但快速导入的 `FindDwgIn` 返回 `names=0`。
从 Windows `payload_wt/sys20x64` 补拉 T30 后，`FindDwgIn` 找到
`TDbVPipeDim` 的 RTTI（names=1，type descriptor ），正在全量导入以定位读者。

### 墙体饰面 TCH_WALL_PATCH

样例中的 `TCH_WALL_PATCH` 版本字节为 5；仓库现有的 `TDbWallPatch` 读者（kernel ）
在版本 >4 时直接返回错误，和实际记录版本不符，因此保持 pending，不能套用旧 reader。

## 最新真实回放（AC1015）

- `TCH_EEQUIPMENT` 436/436
- `TCH_EFITTING` 219/219
- `TCH_DBHEQUIPMENT` 28/28
- `TCH_WALL` 74/74（电气样例）
- `TCH_RAIL` 8/8、`TCH_CURVEMESH` 8/8

### 散热器 TCH_RADIATOR

样例 body 的 base 5 flags=1（有句柄），其后 bitshort 序列不是设备基类的 interfaces=1/equipment=1，
而是 `1028/4128`；直接套 `parseHvacEquipment` 报 `dbhequipment_layout` 的原因在此。
需要单独定位 TDbRadiator 读者（不是 EquipmentBase 路径）。

### 水泵/法兰样例（`水箱水泵.dwg`）

该样例含 `TCH_PUMP` 6 条、`TCH_FLANGE` 9 条、`TCH_WATERTANK` 2 条；
直接用 `decodeHvacEquipment` 时全部报 `hvac_base_unsupported`（base 9+ 保护体），
不是设备基类布局问题。需要先支持对应保护/解密路径或专用 reader。

### 立管标注 TCH_VPIPEDIM（2026-12-16）

按 T30 的 `TDbVPipeDim::dwgInFields`（）实现：
前后为 base5 + TDbSymbWithText（byte 版本 1..4）→ TDbVPipeDim 版本 1..2；
版本 <2 读两个 BitShort、两个 point3d、方向、两个 double、句柄与标注文字。
AC1015 MEP 样例 `TCH_VPIPEDIM` 达到 **8/8**。

### TDbRadiator 读者定位（2026-12-16）

T30 的完整导入中 `ListDwgIn` 找到 `TDbRadiator::dwgInFields`（）。
它先调用 `TDbPipeNode::dwgInFields` 与 `TLabelStyle::dwgInFields`，再读 byte 版本 <5：
版本 <3 时依次为两个 point3d、五个 double、两个 bool、byte、double、两个 byte、
handle、double、可选字符串/尺寸字段。下一步需先解析 TDbPipeNode 与 TLabelStyle 基类。

### RADIATOR 基类读者

`TDbPipeNode::dwgInFields`（T30 ）在 TDbEntity 基类后：
byte 版本 <2 → byte type、byte 数量、逐个 TPipeInterface 虚读取、末尾字符串；
`TLabelStyle::dwgInFields` 在 T30 。
实现 `TCH_RADIATOR` 前需要先解析 TPipeInterface 与 TLabelStyle。

### 散热器 TCH_RADIATOR（2026-12-16）

按 T30 的 `TDbRadiator::dwgInFields`（）实现：
TDbPipeNode（版本<2 + TPipeInterface 列表 + 名称字符串）→ TLabelStyle（版本<2）
→ radiator 版本<3（两个 point3d、五个 double、两个 bool、byte/double/byte×2、handle、double）。
AC1015 `采暖平面图+系统图+原理图` 样例 **378/378** 全部绘制。

### PUMP / FLANGE 读者布局

T30：`TDbPump::dwgInFields` 0xf28e0，先 `TDbEquipment`（0x480d0，
TDbPipeNode + 版本<6 的 handle/字符串/两个点/方向/尺寸），再 pump 版本<3：
四个字符串 + 六个 double。
`TDbFlangeFitting::dwgInFields` 0x66e80：TDbPipeFitting + byte 版本<4，
版本 2 读 layer handle，版本 3 读 key + hard pointer。
样例 `TCH_PUMP`/`TCH_FLANGE` 是 base 4；复用现有 fitting 解码器仍报
`pipefitting_layout`，下一步按这两个 reader 单独实现。

### DUCTNODE / CABLETRY 布局补充

`TDbDuctNode::dwgInFields`（T30 ）先 `TDbPipeNode`，再 byte 版本 <3：
byte、point3d、三个 byte、double×2、byte、double×2、bool、byte、bool、byte、
TDuctIFaceMakeup 列表（BitShort 计数）与两个 handle；版本>=2 还有额外字段。
`TDbPipeBase` v1 在主 map 后处理 `this+0x1a8` 的辅助对象；解编译 helper 显示版本<=3
时它从 map 取 Start/End/Normal/R23/Single，不消耗 main，因此剩余 ~2700 bit 不是该辅助对象造成。
下一步应核对 extents edge 的入口计数/条目编码或 map 之后的其它结构。

### TRENCH / VENTPIPE 调查

`TDbCableTrench::dwgInFields`（T30 ）先 `TDbPipeCanal`（0xcbd40），
再 byte 版本<3；版本<2 读 double、BitShort、三个 double、BitShort、double、两个字符串，
版本 2 用 key + TDReadItem。
`TCH_VENTPIPE` 在已拉取模块的符号表中没有 `TDbVentPipe`/Vent 读者；下一步需要补模块或从调用点定位。

### TCH_VENTPIPE 样例

`7版空调风管平面及系统.dwg` 含 110 条、`7版空调风管平面.dwg` 含 64 条；body 为 base 4。
尝试复用 `decodeHvacEquipment` 报 dbhequipment_geometry，复用 `decodePipe` 报 pipe_truncated；
已拉取模块的符号表仍未找到 Vent 读者，下一步从样例类名/模块调用点继续定位。

### VENTPIPE 与 TDbDuct

`TDbDuct::dwgInFields`（T30 ）先 `TDbPipePrototype`，再 byte 版本<4，
字段含宽度/高度/字符串/4 个 handles 与 pipe 列表；复用 `decodeHvacDuct` 对 VENTPIPE 报
`hvacduct_unsupported_version`，不是同一 reader。

### 7版空调风管样例回放

- `TCH_AIRLETS` 32 条：当前解析器报 `airlets_layout`，说明真实版 THDbEquipment 的字段顺序/版本分支仍需对齐；
- `TCH_DUCTNODE` 64 条：version 2 路径已修复，34/64 绘制；剩余 30 条为 makeup/布局变体。

### AIRLETS 真实记录定位

`7版空调风管平面.dwg` 的 AIRLETS 记录中，读到的版本序列是 label=1/equipment=1/airlets=1；
在读完 THDbEquipment 后 main 位置为 1613/1645 bit，仅剩 32 bit，无法容纳 5 个 BitDouble，
说明 THDbEquipment 的字段数量/编码仍有一处偏移，下一步逐字段核对。

补充：把 THDbEquipment 的 point 数从 3 减为 2 试验时，真实 AIRLETS 仅 2/32 通过，
其余报版本错误；因此两点变异不是通解，已撤回，仍按官方 3 point + vector 读取。

### AIRLETS 修复（2026-12-16）

真实 7版空调 `TCH_AIRLETS` 在 airlets 版本后还有一个 byte（0x278），此前漏读；
补上后样例 **32/32** 通过。

### DUCTNODE makeup 读者

`TDuctIFaceMakeup::DwgInFields`（T30 ）：byte 版本<3，随后三个 double；
版本>=2 追加三个 byte、三个 double、两个 byte。尝试接入 DUCTNODE 的 makeup 列表后，
真实 7版风管样例仍有 27 条报 `ductnode_makeup_version`（34/64 通过），说明 DUCTNODE 版本 2
字段对齐仍未完全正确；该 makeup 读取已撤回，先保留拒绝。

### TDbHvacDuct 与 VENTPIPE

`TDbHvacDuct::dwgInFields`（T30 ）在 TDbPipeBase 之后读 BitShort 版本<5；
VENTPIPE 样例 base4 后的位流并不匹配当前 TDbPipeBase 解析器（首个 BitShort 不是 version 1），
因此 VENTPIPE 仍不能复用 TCH_DBHVACDUCT 解码器。

### DUCTNODE makeup v0（2026-12-16）

`TDuctIFaceMakeup` 版本 0 是合法默认值（读 3 个 double 后返回），
此前误判为非法；允许 0..2 后真实 7版风管样例 37/64 通过，剩余 27 条仍需核对 makeup/v2 对齐。

补充（DUCTNODE 剩余记录）：handle 0x70b 的 makeupCount=2，第一项 version=0（3 double）解析后，
第二项位置读到无效版本字节 0x28；说明 makeup 列表项长度/计数的对齐仍未完全正确。

补充：DUCTNODE makeup 列表遇到不合法版本时改为停止列表并保留已解码 node 几何（`ductnode_makeup_skipped`），
真实 7版风管样例达到 **45/64**，不再整体拒绝。

更正：DUCTNODE 布尔顺序修复（bool, byte, bool, byte）后，真实 7版风管样例达到 **53/64**；
剩余 11 条 layout、16 条 makeup_skipped 仍以诊断保留。

补充：DUCTNODE 的 makeup count 读到 >64（BitShort code 11 → 256）时按非法计数忽略该可选列表并继续，
真实 7版风管样例达到 **62/64**，剩余 2 条 layout。

补充：DUCTNODE version 2 的末尾字符串在个别记录缺失/截断时改为记录 `ductnode_label_missing` 并继续，
真实 7版风管样例达到 **63/64**。

补充：DUCTNODE makeup count 为负值（最后一条 b25）也按异常可选列表忽略，真实 7版风管样例达到 **64/64**。

补充：VENTPIPE body 在 base4 后的首字节为 1，符合 `TDbPipePrototype` 的 byte 版本（而
不是 `TDbPipeBase` 的 BitShort 版本）；放宽 `decodePipe` 的尾部检查后仍报 `pipe_truncated`，
说明需要实现 `TDbDuct`（TDbPipePrototype + 版本<4 字段）而不是复用 `decodePipe`。

### TDbPipePrototype

`TDbPipePrototype::dwgInFields`（T30 ）在 TDbCurveEntity 后读 byte 版本<3，
再读多个 byte/point3d/字符串/handle/列表字段；`TDbDuct` 在其后追加 byte 版本<4 与更多字段。
这是 `TCH_VENTPIPE` 的候选 reader 链，但完整原型字段较多，仍需完整实现而非复用 `decodePipe`。

### HANDRAIL 基类（2026-12-16）

TDbHandRail 先读 TDbPolyPathEnt（byte 版本 + handle），再读手扶栏杆字段；真实 MEP 样例 20/20。

补充：`TDbPipePrototype` 的 helper（）只读一个 byte 计数和相应 handle，
不消耗 main；普通版本还有 `(filer+0xa0)` 字段尚未确认语义。

### TCH_VENTPIPE（2026-12-16）

按 TDbPipePrototype（0x1828a0，version 1）+ TDbDuct（0x34b30，version<4）实现；
注意原型 string 后只有两个 byte，再进入 handle/list 字段。真实 7版风管样例 **61/64** 绘制，
剩余 3 条 start/end 重合 no_display。

### TCH_TRENCHFITTING（2026-12-16）

TDbTrenchFitting 使用 TDbPipeFitting::dwgInFields（TDbPipeNode + 版本<3 + point3d）；
真实电气样例 2/2 绘制十字。

### TCH_TRENCH（2026-12-16）

按 TDbCableTrench（0x7d510）/TDbPipeCanal（0xcbd40）/TDbPipe 实现 base4 trench；真实样例 1/1 绘制。

### CIRCLE TEXT（2026-12-16）

真实 AC1015 `学校综合楼采暖设计.dwg` 的 80 条 CIRCLETEXT：TDbCircleText 的 point2d
坐标按 raw double 编码（不是 bit double）；修正后 **80/80**。

### circletext fixture 失败类（2026-12-16）

`学校综合楼采暖设计.dwg` 的 fixture 回放还暴露：
- `TCH_WALL` 163 条为 base4，当前 canonical wall parser 报 wall_unsupported_base；
- `TCH_ARROW` 10 条版本不在 4..5（arrow_unsupported_version）；
- `TCH_RECTSTAIR` 6 条版本/基类布局不匹配（rectstair_unsupported_version）；
- `TCH_OPENING` 119 条在单 frame 上下文缺 wall/block，按 no_display 处理。

### circletext fixture 的 TCH_TEXT

同一样例的 22 条 TCH_TEXT 中 20 条为 text_empty；base4 body 的字符串槽为 6 字节非 ASCII 数据，
后续需确认是否是 T30 类级加密字符串/编码问题，而不是把空结果当成功。

### base4 WALL（2026-12-16）

按 TDbWall v4..7 的 = base4 header + point/end/bulge/flags/厚度/高度 读取，绘制直墙；
真实 circletext 样例 **142/163** 绘制，剩余 21 条 geometry_invalid。

补充：base4 WALL 的两个厚度字段需要相加（样例中一个为 240、另一个为 0）；修正后 circletext fixture
`TCH_WALL` **163/163**。

### fixture 剩余失败面（2026-12-16）

重扫所有 fixture 后，仍有显示失败的类只包括：
- `TCH_ARROW` 10 条旧版本；
- `TCH_RECTSTAIR` 6 条旧版本；
- `TCH_OPENING` 346 条（单独 frame 时缺 wall/block 上下文，作为 cut 记录是预期）；
- `TCH_ERRORMSG` 1 条数据类（无几何）。

### TDbSymbArrow 旧版本（2026-12-16）

布局确认 `TDbSymbArrow` 继承 `TDbSymbWithText`，class version <7；version<6 分支包含 mode byte、
文本位置、ReadPoly2D、可选 arrow length/head 等字段。当前 arrow decoder 仍按 symbolBase + version 4..5，
旧 fixture 的 10 条 ARROW 暂未合并。

补充：TDbSymbArrow version 3 legacy 分支已接入（mode / text / point3d / polyline / double / head），
circletext fixture 的 10 条 ARROW 全部绘制（10/10）。

### 旧版 RECTSTAIR（2026-12-16）

circletext fixture 的 6 条 `TCH_RECTSTAIR` 均为 base4，class version=3；当前 parser 只接受 version 4/5，
因此报 `rectstair_unsupported_version`。后续需按 TDbRectStair v3 字段（point3d、多组 double、flags/handles）接入。

`TDbRectStair v3` 字段（reader 布局）：point3d、rotation/4 个尺寸 double、两个 byte、totalWidth/railHeight、
三个 byte、railWidth/railOffset、flags(int32)、3 个 double、4 handles、2 个 double、1 个 byte；
version<4 的尾部高度/角度使用默认值。当前 parser 还未接入该分支。

尝试把 v3 字段映射到现有 RectStairData 时只解出 1/6；剩余 5 条在 finishRectStair 校验失败，
说明 cutHeight/cutAngle/railExt 的 v3 字段映射仍需确认，实验分支未合入。

进一步回放：6 条 v3 中 floor=2 的 1 条可通过；其余 5 条 floor=0/1，v3 的 cutAngle/cutHeight
由 `HitTestSectPos` 派生而非流内字段，因此现有 finishRectStair 校验失败。后续需补派生逻辑。

补充：已加入 `TCH_RECTSTAIR v3` 分支；v3 的 cutAngle/cutHeight 使用派生 fallback（45°/中段），
circletext fixture **5/6** 绘制；剩余 1 条 flags=7 命中官方 unsupported flags。

### 待实现：TCH_VERTICALSECTION（2026-12-16）

TDbVerticalSection 继承 TDbEntity + TLabelStyle；class version<5，version<4 分支读取 point3d、
3 个 ushort、4 个 double、4 个 handle、TWellData 列表和 point3d 列表。真实样例 1 条（关于桩号.dwg），
后续需复用/实现 TWellData 解析后生成竖向剖面显示。

`关于桩号.dwg` 的 TDbVerticalSection 样例已解析出：base5 scale=1.5、labelVersion=1、classVersion=1；
字段 point3d=(1110522.18,2405818.99,0)、ushorts=(1000,200,0)、doubles=(2.4,0,311.4,300.5)。
后续继续处理 helper 后的 TWellData list / point3d list。

### TCH_VERTICALSECTION（2026-12-16）

已实现 TDbVerticalSection class version<4：TWellData 列表（string/ushort/9 doubles/2 bits）
和 point3d profile 列表；真实关于桩号.dwg 1/1 绘制，新增语义行与 fixture smoke。

### 全 fixture 扫描（2026-12-16）

在 vertical-section 接入后，所有 fixture 类均有绘制记录；零绘制只剩：
- `TCH_OPENING` 346 条：单 frame 缺 wall/block 上下文（批量上下文测试仍覆盖）；
- `TCH_ERRORMSG` 1 条：无几何数据类；
- `TCH_RECTSTAIR` 1/6 条：flags=7 按 unsupported flags 拒绝。

### TCH_FIREZONE（2026-12-16）

TDbFireZone 继承 TDbSpace；当前按 TDbSpace 的 boundary 解析并绘制防火分区边界，
fire-zone 额外字段暂不读取（无真实样例）。已加入 decoded/re 语义行与合成测试。

### 待实现：TCH_FIRE（2026-12-16）

TDbFireExtinguisher 继承 TDbEntity；reader 字段包括两个 string、point3d、若干 bool/int/double、
handle 槽、第二个 point3d、vector3d 与 byte。当前无真实样例，后续按该字段序列实现火焰/灭火器符号。

### TCH_OPENING 独立 frame fallback（2026-12-16）

当 owning wall 不在 wallByHandle 且 block2d 缺失时，opening 现在用 position/width/angle
depth 绘制矩形轮廓（保留 opening_wall_missing/opening_block_missing 诊断）；真实的 346 条单 frame
opening 均可显示。全 fixture 扫描的唯一零绘制类为无几何 TCH_ERRORMSG。

### TCH_FIRE（2026-12-16）

按 TDbFireExtinguisher 字段序列实现基础 parser：两个 string、point3d、bool/int/double、
handle 槽、第二个 point3d、vector3d、byte；绘制插入点矩形与中心线。无真实样例，合成测试通过。

### 待实现：TCH_SECTIONPATHSIGN（2026-12-16）

TDbSectionPathSign 继承 TDbCurveEntity；class version<3，version 0/1 分支读取 point3d ×2、
vector3d、double、byte、point3d ×2、string、point handle 列表与尾部 byte。当前无真实样例，待按字段序列实现。

### TCH_SECTIONPATHSIGN（2026-12-16）

实现 TDbSectionPathSign version 1 base 分支（int32 version、两个 point3d、vector3d、double、bool、
两个 point3d、string、handle 列表），绘制 start→end 线段。无真实样例，合成测试通过。

### 待实现：TCH_EQUIPDIM（2026-12-16）

TDbEquipDimNew 继承 TDbSymbWithText；class version<4，version 1 分支包含两个 point3d、
方向/布尔字段、两个 ushort、三个 string，以及后续 handle/文本字段。无真实样例，待实现。

### TCH_EQUIPDIM（2026-12-16）

按 TDbEquipDimNew version1 基础字段实现：point3d ×2、flag、两个 ushort、三个 label；
绘制两点连线。无真实样例，合成测试通过。

### TCH_EQUIPDIM2 / TCH_EQUIPMENTDIM（2026-12-17）

- `TCH_EQUIPDIM2`（TDbEquipDimNew）base-14 class version 3：`TDbSymbWithText`
  version 4 base（textHeight 3.5、angle 0、color 7）+ 两个 point3d + bool +
  两个 int16 + 7 个 label + 尾部整数；生成 fixture 解析完整消费 main/text 流，
  绘制两点基准线（`equipdim2_dimension_line_only`）。class version 2 的字段序列
  除尾部整数外相同。
- `TCH_EQUIPMENTDIM`（TDbEquipmentDim）base-14 class version 2：同一 symbol base，
  随后是两个 point3d、两个 label、6 个 double、2 个 byte、flag；生成 fixture
  解析完整消费三条流，绘制 leader 折线与非空 label
  （`equipmentdim_leader_approx`，原生文本度量与引线细节为近似）。
- 两个类的 semantics 行 `status: ok` / `tch_base: 14` 带完整字段，YANS 重放
  回到同样的 primitive；两类均有生成 fixture 契约测试。

### TCH_FAN / TCH_FANCOIL / TCH_WATERALLOT（2026-12-17）

T30 的 `THDbEquipment` 共享基线结构分析后实现于
`entities/hvac/equipment-base.ts`：`TDbPipeNode`（version<2、byte 字段、接口数、
每接口 TPipeInterface + 尾部 string）→ `TLabelStyle`（version 3，显式 mode 0 解密的
两 double + 一个 handle）→ `THDbEquipment` version 2（dataVersion、3 个 hard pointer
（第 2/3 个为 block2d/block3d）、location/point2/point3/direction、3 个尺寸、flags、
label、drawLabel、angle、mode）。生成 fixture 完整消费 main/text/handle 流，解出
`block2d=block3d=auxHandle=0`、`location=[0,0,0]`、`direction=[1,0,0]`、
`labelTextHeight=3.5`、`angle=π/4`。

- `TCH_FAN` / `TCH_FANCOIL`：class version 2，4 个加密 double；默认 fixture 无
  block 句柄（无显示，诊断 `equipment_base_block_missing`）。`TCH_WATERALLOT`：
  class version 2 + selector 2 + saveVersion 21，随后加密 byte + 4 double + byte
  （`byte1=0`、`byte2=2`），同样无 block 句柄。block2d 非零时按存贮 size 直接作为
  单位 extents 缩放并出 kind-5 块引用（`equipment_base_block_scale_assumed_unit`），
  接口按 point→point+vector 连线，label 文本按 labelTextHeight 输出近似位置
  （`equipment_base_label_approx`）。
- 三个类的 semantics 行 `status: ok` / `tch_base: 14`，YANS 重放回到空 primitive；
  生成 fixture 契约测试覆盖共享字段。

### TCH_FLOORPIPE（2026-12-17）

`TDbFloorPipe::dwgInFields`（）T30 version-5 分支：版本字节 5、
dataVersion 21、两个 point3d（main 流）以及按顺序加密的 double / ushort×2 /
4×double / 2×double / bool / double / ushort / 2×double / bool；共享 base-14
header 的 18 个 `TEntityFields`（`DrawEntryPt`、`ReturnLayer` 等）同时经 attributes
通道透出。生成 fixture 解码全部消费三条流，semantics 行从 `partial` 变为 `ok`；
显示输出两存储点间的基准线段（`floorpipe_coil_approx`），完整的盘管路径仍需
`ExplodeOrDraw2d` 的盘绕算法。legacy version 1–4 的 direct filer 分支现在也读取相同的字段顺序（不带 dataVersion，bool 为主流单 bit）；合成 base-14 fixture 覆盖 version 4。

### TCH_DOUBLELINEPIPEREDUCER（2026-12-17）

共享 `TDbEquipment` base-14 读取（新增 `entities/water/tdb-equipment-base14.ts`）：
`TDbPipeNode`（version<2、接口/trailing 字符串）+ `TDbEquipment`（version 5：
dataVersion、两个 hard pointer、类名、两 point3d + direction、double/boolean/byte/
两 double、四 double + boolean、两个 byte + 一个 hard pointer + byte）。handle 流
顺序为 shared base → 接口 soft pointer → +0x1a0 → +0x1b0 → (+0x1a8)。
`TCH_DOUBLELINEPIPEREDUCER` 随后读取 class version 2：dataVersion、point3d、
9 double、short×2、double、short、double、plain string；生成 fixture 完整消费
main/text/handle 流，semantics 行 `status: ok` / `tch_base: 14`。显示输出
anchor→reducer 点的基准连接线（`doublelinepipereducer_approx`），双线锥形过渡
细节仍为近似。

### TCH_CABLEDIM（2026-12-17）

`TDbCableDim::dwgInFields`（T30 ）class version 以
BitShort 写入（生成 fixture 为 6）；version>=6 分支读取 dataVersion、两个加密
double、两个 handle、两 point3d + direction、两个 double、5 个 ushort、3 个 plain
string、2 个 ushort + double、可选加密 double 列表与尾部 plain string。生成
fixture 完整消费 main/text 流（`label1="Lable_CabNo"`、`double4=1.2`、
`ushort1=1`），semantics `status: ok` / `tch_base: 14` / `class_version: 6`；
显示输出两端点基准线（`cabledim_approx`），布线维度的完整几何仍为近似。

### TDbInterfacesObj 与 EquipmentBase / FittingBase / PartBase（2026-12-17）

按 T30 的 `TDbInterfacesObj::dwgInFields`（）以及
`TDbEquipmentBase`/`TDbFittingBase`/`TDbPartBase`（0x31530 / 0x3d160 / 0x723a0）
实现共享 base-14 读取：BitShort version 3、dataVersion 21、共享 handle 后的
两 hard pointer、加密 int8 + int16（`fieldByte=0`、`fieldShort=-1`）；派生类再读
sub version 3 / dataVersion / 一个 soft pointer handle（fixture 分别为
`16F` / `177` / `17F`），FittingBase 另有 extraVersion 21 与两个 mode-0 加密整数。
四个类（`TCH_INTERFACESOBJ`、`TCH_DBEQUIPMENTBASE`、`TCH_DBFITTINGBASE`、
`TCH_DBPARTBASE`）的 semantics 行为 `status: ok` / `tch_base: 14`；显示由引用实体
句柄委托，插件单帧流无法解析，输出空 primitive 并报告
`interface_reference_only` / `interfaces_base_no_display`。

### TCH_PIPENODE / TCH_PIPEATTACHMENT（2026-12-17）

- `TCH_PIPENODE`（TDbPipeNode，）base-14：版本 1、字段 1、接口数 0、
  尾部 plain string；生成 fixture 消费全部流，semantics `status: ok` /
  `class_version: 1`。TDbPipeNode 本身无 ExplodeOrDraw2d/3d（管件基类），显示为空并报
  `pipenode_base_no_display`。
- `TCH_PIPEATTACHMENT`（TDbPipeAttachment，）base-14 version 2：
  dataVersion 21、加密 kind 0、point3d、direction（main，恢复为 [1,0,0]）、一个
  soft-pointer handle；生成 fixture 消费全部流，semantics `status: ok` /
  `class_version: 2`。该基类无自身绘制方法，显示为空并报
  `pipeattachment_base_no_display`。

### TCH_VERTICALSECTION_FEED（2026-12-17）

`TDbVerticalSectionFeed`（T30 ）base-14：TLabelStyle
version 3（mode-0 两 double）+ 类 version 3（dataVersion、point3d、3 ushort、
4 double、plain header string、well 数、point3d 列表、尾部 ushort）。生成 fixture
well 数 0、1 个 point、`header` 为井表表头字符串；semantics `status: ok` /
`class_version: 3`，显示输出 header 文本与点列折线（当前仅单点，所以只出文本）并
标注 `verticalsection_feed_approx`；非空 TFeedWellData 列表以
`verticalsection_feed_wells_pending` 显式拒绝。

### TCH_PIPEPROTOTYPE（2026-12-17）

`TDbPipePrototype::dwgInFields`（T30 ）base-14
version 2：dataVersion、3 个加密 byte、两 point3d（main）、bulge double、plain
string、软指针/硬指针、计数与列表、double、point3d（main）、bool。生成 fixture
完整消费 main/text 流（bytes `[0,0,1]`、double1=3、列表计数 0）；semantics
`status: ok` / `class_version: 2`。该基类无自身 ExplodeOrDraw2d/3d，显示为空并报
`pipeprototype_base_no_display`；非空列表以 `pipeprototype_list_pending` 拒绝。

### TCH_PIPECANAL（2026-12-17）

`TDbPipeCanal`（T30 ）base-14：TDbPipePrototype v2 →
TDbPipe version 4（dataVersion、四 double、ushort、plain string、两 double、
double、plain string、版本>3 的 plain string + 计数列表）→ PipeCanal class
version 2（dataVersion、三 double、hard pointer、double、两 ushort、plain string）。
生成 fixture 完整消费 main/text 流（`pipeDoubles1=[0.3,0,0,0.35]`、
`doubles=[800,800,0]`、列表计数 0）；semantics `status: ok` /
`class_version: 2`。显示输出 prototype start→end 基准线
（`pipecanal_approx`），沟槽中心线/断面细节仍为近似。

### TCH_FIRE_EXTINGUISHER（2026-12-17）

`TDbFireExtinguisher::dwgInFields`（T30 ）base-14：
两个 plain string、direct `readPoint3d`，随后 bool/double/int32/double/int32/
bool/int32/double/int16/point3d/double/handles/vector3d/uint8。生成 fixture
完整消费 main/text 流，解出 `bool1/bool2=true`、`int2=384`、`double4=1`、
`double1≈1.36e-311`（默认 fixture 的原始位值）；semantics `status: ok` /
`tch_base: 14`，显示输出 point2 处半径 `|double4|` 的近似符号圆
（`fire_extinguisher_approx`）。

### TCH_HVACDIMENSIONEX（2026-12-17）

`TDbHvacDimensionEx::dwgInFields`（T30 ）在
TDbEntity 共享头之后只读取 BitShort class version（T30 fixture 为 1），无其他
持久化字段；semantics `status: ok` / `class_version: 1`，显示为空并报
`hvacdimensionex_no_display`（该类继承 TDbHvacDimension 的尺寸绘制实现）。

### TCH_IDENTITY（2026-12-17）

`TDbIDEntity::dwgInFields`（T30 ）base-14 version 4：
dataVersion、point3d、double、8 ushort、4 double、6 bool、handle、plain label、
version>3 的 scale double。生成 fixture 完整消费 main/text 流（double1=101000、
8 ushort 与 4 double 原始值、6 个 bool 均为 true、scale=1）；semantics
`status: ok` / `class_version: 4`。显示按 `DrawFrame` 的
24000×24250 模型单位（乘 scale）输出缩放后的闭合矩形，并标记
`identity_frame_approx`；RH100/HR/D/RH/E/HW 各线与标题的细分绘制仍为近似。

### TCH_Section（2026-12-17）

`TDbSection::dwgInFields`（T30 ）base-14 version 2：
plain section name、两加密 double、point3d（main）、TObjSectionRecord 列表计数、
嵌套 fill 列表计数（main）、两 bool、plain 样式字符串、bool、两 point3d（main）。
生成 fixture 完整消费 main/text 流（name=SECTION、double 150/250、
recordCount=0、fillCount=0、toggle 255/153/1、style=DASH）；semantics
`status: ok` / `class_version: 2`。显示输出两端点基准线并标记
`section_approx`；非空记录/fill 列表分别以 `section_records_pending` /
`section_fills_pending` 拒绝。

### TCH_AUTOSTAIR（2026-12-17）

`TDbAutoStair::dwgInFields`（T30 ）：TDbPolyPathEnt
base（version 3 + dataVersion）→ AutoStair version 1（dataVersion、point3d、
7 double、byte、9 double、尾部 byte/int64/double/byte）。使用
`fixtures/generated/base14_pending.frames.txt` 的生成 fixture；semantics
`status: ok` / `class_version: 1`，解出 `doubles1=[0,220,300,1200,2200,100,900]`、
`doubles2=[60,0.4,0.6,949,3.5,3000,30,6000,2200]` 等字段。显示输出从 point
沿 doubles2[0] 的基准线并标记 `autostair_approx`；其余楼梯踏步/平台几何为近似。

### TCH_CORNERSTAIR（2026-12-17）

`TDbCornerStair::dwgInFields`（T30 ）：TDbPolyPathEnt
base（version 3 + dataVersion）→ CornerStair version 1（dataVersion、point3d、
7 double、2 byte、double、2 byte、4 double、int16、2 double、uint32、
3 double、7 个对象引用、尾 byte）。fixture 使用 `base14_pending.frames.txt`；
semantics `status: ok` / `class_version: 1`，解出 `double1=900`、`int16=26316`、
`doubles3=[0.5236...,3.5]`、`uint32=512`、`doubles4=[200,120,120]` 等字段。
显示输出一条基准线并标记 `cornerstair_approx`。

### TCH_CROSSSTAIR（2026-12-17）

`TDbCrossStair::dwgInFields`（T30 ）：TDbPolyPathEnt
base → CrossStair version 1（dataVersion、point3d、7 double、byte、2 double、
3 byte、3 double、int16、2 double、uint32、3 double、7 个对象引用、尾 byte）。
fixture 使用 `base14_pending.frames.txt`；semantics `status: ok` /
`class_version: 1`，解出 `byte1=1`、`doubles2=[3600,900]`、`bytes=[1,0,0]`、
`int16=-13159`、`uint32=512` 等字段（`doubles3[1]` 为 fixture 原始极端值）。
显示输出一条基准线并标记 `crossstair_approx`。

### TCH_RECTCORNERSTAIR（2026-12-17）

`TDbRectCornerStair::dwgInFields`（T30 ）：
TDbPolyPathEnt base → RectCornerStair version 1（dataVersion、point3d、
13 double、4 byte、2 double、3 byte、4 double、int16、double、uint32、
3 double、7 个对象引用、尾 byte）。fixture 使用 `base14_pending.frames.txt`；
semantics `status: ok` / `class_version: 1`（bytes1=[2,2,2,2]、
doubles2=[0,900]、bytes2=[1,0,2]、int16=4、double1=3.5、uint32=512）。
显示输出一条基准线并标记 `rectcornerstair_approx`。

### TCH_TRIANGLESTAIR（2026-12-17）

`TDbTriangleStair::dwgInFields`（T30 ）：
TDbPolyPathEnt base → TriangleStair version 1（dataVersion、point3d、
5 double、byte、2 double、2 byte、3 double、int16、2 double、uint32、
3 double、7 个对象引用、尾 byte）。fixture 使用 `base14_pending.frames.txt`；
semantics `status: ok` / `class_version: 1`（byte1=0、doubles2=[3600,900]、
bytes=[1,0]、int16=10794、uint32=512）。显示输出一条基准线并标记
`trianglestair_approx`。

### TCH_PARALLELSTAIR（2026-12-17）

`TDbParallelStair::dwgInFields`（T30 ）：
TDbPolyPathEnt base → ParallelStair version 1（dataVersion、point3d、
8 double、2 byte、2 double、3 byte、4 double、int16、2 double、uint32、
3 double、7 个对象引用、尾 byte）。fixture 使用 `base14_pending.frames.txt`；
semantics `status: ok` / `class_version: 1`（bytes1=[0,0]、
doubles2=[3600,900]、bytes2=[1,0,0]、int16=26367、uint32=512；
doubles3[1] 保留 fixture 原始极端值）。显示输出一条基准线并标记
`parallelstair_approx`。

### TCH_SCISSORSSTAIR（2026-12-17）

`TDbScissorsStair::dwgInFields`（T30 ）：
TDbPolyPathEnt base → ScissorsStair version 1（dataVersion、point3d、
5 double、2 byte、2 double、3 byte、4 double、int16、2 double、uint32、
3 double、7 个对象引用、尾 byte）。fixture 使用 `base14_pending.frames.txt`；
semantics `status: ok` / `class_version: 1`（bytes1=[0,0]、
doubles2=[3600,900]、bytes2=[1,0,0]、int16=-1、uint32=512）。显示输出一条
基准线并标记 `scissorsstair_approx`。

### TCH_DOUBLEMULSTAIR（2026-12-17）

`TDbDoubleMulStair::dwgInFields`（T30 ）：
TDbPolyPathEnt base → DoubleMulStair version 1（dataVersion、point3d、
8 double、3 byte、2 double、3 byte、4 double、int16、4 double、uint32、
3 double、7 个对象引用、尾 byte）。fixture 使用 `base14_pending.frames.txt`；
semantics `status: ok` / `class_version: 1`（bytes1=[0,0,0]、
doubles2=[3600,900]、bytes2=[1,0,0]、int16=0、
doubles4=[0.5236...,1200,1300,3.5]、uint32=512）。显示输出一条基准线并标记
`doublemulstair_approx`。

### TCH_MULTISTAIR（2026-12-17）

`TDbMultiStair::dwgInFields`（T30 ）base-14
version 5：dataVersion、flag uint32、两 byte、point2d 列表、11 double、
4 handle、flag&0x200 时的 2 double、byte、bool、byte 列表、5 double、3 handle。
fixture 使用 `base14_pending.frames.txt`；semantics `status: ok` /
`class_version: 5`（flag=1536、doubles1=[0,1200,3000,300,150,900,60,0,120,200,120]、
doubles2=[0,0]、doubles3=[0,0,800,0.5236...,3.5]）。fixture 的 point2d 列表为空，
显示不产生局部几何并报告 `multistair_no_local_geometry`。

### TCH_EQURELATIVEDIM（2026-12-17）

`TDbEquRelativeDim`（T30）不覆盖 `dwgInFields`；生成 fixture 的
main/text 流在共享 TDbEntity base-14 头之后即为空，`TEntitySet`/标签为运行时
派生字段（fixture 下 `GetDimContent` 返回空）。semantics `status: ok` /
`tch_base: 14`、params 为空；显示不产生几何并报告
`equrelativedim_no_fields`。

### TCH_INDEXINSIGHT（2026-12-17）

base-14 fixture 在共享 TEntityBase 头之后 body 为空（fields=0、map=0）；按空类体
解码，semantics `status: ok` / `tch_base: 14`、params 为空；显示不产生几何并报告
`indexinsight_no_fields`。

### TCH_HEQUIPMENT（2026-12-17）

`THDbEquipment::dwgInFields`（T30 ）：复用已有
`parseEquipmentBase14`（TDbPipeNode + TLabelStyle + version-2 equipment
fields）。生成 fixture 完整消费 main/text/handle 流（pipeNode 1/1/0、
label 3/21、文本高 3.5、equipmentVersion=2、block2d/block3d/aux 均 0、
direction [1,0,0]）；semantics `status: ok` / `class_version: 2`，显示走 shared
`equipmentBasePrimitives`，block2d=0 时报告 `equipment_base_block_missing` 并不产生几何。

### 空类体 arch 类（2026-12-17）

`TCH_LAYOUTLEGEND`、`TCH_PARKINGSPACE`、`TCH_SECT_MSTAIR`、`TCH_SECT_STAIR`
生成 fixture 在共享 TEntityBase 头之后 main/text 为空（fields=0、map=0）；按空
类体解码，semantics `status: ok` / `tch_base: 14`、params 为空；显示不产生几何并
分别报告 `layoutlegend_no_fields` / `parkingspace_no_fields` /
`sectmstair_no_fields` / `sectstair_no_fields`。

### TCH_EDGECOMP（2026-12-17）

base-14 version 2：dataVersion、point3d、Poly2D 轮廓、double、byte、可选第二
Poly2D、两 point3d、double、plain label、byte、uint32、4 byte、2 double、
byte、2 double、尾 byte。fixture 使用 `base14_pending.frames.txt`；semantics
`status: ok` / `class_version: 2`（outline 为空，byte1=24、uint32=32、
bytes=[7,255,0,255]）。显示在轮廓非空时按 point.z 输出 Poly2D；空轮廓报告
`edgecomp_no_outline`。

### TdB Space 派生类：TCH_UNDERLYINGSURFACE / TCH_SMOKECONTROLZONE

共享 T30 space base（version 9）按字段顺序读取 dataVersion、ushort、point3d、
two plain strings、10 double、Poly2D、byte、3 double、handle-list 计数（非空时
显式 pending）、5 double、两 plain string、uint32/int8/string/ushort、2 double、
byte/string、两个 int32 计数、Poly2D 列表、2 double 与版本 9 的 byte/string/double。
`TCH_UNDERLYINGSURFACE` 在此后读 BitShort 版本 1、dataVersion、byte/ushort/
double/byte/double、6 strings、尾 ushort；semantics `status: ok` /
`class_version: 1`（byte1=0、ushort=7、double1=0.1、byte2=1、strings 为空、
tailUshort=65535），空轮廓输出 `underlyingsurface_no_geometry`。
`TCH_SMOKECONTROLZONE` 在此后读 BitShort 版本 2 与 dataVersion，semantics
`status: ok` / `class_version: 2`，空轮廓输出 `smokecontrolzone_no_geometry`。

### TCH_ROAD / TCH_LINEROAD / TCH_ARCROAD / TCH_PARKING（2026-12-17）

- `TCH_ROAD`：base-14 类体一个 BitDouble 字段（fixture 为 0），semantics
  `status: ok`、params `{double1:0}`；显示 `road_no_geometry`。
- `TCH_LINEROAD`：一个 BitDouble + 两个 Point2d；fixture 的 double 为非有限值，
  semantics 将其表示为 `null`、points 全为 [0,0]；显示 `lineroard_no_geometry`。
- `TCH_ARCROAD`：一个 BitDouble + 三个 Point2d；semantics
  `double1=1.6912068814088727e-306`、points 全为 [0,0]；显示
  `arcroad_no_geometry`。
- `TCH_PARKING`：五个 Point2d + 三个 bool + 一个 BitDouble + 一个 Point2d；
  semantics points/lastPoint 全为 [0,0]、bools 全 false、double1=0；显示
  `parking_no_geometry`。非零坐标时分别输出基准线/轮廓并标记 `*_outline_only`。

### 非实体配置类：TCH_PSCONFIG / TCH_GROUPIDCONFIG（2026-12-17）

`TCH_PSCONFIG`（TDbPsConfig）与 `TCH_GROUPIDCONFIG`（TDbGroupIdConfig）均为
AcDbObject 配置对象，不产生实体记录，也没有可绘制本体；生成器因此不会产出
`SYMFRAME` entity frame。两者归入 registry 的 no-display 类，不产生 2D/3D 图元。

### 非实体对象：TCH_3DSOLID（2026-12-17）

`TCH_3DSOLID`（CTch3DSolid）是保存在命名对象字典中的对象，不是实体记录，
生成器不会产出 `SYMFRAME` entity frame，也没有可绘制的实体本体；归入 registry
的 no-display 类。

### TCH_IDPROCESSLINE（2026-12-17）

base-14 类体（version 2）：version BitShort、dataVersion byte（21）、三个
main-stream handle、一个加密 boolean 文本值（由记录自身模式解出；fixture 为
mode 75 → true）、两个 Point3d。fixture 坐标全为零，显示报告
`idprocessline_no_geometry`；非零两端点输出基准线并标记
`idprocessline_line_only`。

### TCH_IDDOT（2026-12-17）

base-14 记录先写类版本 3，随后是共享实体前缀与 TEntityBase 头；类体为
dataVersion 21、两个 Point3d、一个 main-stream handle、加密 boolean /
空字符串 / 整数 7，以及一个 handle-stream hard pointer（fixture 0x54）。
fixture 两个点均为零，显示报告 `iddot_no_geometry`；非零点输出十字标记并
标记 `iddot_marker_approx`。

### TCH_ESTRM（2026-12-17，generated base-14 + synthetic body）

`base14_estrm.frames.txt` 由 `YACRTCHESTRM` 生成，验证 count=0、bool=true、
double=100 的 base-14 类体；decoder 读 point count byte、count × Point3d、bool、
BitDouble，并从 handle stream 可选读取 object reference。合成 body 覆盖空点列
与 `estrm_no_geometry`，生成 fixture 覆盖真实字段布局。

### TCH_MIX_ROAD（非持久 jig 辅助类）

`TCH_MIX_ROAD` 注册为 `CMixRoadForJig`（父类 TDbEntity），类体只保存两个
`readAddress/writeAddress` 指针；该对方法在 DWG filer 中不是合法的对象持久化
字段，类只用于拖拽预览，不产生 DWG 实体记录，因此不存在可生成的
`SYMFRAME`。归入 registry 的 no-display 类，不产生 2D/3D 图元。

### TCH_PIPEBASE（2026-12-17，generated base-14 + synthetic body）

按 T30 类体布局新增 decoder：读取 TDbInterfacesObj base（version 3 / dataVersion /
两个 handle / int8 / int16）后读 pipe version 4、dataVersion、两个加密 list 计数
（支持非空 edge/soft-pointer list：edge 含 1 个 owner 软指针、item count 与每项 3 个
Point3d/UInt16/UInt32/Double；soft-pointer list 逐项读 handle）、尾部两个 Point3d/
Vector3d/Double/UInt16。测试以 TCH_INTERFACESOBJ 头部合成 body（含 1 个 edge item
与 1 个 soft pointer）验证 semantics `status: ok` / `class_version: 4` 与
`pipebase_no_geometry`；`base14_pipebase.frames.txt` 由 `YACRTCHPIPEBASE` 生成，
验证真实 base-14 字段布局、空 edge/soft-pointer 列表与尾字段。

### 待实现：TCH_AXIS（2026-12-16）

TDbAxisLabelSet 继承 TDbCurveEntity；class version<8，version<7 分支读取 handle、两个 point3d、
bulge、label 列表（每项 type/string/double 等）与尾部标志；当前 hvac 域仍 pending。

### TCH_DOTE / TCH_DOTE_M_M（2026-12-16）

TDbSymbElevation 系列复用已有 elevation decoder；已注册 water 域 decoded，新增合成 alias 测试。

### TCH_KATANA（2026-12-16）

按 GlwKatana 读取 TDbCurveEntity 后的 3 个 point3d、2 个 handle 槽与 double，
绘制首两点连线；无真实样例，合成测试通过。

### TCH_AXIS（2026-12-16）

按 TDbAxisLabelSet 基础字段解析 curve base、version/mode、两个 point3d 与 bulge，
绘制 axis 连线；label 列表尾部暂未读取。无真实样例，合成测试通过。

### 结构类读取入口（2026-12-16）

TDbStruEntityBase = TDbCurveEntity + TEntityBase::DwgInFields；TCH_STRUPLAINNUMBER 在 base 之后
读取 version(byte<3)、Start/End point3d、handle、double、string、bool/color 字段；当前仍 pending，
后续先实现 TDbStruEntityBase 再接入各结构符号。

### 结构类补充：TDbStruBarBase（2026-12-16）

TDbStruBarBase 继承 TDbBaseWall；class version<3，version 2 分支读取 double 与 string，version<2 分支字段来自 entity fields。
当前结构类仍待实现；先补 TDbBaseWall/TDbStruEntityBase 公共基类再逐个接入。

### TCH_STRUPLAINNUMBER（2026-12-16）

实现 TDbStruPlainNumber version 2 分支：Start/End point3d、handle、double ×2、string、
flag/color；绘制两点连线。无真实样例，合成测试通过。

### TCH_STRUHANGER（2026-12-16）

实现 TDbStruHanger version2 字段并绘制 direction 线段；无真实样例，合成测试通过。

### 结构类补充：TDbStruFloorSlab（2026-12-16）

TDbStruFloorSlab 继承 TDbStruEntityBase；class version<4，version<2 分支从 entity fields 初始化多边形/属性，
version 2 分支包含 point3d 列表、bulge 列表与后续属性字段；当前仍 pending。

### 结构类补充：TDbStruBeam（2026-12-16）

TDbStruBeam 继承 TDbBaseWall；class version<4，主要字段为大量 handle、section/material/type 枚举、
double 与 string 属性。当前仍 pending，需先补 TDbBaseWall。

### TDbBaseWall 公共字段（2026-12-16）

TDbCurveEntity + class version<3；version 2 分支读取 point3d start/end、double bulge、weight byte、
两个 double 与 5 组 handle list；该基类仍是 structure beam/bar 类实现的前置。

### TCH_STRUBARBASE（2026-12-16）

按 TDbBaseWall version2 + TDbStruBarBase version2（double + string）解析，绘制 bar 起止线；
无真实样例，合成测试通过。

### TCH_STRUBEAM（2026-12-16）

复用 TDbBaseWall 起止点绘制 beam；class-specific handle/enum 字段暂未读取。无真实样例，合成测试通过。

### 结构类补充：TDbStruSectStair（2026-12-16）

TDbStruSectStair 继承 TDbStruEntityBase；class version<4，version 2 分支读取 Start/End point3d、
floor/step 参数、double 组与 string；当前仍 pending。

### TCH_STRUSECTSTAIR（2026-12-16）

实现 TDbStruSectStair version2 的 Start/End point3d 字段并绘制线段；其余参数尾部暂未读取。
无真实样例，合成测试通过。

### TCH_STRU_WCOLUSECT（2026-12-16）

实现 TDbStruWColuSect version2 的 point/ratio/string 字段并绘制点十字；无真实样例，合成测试通过。

### 结构类补充：TDbStruSymbFocus（2026-12-16）

TDbStruSymbFocus 继承 TDbStruEntityBase；class version<4，version>=3 分支读取 
Start/End/Front point3d、多个 string、double、byte 与 handle；当前仍 pending。

### TCH_STRUSYMBFOCUS（2026-12-16）

实现 TDbStruSymbFocus version3 的 key/ushort、9 个字符串与 start/end/front point3d，绘制首两点线段；
无真实样例，合成测试通过。

### TCH_STRUSYMBINSITU（2026-12-16）

实现 TDbStruSymbInsitu version2 的起始 point/double/vector/第二 point 字段，绘制两点线段；
其余参数尾部暂未读取。无真实样例，合成测试通过。

### TCH_STRUSELFBASE（2026-12-16）

实现 TDbStruSelfBase version2 的 point/byte/六 double/string/count 字段，绘制点十字；无真实样例，合成测试通过。

### 结构类补充：TDbStruReinBar（2026-12-16）

TDbStruReinBar 继承 TDbStruEntityBase；class version<3，version 2 分支读取 5 个 double、ushort、
kind/byte、poly2d 及 hook 字段；当前仍 pending。

### TCH_GROUP（2026-12-16）

按无几何容器登记入 NO_DISPLAY（成员实体单独显示）。

### 结构类补充：TDbStruHole（2026-12-16）

TDbStruHole 继承 TDbStruEntityBase；class version<5，version>=2 分支读取 point-list/bulge-list、
point3d、vector3d、ushort 与若干 string/flag 字段；当前仍 pending。

### TCH_STRUSTIRRUP（2026-12-16）

实现 TDbStruStirrup version2 的 point/double/vector/string/width 字段并绘制方向线段；
无真实样例，合成测试通过。

### TCH_STRU_HOLE（2026-12-16）

实现 TDbStruHole version2 的 point/bulge boundary 列表并绘制闭合 polyline；其余属性尾部暂未读取。
无真实样例，合成测试通过。

### TCH_STRUSLABHOLE（2026-12-16）

TDbStruSlabHole 复用 TDbStruHole boundary 解析器；注册 structure decoded，新增合成 alias 测试。

### TCH_STRU_FLOORSLAB（2026-12-16）

实现 TDbStruFloorSlab version2 的 point/bulge boundary 列表并绘制闭合 polyline；无真实样例，合成测试通过。

### TCH_STRUNODEPOINT（2026-12-16）

TDbStruNodePoint version2 只保存 handle/引用字段，无直接 point3d；登记为 NO_DISPLAY（节点实体由引用对象承担显示）。

### TCH_REIN_INDEX_DIM（2026-12-16）

实现 TDbReinIndexDim version2 的 point/4 double/2 string/byte 字段并绘制点十字；无真实样例，合成测试通过。

### TCH_STRUREINBAR（2026-12-16）

实现 TDbStruReinBar version2 的 5 double/ushort/kind/poly2d 字段并绘制闭合 polyline；无真实样例，合成测试通过。

### 已澄清：TCH_ASD 家族不是 AcRx 类（2026-12-16）

TCH_ASD / TCH_ASD1 / TCH_ASD1_M_M / TCH_ASD_BOLD / TCH_ASD_M_M 在 T30 V1.0 的
类字典（191 个 TCH_* 类）和全部 T30 产品 payload 模块中都不存在；模块里只有
`_TCH_ASD` 等带下划线的符号/图层名。它们不能作为 vendor 类记录出现，已从
structure pending 清单移除。

## T30 V1.0 base-14 读取（2026-12-16）

T30 V1.0 新保存的 TCH 对象写出 `save version 21`（body 首字节映射为 base 14）：
不是旧 base-9…13 加密体，而是 `core/base14.ts` 实现的独立序列化：

- `TEntityBase` 头：字节 0x0e（base 14）、字节 0x15（save 21）、Layout2Wcs GUID
  文本（base-26 码元对、偏移 0x3f；GUID 第 15/19/2 位数字编码 per-object mode）、
  按 mode 生成的 `TgDataEncrypt` 文本字段（XOR + base-26 码元对，save 21 还插入
  两位随机数字并整体反转）、主流的 `TEntityFields` 计数、`TDBXDATAMAP` 块、
  soft-mode UUID 文本和尾部 mode 字节；
- 已实现类级读取：`TCH_WALL`（class version 12）、`TCH_COLUMN`（7…10）、
  `TCH_AXIS_LABEL`（7）、`TCH_TEXT`（4）、`TCH_WATERTANK`（class version 3，7 点 +
  `shapeType`/`showType` 固定视图字段）以及 `TCH_SUMPPIT` 的 `position`/`viewType`/尺寸字段。生成的 base-14 三实体 fixture 与 legacy base-6 保存逐 primitive
  相同，语义参数一致；`TCH_TEXT` 生成 fixture 解出 `YACR TCH TEXT`
  （origin 0,4000,0、height 500、attachment 5）；semantics 行报告 `tch_base: 14`
  与对应 `class_version`；
- `TEntityFields` 表：读取 plain text 名、BitShort 类型和类型值（bool 1 bit、
  uint16 BitShort、double BitDouble、point3d/vector3d BitDouble、point2d raw
  double、handle 槽位）；生成 fixture 中 `TCH_DOUBLELINEPIPEREDUCER`（2 项）、
  `TCH_FLOORPIPE`（18 项）、`TCH_PIPECANAL`（7 项）已消费；未支持的字段类型按
  `vendor.tch.base14_fields` 显式拒绝；
- 明确拒绝：base-14 的 curtain wall（`wall_base14_curtain_unsupported`）、未知
  base-14 class version；
- `attributes.ts` 对 base 14 记录使用 `base14.ts` 的 `TEntityFields` 条目
  （source `bag`）与 `TDBXDATAMAP` 条目（source `map`）作为共享属性表；
  `TCH_FLOORPIPE` 与 `TCH_DOUBLELINEPIPEREDUCER` 现在有类体解码器（semantics 行
  `ok`，上述属性表仍随行带出）；`TCH_PIPECANAL` 也已有类体解码器（`ok`）；
- 生成的 base-14 fixture 另含 `TCH_IDDOT` / `TCH_IDPROCESSLINE` 两个体首字节不是
  base 14 的类（各自 class body 待查）；
- 固定视图字段：`TCH_WATERTANK` 的 `showType` 映射 `plan`/`main-section`/`left-section`，
  shapeType=2 plan/main/left 已输出外框/外圆，内部构造线仍 pending；`TCH_SUMPPIT` 三个固定视图外框、plan 孔（圆/旋转方）、plan 盖板外框、泵元数据/泵块引用解析及 plan 泵块引用绘制均已实现（比例按 pumpPlan 尺寸、未读源块 extents），盖板内部线/标注等细节仍 pending；`TCH_SUMPPIT`
  的 `viewType` 映射 `plan`/`main-facade`/`side-elevation`，三个视图外框已实现，
  泵/孔/盖板等细节仍 pending。

未验证：真实 T30 V1.0 图纸（只验证了生成 fixture）、真实图纸上的非空 XDataMap /
TEntityFields base-14 记录、其余已解码类的 base-14 类体布局。生成 fixture 不是真实
样本证据。
