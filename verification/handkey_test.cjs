// Round-2 focus: hand-keyed rotation on a rest-local animation must be converted + tagged by the
// patched GeneralAnimator.createKeyframe hook, and export must match the pose the user sees.
const fs = require('fs');
const { loadPlugin, THREE } = require('./bb_stub.cjs');

const PLUGIN = process.argv[2];
const MODEL_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_z6kon1zx3h4t16-21b052e8/file_z6kon1zx3h4t16_biped.json';
const ANIM_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_r430kz3ph1gbwl-4bafa4b7/file_r430kz3ph1gbwl_sword_dual_auto2.json';
const model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
const animJson = JSON.parse(fs.readFileSync(ANIM_PATH, 'utf8'));
const BONES = ['Shoulder_R', 'Shoulder_L', 'Arm_R', 'Arm_L', 'Thigh_R', 'Elbow_R', 'Tool_R'];

const H = loadPlugin(PLUGIN);
const S = H.sandbox;
H.plugin.onload();

function freshScene() {
    S.Project.outliner.length = 0;
    S.Project.elements.length = 0;
    S.Project.nodes_3d = {};
    S.OutlinerNode.uuids = {};
    S.ArmatureBone.all.length = 0;
    S.Mesh.all.length = 0;
    S.Group.all.length = 0;
    S.Animation.all.length = 0;
    S.Animation.selected = null;
    S.Timeline.time = 0;
    S.Timeline.animators.length = 0;
    const id = S.convertEFMeshToBB(model, 'biped');
    const created = S.createBlockBenchFromImportData(id, 'biped');
    return { armature: created.armature, bones: S.getDeformBones(created.armature) };
}

const angleDeg = (a, b) => THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(a.normalize().dot(b.normalize())))));
const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.55, -0.75, 0.35, 'ZYX'));
const ROOT_CORRECTION = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0, 'XYZ'));

function handKeyCase(boneName, marker, mode) {
    const scene = freshScene();
    if (mode === 'legacy') {
        const legacy = new S.Animation({ name: 'legacy', saved_name: 'legacy', snapping: 20 }).add(false);
        for (const entry of animJson.animation) {
            const bone = scene.bones.find(b => b.name === entry.name);
            if (!bone) continue;
            const animator = legacy.getBoneAnimator(bone);
            animator.quaternion_interpolation = true;
            animator.group = bone;
            entry.time.forEach((t, i) => {
                const M = S.sampleEpicFightMatrixEntryAtTime(entry, t);
                const p = new THREE.Vector3();
                const q = new THREE.Quaternion();
                const s = new THREE.Vector3();
                S.decomposeEFAnimatedMatrix(M, p, q, s);
                if (entry.name === animJson.animation[0].name) { q.premultiply(ROOT_CORRECTION); p.applyQuaternion(ROOT_CORRECTION); }
                p.multiplyScalar(16);
                const rest = S.getBoneRestTransform(bone);
                const se = S.quaternionToEulerDegrees(q);
                const re = S.getBoneRestEulerDegrees(bone);
                const dp = p.sub(rest.position);
                animator.createKeyframe({ x: dp.x, y: dp.y, z: dp.z }, Math.round(t * 1e4) / 1e4, 'position', false, false);
                animator.createKeyframe({ x: se[0] - re[0], y: se[1] - re[1], z: se[2] - re[2] }, Math.round(t * 1e4) / 1e4, 'rotation', false, false);
            });
        }
        S.Animation.selected = legacy;
    } else {
        S.importEpicFightAnimationData(animJson, 'anim.json');
    }
    const anim = S.Animation.selected;
    const bone = scene.bones.find(b => b.name === boneName);
    const fix = bone.scene_object.fix_rotation;
    const targetEuler = new THREE.Euler().setFromQuaternion(target, 'ZYX');
    const displayKey = [targetEuler.x - fix.x, targetEuler.y - fix.y, targetEuler.z - fix.z]
        .map(v => THREE.MathUtils.radToDeg(v));
    const animator = anim.getBoneAnimator(bone);
    // Exactly what Blockbench's timeline does when the user adds a key: display-delta values.
    const key = animator.createKeyframe({ x: displayKey[0], y: displayKey[1], z: displayKey[2] }, 0.05, 'rotation', false, false);
    const keyNow = animator.rotation.find(k => Math.abs(k.time - 0.05) < 1e-6) || key;
    // Host preview at that key (quaternion mode): q = fix * q(key)
    const preview = new THREE.Quaternion().setFromEuler(fix.clone()).multiply(new THREE.Quaternion().setFromEuler(
        new THREE.Euler(THREE.MathUtils.degToRad(keyNow.x), THREE.MathUtils.degToRad(keyNow.y), THREE.MathUtils.degToRad(keyNow.z), 'ZYX')));
    // Export
    const tracks = S.buildAnimationData(anim, 'matrix', false, scene.armature);
    const track = tracks.find(t => t.name === boneName);
    const idx = track.time.findIndex(t => Math.abs(t - 0.05) < 1e-6);
    const M = S.parseEFMatrix(track.transform[idx]);
    const exported = new THREE.Quaternion();
    M.decompose(new THREE.Vector3(), exported, new THREE.Vector3());
    return {
        bone: boneName,
        mode,
        tag: keyNow.ef_key_space === undefined ? null : keyNow.ef_key_space,
        keyConverted: Math.max(Math.abs(keyNow.x - displayKey[0]), Math.abs(keyNow.y - displayKey[1]), Math.abs(keyNow.z - displayKey[2])) > 1e-6,
        previewErrDeg: angleDeg(preview, target.clone()),
        exportErrDeg: angleDeg(exported, target.clone()),
        exportedTime: track.time[idx],
    };
}

const out = { plugin: PLUGIN, cases: [] };
for (const bone of BONES) out.cases.push(handKeyCase(bone, 'rest-local', 'rest-local'));
out.cases.push(handKeyCase('Shoulder_R', null, 'legacy'));
console.log(JSON.stringify(out, null, 1));
