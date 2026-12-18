# 天正 T30 多视图机制（结构分析记录，2026-12-16）

结论：天正不是用一个通用“投影/多视图引擎”对所有类统一生成立面/剖面/轴测，而是
**每个类自己实现视图绘制**。大量类只有 `ExplodeOrDraw2d` 和 `ExplodeOrDraw3d`
两个入口；少数设备类在对象里持久化一个固定视图编号，再由自己的
`ExplodeOrDraw2d` 分派到 `DrawPlanView` / `DrawMainFacadeView` /
`DrawSideElevationView` 等专用方法。`TCH_MVINSERT` 也只是 2D/3D 一对块句柄。

## 1. 基类：逐类 2D/3D 绘制槽

`TEntityBase` 的 vtable 槽 0/1 就是两个虚函数：

- slot 0 (`+0x00`): `TEntityBase::ExplodeOrDraw2d(TGGiExplodeDrawBase&)`
- slot 1 (`+0x08`): `TEntityBase::ExplodeOrDraw3d(TGGiExplodeDrawBase&)`

例（T30，image base `address`）：

- `??_7TDbWall@@6BTEntityBase@@@` 的 slot 0/1 = `address` / `address`
  (`TDbWall::ExplodeOrDraw2d/3d`)；
- `??_7TDbColumn@@6BTEntityBase@@@` = `0xe60d0` / `0xe74f0`；
- `TDbText` slot 1 是共享桩 `0x36e9d0`（返回 1），本身没有真正的 3D 绘制。

`TEntityBase::WorldDraw`（`0x4bf8a0`，由 `subWorldDraw@TDbEntity` 的 thunk 调）负责
选哪一个：

- 读取 `TDbConfig::GetDrawMode()`（`0x24100` 返回 config+0x30 的 16 位值；代码用
  位 1/2 分别判断 2D/3D 路径）；
- 读取实体的虚函数 `GetDrawType()`（TEntityBase vtable slot 14 / `+0x70`）；
  `TDbText` 等仅 2D 类返回 1，会抑制 3D 路径；`TDbWall` 有自己的实现；
- 同时读取 `AcGiWorldDraw` 的上下文/重绘类型；受 `TDbConfig` 中若干全局开关影响。

`TDbConfig` 是每个图纸的全局对象（`GetDwgGlobal` 读取）；`TEntityBase::GetDrawMode`
也是读它。没有看到“平面/正立面/侧立面/剖面/轴测”统一枚举。

## 2. 少数类的固定视图：对象里的视图字段 + 专用 Draw 方法

### TDbSumpPit（`TCH_SUMPPIT`，在 T30）

- `GetViewTyp()`（`0x106e60`）读对象 byte `+0x168`，`SetViewType()` 写该字段；
- `dwgInFields`（`0x108c30`）会把这个 byte 序列化（base6 直接 `filer+0x150`；base14
  走 `TgDataEncrypt::TDReadItem(..., uchar*)`）；
- `ExplodeOrDraw2d`（`0x104f60`）按该字段（受 0x18 子对象偏移影响，代码里读
  `this[0x150]`）分派：
  - `0` → `DrawPlanView`（`0x1005c0`）
  - `1` → `DrawMainFacadeView`（`0xfe7a0`）
  - `2` → `DrawSideElevationView`（`0x101930`）
- 另有 `ExplodeOrDraw3d`（`0x105020`）绘制真正的 3D 体；
- 三个视图还各有 `PlanViewPumpId` / `MainFacadeViewPumpId` /
  `SideElevationViewPumpId` 句柄，说明平面、正立面、侧立面各引用一个泵块。

### TDbWaterTank（`TCH_WATERTANK`，在 T30）

- `GetShowType()`（`0x1583f0`）读对象 byte `+0x201`；`dwgInFields`（`0x158d90`）同时
  序列化 `+0x200`（罐型/排列选择，0/1/2）和 `+0x201`（视图选择）；
- `ExplodeOrDraw2d`（`0x156d80`）由 `+0x200`/`+0x201` 两个字段分派：
  - 罐型 1：`ShowType` 0/1/2 → `DrawPlan`（`0x154e50`）/ `DrawMainSect`
    （`0x151c60`）/ `DrawLeftSect`（`0x14e7e0`）
  - 罐型 2：0/1/2 → `DrawCirclePlan2` / `DrawCircleMainSect2` /
    `DrawCircleLeftSect2`
  - 罐型 0：平面分支直接画圆；`ShowType != 0` → `DrawCircleSect0`
- 另有 `ExplodeOrDraw3d`（`0x157040`）绘制真实 3D 体。

因此在 `TCH_SUMPPIT` / `TCH_WATERTANK` 里，“视图”是**实体参数的一部分**，不是
宿主相机或统一投影参数；解析时必须把这个字段读出来，再按类分派到对应绘图方法。

### 其它“固定视图”方法

目前扫到的专用立面/剖面绘图方法只有 `TDbWaterTank`、`TDbSumpPit`；`TDbVerticalSection`
和 `TDbVerticalSectionFeed` 本身是**独立实体类**（管线模块用于画竖向剖面/系统剖面），
不是所有实体共用的“剖面视图”。这不等于通用 `sectionY` 切面。

