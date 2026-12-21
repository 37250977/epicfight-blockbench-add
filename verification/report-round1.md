# EpicFight Blockbench 动画导入旋转修复 — 独立验证报告

> 历史记录（第一轮，动画级标记方案）。当前 `verification/run.sh` 与 `summarize.cjs` 已切到第二轮逐键标记方案，见 `report-round2.md`。

## 1. 结论

在干净克隆（`5994b52`）上应用共享目录补丁后，**11 项检查全部通过**。修复有效：同一份 `sword_dual_auto2.json` 在修复前导入后 5 帧蒙皮包围盒偏差 0.91–1.11 个模型单位、世界旋转偏差 162–176°（可复现"压扁/四肢重叠"），修复后分别为 ≤1.6e-6 和 ≤0.003°。

同时发现 **1 个需要开发的确认的回归风险**：在 rest-local 动画上使用 Blockbench 时间轴手工新增关键帧后导出，旋转会错 155°（详见第 6 节）。另外本环境无 Blockbench GUI，拖拽、播放、IK 烘焙交互未覆盖（第 7 节）。

## 2. 环境与方法

- Node.js v22.23.4，Linux，无 Blockbench GUI / 无 GPU 预览。
- 基线：`git archive 5994b52dfa23cd7c5c7b16752251e03e764588c5`。
- 补丁：`/trae/shared/agv2_e07e045676f8fd0b9f0ca410847484e2281345bb/ef-fix-verify/epicfight-fix.patch`
  - `git apply --check` 通过，应用后 `git hash-object` = `4ce1a2c…`，与共享目录里的 `epicfight_export.js` 完全一致（不是"覆盖"路径，是真正的补丁应用）。
  - base / fixed 均通过 `node --check`。
- 运行方式：用 Node `vm` 载入**未改动的插件源码**，外加一个按 Blockbench 当前源码实现的宿主对象模型桩（`verification/bb_stub.cjs`）：
  - `Keyframe.getFixed()`：`Q = Q_fix_rotation × Q(key)`（`js/animations/keyframe.js`）
  - `BoneAnimator.interpolate()` / `displayRotation()`：四元数 slerp；`display = euler(Q) - fix`，显示时按分量加到 `fix_rotation`（`js/animations/timeline_animators.js`）
  - `mesh.rotation.order = Format.euler_order`（`ZYX`）（`js/outliner/outliner.js`）
  - `fix_position` / `fix_rotation` 在节点 init 时取当前 transform（`js/outliner/types/group.js`）
  - `Property` 持久化、`Plugin.onload/onunload`、`Animation.properties` 行为按 Blockbench 语义实现；`onload()` 在桩环境中可完整执行。
- 插件源码本身未做任何修改；IK/FK 断言通过**从发布文件中按函数名原样抽取**的嵌套函数执行（不重写逻辑）。
- 数据：`biped.json`（模型）+ `sword_dual_auto2.json`（动画）。

## 3. 复现步骤

```bash
cd /workspace/epicfight-blockbench-add-jvkr8h9j
bash verification/run.sh          # 自动建 base/fixed 工作区、应用补丁、跑全部场景并打印 PASS/FAIL
```

产物：`/tmp/ef-fix-verify/out/{base,fixed}.json`、`ik.*.json`、`manual.*.json`、各版本导出的 `*.matrix.json` / `*.attributes.json`。

## 4. 逐项结果

| # | 检查项 | 结果 | 实测数据 |
|---|--------|------|----------|
| 1 | 补丁应用 + 语法 | PASS | `git apply --check` 干净；blob `4ce1a2c` 与共享文件一致；`node --check` 通过 |
| 2 | 20 骨骼 / 12 part / pivot 链 | PASS | 20 bones、12 mesh(part)、260 顶点、472 面；joints 表一致；父子链与 hierarchy 完全一致；骨架 JSON 往返 matrix 5.0e-7、attributes 1.8e-6 |
| 3 | 79 关键帧 / 0.6 s / 标记 | PASS | 旋转键 79（pos+rot+scale 共 205）、20 条轨、`length=0.6`、`_ef_key_rotation_space='rest-local'`、所有 animator `quaternion_interpolation=true` |
| 4 | 5 帧姿态 + 包围盒 | PASS | fixed：包围盒偏差 ≤1.6e-6、顶点 ≤2.1e-6、世界旋转 ≤0.003°；base：包围盒 0.91–1.11、顶点 2.9–3.6、旋转 162–176°（复现"压扁/四肢翻转"） |
| 5 | matrix 导出往返 | PASS | 79 键，时间集合与原文件逐轨一致；元素最大误差 2.3e-4（EF 单位，≈3.7e-6 格）；**base 同值**，来自源矩阵本身的非正交噪声（列长 0.9994–1.00006）与 6 位取整，不是修复引入 |
| 6 | attributes 往返 | PASS | 导出 attributes → 重导入 → 再导出：fixed 包围盒 2.1e-6、顶点 7.1e-6、旋转 0.003°；base 包围盒 1.107、顶点 3.57（ATTR 分支确实修复） |
| 7 | Coord 轨 | PASS | 带真实 Coord 条目导入：顺序 `['Coord','Root',…]`、2 帧、matrix 导出误差 0、20 条骨骼轨不受影响；合成用例 matrix 直通 0、attributes→matrix 1.0e-6 |
| 8 | optimizeKeyframes | PASS | 常量 5 键→2 键、变化 3 键保持；真实动画 `Elbow_R` 3→2，优化后导出误差仍 2.3e-4；base/fixed 结果完全一致 |
| 9 | legacy 旧文件导出与基线一致 | PASS | 旧语义关键帧（`euler(source)-euler(rest)`，无标记）导出 matrix / attributes / optimized **逐字节相同**；无标记不写入 |
| 10 | `_ef_key_rotation_space` 持久化 + 旧 bbmodel 兼容 | PASS | onload 注册 `Property(Animation,'string','_ef_key_rotation_space',{exposed:false})`（base 无）；保存/加载后标记保留且导出 diff=0、键数不变；无标记文件加载后仍为 `undefined`，导出 diff=0 |
| 11 | IK/FK 写入语义 | PASS | rest-local 片段：写入 rest 局部增量、回放误差 0°、`ef_visual_rotation=false`；`efMatchController`(rest-local) 回放误差 0°（base 39.98°，即"统一入口"真正修的就是这条路）；legacy+euler 宿主行为不变（回放 0°） |
| 12 | GUI 拖拽 / 播放 | 未验证 | 本环境无 Blockbench，见第 7 节 |

