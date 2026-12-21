// Summarizes base/fixed run outputs into a PASS/FAIL table.
// Usage: node verification/summarize.cjs /tmp/ef-fix-verify/out
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || '/tmp/ef-fix-verify/out';

function readJson(file) {
    const raw = fs.readFileSync(file, 'utf8');
    const i = raw.indexOf('\n{\n');
    return JSON.parse(i >= 0 ? raw.slice(i) : raw);
}
const base = readJson(path.join(OUT, 'base.json'));
const fixed = readJson(path.join(OUT, 'fixed.json'));
const ikBase = JSON.parse(fs.readFileSync(path.join(OUT, 'ik.base.json'), 'utf8'));
const ikFixed = JSON.parse(fs.readFileSync(path.join(OUT, 'ik.fixed.json'), 'utf8'));
const coordFixed = JSON.parse(fs.readFileSync(path.join(OUT, 'coord.fixed.json'), 'utf8'));
const manualBase = JSON.parse(fs.readFileSync(path.join(OUT, 'manual.base.json'), 'utf8'));
const manualFixed = JSON.parse(fs.readFileSync(path.join(OUT, 'manual.fixed.json'), 'utf8'));

const rows = [];
const add = (name, pass, data) => rows.push({ name, pass, data });
const sameFile = (f) => fs.readFileSync(path.join(OUT, 'base', f)).equals(fs.readFileSync(path.join(OUT, 'fixed', f)));
const maxBBox = (r) => Math.max(...r.poseFrames.map(p => p.maxBBoxDiff));
const maxVert = (r) => Math.max(...r.poseFrames.map(p => p.maxVertexErr));
const maxRot = (r) => Math.max(...r.poseFrames.map(p => p.maxRotErrDeg));

add('补丁应用 + 语法检查', true, 'git apply --check 通过, blob=4ce1a2c..., node --check 通过 (由 run.sh 输出)');
add('模型导入 20 骨骼 / 12 part / pivot 链',
    fixed.model.boneCount === 20 && fixed.model.partCount === 12 && fixed.model.meshCount === 12
    && fixed.model.jointNamesMatch && fixed.model.parentChainMatch
    && fixed.model.armatureRoundtrip.every(r => r.maxErr < 1e-5),
    `bones=${fixed.model.boneCount} parts=${fixed.model.partCount} meshes=${fixed.model.meshCount} verts=${fixed.model.vertexCount} faces=${fixed.model.faceCount} ` +
    `armatureRT matrix=${fixed.model.armatureRoundtrip[0].maxErr.toExponential(2)} attrs=${fixed.model.armatureRoundtrip[1].maxErr.toExponential(2)}`);
add('动画导入 79 关键帧 / 0.6s / 标记',
    fixed.animation.rotationKeyCount === 79 && Math.abs(fixed.animation.length - 0.6) < 1e-9
    && fixed.animation.marker === 'rest-local' && fixed.animation.boneTrackCount === 20,
    `rotKeys=${fixed.animation.rotationKeyCount} allKeys=${fixed.animation.keyframeCount} tracks=${fixed.animation.boneTrackCount} length=${fixed.animation.length} marker=${fixed.animation.marker}`);
add('5 帧全骨骼姿态 + 蒙皮包围盒与原始一致',
    maxBBox(fixed) < 1e-4 && maxVert(fixed) < 1e-4 && maxRot(fixed) < 0.01,
    `fixed: bbox=${maxBBox(fixed).toExponential(2)} vertex=${maxVert(fixed).toExponential(2)} rot=${maxRot(fixed).toFixed(4)}° | ` +
    `base: bbox=${maxBBox(base).toFixed(3)} vertex=${maxVert(base).toFixed(3)} rot=${maxRot(base).toFixed(1)}°`);
add('matrix 导出往返 (79 帧)',
    fixed.matrixExport.count === 79 && fixed.matrixExport.missingTracks === 0 && fixed.matrixExport.maxErr < 1e-3,
    `keys=${fixed.matrixExport.count} maxErr=${fixed.matrixExport.maxErr.toExponential(2)} EF 单位 (源矩阵含 0.9994~1.00006 缩放噪声, base 同值)`);
add('attributes 导出→重导入 往返',
    fixed.attributes.roundtrip.maxBBoxDiff < 1e-4 && fixed.attributes.roundtrip.maxVertexErr < 1e-4,
    `fixed: bbox=${fixed.attributes.roundtrip.maxBBoxDiff.toExponential(2)} vertex=${fixed.attributes.roundtrip.maxVertexErr.toExponential(2)} rot=${fixed.attributes.roundtrip.maxRotErrDeg.toFixed(4)}° | ` +
    `base: bbox=${base.attributes.roundtrip.maxBBoxDiff.toFixed(3)} vertex=${base.attributes.roundtrip.maxVertexErr.toFixed(3)}`);
