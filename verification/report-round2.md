# 第二轮验证报告 — 逐关键帧 `ef_key_space` 修复手工关键帧回归

> 历史记录。第二轮遗留的 legacy + IK 回退分支问题已在第三轮修复，见 `report-round3.md`。

## 1. 结论

在干净克隆 `5994b52` 上应用共享目录新版补丁（`epicfight-fix.patch`，sha256 `c99a4f42…`），应用结果与共享 `epicfight_export.js`（sha256 `318496aa…`）**逐字节一致**。**13/13 项检查通过**，上一轮的高优先问题已修复：

- 在 rest-local 动画上给 `Shoulder_R / Shoulder_L / Arm_R / Arm_L / Thigh_R / Elbow_R / Tool_R` 手工加键，键被钩子换算并标记，**预览与导出误差均为 0.000°**（上一轮导出误差 155.37°）。
- 逐键标记随保存/加载保留（79/79），`createKeyframe` 钩子在 `onunload` 正确还原原型并删除备份与属性。
- 79 个导入键全部打标；旧格式键导出与基线逐字节一致；matrix / attributes / Coord / optimizeKeyframes 结果与上一轮一致。

新发现 2 个需要开发确认的兼容性风险（不影响本次主修复）：legacy（无动画标记）片段在四元数宿主上做 IK/FK 写入时回退分支未打标，导出误差 133.70°；第一轮构建保存的 `.bbmodel` 在第二轮导出误差 1.982（第一轮构建为 2.3e-4）。

## 2. 环境与方法

- Node.js v22.23.4，Linux，无 Blockbench GUI。
- 基线 `5994b52`，`git apply --check` 后应用补丁；`sha256` 与共享文件一致；base/fixed 均通过 `node --check`。
- 宿主桩在上一轮基础上增加 `GeneralAnimator`（`createKeyframe` 的实际归属类），按 Blockbench 语义实现 `createKeyframe`/`Property`/`displayRotation`/`Keyframe.getFixed`/`fix_rotation`。
- 手工加键严格按 Blockbench 时间轴行为模拟：写入「显示增量」`euler(target) - fix`，经 `GeneralAnimator.prototype.createKeyframe` 进入插件钩子。
- IK/FK 断言仍从发布文件中按函数名原样抽取执行；`.bbmodel` 持久化采用 `Animation.properties` / `Keyframe.properties` 语义模拟（真实 codec 未运行）。
- 数据：`biped.json` + `sword_dual_auto2.json`。

## 3. 复现步骤

```bash
cd /workspace/epicfight-blockbench-add-jvkr8h9j
bash verification/run.sh
# 如需对比第一轮构建：
ROUND1_PLUGIN=/path/to/round1/epicfight_export.js bash verification/run.sh
```

输出：`/tmp/ef-fix-verify-r2/out/{base,fixed}.json`、`handkey.*`、`ik.*`、`hook.fixed.json`、`coord.fixed.json`、`compat.round2.json`。

## 4. 逐项结果

| # | 检查项 | 结果 | 实测数据 |
|---|--------|------|----------|
| 1 | 补丁应用 + 语法 | PASS | `git apply --check` 干净；应用后 sha256 `318496aa…` = 共享文件；`node --check` 通过 |
| 2 | 导入 20 骨 / 12 part / 79 键 / 0.6 s | PASS | 20 bones、12 mesh、79 旋转键（共 205）、length 0.6、20 轨 |
| 3 | 导入键逐键标记 | PASS | 79/79 `ef_key_space='rest-local'`；动画级 `_ef_key_rotation_space` 仍存在（仅作手键换算/烘焙门控） |
| 4 | 5 帧姿态 + 包围盒 | PASS | fixed：bbox 1.6e-6、顶点 2.1e-6、旋转 0.003°；base：bbox 1.107、旋转 176.1° |
| 5 | **手工关键帧回归（7 骨）** | PASS | 7 骨全部 `tag=rest-local`、键被换算、预览 0.000°、导出 0.000°；legacy 动画手键导出 0.000° |
| 6 | matrix 导出往返 | PASS | 79 键、时间集合一致、maxErr 2.3e-4（源矩阵噪声，base 同值；base↔fixed 差 1.0e-6） |
| 7 | attributes 往返 | PASS | fixed bbox 2.1e-6、顶点 7.1e-6；base bbox 1.107 |
| 8 | Coord 轨 | PASS | `['Coord','Root',…]`、2 帧、matrix 误差 0、attrs→matrix 1.0e-6 |
| 9 | optimizeKeyframes | PASS | 常量 5→2、变化 3→3；真实动画 `Elbow_R` 3→2；base/fixed 一致 |
| 10 | 旧格式键导出基线 | PASS | legacy matrix / attributes / optimized **逐字节相同** |
| 11 | 逐键标记持久化 + 旧 .bbmodel | PASS | 保存/加载 tagged 79/79，导出 diff=0；无标记文件加载后 marker=null、导出 diff=0 |
| 12 | `createKeyframe` 钩子生命周期 | PASS | onload：原型被替换且有备份、`ef_key_space` 属性注册；onunload：原函数还原、备份与属性删除、无异常 |
| 13 | IK/FK 写入语义 | PASS | rest-local 直写 tag=rest-local、预览/导出 0°；`efMatchController` tag=rest-local、导出 0°；euler 宿主 legacy 导出 0° |

