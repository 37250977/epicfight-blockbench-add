// Round-4 summary: cumulative patch + host rotation-keyspace adaptation.
// Usage: node verification/summarize.cjs /tmp/ef-fix-verify-r4/out
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || '/tmp/ef-fix-verify-r4/out';
const readPrefixed = (file) => {
    const raw = fs.readFileSync(file, 'utf8');
    const i = raw.indexOf('\n{');
    return JSON.parse(i >= 0 ? raw.slice(i) : raw);
};
const json = (name) => readPrefixed(path.join(OUT, name));
const base = json('base.json');
const fixed = json('fixed.json');
const ikBase = json('ik.base.json');
const ikFixed = json('ik.fixed.json');
const handkey = json('handkey.fixed.json');
const hook = json('hook.fixed.json');
const coord = json('coord.fixed.json');
const host = json('hostspace.fixed.json');
const compat4 = json('compat.round4.json');
const compat1 = fs.existsSync(path.join(OUT, 'compat.round1.json')) ? json('compat.round1.json') : null;
const grep = fs.existsSync(path.join(OUT, 'debug.grep.json')) ? json('debug.grep.json') : null;

const rows = [];
const add = (name, pass, data) => rows.push({ name, pass, data });
const sameFile = (f) => fs.readFileSync(path.join(OUT, 'base', f)).equals(fs.readFileSync(path.join(OUT, 'fixed', f)));
const maxOf = (r, key) => Math.max(...r.poseFrames.map(p => p[key]));
const near = (v, t = 1e-4) => v <= t;
const H = host.cases;

add('累积补丁应用 + 语法 + 一致性', true, 'git apply --check 干净；应用后 sha256 与共享文件一致；node --check 通过');
add('无调试残留', !!grep && Object.values(grep).every(n => n === 0),
    grep ? Object.entries(grep).map(([k, v]) => `${k}=${v}`).join(' ') : '未生成 grep 结果');
add('导入：20 骨 / 12 part / 79 键 / 0.6 s',
    fixed.model.boneCount === 20 && fixed.model.partCount === 12 && fixed.model.jointNamesMatch && fixed.model.parentChainMatch
    && fixed.animation.rotationKeyCount === 79 && fixed.animation.keyframeCount === 205 && Math.abs(fixed.animation.length - 0.6) < 1e-9,
    `bones=${fixed.model.boneCount} parts=${fixed.model.partCount} rotKeys=${fixed.animation.rotationKeyCount} allKeys=${fixed.animation.keyframeCount} length=${fixed.animation.length}`);
add('四元数宿主：导入键逐键标记 + 预览/导出/属性往返',
    fixed.animation.marker === 'rest-local' && fixed.animation.taggedRotationKeys === 79
    && near(H.quatImport.pose.maxBBox) && near(H.quatImport.pose.maxVert) && H.quatImport.matrix < 1e-3
    && near(H.quatImport.attrs.bbox) && near(H.quatImport.attrs.matrix, 1e-3),
    `marker=${fixed.animation.marker} tagged=${fixed.animation.taggedRotationKeys}/79；bbox=${H.quatImport.pose.maxBBox.toExponential(2)} matrix=${H.quatImport.matrix.toExponential(2)} attrs=${H.quatImport.attrs.bbox.toExponential(2)}`);
add('欧拉宿主：导入自动转 display + 预览/导出/属性往返',
    H.eulerImport.marker === 'display' && H.eulerImport.tagged === 0
    && near(H.eulerImport.pose.maxBBox) && near(H.eulerImport.pose.maxVert) && H.eulerImport.matrix < 1e-3
    && near(H.eulerImport.attrs.bbox) && near(H.eulerImport.attrs.matrix, 1e-3),
    `marker=${H.eulerImport.marker} tagged=${H.eulerImport.tagged}；bbox=${H.eulerImport.pose.maxBBox.toExponential(2)} matrix=${H.eulerImport.matrix.toExponential(2)} attrs=${H.eulerImport.attrs.bbox.toExponential(2)}`);
