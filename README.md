# EpicFight Blockbench JSON Plugin

> **下载插件**：[epicfight_export.js](https://raw.githubusercontent.com/37250977/epicfight-blockbench-add/main/epicfight_export.js)（右键 → 链接复制后再用「URL加载插件」导入 Blockbench）

这是一个面向 **EpicFight** 的 Blockbench 插件，用来在 Blockbench 中导入、编辑、再导出 EpicFight 使用的 `mesh / armature / animation` JSON 资源。

它的目标不是替代官方 Blender 插件，而是提供一条更适合 Blockbench 工作流的编辑链：

- 导入 EpicFight 官方 `mesh` 模型
- 导入 EpicFight 独立 `armature` 骨架
- 导入 EpicFight 动画
- 从 Blockbench 导出 EpicFight 模型和动画

## 适用场景

- 想在 Blockbench 中查看和修改 EpicFight 官方模型
- 想把 EpicFight 的骨架和动画拉进 Blockbench 继续调姿态
- 想从 Blockbench 导出可继续用于 EpicFight 的 JSON
- 想做 EpicFight addon 的模型、骨架、动画资产

## 安装

1. 打开 Blockbench
2. 进入 `文件 -> 插件 -> 从文件加载插件`
3. 选择 `epicfight_export.js`
4. 加载后，在 `文件 -> 导入` 和 `文件 -> 导出` 中会出现 EpicFight 相关菜单

也可以直接把 `epicfight_export.js` 拖进 Blockbench。

## 当前功能

### 导入

- `Import EpicFight Mesh JSON`
  - 导入 EpicFight 官方 `entity/*.json`
  - 支持几何、UV、骨架、顶点权重
- `Import EpicFight Armature JSON`
  - 导入独立骨骼文件
  - 只创建骨架，不要求有 mesh
- `Import EpicFight Animation JSON`
  - 导入 EpicFight 动画到当前 Blockbench 骨架
  - 兼容 `matrix` 和 `attributes` 两类动画格式

### 导出

- `Export as EpicFight Model JSON`
  - 可选择导出：
  - `Mesh Only`
  - `Armature Only`
  - `Mesh + Armature`
- `Export as EpicFight Animation JSON`
  - 可选择导出：
  - `attributes`
  - `matrix`
- `Batch Export EpicFight Animations`
  - 把当前项目中所有动画分别导出为独立 JSON 文件
  - 同样可选择 `attributes` 或 `matrix` 格式
  - 适合一次性导出整套动画资产
- `Export as EpicFight Entity JSON`
  - 导出 mesh、armature，可选择在同一个 JSON 文件里包含一段动画
  - 可分别选择 armature 和 animation 的格式（`attributes` / `matrix`）
  - 可勾选 `Optimize keyframes` 去除冗余关键帧
  - 这种结构最接近 EpicFight 官方 `entity` 模型文件

## 导出说明

### 模型导出

统一模型导出入口会在导出前弹出选择框：

- `Mesh Only`
  - 导出网格数据
- `Armature Only`
  - 导出骨架数据
- `Mesh + Armature`
  - 把网格和骨架一起导出到同一个 JSON 根对象中
  - 这种结构更接近 EpicFight 官方 `entity` 模型文件

推荐优先使用 `Mesh + Armature`。如果原版分别导出了骨架与蒙皮网格，先将**配套的原始骨架**导入空项目，再导入 Mesh；数字权重索引按该骨架的 `joints` 顺序解释，不能用碰巧同名或层级相似的骨架代替。没有可确认的索引表时，插件会报错，不再静默丢弃权重。

### 动画导出

动画导出也会在导出前弹出选择框：

- `attributes`
  - 导出为 `loc / rot / sca`
  - 更适合属性型动画工作流
- `matrix`
  - 导出为 16 项矩阵数组
  - 更接近 EpicFight 原生矩阵动画表现

### 批量导出动画

`Batch Export EpicFight Animations` 会把当前项目里**所有动画**分别导出为独立的 JSON 文件，适合一次性产出整套动画资产。

弹窗选项：

- `Format`：`attributes` 或 `matrix`，与单个动画导出一致
- `Optimize keyframes`：勾选后去除连续相同的冗余关键帧

输出规则：

- 每个动画一个文件，文件名为 `{动画名}_{格式}.json`
  - 例如 `idle_attributes.json`、`walk_matrix.json`
- 动画名中的 `<>:"/\|?*` 等非法字符会被替换为 `_`
- 没有可导出关键帧的动画会被跳过，并在最终汇总中列出
- 导出完成后会弹出 toast 提示成功 / 跳过 / 失败数量，必要时弹出详细列表

### Entity 导出

`Export as EpicFight Entity JSON` 会导出 **mesh + armature + 可选的一段动画**。与 Blender 原版的当前 Action 一样，EpicFight 把 `animation` 读为一段动作的骨骼轨道列表，而不是多段动画的列表。对话框默认选中当前动画，也可以选择其他动画或「无（仅模型和骨架）」。需要整套动作时，请用批量导出，每段一个文件。

弹窗选项：

- `Armature Format`：骨架部分使用 `attributes` 或 `matrix`
- `Animation Format`：动画部分使用 `attributes` 或 `matrix`
  - 两种格式可以独立选择，例如骨架用 `matrix`、动画用 `attributes`
- `Optimize keyframes`：去除动画中连续相同的冗余关键帧

输出结构：

```json
{
    "vertices": { ... },
    "armature": { "joints": [...], "hierarchy": [...] },
    "armature_format": "attributes",
    "animation": [{ "name": "Root", "time": [0], "transform": [ ... ] }, ...],
    "format": "attributes",
    "fps": 20
}
```

- 当项目里没有任何动画时，`animation` 和 `format` 字段会被省略
- 当动画格式为 `matrix` 时，顶层 `format` 字段会被省略（EpicFight 约定 matrix 格式不带 `format` 字段）

## 典型工作流

### 工作流 1：查看官方模型

1. 在 Blockbench 里选择 `Import EpicFight Mesh JSON`
2. 选择官方 `animmodels/entity/*.json`
3. 插件会导入 mesh、armature 和权重
4. 然后你可以直接查看、编辑、权重检查

### 工作流 2：编辑骨架

1. 选择 `Import EpicFight Armature JSON`
2. 导入独立骨架文件
3. 在 Blockbench 中编辑骨架层级和静止姿态
4. 再用 `Export as EpicFight Model JSON -> Armature Only` 导出

### 工作流 3：编辑动画

1. 先导入 mesh 或 armature
2. 切到 Blockbench 动画模式
3. 选择 `Import EpicFight Animation JSON`
4. 修改关键帧
5. 用 `Export as EpicFight Animation JSON` 选择 `attributes` 或 `matrix` 导出

## 文件结构示例

### `Mesh + Armature`

```json
{
    "vertices": {
        "positions": { "stride": 3, "count": 0, "array": [] },
        "uvs": { "stride": 2, "count": 0, "array": [] },
        "normals": { "stride": 3, "count": 0, "array": [] },
        "vcounts": { "stride": 1, "count": 0, "array": [] },
        "weights": { "stride": 1, "count": 0, "array": [] },
        "vindices": { "stride": 1, "count": 0, "array": [] },
        "parts": {}
    },
    "armature_format": "attributes",
    "armature": {
        "joints": [],
        "hierarchy": []
    },
    "fps": 20
}
```

### `Animation Attributes`

```json
{
    "format": "attributes",
    "animation": [
        {
            "name": "BoneName",
            "time": [0.0],
            "transform": [
                { "loc": [0, 0, 0], "rot": [1, 0, 0, 0], "sca": [1, 1, 1] }
            ]
        }
    ],
    "fps": 20
}
```

### `Animation Matrix`

```json
{
    "animation": [
        {
            "name": "BoneName",
            "time": [0.0],
            "transform": [
                [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            ]
        }
    ],
    "fps": 20
}
```

## 当前特性说明

- 已支持 EpicFight 官方 mesh JSON 导入
- 已支持独立 armature JSON 导入
- 已支持动画 `matrix / attributes` 双格式导入
- 已支持模型导出时把 `mesh` 和 `armature` 合并到一个文件
- 已支持动画导出时选择 `matrix` 或 `attributes`
- 已支持批量导出所有动画为独立文件
- 已支持把 mesh + armature + 动画打包为单个 entity JSON

## 一键生成 IK 与切换 FK / IK

1. 打开已有动画，暂停在要切换的帧。在「动画 → 约束」面板点「一键生成 IK」，也可以从「工具」菜单进入。标准 EpicFight 人形会补齐左右手和双腿的目标与极向控制器；其他骨架先选末端骨，可为一节或两节骨链生成控制器。新链默认使用 FK。重复生成会跳过已有或重叠的控制器。
2. 在动画视窗里用鼠标左键直接拖动手腕或脚踝的**线框方块**，手脚会跟着鼠标在屏幕平面内移动。单击只选中控制器。首次从尚未设置 FK/IK 切换点的原动画直接拖动时，插件会匹配当前姿势，并在名称带 ` (FK-IK)` 的编辑副本上启用这条链的 IK、记录位置关键帧。已设置切换点的动画可以直接继续编辑。也可以选中方块后用移动工具（`V`）拖动轴箭头来限制方向。拖动**菱形**可调整肘、膝的弯曲方向。选中菱形，按 `R` 后拖动肩部或髋部的旋转环，可带动整条手臂或腿及末端目标一起旋转。首次从 FK 旋转时会自动匹配当前姿势，并在编辑副本启用 IK。
3. 选中目标、极向控制器或链上的骨骼，点击 **FK → IK** 或 **IK → FK**。按钮在当前动画、当前帧匹配姿势并写入切换点。再次点击可在同一动画切回。模式持续到下一个切换点，匹配关键帧会参与相邻帧的插值。
4. 保存 `.bbmodel` 可以继续编辑目标和切换点。需要给 EpicFight 导出时，在编辑副本上使用「工具 → 烘焙 IK」的姿态／可视烘焙，再导出生成的 `_baked` 动画。此入口会保留共享控制器和可编辑副本。

## 验证

在插件目录运行 `npm ci` 安装开发依赖，再运行 `npm test` 检查插件语法和网格、权重、动画、Entity 导出回归用例。加载插件本身不需要安装这些依赖。

安装了 Blockbench 桌面版时，可额外用 Node 22+ 运行 `npm run test:ik-desktop`。测试使用独立临时配置并在结束后关闭该实例，可用 `BLOCKBENCH_EXE` 指定可执行文件路径，设置 `EF_TEST_ANIMMODELS` 后会加测官方 `biped` 和 `dagger_auto1`。

如果本地有 EpicFight 源码，还可以运行 `node verify_game_assets.js <animmodels目录>`。它逐帧对比 `biped` 原始矩阵和插件在两种格式下导出的游戏空间变换，并解析自带骨架的实体网格；这是数据校验，不是游戏渲染测试。

## 当前限制

- `Coord` 随动画保存进新写出的 `.bbmodel`，导出时保留位移及轨道顺序；它不是 Blockbench 中可直接编辑的普通骨骼。旧项目如果已经用旧版丢失了 `Coord` 或缩放，需重新导入原动画，升级不能凭空恢复。
- 少数复杂技能动画可能仍受 EpicFight 运行时代码影响，无法只靠 JSON 在 Blockbench 中百分百还原
- 一些导出结果虽然结构正确，仍建议通过“导出后再导回”做 round-trip 验证

## 参考

- EpicFight 官方 Blender 插件：
  [blender-json-addon](https://github.com/Yesssssman/blender-json-addon)
- Blockbench 插件文档：
  [Plugin API](https://www.blockbench.net/wiki/docs/plugin)
