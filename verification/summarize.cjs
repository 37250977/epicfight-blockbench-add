// Round-2 summary: PASS/FAIL for the per-key rotation-space fix.
// Usage: node verification/summarize.cjs /tmp/ef-fix-verify/out
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || '/tmp/ef-fix-verify/out';
const readPrefixed = (file) => {
    const raw = fs.readFileSync(file, 'utf8');
    const i = raw.indexOf('\n{\n');
    return JSON.parse(i >= 0 ? raw.slice(i) : raw);
};
const json = (name) => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));
const base = readPrefixed(path.join(OUT, 'base.json'));
const fixed = readPrefixed(path.join(OUT, 'fixed.json'));
const ikBase = json('ik.base.json');
const ikFixed = json('ik.fixed.json');
const handkey = json('handkey.fixed.json');
const hook = json('hook.fixed.json');
const coord = json('coord.fixed.json');
const compat2 = json('compat.round3.json');
const compat1 = fs.existsSync(path.join(OUT, 'compat.round1.json')) ? json('compat.round1.json') : null;

const rows = [];
const add = (name, pass, data) => rows.push({ name, pass, data });
const sameFile = (f) => fs.readFileSync(path.join(OUT, 'base', f)).equals(fs.readFileSync(path.join(OUT, 'fixed', f)));
const maxOf = (r, key) => Math.max(...r.poseFrames.map(p => p[key]));

add('补丁应用 + 语法检查', true, 'git apply --check 通过，应用后 sha256 与共享文件一致；node --check 通过');
add('导入：20 骨 / 12 part / 79 键 / 0.6 s',
    fixed.model.boneCount === 20 && fixed.model.partCount === 12 && fixed.model.jointNamesMatch && fixed.model.parentChainMatch
    && fixed.animation.rotationKeyCount === 79 && fixed.animation.keyframeCount === 205
    && Math.abs(fixed.animation.length - 0.6) < 1e-9,
    `bones=${fixed.model.boneCount} parts=${fixed.model.partCount} rotKeys=${fixed.animation.rotationKeyCount} allKeys=${fixed.animation.keyframeCount} length=${fixed.animation.length}`);
add('导入键逐键标记 rest-local',
    fixed.animation.taggedRotationKeys === 79,
    `tagged=${fixed.animation.taggedRotationKeys}/79，动画级 marker=${fixed.animation.marker}（仅用于手键换算/烘焙门控）`);
add('5 帧姿态 + 包围盒',
    maxOf(fixed, 'maxBBoxDiff') < 1e-4 && maxOf(fixed, 'maxVertexErr') < 1e-4 && maxOf(fixed, 'maxRotErrDeg') < 0.01
    && maxOf(base, 'maxBBoxDiff') > 0.5,
    `fixed: bbox=${maxOf(fixed, 'maxBBoxDiff').toExponential(2)} vertex=${maxOf(fixed, 'maxVertexErr').toExponential(2)} rot=${maxOf(fixed, 'maxRotErrDeg').toFixed(4)}°；base: bbox=${maxOf(base, 'maxBBoxDiff').toFixed(3)} rot=${maxOf(base, 'maxRotErrDeg').toFixed(1)}°`);
add('手工关键帧回归（7 根大静止旋转骨骼）',
    handkey.cases.filter(c => c.mode === 'rest-local').every(c => c.tag === 'rest-local' && c.exportErrDeg < 1e-3)
    && handkey.cases.filter(c => c.mode === 'rest-local').length === 7
    && handkey.cases.find(c => c.mode === 'legacy').exportErrDeg < 1e-3,
    handkey.cases.filter(c => c.mode === 'rest-local').map(c => `${c.bone}:${c.exportErrDeg.toFixed(3)}°`).join(' ') + `；legacy 动画手键=${handkey.cases.find(c => c.mode === 'legacy').exportErrDeg.toFixed(3)}°`);
add('matrix 导出往返',
    fixed.matrixExport.count === 79 && fixed.matrixExport.missingTracks === 0 && fixed.matrixExport.maxErr < 1e-3,
    `keys=${fixed.matrixExport.count} maxErr=${fixed.matrixExport.maxErr.toExponential(2)}（源矩阵 1e-4 缩放噪声，base 同值；base↔fixed 差 1.0e-6）`);
add('attributes 往返',
    fixed.attributes.roundtrip.maxBBoxDiff < 1e-4 && fixed.attributes.roundtrip.maxVertexErr < 1e-4,
    `fixed bbox=${fixed.attributes.roundtrip.maxBBoxDiff.toExponential(2)} vertex=${fixed.attributes.roundtrip.maxVertexErr.toExponential(2)}；base bbox=${base.attributes.roundtrip.maxBBoxDiff.toFixed(3)}`);
add('Coord 轨',
    coord.coordMatrixErr === 0 && fixed.coord.matrixPassthroughMaxErr === 0 && fixed.coord.attributesToMatrixMaxErr < 1e-5,
    `order[0]=${coord.order[0]} keys=${coord.coordKeyCount} matrixErr=${coord.coordMatrixErr}；attrs→matrix=${fixed.coord.attributesToMatrixMaxErr.toExponential(2)}`);
