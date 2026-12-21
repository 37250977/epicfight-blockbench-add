// Compatibility probe: a .bbmodel saved by the round-1 build (animation-level marker, no per-key tag).
const fs = require('fs');
const { loadPlugin } = require('./bb_stub.cjs');

const PLUGIN = process.argv[2];
const model = JSON.parse(fs.readFileSync('/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_z6kon1zx3h4t16-21b052e8/file_z6kon1zx3h4t16_biped.json', 'utf8'));
const animJson = JSON.parse(fs.readFileSync('/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_r430kz3ph1gbwl-4bafa4b7/file_r430kz3ph1gbwl_sword_dual_auto2.json', 'utf8'));
const H = loadPlugin(PLUGIN);
const S = H.sandbox;
H.plugin.onload();
const id = S.convertEFMeshToBB(model, 'biped');
const created = S.createBlockBenchFromImportData(id, 'biped');
S.importEpicFightAnimationData(animJson, 'anim.json');
const anim = S.Animation.selected;

// Simulate a file written by the previous (round-1) build: rest-local values, no per-key tag.
let stripped = 0;
for (const uuid in anim.animators) {
    for (const kf of anim.animators[uuid].rotation) {
        if (kf.ef_key_space !== undefined) { stripped++; delete kf.ef_key_space; }
    }
}
const tracks = S.buildAnimationData(anim, 'matrix', false, created.armature);
let maxErr = 0, count = 0;
const byName = {};
for (const t of tracks) byName[t.name] = t;
for (const entry of animJson.animation) {
    const tr = byName[entry.name];
    if (!tr) continue;
    for (let i = 0; i < tr.time.length; i++) {
        const M = S.sampleEpicFightMatrixEntryAtTime(entry, tr.time[i]);
        if (!M) continue;
        const expected = S.matrixToEFArray(M);
        for (let k = 0; k < 16; k++) maxErr = Math.max(maxErr, Math.abs(expected[k] - tr.transform[i][k]));
        count++;
    }
}
console.log(JSON.stringify({
    plugin: PLUGIN,
    strippedKeyTags: stripped,
    animationMarker: anim._ef_key_rotation_space,
    exportedKeys: count,
    matrixMaxErrVsSource: maxErr,
}, null, 1));
