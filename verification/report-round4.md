# 第四轮验证报告 — 累积补丁 + 宿主旋转 keyspace 自适应

## 1. 结论

累积补丁（`epicfight-cumulative.patch`，sha256 `a95cf87d…`）在干净的 `5994b52` 上 `git apply --check` 通过，应用结果与共享 `epicfight_export.js`（sha256 `4603f464…`）**逐字节一致**；`node --check` 通过；**15/15 项检查通过**。

- 四元数宿主与欧拉宿主下，**关键帧处**的视口姿态、matrix 导出、attributes 往返均与原始 EF 数据一致（姿态 1.1–1.6e-6，matrix 元素 2.3e-4 为源数据底噪）。
- 四元数宿主导入：marker `rest-local`、79/79 逐键标记；欧拉宿主导入：自动转 `display`、标记清零；跨宿主打开 `.bbmodel` 也能自动纠正。
- 未标记旧文件在两种宿主下都不被自动纠正，导出前后一致（2.30e-4 → 2.30e-4）。
- `debugReport` / `127.0.0.1` / `7777` / `fetch(` / `localhost` / `XMLHttpRequest` 全部为 0。
- 开发提供的 `verify_animation_keyspace.js` 在本构建上 PASS；脚本自身的对照显示上一构建在欧拉宿主预览最差 179.90°，本构建 0.00°。

## 2. 环境与方法说明

- Node.js v22.23.4，Linux，无 Blockbench GUI。
- 运行环境中的仓库已无 `5994b52` 引用，已从 `origin` 执行 `git fetch origin 5994b52…` 后用 `git archive` 取得干净树；基线 `epicfight_export.js` sha256 `4fa60c39…`。
- 共享文件实际位于 `/trae/shared/agv2_cb0003f2184529974d018628cf4a5789d5e6253f/ef-anim-keyspace-fix/`（本任务自身的 `agv2_e07e…` 目录下没有该子目录），已按给定 sha256 校验后只读使用。
- 宿主桩按 Blockbench 语义实现；欧拉宿主通过 `Format.per_animator_rotation_interpolation=false` + `Format.quaternion_interpolation=false` 模拟，插件用真实 `interpolate()` 探测。
- IK/FK 用例仍从发布文件按函数名原样抽取执行；`.bbmodel` 打开通过调用 `restoreEFAnimatorTargets()` 模拟 codec parsed 钩子。
- 关键帧处与关键帧之间的区别：欧拉宿主的帧间插值是欧拉线性插值（BB4 行为），EF 采样是四元数 slerp，二者模型不同。

## 3. 复现

```bash
cd /workspace/epicfight-blockbench-add-jvkr8h9j
bash verification/run.sh
```

输出：`/tmp/ef-fix-verify-r4/out/`（含 `hostspace.fixed.json`、`debug.grep.json`、`compat.round4.json`）。
开发脚本：`EF_REPO=<含 epicfight_export.js 与 .attachments 的目录> node verify_animation_keyspace.js`。

## 4. 逐项结果

