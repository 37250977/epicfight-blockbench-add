// Round-4: host rotation-keyspace adaptation (quaternion host vs euler host).
// Covers import, reopen (.bbmodel), cross-host reopen, preview bbox, matrix export and attributes round-trip.
const fs = require('fs');
const { loadPlugin, THREE } = require('./bb_stub.cjs');

const PLUGIN = process.argv[2];
const MODEL_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_z6kon1zx3h4t16-21b052e8/file_z6kon1zx3h4t16_biped.json';
const ANIM_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_r430kz3ph1gbwl-4bafa4b7/file_r430kz3ph1gbwl_sword_dual_auto2.json';
const FRAMES = [0, 0.1, 0.1667, 0.3333, 0.6];
const model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
const animJson = JSON.parse(fs.readFileSync(ANIM_PATH, 'utf8'));
const UNIT = 16;
const R = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0, 'XYZ'));

const H = loadPlugin(PLUGIN);
const S = H.sandbox;
H.plugin.onload();
const Format = S.Format;

function setHost(quat) {
    Format.per_animator_rotation_interpolation = quat;
    Format.quaternion_interpolation = quat;
}
function resetScene() {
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
}
function buildScene() {
    resetScene();
    const created = S.createBlockBenchFromImportData(S.convertEFMeshToBB(model, 'biped'), 'biped');
    return { armature: created.armature, bones: S.getDeformBones(created.armature) };
}
function importAnimation(json) {
    const res = S.importEpicFightAnimationData(json || animJson, 'anim.json');
    return res.animation;
}
const PARENTS = (() => {
    const out = {};
    (function walk(list, parent) { for (const n of list || []) { out[n.name] = parent; walk(n.children, n.name); } })(model.armature.hierarchy, null);
    return out;
})();
function efWorld(time) {
    const rest = {};
    for (const b of S.buildEFArmatureBones(model.armature)) rest[b.name] = b.localMatrix.clone();
    const locals = {};
    for (const entry of animJson.animation) {
        const M = S.sampleEpicFightMatrixEntryAtTime(entry, time);
        locals[entry.name] = M ? M.clone() : rest[entry.name].clone();
    }
    for (const name in rest) if (!locals[name]) locals[name] = rest[name].clone();
    const out = {};
    for (const name in locals) {
        const m = locals[name];
        const p = new THREE.Vector3().setFromMatrixPosition(m);
        const q = new THREE.Quaternion();
        const sc = new THREE.Vector3();
        m.decompose(new THREE.Vector3(), q, sc);
        p.multiplyScalar(UNIT);
        if (!PARENTS[name]) { p.applyQuaternion(R); q.premultiply(R); }
        out[name] = { local: new THREE.Matrix4().compose(p, q, sc), parent: PARENTS[name] };
    }
    const cache = {};
    const world = (name) => {
        if (cache[name]) return cache[name];
        const e = out[name];
        const m = e.local.clone();
        if (e.parent) m.premultiply(world(e.parent));
        return (cache[name] = m);
    };
    for (const name in out) out[name] = world(name);
    return out;
}
function sceneWorld(anim, bones, time) {
    S.Timeline.time = time;
    for (const bone of bones) {
        const m = bone.scene_object;
        m.rotation.copy(m.fix_rotation);
        m.position.copy(m.fix_position);
        m.scale.set(1, 1, 1);
        const a = anim.animators[bone.uuid];
        if (a) {
            const rot = a.interpolate('rotation', false);
            if (Array.isArray(rot)) {
                m.rotation.x += THREE.MathUtils.degToRad(rot[0]);
                m.rotation.y += THREE.MathUtils.degToRad(rot[1]);
                m.rotation.z += THREE.MathUtils.degToRad(rot[2]);
            }
            const pos = a.interpolate('position', false);
            if (Array.isArray(pos)) { m.position.x += pos[0]; m.position.y += pos[1]; m.position.z += pos[2]; }
            const sca = a.interpolate('scale', false);
            if (Array.isArray(sca)) m.scale.set(sca[0], sca[1], sca[2]);
        }
        m.updateMatrix();
    }
    const memo = {};
    const world = (bone) => {
        if (memo[bone.name]) return memo[bone.name];
        const m = bone.scene_object.matrix.clone();
        if (bone.parent && bone.parent.type === 'armature_bone') m.premultiply(world(bone.parent));
        return (memo[bone.name] = m);
    };
    const out = {};
    for (const b of bones) out[b.name] = world(b);
    return out;
}
const skin = (() => {
    const v = model.vertices;
    const count = Math.floor(v.positions.array.length / 3);
    const weights = S.buildEFVertexWeights(count, v.vcounts.array, v.vindices.array, v.weights.array, model.armature.joints);
    const pts = [];
    for (let i = 0; i < count; i++) {
        const p = new THREE.Vector3(v.positions.array[i * 3], v.positions.array[i * 3 + 1], v.positions.array[i * 3 + 2]);
        pts.push(p.applyQuaternion(R).multiplyScalar(UNIT));
    }
    return { count, weights, pts };
})();
function skinPoints(worlds) {
    const out = [];
    for (let i = 0; i < skin.count; i++) {
        const list = skin.weights[i];
        if (!list) continue;
        const acc = new THREE.Vector3();
        for (const w of list) {
            const m = worlds[w.boneName];
            if (m) acc.add(skin.pts[i].clone().applyMatrix4(m).multiplyScalar(w.weight));
        }
        out.push(acc.multiplyScalar(1 / UNIT));
    }
    return out;
}
function poseMetrics(anim, scene, frames = FRAMES) {
    let maxBBox = 0, maxVert = 0;
    for (const t of frames) {
        const e = skinPoints(efWorld(t));
        const a = skinPoints(sceneWorld(anim, scene.bones, t));
        for (let i = 0; i < e.length; i++) maxVert = Math.max(maxVert, e[i].distanceTo(a[i]));
        for (let k = 0; k < 3; k++) {
            const emin = Math.min(...e.map(p => [p.x, p.y, p.z][k]));
            const emax = Math.max(...e.map(p => [p.x, p.y, p.z][k]));
            const amin = Math.min(...a.map(p => [p.x, p.y, p.z][k]));
            const amax = Math.max(...a.map(p => [p.x, p.y, p.z][k]));
            maxBBox = Math.max(maxBBox, Math.abs(emin - amin), Math.abs(emax - amax));
        }
    }
    return { maxBBox, maxVert };
}
function matrixMetrics(anim, armature) {
    const tracks = S.buildAnimationData(anim, 'matrix', false, armature);
    let maxErr = 0;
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
        }
    }
    return { maxErr, tracks };
}
function attrsRoundtrip(anim, armature, frames) {
    const attrs = S.buildAnimationData(anim, 'attributes', false, armature);
    const scene = buildScene();
    const rt = S.importEpicFightAnimationData({ animation: JSON.parse(JSON.stringify(attrs)), fps: 20 }, 'rt.json').animation;
    const pose = poseMetrics(rt, scene, frames);
    const matrix = matrixMetrics(rt, scene.armature);
    return { bbox: pose.maxBBox, vert: pose.maxVert, matrix: matrix.maxErr };
}
function animStats(anim) {
    return {
        marker: anim._ef_key_rotation_space === undefined ? null : anim._ef_key_rotation_space,
        tagged: Object.values(anim.animators).reduce((n, a) => n + a.rotation.filter(kf => kf.ef_key_space === 'rest-local').length, 0),
    };
}

