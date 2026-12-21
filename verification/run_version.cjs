// Runs one plugin version (base or fixed) through import/export scenarios and prints JSON metrics.
const fs = require('fs');
const path = require('path');
const { loadPlugin, THREE } = require('./bb_stub.cjs');

const PLUGIN = process.argv[2];
const OUT_DIR = process.argv[3] || '/tmp/efverify/out/version';
const MODEL_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_z6kon1zx3h4t16-21b052e8/file_z6kon1zx3h4t16_biped.json';
const ANIM_PATH = '/workspace/epicfight-blockbench-add-jvkr8h9j/.attachments/file_r430kz3ph1gbwl-4bafa4b7/file_r430kz3ph1gbwl_sword_dual_auto2.json';
const FRAMES = [0, 0.1, 0.1667, 0.3333, 0.6];

const model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
const animJson = JSON.parse(fs.readFileSync(ANIM_PATH, 'utf8'));
fs.mkdirSync(OUT_DIR, { recursive: true });

const H = loadPlugin(PLUGIN);
const S = H.sandbox;
let ONLOAD_ERROR = null;
try { H.plugin.onload(); } catch (e) { ONLOAD_ERROR = e.message; }

const R = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0, 'XYZ'));
const UNIT = 16;
const round = (v, d = 6) => { const f = Math.pow(10, d); return Math.round((Number(v) || 0) * f) / f; };

function resetScene() {
    S.Project.outliner.length = 0;
    S.Project.elements.length = 0;
    S.Project.nodes_3d = {};
    S.OutlinerNode.uuids = {};
    S.ArmatureBone.all.length = 0;
    S.ArmatureBone.selected.length = 0;
    S.Mesh.all.length = 0;
    S.Group.all.length = 0;
    S.Armature.all.length = 0;
    S.Animation.all.length = 0;
    S.Animation.selected = null;
    S.Timeline.time = 0;
    S.Timeline.animators.length = 0;
}

function buildScene() {
    resetScene();
    const importData = S.convertEFMeshToBB(model, 'biped');
    const created = S.createBlockBenchFromImportData(importData, 'biped');
    const armature = created.armature;
    const bones = S.getDeformBones(armature);
    const byName = {};
    for (const b of bones) byName[b.name] = b;
    return { armature, bones, byName, importData, created };
}

function hierarchyParents() {
    const out = {};
    (function walk(list, parent) {
        for (const n of list || []) { out[n.name] = parent; walk(n.children, n.name); }
    })(model.armature.hierarchy, null);
    return out;
}
const PARENTS = hierarchyParents();

// Original EF animation expressed as Blockbench-space local matrices.
function efLocalMatricesBB(time) {
    const rest = {};
    for (const b of S.buildEFArmatureBones(model.armature)) rest[b.name] = b.localMatrix.clone();
    const local = {};
    for (const entry of animJson.animation) {
        const M = S.sampleEpicFightMatrixEntryAtTime(entry, time);
        local[entry.name] = M ? M.clone() : rest[entry.name].clone();
    }
    for (const name in rest) if (!local[name]) local[name] = rest[name].clone();
    const out = {};
    for (const name in local) {
        const m = local[name];
        const p = new THREE.Vector3().setFromMatrixPosition(m);
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        m.decompose(new THREE.Vector3(), q, s);
        p.multiplyScalar(UNIT);
        const isRoot = !PARENTS[name];
        if (isRoot) { p.applyQuaternion(R); q.premultiply(R); }
        out[name] = { local: new THREE.Matrix4().compose(p, q, s), parent: PARENTS[name] };
    }
    return out;
}

function efWorldMatricesBB(time) {
    const locals = efLocalMatricesBB(time);
    const cache = {};
    function world(name) {
        if (cache[name]) return cache[name];
        const entry = locals[name];
        const m = entry.local.clone();
        if (entry.parent) m.premultiply(world(entry.parent));
        cache[name] = m;
        return m;
    }
    const out = {};
    for (const name in locals) out[name] = world(name);
    return out;
}