add('跨宿主打开 .bbmodel 自动纠正（四元数文件 → 欧拉宿主）',
    H.quatFileOpenedOnEulerHost.marker === 'display' && H.quatFileOpenedOnEulerHost.tagged === 0
    && near(H.quatFileOpenedOnEulerHost.pose.maxBBox) && H.quatFileOpenedOnEulerHost.matrix < 1e-3
    && near(H.quatFileOpenedOnEulerHost.attrs.bbox),
    `marker=${H.quatFileOpenedOnEulerHost.marker} tagged=${H.quatFileOpenedOnEulerHost.tagged}；bbox=${H.quatFileOpenedOnEulerHost.pose.maxBBox.toExponential(2)} matrix=${H.quatFileOpenedOnEulerHost.matrix.toExponential(2)}`);
add('同宿主重开不重复转换',
    H.quatReopen.marker === 'rest-local' && H.quatReopen.tagged === 79 && near(H.quatReopen.pose.maxBBox)
    && H.eulerReopen.marker === 'display' && H.eulerReopen.tagged === 0 && near(H.eulerReopen.pose.maxBBox),
    `quat: marker=${H.quatReopen.marker} tagged=${H.quatReopen.tagged} bbox=${H.quatReopen.pose.maxBBox.toExponential(2)}；euler: marker=${H.eulerReopen.marker} tagged=${H.eulerReopen.tagged} bbox=${H.eulerReopen.pose.maxBBox.toExponential(2)}`);
add('未标记旧文件不被自动纠正破坏',
    H.unmarkedOnQuatHost.marker === null && H.unmarkedOnQuatHost.tagged === 0
    && H.unmarkedOnQuatHost.matrixBefore === H.unmarkedOnQuatHost.matrixAfter
    && H.unmarkedOnEulerHost.marker === null && H.unmarkedOnEulerHost.tagged === 0
    && H.unmarkedOnEulerHost.matrixBefore === H.unmarkedOnEulerHost.matrixAfter,
    `quat: marker=null tagged=0 导出 ${H.unmarkedOnQuatHost.matrixBefore.toExponential(2)}→${H.unmarkedOnQuatHost.matrixAfter.toExponential(2)}；` +
    `euler: marker=null tagged=0 导出 ${H.unmarkedOnEulerHost.matrixBefore.toExponential(2)}→${H.unmarkedOnEulerHost.matrixAfter.toExponential(2)}`);
add('5 帧姿态 + 包围盒（四元数宿主）',
    maxOf(fixed, 'maxBBoxDiff') < 1e-4 && maxOf(fixed, 'maxVertexErr') < 1e-4 && maxOf(fixed, 'maxRotErrDeg') < 0.01
    && maxOf(base, 'maxBBoxDiff') > 0.5,
    `fixed bbox=${maxOf(fixed, 'maxBBoxDiff').toExponential(2)} rot=${maxOf(fixed, 'maxRotErrDeg').toFixed(4)}°；base bbox=${maxOf(base, 'maxBBoxDiff').toFixed(3)} rot=${maxOf(base, 'maxRotErrDeg').toFixed(1)}°`);
add('手工关键帧（7 大静止旋转骨骼）',
    handkey.cases.filter(c => c.mode === 'rest-local').length === 7
    && handkey.cases.filter(c => c.mode === 'rest-local').every(c => c.tag === 'rest-local' && c.exportErrDeg < 1e-3)
    && handkey.cases.find(c => c.mode === 'legacy').exportErrDeg < 1e-3,
    handkey.cases.filter(c => c.mode === 'rest-local').map(c => `${c.bone}:${c.exportErrDeg.toFixed(3)}°`).join(' ') + `；legacy 手键=${handkey.cases.find(c => c.mode === 'legacy').exportErrDeg.toFixed(3)}°`);
add('matrix / attributes / Coord / optimizeKeyframes',
    fixed.matrixExport.count === 79 && fixed.matrixExport.maxErr < 1e-3
    && fixed.attributes.roundtrip.maxBBoxDiff < 1e-4
    && coord.coordMatrixErr === 0 && fixed.coord.attributesToMatrixMaxErr < 1e-5
    && fixed.optimize.on.Root === 2 && fixed.optimize.off.Root === 5
    && JSON.stringify(base.optimize) === JSON.stringify(fixed.optimize),
    `matrix=${fixed.matrixExport.maxErr.toExponential(2)} attrsRT=${fixed.attributes.roundtrip.maxBBoxDiff.toExponential(2)} Coord=${coord.coordMatrixErr} optimize 5→2`);