const result = { plugin: PLUGIN, host: {}, cases: {} };

// A. quaternion host import
setHost(true);
let scene = buildScene();
let anim = importAnimation();
result.cases.quatImport = Object.assign(animStats(anim), {
    pose: poseMetrics(anim, scene),
    matrix: matrixMetrics(anim, scene.armature).maxErr,
    attrs: attrsRoundtrip(anim, scene.armature),
});

// B. reopen in the same (quaternion) host
S.restoreEFAnimatorTargets();
result.cases.quatReopen = Object.assign(animStats(anim), {
    pose: poseMetrics(anim, scene),
    matrix: matrixMetrics(anim, scene.armature).maxErr,
});

// C. quaternion-saved clip reopened on an euler host (cross-host auto-correction)
setHost(false);
scene = buildScene();
const saved = { animators: {} };
for (const uuid in anim.animators) {
    const a = anim.animators[uuid];
    saved.animators[a.element.name] = {
        rotation: a.rotation.map(kf => ({ time: kf.time, x: kf.x, y: kf.y, z: kf.z, tag: kf.ef_key_space })),
        position: a.position.map(kf => ({ time: kf.time, x: kf.x, y: kf.y, z: kf.z })),
        scale: a.scale.map(kf => ({ time: kf.time, x: kf.x, y: kf.y, z: kf.z })),
    };
}
const clip2 = new S.Animation({ name: 'loaded', saved_name: 'loaded', snapping: 20 }).add(false);
for (const name in saved.animators) {
    const bone = scene.bones.find(b => b.name === name);
    const a = clip2.getBoneAnimator(bone);
    a.quaternion_interpolation = true;
    a.group = bone;
    for (const k of saved.animators[name].rotation) {
        const kf = a.createKeyframe({ x: k.x, y: k.y, z: k.z }, k.time, 'rotation', false, false);
        kf.ef_key_space = k.tag;
    }
    for (const channel of ['position', 'scale']) {
        for (const k of saved.animators[name][channel]) a.createKeyframe({ x: k.x, y: k.y, z: k.z }, k.time, channel, false, false);
    }
}
clip2._ef_key_rotation_space = anim._ef_key_rotation_space;
S.restoreEFAnimatorTargets();
result.cases.quatFileOpenedOnEulerHost = Object.assign(animStats(clip2), {
    pose: poseMetrics(clip2, scene, [0, 0.6]),
    matrix: matrixMetrics(clip2, scene.armature).maxErr,
    attrs: attrsRoundtrip(clip2, scene.armature, [0, 0.6]),
});