## 5. 与开发自测可能不一致的点

1. **导出并非与修复前"完全一致"**：新导入动画的 matrix 导出与 base 逐元素最大差 1.0e-6（6 位取整级）；attributes 导出存在四元数**符号翻转**（例：`Shoulder_L` 的 `rot[0]` 由 `-0.982957` 变 `0.982957`）。两者表示同一旋转，但若自测断言"字节一致"会误报。
2. **"IK/FK 写入统一入口"的实际收益比描述窄**：base 的 `efWriteMatchedBoneRotation` 本身已有"写入后回读、必要时改写 rest-local"的探针，直接 IK 写入在 base 上也能得到 rest-local 键；真正坏掉的是 `efMatchController` 绕过该函数（实测 base 39.98° 偏差）。修复后该路径归零。
3. **旋转误差不要用未归一化四元数计算**：源矩阵含轻微非均匀缩放（0.9994–1.00006），直接 `2·acos(|dot|)` 会得到 ~0.49° 的假误差；归一化后真实误差 ≤0.003°。若开发自测报告 ~0.5°，属于度量伪差。
4. **旧 `.bbmodel` 的预览仍然是错的**（本机 166–176°，base 相同）：补丁只修复"导入"路径，不迁移旧文件；旧文件需重新导入动画 JSON 才能获得正确预览。这与"无标记 = legacy，行为不变"一致，但验收时不能拿旧工程预览做通过标准。

## 6. 剩余风险（按优先级）

1. **【高】rest-local 动画上的手工关键帧会导出错误旋转。**
   - 现象：导入后的动画（marker=`rest-local`）若在 Blockbench 时间轴手工加键（Blockbench 自身写的是"显示增量" `euler(pose)-fix`，见 `fillValues()`→`interpolate()`），导出时被按 rest 局部解释。
   - 实测：`Shoulder_R`（rest≈130°/30°/-20°）手工键导出误差 **155.37°**；同样操作在 base（legacy）上误差 0.00°。
   - 影响：这是"导入后继续手工调动画"的常见工作流，属相对 legacy 的回归。
   - 建议：导出时按 Keyframe 维度判断（例如给手写键打 `ef_visual_rotation` 或写入时统一转换），或导入时同时打标到 animator/keyframe 上。本次按要求未改代码。
2. **【中】旧版 Blockbench 打开新工程**：rest-local 键在"欧拉相加"宿主上回放误差 133.7°。若团队/用户可能降级 Blockbench，需要宿主版本约束或打开时降级转换。
3. **【中】IK 烘焙路径未执行**：`efBakeIKAction` 中 `restLocalKeys` 分支（强制 `quaternion_interpolation=true` + `efDisplayDeltaToRestLocal`）只做了源码级确认与辅助函数验证，未跑真实烘焙对话框。
4. **【低】.bbmodel 编解码为模拟**：用 `Animation.properties` 语义模拟属性持久化，未使用真实 Blockbench `Codecs.project` 保存/加载；`quaternion_interpolation`、`ef_visual_rotation` 的实际落盘未验证。
5. **【低】源数据精度**：源动画矩阵含 1e-4 级缩放/非正交噪声，任何基于矩阵元素的严格阈值应放宽到 ~1e-3（EF 单位）。
6. **【低】分享补丁文件保留**：`/trae/shared/.../ef-fix-verify/` 未删除，供后续交付复用。

## 7. 覆盖边界

- 未覆盖：Blockbench GUI 中的骨骼拖拽、时间轴播放、IK 控制器交互、视觉烘焙、真实 `.bbmodel` 保存/打开、Three.js 预览渲染。
- 已覆盖：模型/骨架/动画导入的数值结果，动画导出的数值结果，属性持久化逻辑，IK/FK 写键语义（从发布源码原样抽取执行）。
- 宿主语义按 Blockbench 当前 master 源码实现；若团队实际使用的 Blockbench 版本在四元数插值实现上有差异（尤其 `Format.per_animator_rotation_interpolation` 默认值），需在真机复核第 6.2 条。