## 5. 与开发数据的差异

1. **骨骼数量**：需求写"六根"，实际列出 `Shoulder_L/R、Arm_L/R、Thigh_R、Elbow_R、Tool_R` 共 **7 根**；本次按 7 根全部验证并通过。
2. **"导出误差应为 0"**：对手工键旋转角本身为 0.000°；但 **matrix 元素层面存在 2.3e-4 的固有底噪**（源动画矩阵列长 0.9994–1.00006，非严格正交，两版相同），不应按"字节/元素级 0"验收。
3. **attributes 与第一轮仍非字节一致**：`Shoulder_L` 等四元数整体符号翻转（幅度 1.966），表示同一旋转；若按字节比对会误报。
4. **"不再依赖动画级标记"仅对导出成立**：导入仍写 `_ef_key_rotation_space='rest-local'`，手工键钩子与烘焙分支仍以它为门控；逐键标记才是导出的唯一依据。
5. **旧动画预览**：无标记旧动画在四元数宿主下预览误差 176.1°（base 相同，设计上不迁移）；验收旧工程预览仍会看到错误姿势。

## 6. 剩余风险

1. **【中】legacy 片段 + 四元数宿主 + IK/FK 写入：预览正确但导出错误。**
   - `efWriteMatchedBoneRotation` 兼容探针回退分支（`efDisplayDeltaToRestLocal` 写值后直接 `efWriteMatchKey`）**没有设置 `ef_key_space`**，而 `efWriteMatchKey` 只设 `ef_visual_rotation=true`；新导出逻辑 `findRawRotationKey` 不再看 `ef_visual_rotation`，把该键按显示增量做欧拉相加。
   - 实测：直接写入导出误差 **133.70°**，`efMatchController` 同场景 **36.24°**；base（旧导出逻辑）为 0°，属相对回退。建议回退分支同样打标（并同步 `ef_visual_rotation=false`），或在导出端对 `ef_visual_rotation=true` 的未标记键保留旧的插值路径。
2. **【中，取决于第一轮候选版是否外发】第一轮 `.bbmodel` 迁移**：第一轮文件有动画级标记、无逐键标记；第二轮按逐键判断会把 79 个键全部当显示增量，matrix 导出误差 **1.982**（第一轮构建 2.3e-4）。若第一轮构建从未分发可忽略；否则需在加载时把"marker=rest-local 且未标记"的键视为 rest-local（或一次性迁移打标）。
3. **【低】降级到旧 Blockbench**：rest-local 键在欧拉相加宿主上预览误差 133.70°（导出仍正确）。
4. **【低】复制/粘贴与曲线编辑未覆盖**：钩子对 `value instanceof Keyframe` 只复制 `ef_key_space`；跨动画粘贴、手工改值、曲线编辑是否保持正确语义需要 GUI 复核。
5. **【低】真实 `.bbmodel` 编解码未运行**：逐键属性持久化是按 Blockbench `Property` 语义模拟的；`ef_key_space` 在真实保存文件中的落盘/读取、以及 `restoreEFAnimatorTargets` 的配合仍需一次真机保存-重开验证。
6. **【低】IK 烘焙分支**只做源码级确认（`restLocalKeys` 时写 rest 局部并打标），未运行真实烘焙对话框。

## 7. 覆盖边界

- 未覆盖：Blockbench GUI 拖拽、播放、IK 控制器交互、视觉烘焙、真实 `.bbmodel` 存取、Three.js 渲染。
- 已覆盖：导入/导出的数值结果、逐键标记生命周期、手键钩子端到端（模拟时间轴写键）、IK/FK 写键语义、旧格式导出基线、Coord 与 optimizeKeyframes。