// D. euler host import
setHost(false);
scene = buildScene();
anim = importAnimation();
result.cases.eulerImport = Object.assign(animStats(anim), {
    pose: poseMetrics(anim, scene, [0, 0.6]),
    poseIncludingMidFrames: poseMetrics(anim, scene),
    matrix: matrixMetrics(anim, scene.armature).maxErr,
    attrs: attrsRoundtrip(anim, scene.armature, [0, 0.6]),
});

// E. reopen in the same (euler) host
S.restoreEFAnimatorTargets();
result.cases.eulerReopen = Object.assign(animStats(anim), {
    pose: poseMetrics(anim, scene, [0, 0.6]),
    matrix: matrixMetrics(anim, scene.armature).maxErr,
});

// F. unmarked legacy clip opened on either host must not be touched
function unmarkedLegacyOnHost(quat) {
    setHost(false);
    const sc = buildScene();
    const legacy = importAnimation();          // import on euler host -> display keys
    legacy._ef_key_rotation_space = undefined; // simulate a pre-fix .bbmodel
    for (const uuid in legacy.animators) for (const kf of legacy.animators[uuid].rotation) kf.ef_key_space = undefined;
    const before = matrixMetrics(legacy, sc.armature).maxErr;
    setHost(quat);
    S.restoreEFAnimatorTargets();
    return {
        host: quat ? 'quat' : 'euler',
        marker: legacy._ef_key_rotation_space === undefined ? null : legacy._ef_key_rotation_space,
        tagged: Object.values(legacy.animators).reduce((n, a) => n + a.rotation.filter(kf => kf.ef_key_space === 'rest-local').length, 0),
        matrixBefore: before,
        matrixAfter: matrixMetrics(legacy, sc.armature).maxErr,
    };
}
result.cases.unmarkedOnQuatHost = unmarkedLegacyOnHost(true);
result.cases.unmarkedOnEulerHost = unmarkedLegacyOnHost(false);

console.log(JSON.stringify(result, null, 1));