// Apply an imported animation the way Blockbench displays it.
function sceneWorldMatrices(anim, bones, time) {
    S.Timeline.time = time;
    for (const bone of bones) {
        const m = bone.scene_object;
        m.rotation.copy(m.fix_rotation);
        m.position.copy(m.fix_position);
        m.scale.set(1, 1, 1);
        const animator = anim.animators[bone.uuid];
        if (animator) {
            const rot = animator.interpolate('rotation', false);
            if (Array.isArray(rot)) {
                m.rotation.x += THREE.MathUtils.degToRad(rot[0]);
                m.rotation.y += THREE.MathUtils.degToRad(rot[1]);
                m.rotation.z += THREE.MathUtils.degToRad(rot[2]);
            }
            const pos = animator.interpolate('position', false);
            if (Array.isArray(pos)) {
                m.position.x += pos[0];
                m.position.y += pos[1];
                m.position.z += pos[2];
            }
            const sca = animator.interpolate('scale', false);
            if (Array.isArray(sca)) {
                m.scale.x *= sca[0] || 1;
                m.scale.y *= sca[1] || 1;
                m.scale.z *= sca[2] || 1;
            }
        }
        m.updateMatrix();
    }
    const memo = {};
    function world(bone) {
        if (memo[bone.name]) return memo[bone.name];
        const local = bone.scene_object.matrix.clone();
        const parent = bone.parent;
        if (parent && parent !== 'root' && parent.type === 'armature_bone') local.premultiply(world(parent));
        memo[bone.name] = local;
        return local;
    }
    const out = {};
    for (const b of bones) out[b.name] = world(b);
    return out;
}

function skinData() {
    const v = model.vertices;
    const vertexCount = Math.floor(v.positions.array.length / 3);
    const weights = S.buildEFVertexWeights(vertexCount, v.vcounts.array, v.vindices.array, v.weights.array, model.armature.joints);
    const vBB = [];
    for (let i = 0; i < vertexCount; i++) {
        const p = new THREE.Vector3(v.positions.array[i * 3], v.positions.array[i * 3 + 1], v.positions.array[i * 3 + 2]);
        p.applyQuaternion(R).multiplyScalar(UNIT);
        vBB.push(p);
    }
    return { vertexCount, weights, vBB };
}

function skinnedPoints(worldByName, skin) {
    const pts = [];
    for (let i = 0; i < skin.vertexCount; i++) {
        const list = skin.weights[i];
        if (!list) continue;
        const acc = new THREE.Vector3();
        for (const w of list) {
            const m = worldByName[w.boneName];
            if (!m) continue;
            acc.add(skin.vBB[i].clone().applyMatrix4(m).multiplyScalar(w.weight));
        }
        pts.push(acc.multiplyScalar(1 / UNIT));
    }
    return pts;
}

function bounds(pts) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) {
        const a = [p.x, p.y, p.z];
        for (let i = 0; i < 3; i++) {
            if (a[i] < min[i]) min[i] = a[i];
            if (a[i] > max[i]) max[i] = a[i];
        }
    }
    return { min, max };
}

function compareWorlds(expected, actual, names) {
    let maxPos = 0, maxRotDeg = 0, worstRot = null, worstPos = null;
    for (const name of names) {
        const e = expected[name], a = actual[name];
        if (!e || !a) continue;
        const ep = new THREE.Vector3().setFromMatrixPosition(e);
        const ap = new THREE.Vector3().setFromMatrixPosition(a);
        const d = ep.distanceTo(ap);
        if (d > maxPos) { maxPos = d; worstPos = name; }
        const eq = new THREE.Quaternion(), aq = new THREE.Quaternion(), s = new THREE.Vector3();
        e.decompose(new THREE.Vector3(), eq, s);
        a.decompose(new THREE.Vector3(), aq, s);
        eq.normalize();
        aq.normalize();
        const ang = 2 * Math.acos(Math.min(1, Math.abs(eq.dot(aq))));
        const deg = THREE.MathUtils.radToDeg(ang);
        if (deg > maxRotDeg) { maxRotDeg = deg; worstRot = name; }
    }
    return { maxPos, maxRotDeg, worstRot, worstPos };
}