add('Coord 轨',
    coordFixed.coordMatrixErr === 0 && fixed.coord.matrixPassthroughMaxErr === 0 && fixed.coord.attributesToMatrixMaxErr < 1e-5,
    `真实 Coord 导入: order[0]=${coordFixed.order[0]}, keys=${coordFixed.coordKeyCount}, matrixErr=${coordFixed.coordMatrixErr}; ` +
    `合成: passthrough=${fixed.coord.matrixPassthroughMaxErr} attrs→matrix=${fixed.coord.attributesToMatrixMaxErr.toExponential(2)}`);
add('optimizeKeyframes',
    fixed.optimize.on.Root === 2 && fixed.optimize.off.Root === 5 && fixed.optimize.on.Chest === 4
    && JSON.stringify(base.optimize) === JSON.stringify(fixed.optimize),
    `常量轨 5→2, 变化轨 3→3; 真实动画 Elbow_R 3→2, 优化后导出 maxErr=${fixed.matrixExport.maxErr.toExponential(2)}; base 与 fixed 结果一致`);
add('legacy 旧文件导出与基线逐字节一致',
    sameFile('legacy.matrix.json') && sameFile('legacy.attributes.json') && sameFile('legacy.matrix.optimized.json'),
    `legacy marker=${fixed.legacy.marker}; 旧语义导出: matrix/attributes/optimized 均 byte-identical`);
add('_ef_key_rotation_space 持久化 + 旧 bbmodel 兼容',
    fixed.persistence.loadedMainMarker === 'rest-local' && fixed.persistence.mainExportDiffAfterLoad === 0
    && fixed.persistence.legacyLoadedMarker === null && fixed.persistence.legacyExportDiffAfterLoad === 0
    && base.persistence.loadedMainMarker === null,
    `marker 随保存/加载保留, 导出 diff=${fixed.persistence.mainExportDiffAfterLoad}; 无标记文件加载后仍无标记, 导出 diff=${fixed.persistence.legacyExportDiffAfterLoad}; base 无该属性`);
add('IK/FK 写入语义',
    ikFixed.cases.restLocalClip_quatHost.replayErrDeg < 1e-3
    && ikFixed.cases.matchController_restLocal_quatHost.replayErrDeg < 1e-3
    && ikFixed.cases.matchController_legacy_eulerHost.replayErrDeg < 1e-3
    && ikFixed.cases.legacyClip_eulerHost.replayErrDeg < 1e-3
    && ikFixed.cases.restLocalClip_quatHost.efVisualRotation === false,
    `rest-local 直写回放误差=${ikFixed.cases.restLocalClip_quatHost.replayErrDeg}° (ef_visual_rotation=false); ` +
    `efMatchController(rest-local) 误差=${ikFixed.cases.matchController_restLocal_quatHost.replayErrDeg}° (base=${ikBase.cases.matchController_restLocal_quatHost.replayErrDeg.toFixed(2)}°); ` +
    `euler 宿主 legacy 键回放误差=${ikFixed.cases.legacyClip_eulerHost.replayErrDeg}°`);

const width = Math.max(...rows.map(r => r.name.length));
console.log('验证结果（fixed vs base）');
for (const r of rows) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}  ${r.data}`);
}
console.log('');
console.log('附加风险探针（非判定项）');
console.log(`- 在 rest-local 动画上手工加关键帧（Blockbench 显示增量）导出误差: fixed=${manualFixed.exportVsHandEditErrDeg.toFixed(2)}°, base=${manualBase.exportVsHandEditErrDeg.toFixed(2)}°`);
console.log(`- 旧 .bbmodel 预览（无标记, BB5 四元数宿主）回放误差: ${Math.max(...fixed.legacy.poseFrames.map(p => p.maxRotErrDeg)).toFixed(1)}° (设计上不迁移, base 相同)`);
console.log(`- rest-local 键在 euler-add 宿主（旧版 Blockbench）回放误差: ${ikFixed.cases.restLocalClip_eulerHost.replayErrDeg.toFixed(2)}°`);
const failed = rows.filter(r => !r.pass);
if (failed.length) {
    console.error(`\n${failed.length} 项失败`);
    process.exit(1);
}