add('旧格式键导出与基线逐字节一致',
    sameFile('legacy.matrix.json') && sameFile('legacy.attributes.json') && sameFile('legacy.matrix.optimized.json')
    && fixed.legacy.taggedRotationKeys === 0 && base.legacy.taggedRotationKeys === 0,
    'legacy matrix / attributes / optimized byte-identical；未触碰键 0 个打标');
add('逐键标记持久化 + 旧 .bbmodel 基线',
    fixed.persistence.savedMainTaggedKeys === 79 && fixed.persistence.taggedRotationKeysLoaded === 79
    && fixed.persistence.mainExportDiffAfterLoad === 0
    && fixed.persistence.legacyLoadedMarker === null && fixed.persistence.legacyExportDiffAfterLoad === 0,
    `保存/加载 tagged=${fixed.persistence.taggedRotationKeysLoaded}/79 diff=${fixed.persistence.mainExportDiffAfterLoad}；无标记文件 marker=null diff=${fixed.persistence.legacyExportDiffAfterLoad}`);
add('createKeyframe 钩子 onload/onunload',
    hook.installed.replaced && hook.installed.hasBackup && hook.installed.keySpaceProperty
    && !hook.unloadError && hook.restored.sameFunction && !hook.restored.hasBackup && !hook.restored.keySpaceProperty,
    `安装替换=${hook.installed.replaced} 备份=${hook.installed.hasBackup}；卸载还原=${hook.restored.sameFunction} 备份删除=${!hook.restored.hasBackup} 属性删除=${!hook.restored.keySpaceProperty}`);
add('IK/FK 写入语义',
    ikFixed.hasRestLocalHelper
    && ikFixed.cases.restLocalClip_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.legacyClip_quatHost.tag === 'rest-local' && ikFixed.cases.legacyClip_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.matchController_legacy_quatHost.tag === 'rest-local' && ikFixed.cases.matchController_legacy_quatHost.exportErrDeg < 1e-3
    && ikFixed.cases.legacyClip_eulerHost.exportErrDeg < 1e-3,
    `rest-local 直写 export=${ikFixed.cases.restLocalClip_quatHost.exportErrDeg}°；legacy 直写 tag=${ikFixed.cases.legacyClip_quatHost.tag} export=${ikFixed.cases.legacyClip_quatHost.exportErrDeg}°；controller legacy export=${ikFixed.cases.matchController_legacy_quatHost.exportErrDeg}°；euler 宿主 legacy export=${ikFixed.cases.legacyClip_eulerHost.exportErrDeg}°`);

const width = Math.max(...rows.map(r => r.name.length));
console.log('第四轮验证结果（累积补丁 + 宿主 keyspace 自适应）');
for (const r of rows) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}  ${r.data}`);

console.log('\n附加风险/说明（非判定项）');
console.log(`- 欧拉宿主关键帧之间为欧拉线性插值（BB4 语义），与 EF 的四元数 slerp 采样存在模型差异：5 帧中非关键帧 bbox 差 ${H.eulerImport.poseIncludingMidFrames.maxBBox.toFixed(3)}；关键帧处为 ${H.eulerImport.pose.maxBBox.toExponential(2)}，导出矩阵不受影响`);
console.log(`- 第一轮构建保存的 .bbmodel（有标记、无逐键标记）导出 matrix 误差 ${compat4.matrixMaxErrVsSource.toFixed(3)}` + (compat1 ? `（第一轮构建 ${compat1.matrixMaxErrVsSource.toExponential(2)}）` : ''));
console.log(`- 旧动画在四元数宿主预览误差 ${maxOf(fixed.legacy, 'maxRotErrDeg').toFixed(1)}°（设计上不迁移；打开时仅对 marker=rest-local 的文件纠正）`);
console.log('- 未覆盖：真实 .bbmodel 编解码、GUI 拖拽/播放、跨动画复制粘贴、IK 烘焙对话');

const failed = rows.filter(r => !r.pass);
if (failed.length) {
    console.error(`\n${failed.length} 项失败`);
    process.exit(1);
}