function comparePoints(a, b) {
    let max = 0;
    for (let i = 0; i < a.length; i++) max = Math.max(max, a[i].distanceTo(b[i]));
    const ba = bounds(a), bb = bounds(b);
    let maxBBox = 0;
    for (let i = 0; i < 3; i++) maxBBox = Math.max(maxBBox, Math.abs(ba.min[i] - bb.min[i]), Math.abs(ba.max[i] - bb.max[i]));
    return { maxVertex: max, maxBBox, bbox: ba };
}

function poseReport(anim, arm, boneList) {
    const skin = skinData();
    return FRAMES.map(t => {
        const expectedWorld = efWorldMatricesBB(t);
        const actualWorld = sceneWorldMatrices(anim, boneList, t);
        const cmp = compareWorlds(expectedWorld, actualWorld, boneList.map(b => b.name));
        const pc = comparePoints(skinnedPoints(expectedWorld, skin), skinnedPoints(actualWorld, skin));
        return {
            t,
            maxPivotErr: cmp.maxPos,
            worstPivot: cmp.worstPos,
            maxRotErrDeg: cmp.maxRotDeg,
            worstRot: cmp.worstRot,
            maxVertexErr: pc.maxVertex,
            maxBBoxDiff: pc.maxBBox,
            bbox: pc.bbox,
        };
    });
}

// =================== 1. model import ===================
const scene = buildScene();
const armature = scene.armature;
const bones = scene.bones;
const byName = scene.byName;
const modelMetrics = {
    boneCount: bones.length,
    partCount: Object.keys(model.vertices.parts).length,
    meshCount: S.getAllMeshes().length,
    vertexCount: Object.values(S.getAllMeshes()).reduce((n, m) => n + Object.keys(m.vertices).length, 0),
    faceCount: Object.values(S.getAllMeshes()).reduce((n, m) => n + Object.keys(m.faces).length, 0),
    jointNamesMatch: model.armature.joints.slice().sort().join(',') === bones.map(b => b.name).sort().join(','),
    parentChainMatch: bones.every(b => {
        const expect = PARENTS[b.name];
        const actual = b.parent && b.parent.type === 'armature_bone' ? b.parent.name : null;
        return expect === actual;
    }),
    restPivots: Object.fromEntries(bones.map(b => {
        const p = new THREE.Vector3().setFromMatrixPosition(S.getBoneLocalRestMatrix(b));
        return [b.name, p.toArray().map(v => round(v, 4))];
    })),
};

function armatureRoundtrip(fmt) {
    S.Project.outliner.length = 0;
    S.Project.outliner.push(armature);
    const payload = S.buildArmatureExportPayloadWithFormat(fmt);
    const rebuilt = S.buildEFArmatureBones(payload.armature);
    let maxErr = 0;
    for (const rb of rebuilt) {
        const rest = S.getBoneLocalRestMatrix(byName[rb.name]);
        const e = rb.localMatrix.elements, r = rest.elements;
        for (let i = 0; i < 16; i++) maxErr = Math.max(maxErr, Math.abs(e[i] - r[i]));
    }
    return { format: fmt, maxErr, joints: payload.armature.joints.length, roots: payload.armature.hierarchy.length };
}
modelMetrics.armatureRoundtrip = [armatureRoundtrip('matrix'), armatureRoundtrip('attributes')];
S.Project.outliner.length = 0;
S.Project.outliner.push(armature);