## 3. 基类 2D/3D 覆盖情况（符号统计）

按导出符号统计 `ExplodeOrDraw2d` / `ExplodeOrDraw3d`：

- T30：2D 99 个类，3D 88 个类；其中 19 个共享同一个 3D 桩
  `0x366d50`、7 个共享 `0x36e9d0`（多返回 1）；真正自定义 3D 的类更少。
- T30：2D 13，3D 12（11 个两者都有，1 个仅 3D）。
- T30：2D 43，3D 23（20 个仅 2D，包括 `TCH_EQUIPMENTDIM`、
  `TCH_EQUIPDIM2`、`TCH_FLOORPIPE`、`TCH_VERTICALSECTION`、`TCH_WELLDIM`、
  `TCH_WIREDIM2`、`TCH_PIPEMULTDIM` 等）。

`TCH_KERNAL` 中仅 2D 的类包括 `TDbMText`、`TDbDimension`、`TDbDimension2`、
`TDbRadiusDim`、`TDbInSight`、`TDbBandWin`、`TDbArcStair`、`TDbPolyPathArray`、
`TDbPromptMark`、`TDbReinIndexDim`、`TDbStruSectStair`、`TDbStruSelfBase` 等。
这些类不应被“统一 3D 投影”凭空补出 3D 体。

管线/暖通类中，很多 `2D/3D` 变体其实是按**几何方向/类型**拆的（例如
`TDbDuctNode::Draw3Corner2D` / `Draw4T3D`、`TDbPipe::DrawHorPipe2d` /
`DrawVerPipe2d` / `Draw3dArcPipe`、`TDbDuctNode::DrawYZElbow2D/3D`
等），由类内部判断，不是宿主提供视图枚举。

## 4. `TCH_MVINSERT` 只有 2D/3D 块

- `TDbMultiViewInsert::ExplodeOrDraw2d`（`0x2c9ab0`）执行
  `add rcx,-0x18; xor r8d,r8d; jmp DrawOneView`；
- `ExplodeOrDraw3d`（`0x2c9ac0`）则为 `r8d=1` 后跳同一 `DrawOneView`（`0x2c9930`）；
- `GetBlockId(int)`（`0x7a220`）直接：`r8d==0` → 对象 `+0x158` 的块，否则 `+0x160`
  的块；
- `DrawOneView` 用 `Desc()` 与 `"TGGiWorldViewportDraw"` 比较，只是区分实际视口
  绘制与 explode 绘制上下文，不是第三个视图。

所以 `TCH_MVINSERT` 的持久化数据是 2D/3D 两个块句柄，不能当成立面/剖面/轴测多块表。

## 5. 绘制上下文

`TGGiExplodeDrawBase` 是统一的绘制接口（`DrawLine`/`DrawArc`/`DrawCurve`/
`DrawBody`/`DrawShell`/`DrawSolid`/`DrawX3DFace`/`DrawBlock`/`DrawTextW` 等）。相关实现：

- `TGGiExplodeDraw`（explode/提取绘制，描述符 `"TGGiExplodeDraw"`）
- `TGGiWorldViewportDraw`（真实视口绘制，构造参数为 `AcGiWorldDraw*` +
  `AcGiViewportDraw*`，描述符 `"TGGiWorldViewportDraw"`）
- `TGGiDrawStreamBase` 及 `TGGiWcsDrawStream` / `TGGiUcsDrawStream` /
  `TGGiScreenDrawStream`（WCS/UCS/屏幕坐标绘制流）

也就是说，天正的“视图”是**类自己的 2D/3D 绘制代码 + 绘制上下文**，不是一套通用的
相机投影/剖切管线。

## 6. 对当前插件的含义

- 当前 `plugins/tch/src/view/view.ts` 的通用
  `elevation`/`section`/`axon` 参数投影只是宿主侧的解析近似，不能冒充天正原生
  `ExplodeOrDraw2d/3d` 语义；`sectionY` 切面尤其不是天正的做法。
- 不应使用 solidcore 做通用“按平面剖切”；本轮已停止该方向。
- 与天正对齐的实现应是：
  1. 逐类保留 `plan`（`ExplodeOrDraw2d`）与 `3d`（`ExplodeOrDraw3d`）输出，只有
     类确实实现了 3D 才生成 3D；
  2. 解析对象持久化的固定视图字段（`TDbSumpPit::ViewTyp`、`TDbWaterTank::ShowType`
     及罐型字段等），按类分派到类自己的 `DrawPlanView`/`DrawMainFacadeView`/
     `DrawSideElevationView` 或 `DrawPlan`/`DrawMainSect`/`DrawLeftSect`；
  3. `TCH_MVINSERT` 只按 2D/3D 块切换。
  4. 如果需要真实“剖面图”，按天正的独立类/命令（如 `TDbVerticalSection` /
     `TDbVerticalSectionFeed`）建模，而不是给所有实体加通用剖切投影。

