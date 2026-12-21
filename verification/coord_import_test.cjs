// Import/export with a real Coord track inside the animation JSON.
const fs = require('fs');
const { loadPlugin } = require('./bb_stub.cjs');
const PLUGIN = process.argv[2];
const MODEL_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_z6kon1zx3h4t16-21b052e8/file_z6kon1zx3h4t16_biped.json';
const ANIM_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_r430kz3ph1gbwl-4bafa4b7/file_r430kz3ph1gbwl_sword_dual_auto2.json';
const model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
const animJson = JSON.parse(fs.readFileSync(ANIM_PATH, 'utf8'));
const H = loadPlugin(PLUGIN);
const S = H.sandbox;
H.plugin.onload();
const id = S.convertEFMeshToBB(model, 'biped');
const created = S.createBlockBenchFromImportData(id, 'biped');
const root = animJson.animation.find(e => e.name === 'Root');
const coord = { name: 'Coord', time: [0, 0.1], transform: [root.transform[0].slice(), root.transform[1].slice()] };
const withCoord = { animation: [coord, ...animJson.animation] };
const res = S.importEpicFightAnimationData(withCoord, 'with_coord.json');
const anim = res.animation;
const coordData = anim._ef_coord_data;
const matrixTracks = S.buildAnimationData(anim, 'matrix', false, created.armature);
const attrTracks = S.buildAnimationData(anim, 'attributes', false, created.armature);
const byName = {};
for (const t of matrixTracks) byName[t.name] = t;
let coordMatrixErr = 0;
for (let i = 0; i < coord.time.length; i++) {
    for (let k = 0; k < 16; k++) coordMatrixErr = Math.max(coordMatrixErr, Math.abs(byName.Coord.transform[i][k] - coord.transform[i][k]));
}
const out = {
    plugin: PLUGIN,
    order: coordData.order,
    coordTimes: coordData.time,
    coordKeyCount: coordData.time.length,
    exportOrder: matrixTracks.map(t => t.name),
    coordExportTimes: byName.Coord && byName.Coord.time,
    coordMatrixErr,
    coordAttrType: Array.isArray(attrTracks[0].transform[0]) ? 'matrix' : 'attributes',
    boneTracks: matrixTracks.length - 1,
    rootTimes: byName.Root && byName.Root.time,
    rootStillExported: !!byName.Root,
    missingBones: res.missingBones,
};
console.log(JSON.stringify(out, null, 1));