// =================== 2. animation import ===================
S.Timeline.time = 0;
const importResult = S.importEpicFightAnimationData(animJson, 'sword_dual_auto2.json');
const anim = importResult.animation;
const rotKeyCount = Object.values(anim.animators).reduce((n, a) => n + a.rotation.length, 0);
const allKeyCount = Object.values(anim.animators).reduce((n, a) => n + a.keyframes.length, 0);
const animMetrics = {
    keyframeCount: allKeyCount,
    rotationKeyCount: rotKeyCount,
    taggedRotationKeys: Object.values(anim.animators).reduce((n, a) => n + a.rotation.filter(kf => kf.ef_key_space === 'rest-local').length, 0),
    boneTrackCount: Object.keys(anim.animators).length,
    length: anim.length,
    marker: anim._ef_key_rotation_space === undefined ? null : anim._ef_key_rotation_space,
    coordKeys: (anim._ef_coord_data && anim._ef_coord_data.time ? anim._ef_coord_data.time.length : 0),
    quaternionInterpolationAll: Object.values(anim.animators).every(a => a.quaternion_interpolation === true),
    importedBones: importResult.importedBones,
    missingBones: importResult.missingBones,
};
animMetrics.fps = importResult.fps;

// =================== 3. pose / bbox at 5 frames ===================
const poseFrames = poseReport(anim, armature, bones);

// =================== 4. matrix export ===================
function exportTracks(fmt, optimize, targetAnim = anim, targetArm = armature) {
    S.Timeline.time = 0;
    return S.buildAnimationData(targetAnim, fmt, optimize, targetArm);
}
function matrixCompare(tracks) {
    let maxErr = 0, count = 0, missingTracks = 0, worstBone = null;
    const byTrack = {};
    for (const tr of tracks || []) byTrack[tr.name] = tr;
    for (const entry of animJson.animation) {
        const tr = byTrack[entry.name];
        if (!tr) { missingTracks++; continue; }
        for (let i = 0; i < tr.time.length; i++) {
            const M = S.sampleEpicFightMatrixEntryAtTime(entry, tr.time[i]);
            if (!M) continue;
            const expected = S.matrixToEFArray(M);
            for (let k = 0; k < 16; k++) {
                const err = Math.abs(expected[k] - tr.transform[i][k]);
                if (err > maxErr) { maxErr = err; worstBone = entry.name + '@' + tr.time[i] + '#' + k; }
            }
            count++;
        }
    }
    return { maxErr, count, missingTracks, worstBone, trackCount: (tracks || []).length };
}

const matrixTracks = exportTracks('matrix', false);
const matrixMetrics = matrixCompare(matrixTracks);
matrixMetrics.keyCount = matrixTracks.reduce((n, t) => n + t.time.length, 0);
matrixMetrics.optimizeRemoved = matrixTracks.reduce((n, t) => n + t.time.length, 0)
    - exportTracks('matrix', true).reduce((n, t) => n + t.time.length, 0);
fs.writeFileSync(path.join(OUT_DIR, 'main.matrix.json'), JSON.stringify(matrixTracks));

// =================== 5. attributes export + re-import round trip ===================
const attrTracks = exportTracks('attributes', false);
fs.writeFileSync(path.join(OUT_DIR, 'main.attributes.json'), JSON.stringify(attrTracks));
const attrMetrics = { trackCount: attrTracks.length, keyCount: attrTracks.reduce((n, t) => n + t.time.length, 0) };

const rtScene = buildScene();
const rtImport = S.importEpicFightAnimationData({ animation: JSON.parse(JSON.stringify(attrTracks)), fps: 20 }, 'roundtrip.json');
const rtAnim = rtImport.animation;
const rtPose = poseReport(rtAnim, rtScene.armature, rtScene.bones);
const rtMatrixTracks = exportTracks('matrix', false, rtAnim, rtScene.armature);
const rtMatrixCompare = matrixCompare(rtMatrixTracks);
fs.writeFileSync(path.join(OUT_DIR, 'roundtrip.matrix.json'), JSON.stringify(rtMatrixTracks));
attrMetrics.roundtrip = {
    marker: rtAnim._ef_key_rotation_space === undefined ? null : rtAnim._ef_key_rotation_space,
    maxBBoxDiff: Math.max(...rtPose.map(p => p.maxBBoxDiff)),
    maxVertexErr: Math.max(...rtPose.map(p => p.maxVertexErr)),
    maxRotErrDeg: Math.max(...rtPose.map(p => p.maxRotErrDeg)),
    matrixMaxErr: rtMatrixCompare.maxErr,
    poseFrames: rtPose,
};