| # | 检查项 | 结果 | 实测数据 |
|---|--------|------|----------|
| 1 | 累积补丁应用 + 一致性 + 语法 | PASS | `git apply --check` 干净；应用后 sha256 `4603f464…` = 共享副本；`node --check` 通过 |
| 2 | 无调试残留 | PASS | `debugReport=0`、`127.0.0.1=0`、`7777=0`、`fetch(=0`、`localhost=0`、`XMLHttpRequest=0` |
| 3 | 导入 20 骨 / 12 part / 79 键 / 0.6 s | PASS | 79 旋转键（总 205）、20 轨、0.6 s |
| 4 | 四元数宿主：键标记 + 预览/导出/属性 | PASS | marker `rest-local`、tagged 79/79；bbox 1.58e-6、matrix 2.30e-4、attrs bbox 2.13e-6 |
| 5 | 欧拉宿主：自动转 display + 三路一致 | PASS | marker `display`、tagged 0；bbox 1.13e-6、matrix 2.30e-4、attrs bbox 2.00e-6 |
| 6 | 跨宿主打开 `.bbmodel` 自动纠正 | PASS | quat 文件 → euler 宿主：marker `display`、tagged 0；bbox 1.13e-6、matrix 2.30e-4 |
| 7 | 同宿主重开不重复转换 | PASS | quat 保持 `rest-local`/79 标记；euler 保持 `display`/0；bbox 不变 |
| 8 | 未标记旧文件不被破坏 | PASS | 两宿主 marker=null、tagged=0；导出 2.30e-4 → 2.30e-4 |
| 9 | 5 帧姿态 + 包围盒（四元数宿主） | PASS | fixed bbox 1.58e-6、旋转 0.003°；base bbox 1.107、旋转 176.1° |
| 10 | 手工关键帧（7 大静止旋转骨骼） | PASS | 7 骨全部打标、导出 0.000°；legacy 手键 0.000° |
| 11 | matrix / attributes / Coord / optimize | PASS | matrix 2.30e-4、attrsRT 2.13e-6、Coord 误差 0、optimize 5→2 |
| 12 | 旧格式键导出基线 | PASS | legacy matrix / attributes / optimized **逐字节相同**；未触碰键 0 个打标 |
| 13 | 逐键标记持久化 + 旧 .bbmodel 基线 | PASS | 保存/加载 tagged 79/79、diff=0；无标记文件 marker=null、diff=0 |
| 14 | `createKeyframe` 钩子生命周期 | PASS | onload 替换+备份+属性；onunload 还原、删除、无异常 |
| 15 | IK/FK 写入语义 | PASS | rest-local 直写 0°；legacy 直写 tag=`rest-local` 0°；controller legacy 0°；euler 宿主 legacy 0° |

## 5. 与开发数据的差异

1. **“0.000°”是旋转角误差，不是矩阵元素误差**：关键帧处旋转/姿态一致；matrix 元素仍有 2.3e-4 底噪（源动画矩阵列长 0.9994–1.00006，两版相同），不能按元素级 0 验收。
2. **欧拉宿主的“预览一致”仅在关键帧成立**：关键帧之间 BB4 是欧拉线性插值、EF 采样是四元数 slerp，5 帧中非关键帧 bbox 差 1.333；这属于宿主插值模型差异，导出矩阵不受影响。测试因此对欧拉宿主按关键帧时刻（0 / 0.6）比对。
3. **调试代码清理**：指定关键字全部为 0；文件仍保留 19 处 `console.info/error` 诊断（如 `rotation key space:` 探测结果、异常兜底），不属于 `debugReport` 调试通道。
4. **共享目录位置**：文件不在本任务自身的 shared 子目录，而在 `agv2_cb0003…` 下；已校验哈希后使用。
5. **开发脚本 PASS**：其对照段显示上一构建在欧拉宿主预览最差 179.90°，本构建 0.00°，与本次结论一致。

## 6. 剩余风险

1. **【中，取决于第一轮候选版是否外发】** 第一轮 `.bbmodel`（有动画标记、无逐键标记）导出 matrix 误差仍 **1.982**；本轮未加迁移。若第一轮从未分发可忽略。
2. **【低】欧拉宿主的帧间预览差异**（1.333 模型单位）为 BB4 欧拉线性插值与 EF 四元数 slerp 的模型差异，插件无法同时满足；导出与关键帧姿态正确。
3. **【低】语义探测的边界**：探测只取静止旋转 spread ≥5°、键值模长 ≥5° 的前 8 根骨骼；静止旋转都接近 0 或动画只有极小角度时无法区分两种语义，会退回 `Format` 能力位兜底。此类动画两种语义本身近似等价，风险低，但未做专项数据验证。
4. **【低】真实 `.bbmodel` 编解码未运行**：自动纠正是通过调用 `restoreEFAnimatorTargets()` 模拟 codec parsed 钩子，未验证真实加载时序与 `Animation.all` 内容差异。
5. **【低】未覆盖**：GUI 拖拽/播放、跨动画复制粘贴、IK 烘焙对话、旧动画预览（仍为 176.1°，设计不迁移）。

## 7. 覆盖边界

- 已覆盖：累积补丁一致性、调试残留 grep、四元数/欧拉两种宿主的导入与重开、跨宿主自动纠正、未标记文件保护、导入/导出数值、逐键持久化、钩子生命周期、手工键、IK/FK、Coord、optimizeKeyframes、旧格式基线。
- 未覆盖：Blockbench GUI 交互、真实 `.bbmodel` 存取、视觉烘焙、Three.js 渲染。
