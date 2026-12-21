// Residual-risk probe: hand-keyed (Blockbench display-delta) keys inside a rest-local animation.
const fs = require('fs');
const { loadPlugin, THREE } = require('./bb_stub.cjs');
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
const bone = S.getDeformBones(created.armature).find(b => b.name === 'Shoulder_R');
const fix = bone.scene_object.fix_rotation;

// A hand edit: Blockbench stores "displayed rotation minus fix_rotation" as the key value.
const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, -0.8, 0.3, 'ZYX'));
const targetEuler = new THREE.Euler().setFromQuaternion(target, 'ZYX');
const displayKey = [targetEuler.x - fix.x, targetEuler.y - fix.y, targetEuler.z - fix.z].map(v => THREE.MathUtils.radToDeg(v));
const animator = anim.getBoneAnimator(bone);
animator.createKeyframe({ x: displayKey[0], y: displayKey[1], z: displayKey[2] }, 0.05, 'rotation', false, false);

const tracks = S.buildAnimationData(anim, 'matrix', false, created.armature);
const track = tracks.find(t => t.name === 'Shoulder_R');
const idx = track.time.findIndex(t => Math.abs(t - 0.05) < 1e-6);
const M = S.parseEFMatrix(track.transform[idx]);
const q = new THREE.Quaternion();
M.decompose(new THREE.Vector3(), q, new THREE.Vector3());
const errDeg = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(q.normalize().dot(target.normalize())))));
console.log(JSON.stringify({
    plugin: PLUGIN,
    marker: anim._ef_key_rotation_space === undefined ? null : anim._ef_key_rotation_space,
    keyWritten: displayKey.map(v => +v.toFixed(4)),
    exportedTime: track.time[idx],
    exportVsHandEditErrDeg: errDeg,
}, null, 1));