// =================== 6. Coord track ===================
const rootEntry = animJson.animation.find(e => e.name === 'Root');
const coordAnim = new S.Animation({ name: 'coord-test', saved_name: 'coord-test', snapping: 20 }).add(false);
coordAnim._ef_coord_data = {
    order: ['Root'],
    time: [0, 0.1],
    transform: [rootEntry.transform[0].slice(), rootEntry.transform[1].slice()],
};
const coordMatrix = S.buildAnimationData(coordAnim, 'matrix', false, armature);
const coordAttrs = S.buildAnimationData(coordAnim, 'attributes', false, armature);
const coordAnim2 = new S.Animation({ name: 'coord-test-2', saved_name: 'coord-test-2', snapping: 20 }).add(false);
coordAnim2._ef_coord_data = {
    order: ['Root'],
    time: coordAttrs[0].time.slice(),
    transform: coordAttrs[0].transform.map(t => JSON.parse(JSON.stringify(t))),
};
const coordMatrix2 = S.buildAnimationData(coordAnim2, 'matrix', false, armature);
let coordErr = 0, coordPassErr = 0;
for (let i = 0; i < 2; i++) {
    for (let k = 0; k < 16; k++) {
        coordErr = Math.max(coordErr, Math.abs(coordMatrix[0].transform[i][k] - coordMatrix2[0].transform[i][k]));
        coordPassErr = Math.max(coordPassErr, Math.abs(coordMatrix[0].transform[i][k] - coordAnim._ef_coord_data.transform[i][k]));
    }
}
const coordMetrics = {
    trackCount: coordMatrix.length,
    name: coordMatrix[0] && coordMatrix[0].name,
    times: coordMatrix[0] && coordMatrix[0].time,
    matrixPassthroughMaxErr: coordPassErr,
    attributesToMatrixMaxErr: coordErr,
    attributesSample: coordAttrs[0].transform[0],
};

// =================== 7. optimizeKeyframes ===================
const optScene = buildScene();
const optAnim = new S.Animation({ name: 'opt', saved_name: 'opt', snapping: 20 }).add(false);
for (const [name, values] of [['Root', [5, 5, 5, 5, 5]], ['Chest', [0, 3, 6]]]) {
    const bone = optScene.byName[name];
    const animator = optAnim.getBoneAnimator(bone);
    animator.quaternion_interpolation = true;
    animator.group = bone;
    values.forEach((v, i) => animator.createKeyframe({ x: v, y: 0, z: 0 }, i * 0.1, 'rotation', false, false));
}
const optOff = S.buildAnimationData(optAnim, 'matrix', false, optScene.armature);
const optOn = S.buildAnimationData(optAnim, 'matrix', true, optScene.armature);
const counts = tracks => Object.fromEntries((tracks || []).map(t => [t.name, t.time.length]));
const optimizeMetrics = { off: counts(optOff), on: counts(optOn) };

// =================== 8. legacy animation (old .bbmodel key semantics) ===================
function buildLegacyAnimation(sceneRef) {
    const legacy = new S.Animation({ name: 'legacy', saved_name: 'legacy', snapping: 20 }).add(false);
    const firstTrack = animJson.animation[0].name;
    for (const entry of animJson.animation) {
        const bone = sceneRef.byName[entry.name];
        if (!bone) continue;
        const animator = legacy.getBoneAnimator(bone);
        animator.quaternion_interpolation = true;
        animator.group = bone;
        const rest = S.getBoneRestTransform(bone);
        const restEuler = S.getBoneRestEulerDegrees(bone);
        const applyRoot = entry.name === firstTrack;
        let prevRot = null;
        for (let i = 0; i < entry.time.length; i++) {
            const M = S.parseEFMatrix(entry.transform[i]);
            const pos = new THREE.Vector3();
            const quat = new THREE.Quaternion();
            const scale = new THREE.Vector3();
            S.decomposeEFAnimatedMatrix(M, pos, quat, scale);
            if (applyRoot) { pos.applyQuaternion(R); quat.premultiply(R); }
            pos.multiplyScalar(UNIT);
            const se = S.quaternionToEulerDegrees(quat);
            let delta = [round(se[0] - restEuler[0]), round(se[1] - restEuler[1]), round(se[2] - restEuler[2])];
            if (prevRot) delta = S.unwrapEulerDegrees(prevRot, delta);
            prevRot = delta.slice();
            const dp = pos.clone().sub(rest.position);
            const time = round(entry.time[i], 4);
            animator.createKeyframe({ x: dp.x, y: dp.y, z: dp.z }, time, 'position', false, false);
            animator.createKeyframe({ x: delta[0], y: delta[1], z: delta[2] }, time, 'rotation', false, false);
            animator.createKeyframe({ x: scale.x, y: scale.y, z: scale.z }, time, 'scale', false, false);
        }
    }
    return legacy;
}

