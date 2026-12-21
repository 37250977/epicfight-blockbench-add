# 第三轮验证报告 — 统一 IK 写入入口 `efWriteRestLocalRotationKey`

> 历史记录。第四轮已改为累积补丁 + 宿主 keyspace 自适应，见 `report-round4.md`。

## 1. 结论

共享目录新版补丁（`epicfight-fix.patch`，sha256 `5a7f4ab7…`）在 `5994b52` 干净克隆上 `git apply --check` 通过，应用结果与共享 `epicfight_export.js`（sha256 `d6c4d469…`）**逐字节一致**；**13/13 项检查通过**，上一轮两个回退分支问题均已修复：

- legacy 动画 + IK 直接写 `Shoulder_R@0.25`：键被打标 `rest-local`，导出误差 **0.000°**（上一轮 133.70°）。
- legacy 动画 + `efMatchController`：键被打标，导出误差 **0.000°**（上一轮 36.24°）。
- 未触碰的 legacy 键：**0 个被打标**，matrix / attributes / optimized 导出与基线**逐字节相同**。

其余导入、手工键、持久化、钩子生命周期、Coord、optimizeKeyframes 结果与上一轮一致。

## 2. 环境与方法

- Node.js v22.23.4，Linux，无 Blockbench GUI。
- 基线 `5994b52` → `git apply` 补丁；应用后 sha256 `d6c4d469…`，与共享副本 `cmp` 相同；base/fixed 均 `node --check` 通过。
- 宿主桩按 Blockbench 语义实现 `GeneralAnimator`、`Property`、`displayRotation`、`Keyframe.getFixed`、`fix_rotation`；手工加键按时间轴行为写「显示增量」并经过钩子。
- IK/FK 用例从发布文件中按函数名**原样抽取**执行（含新增的 `efWriteRestLocalRotationKey`），键时间改为 `0.25` 对齐验收要求。
- `.bbmodel` 持久化用 `Animation.properties` / `Keyframe.properties` 语义模拟；真实 codec 未运行。

## 3. 复现

```bash
cd /workspace/epicfight-blockbench-add-jvkr8h9j
bash verification/run.sh
ROUND1_PLUGIN=/path/to/round1/epicfight_export.js bash verification/run.sh   # 可选
```

输出：`/tmp/ef-fix-verify-r3/out/`。

## 4. 逐项结果

| # | 检查项 | 结果 | 实测数据 |
|---|--------|------|----------|
| 1 | 补丁应用 + 语法 | PASS | `git apply --check` 干净；应用后 sha256 `d6c4d469…` = 共享副本；`node --check` 通过 |
| 2 | 导入 20 骨 / 12 part / 79 键 / 0.6 s | PASS | 79 旋转键（总 205）、20 轨、length 0.6 |
| 3 | 导入键逐键标记 | PASS | 79/79 `ef_key_space='rest-local'`；动画级 marker 仍存在（仅门控手键换算/烘焙） |
| 4 | 5 帧姿态 + 包围盒 | PASS | fixed bbox 1.6e-6、顶点 2.1e-6、旋转 0.003°；base bbox 1.107、旋转 176.1° |
| 5 | 手工关键帧（7 骨） | PASS | 7 骨全部打标、预览/导出 0.000°；legacy 动画手键 0.000° |
| 6 | matrix 导出往返 | PASS | 79 键、时间集一致、maxErr 2.3e-4（源矩阵噪声，base 同值；base↔fixed 1.0e-6） |
| 7 | attributes 往返 | PASS | fixed bbox 2.1e-6、顶点 7.1e-6；base bbox 1.107 |
| 8 | Coord 轨 | PASS | `Coord` 在首位、2 帧、matrix 误差 0；attrs→matrix 1.0e-6 |
| 9 | optimizeKeyframes | PASS | 常量 5→2、变化轨不变；`Elbow_R` 3→2；base/fixed 一致 |
| 10 | 旧格式键导出基线 | PASS | matrix / attributes / optimized **逐字节相同**；未触碰 legacy 键 0 个打标（base 亦 0） |
| 11 | 逐键标记持久化 + 旧 .bbmodel | PASS | 保存/加载 tagged 79/79、导出 diff=0；无标记文件 marker=null、导出 diff=0 |
| 12 | `createKeyframe` 钩子生命周期 | PASS | onload 替换原型+备份+属性；onunload 还原、删除备份与属性、无异常 |
| 13 | IK/FK 写入语义 | PASS | 统一入口存在；rest-local 直写/`efMatchController` 0.000°；**legacy 直写 0.000°（base 133.70°）**；**legacy `efMatchController` 0.000°（上一轮 36.24°）**；euler 宿主 legacy 0.000° |

## 5. 与开发数据的差异

1. **"误差接近 0"**：旋转角导出误差实测 0.0000°；统一入口对换算结果做了 6 位小数取整（与 Molang 精度一致），未引入可见误差。matrix 元素层面仍有 2.3e-4 的源数据固有底噪，不能按元素级 0 验收。
2. **base 的 `efMatchController` 导出本来是 0°**：上一轮 36.24° 是"逐键标记 + 探针回退未打标"引入的第二轮特有回退，本轮已消除；base 的问题是预览错 39.98°，与本轮修复方向不同。
3. **attributes 仍非字节一致**：`Shoulder_L` 等四元数整体符号翻转（幅度 1.966），表示同一旋转；按字节比对会误报。
4. **"三个 IK 写入函数提升到模块级"**：已确认 `efWriteRestLocalRotationKey` / `efWriteMatchKey` / `efLocalRotationKey` 均为顶层函数，抽取执行与集成调用均正常；未发现作用域或提升副作用。
5. **legacy 预览仍错 176.1°**：属设计上不迁移旧动画，base 相同。

## 6. 剩余风险

1. **【中，取决于第一轮候选版是否外发】第一轮 `.bbmodel` 迁移**：有动画标记、无逐键标记的文件在本轮仍按显示增量解释，matrix 导出误差 **1.982**（第一轮构建 2.3e-4）。本轮未改变该行为；若第一轮构建从未分发可忽略，否则需在加载时对"marker=rest-local 且键未标记"补打标。
2. **【低】降级到旧 Blockbench**：rest-local 键在欧拉相加宿主上预览误差 133.70°（导出仍正确）。
3. **【低】复制/粘贴未覆盖**：钩子对 `value instanceof Keyframe` 只复制 `ef_key_space`；跨动画（legacy → rest-local）粘贴、手工改值、曲线编辑需要 GUI 复核。
4. **【低】真实 `.bbmodel` 编解码与 IK 烘焙对话未运行**：逐键属性落盘/读取、烘焙写键仅做语义模拟与源码确认。

## 7. 覆盖边界

- 未覆盖：Blockbench GUI 拖拽/播放、IK 控制器交互、视觉烘焙、真实 `.bbmodel` 存取、Three.js 渲染。
- 已覆盖：补丁一致性、导入/导出数值、手键钩子端到端、逐键标记生命周期、IK/FK 直接与 `efMatchController` 写入（legacy 与 rest-local 两种片段、quat/euler 两种宿主）、旧格式导出基线、Coord、optimizeKeyframes。