当前工作树中本轮试做的 `spatial` 视图（世界坐标 3D）和宿主 2D/3D 快照切换，
方向上只对应 `ExplodeOrDraw2d`/`ExplodeOrDraw3d` 的 2D/3D 二分，不等同于上面
的对象视图字段；后续应按本记录逐类改造，不继续扩展通用 `elevation/section/axon`。

## 7. 本轮已落地的部分（2026-12-16）

- `TCH_WATERTANK`：`watertank.ts` 已支持 base-14（class version 3）读取，并在
  `WaterTankData` 中暴露对象 `+0x200` `shapeType` / `+0x201` `showType` 和
  `+0x208…+0x260` 12 个尺寸字段；base-6 也保留这些字节。`waterTankView(showType)`
  映射 `plan`/`main-section`/`left-section`。矩形罐（`shapeType=1`）的
  `ExplodeOrDraw2d` 外框已按 `TDbRect` 几何实现：中心为 location，平面
  Length×Width、主剖 Length×Height、左剖 Width×Height（×1000，按 rotation 旋转），
  诊断 `vendor.tch.watertank_view_outline_only`；`shapeType=0` 的 plan 视图
  按 `DrawCircle` 分支绘制外圆与可选孔圆（`vendor.tch.watertank_circle_plan`）；
  `shapeType=0` 的非 plan 视图由 `DrawCircleSect0` 输出 Length×Height 外框、上下两条 300 矢高圆弧和三个底部支承矩形（`watertank_circle_section_outline_only`）；`shapeType=2` 的 `DrawCirclePlan2`/`DrawCircleMainSect2`/`DrawCircleLeftSect2` 目前输出外框/外圆（`watertank_circle_*_outline_only`），内部构造线仍 pending；其它 `DrawCircle*` 视图显式报
  `vendor.tch.watertank_view_unsupported`。
- `TCH_SUMPPIT`：`entities/water/sumppit.ts` 解析 `ViewTyp`（base-14 版本 1、
  base-6 版本 0）、`length/width/height/angle/coverType/coverOffset/coverFactor/coverGap`；
  `sumpPitSemantics` 暴露这些字段以及 `holeSize`/`holeHeight`/`holeCount`/
  `showHole`/`holeShape`/`holePositions`，并读取泵元数据
  `pumpVisible`/`stopPumpWaterLevel`/`pumpWaterLevel`/`pumpLength`/`pumpWidth`/
  `pumpHeight`/`pumpCount`/`pumpPositions`/`pumpDisplayAlone`/`pumpPlanLength`/
  `pumpPlanWidth`，以及四个泵块引用（plan/main/side/3d 的 handle 角色）；
  plan/main-facade/side-elevation 三个固定
  视图按各类 `ExplodeOrDraw2d` 的外框公式输出外框
  （`vendor.tch.sumppit_view_outline_only`）；plan 视图还会按 `showHole`/`holeCount`
  输出圆孔（holeShape=0）或旋转方孔（holeShape≠0）；同时按 `DrawPlanView` 的第二个 TDbRect 生成盖板外框（默认 coverFactor=1 时外扩 2×coverOffset）；plan 泵按 `pumpPlanLength`/`pumpPlanWidth` 输出 kind-5 块引用（`sumppit_pump_scale_assumed_unit`，未读取源块 extents）；handle 为 0 时使用内置 `SUMP_PUMP_BUILTIN_POINTS` 单位符号内联绘制（`sumppit_pump_builtin_fallback`）；main/side 视图把泵位置投影到立面边并输出 block/内置泵符号（`sumppit_pump_projection_assumed`），并把孔位置投影到中心线输出 holeSize×holeHeight 矩形（`sumppit_view_holes_assumed`）。盖板内部线、标注、main/side 泵块等细节仍 pending。
- 新增生成 fixture `fixtures/generated/base14_watertank.frames.txt`（class version 3，
  shapeType=1，showType=0）。
- `TCH_WATERTANK` 的 `spatial` 视图（矩形罐 shapeType=1）新增世界坐标 3D 盒体：
  `view.ts` 收集 WaterTank，`spatial.ts` 用 location/rotation/length/width/height
  生成底面 + 顶面 + 竖边；这是该类的 `ExplodeOrDraw3d` 近似，仍不代表全部细节。
- `TCH_SUMPPIT` 的 `spatial` 视图不再受 `ViewTyp` 固定视图选择器限制：三种
  `ViewTyp`（平面/正立面/侧立面）都收集进 `model.sumppits` 并输出 3D 坑体外框，
  对应 `TDbSumpPit::ExplodeOrDraw3d` 与 2D 固定视图分派相互独立。
- 仍待做：WaterTank 主剖/左剖/圆罐的内部细节与 SumpPit 三个固定视图的实际绘制；
  其它设备的 `ExplodeOrDraw3d` 逐类实现；宿主侧按 2D/3D 模式切换的 Rust 编译验证。
  通用 `elevation`/`section`/`axon` 不再扩展，不使用 solidcore 剖切。