const legacyScene = buildScene();
const legacyAnim = buildLegacyAnimation(legacyScene);
const legacyMarker = legacyAnim._ef_key_rotation_space === undefined ? null : legacyAnim._ef_key_rotation_space;
const legacyMatrixTracks = S.buildAnimationData(legacyAnim, 'matrix', false, legacyScene.armature);
const legacyAttrTracks = S.buildAnimationData(legacyAnim, 'attributes', false, legacyScene.armature);
fs.writeFileSync(path.join(OUT_DIR, 'legacy.matrix.json'), JSON.stringify(legacyMatrixTracks));
fs.writeFileSync(path.join(OUT_DIR, 'legacy.attributes.json'), JSON.stringify(legacyAttrTracks));
const legacyPose = poseReport(legacyAnim, legacyScene.armature, legacyScene.bones);

// optimize on legacy keys must not change anything unexpected
const legacyOptTracks = S.buildAnimationData(legacyAnim, 'matrix', true, legacyScene.armature);
fs.writeFileSync(path.join(OUT_DIR, 'legacy.matrix.optimized.json'), JSON.stringify(legacyOptTracks));

// =================== 9. persistence simulation ===================
function saveAnimation(a) {
    const out = { name: a.name, saved_name: a.saved_name, snapping: a.snapping, length: a.length, loop: a.loop, animators: {} };
    for (const key of Object.keys(S.Animation.properties || {})) {
        if (a[key] !== undefined) out[key] = JSON.parse(JSON.stringify(a[key]));
    }
    for (const uuid in a.animators) {
        const animator = a.animators[uuid];
        out.animators[uuid] = {
            quaternion_interpolation: animator.quaternion_interpolation,
            keyframes: animator.keyframes.map(kf => ({
                channel: kf.channel, time: kf.time, x: kf.x, y: kf.y, z: kf.z,
                interpolation: kf.interpolation, ef_visual_rotation: kf.ef_visual_rotation,
                ef_key_space: kf.ef_key_space,
            })),
        };
    }
    return out;
}
function remapSaved(saved, sourceAnim, targetScene) {
    const names = {};
    for (const uuid in sourceAnim.animators) names[uuid] = sourceAnim.animators[uuid].element.name;
    const out = JSON.parse(JSON.stringify(saved));
    out.animators = {};
    for (const uuid in saved.animators) {
        const bone = targetScene.byName[names[uuid]];
        if (bone) out.animators[bone.uuid] = saved.animators[uuid];
    }
    return out;
}
function loadAnimation(json, targetScene) {
    // .bbmodel loading does not go through createKeyframe; bypass the plugin's hand-key hook.
    const forConstructor = Object.assign({}, json);
    delete forConstructor._ef_key_rotation_space;
    const a = new S.Animation(forConstructor).add(false);
    for (const uuid in json.animators) {
        const bone = targetScene.byName[Object.keys(targetScene.byName).find(n => targetScene.byName[n].uuid === uuid)];
        const animator = a.getBoneAnimator(bone);
        animator.quaternion_interpolation = !!json.animators[uuid].quaternion_interpolation;
        animator.group = bone;
        for (const kf of json.animators[uuid].keyframes) {
            const created = animator.createKeyframe({ x: kf.x, y: kf.y, z: kf.z }, kf.time, kf.channel, false, false);
            created.ef_visual_rotation = kf.ef_visual_rotation;
            created.ef_key_space = kf.ef_key_space;
        }
    }
    // Marker is restored after key creation so the hand-key hook cannot re-convert .bbmodel data.
    a._ef_key_rotation_space = json._ef_key_rotation_space;
    return a;
}
function tracksDiff(a, b) {
    let err = 0;
    if (a.length !== b.length) return Infinity;
    for (let i = 0; i < a.length; i++) {
        const byNameB = b.find(t => t.name === a[i].name);
        if (!byNameB || byNameB.time.length !== a[i].time.length) return Infinity;
        for (let j = 0; j < a[i].time.length; j++) {
            if (a[i].time[j] !== byNameB.time[j]) return Infinity;
            for (let k = 0; k < 16; k++) err = Math.max(err, Math.abs(a[i].transform[j][k] - byNameB.transform[j][k]));
        }
    }
    return err;
}