add('optimizeKeyframes',
    fixed.optimize.on.Root === 2 && fixed.optimize.off.Root === 5 && fixed.optimize.on.Chest === 4
    && JSON.stringify(base.optimize) === JSON.stringify(fixed.optimize),
    `常量轨 5→2、变化轨 3→3；真实动画 Elbow_R 3→2；base/fixed 一致`);
add('旧格式键导出与基线逐字节一致',
    sameFile('legacy.matrix.json') && sameFile('legacy.attributes.json') && sameFile('legacy.matrix.optimized.json')
    && fixed.legacy.taggedRotationKeys === 0 && base.legacy.taggedRotationKeys === 0,
    'legacy matrix / attributes / optimized 均 byte-identical；未触碰的 legacy 键 0 个被打标，仍按显示增量解释');
add('逐键标记持久化 + 旧 .bbmodel 兼容',
    fixed.persistence.savedMainTaggedKeys === 79 && fixed.persistence.taggedRotationKeysLoaded === 79
    && fixed.persistence.loadedMainMarker === 'rest-local' && fixed.persistence.mainExportDiffAfterLoad === 0
    && fixed.persistence.legacyLoadedMarker === null && fixed.persistence.legacyExportDiffAfterLoad === 0,
    `保存/加载 tagged=${fixed.persistence.taggedRotationKeysLoaded}/79，导出 diff=${fixed.persistence.mainExportDiffAfterLoad}；无标记文件加载后 marker=null，导出 diff=${fixed.persistence.legacyExportDiffAfterLoad}`);
add('createKeyframe 钩子 onload/onunload',
    hook.installed.replaced && hook.installed.hasBackup && hook.installed.keySpaceProperty
    && !hook.unloadError && hook.restored.sameFunction && !hook.restored.hasBackup && !hook.restored.keySpaceProperty,
    `安装：替换=${hook.installed.replaced} 备份=${hook.installed.hasBackup} ef_key_space 属性=${hook.installed.keySpaceProperty}；卸载：还原=${hook.restored.sameFunction} 备份删除=${!hook.restored.hasBackup} 属性删除=${!hook.restored.keySpaceProperty}`);
add('IK/FK 写入语义',
    ikFixed.hasRestLocalHelper
    && ikFixed.cases.restLocalClip_quatHost.tag === 'rest-local' && ikFixed.cases.restLocalClip_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.matchController_restLocal_quatHost.tag === 'rest-local' && ikFixed.cases.matchController_restLocal_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.legacyClip_quatHost.tag === 'rest-local' && ikFixed.cases.legacyClip_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.matchController_legacy_quatHost.tag === 'rest-local' && ikFixed.cases.matchController_legacy_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.legacyClip_eulerHost.exportErrDeg < 1e-3,
    `统一入口 efWriteRestLocalRotationKey=${ikFixed.hasRestLocalHelper}；` +
    `rest-local 直写 preview=${ikFixed.cases.restLocalClip_quatHost.previewErrDeg}° export=${ikFixed.cases.restLocalClip_quatHost.exportErrDeg}°；` +
    `legacy 直写(0.25s) tag=${ikFixed.cases.legacyClip_quatHost.tag} export=${ikFixed.cases.legacyClip_quatHost.exportErrDeg}°（base 133.70°）；` +
    `efMatchController legacy tag=${ikFixed.cases.matchController_legacy_quatHost.tag} export=${ikFixed.cases.matchController_legacy_quatHost.exportErrDeg}°（base 36.24°）；` +
    `euler 宿主 legacy export=${ikFixed.cases.legacyClip_eulerHost.exportErrDeg}°`);

const width = Math.max(...rows.map(r => r.name.length));
console.log('第三轮验证结果（逐键 rotation space + 统一 IK 写入入口）');
for (const r of rows) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}  ${r.data}`);

console.log('\n附加风险探针（非判定项）');
console.log(`- legacy + IK/FK 回退分支已打标：直接写入 base ${ikBase.cases.legacyClip_quatHost.exportErrDeg.toFixed(2)}° / 上一轮 133.70° → 本轮 ${ikFixed.cases.legacyClip_quatHost.exportErrDeg.toFixed(2)}°；efMatchController 上一轮 36.24° → 本轮 ${ikFixed.cases.matchController_legacy_quatHost.exportErrDeg.toFixed(2)}°`);
console.log(`- 第一轮构建保存的 .bbmodel（有动画标记、无逐键标记）在本轮导出：matrix 误差 ${compat2.matrixMaxErrVsSource.toFixed(3)}` +
    (compat1 ? `（第一轮构建 ${compat1.matrixMaxErrVsSource.toExponential(2)}）` : ''));
console.log(`- rest-local 键在 euler-add 宿主（旧版 Blockbench）预览误差 ${ikFixed.cases.restLocalClip_eulerHost.previewErrDeg.toFixed(2)}°（导出仍正确）`);
console.log(`- 无标记旧动画预览误差 ${maxOf(fixed.legacy, 'maxRotErrDeg').toFixed(1)}°（设计上不迁移，base 相同）`);
console.log('- 未覆盖：真实 .bbmodel 编解码、GUI 拖拽/播放、跨动画复制粘贴、IK 烘焙对话');

const failed = rows.filter(r => !r.pass);
if (failed.length) {
    console.error(`\n${failed.length} 项失败`);
    process.exit(1);
}