const persistScene = buildScene();
const savedMain = remapSaved(saveAnimation(anim), anim, persistScene);
const loadedMain = loadAnimation(savedMain, persistScene);
const mainExportReference = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'main.matrix.json'), 'utf8'));
const mainExportAfterLoad = S.buildAnimationData(loadedMain, 'matrix', false, persistScene.armature);
const savedLegacy = remapSaved(saveAnimation(legacyAnim), legacyAnim, persistScene);
const loadedLegacy = loadAnimation(savedLegacy, persistScene);
const legacyExportAfterLoad = S.buildAnimationData(loadedLegacy, 'matrix', false, persistScene.armature);
const persistMetrics = {
    savedMainMarker: Object.prototype.hasOwnProperty.call(savedMain, '_ef_key_rotation_space') ? savedMain._ef_key_rotation_space : null,
    loadedMainMarker: loadedMain._ef_key_rotation_space === undefined ? null : loadedMain._ef_key_rotation_space,
    taggedRotationKeysLoaded: Object.values(loadedMain.animators).reduce((n, a) => n + a.rotation.filter(kf => kf.ef_key_space === 'rest-local').length, 0),
    savedMainTaggedKeys: Object.values(savedMain.animators).reduce((n, a) => n + (a.keyframes || []).filter(kf => kf.ef_key_space === 'rest-local').length, 0),
    mainExportDiffAfterLoad: tracksDiff(mainExportReference, mainExportAfterLoad),
    savedMainHashesCoord: Object.prototype.hasOwnProperty.call(savedMain, '_ef_coord_data'),
    legacySavedHasMarker: Object.prototype.hasOwnProperty.call(savedLegacy, '_ef_key_rotation_space'),
    legacyLoadedMarker: loadedLegacy._ef_key_rotation_space === undefined ? null : loadedLegacy._ef_key_rotation_space,
    legacyExportDiffAfterLoad: tracksDiff(JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'legacy.matrix.json'), 'utf8')), legacyExportAfterLoad),
};

const result = {
    plugin: PLUGIN,
    onloadError: ONLOAD_ERROR,
    animationProperties: Object.keys(S.Animation.properties || {}),
    keyframeProperties: Object.keys(S.Keyframe.properties || {}),
    model: modelMetrics,
    animation: animMetrics,
    poseFrames,
    matrixExport: matrixMetrics,
    attributes: attrMetrics,
    coord: coordMetrics,
    optimize: optimizeMetrics,
    legacy: {
        marker: legacyMarker,
        taggedRotationKeys: Object.values(legacyAnim.animators).reduce((n, a) => n + a.rotation.filter(kf => kf.ef_key_space === 'rest-local').length, 0),
        matrix: matrixCompare(legacyMatrixTracks),
        poseFrames: legacyPose,
    },
    persistence: persistMetrics,
};
console.log(JSON.stringify(result, null, 1));
