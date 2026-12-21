// Round-2 IK/FK write semantics, evaluated from the shipped nested functions verbatim.
const fs = require('fs');
const vm = require('vm');
const THREE = require('three');

const SRC = process.argv[2];
const source = fs.readFileSync(SRC, 'utf8');

function extractFunction(text, name) {
    const marker = 'function ' + name + '(';
    const start = text.indexOf(marker);
    if (start < 0) return null;
    let i = text.indexOf('{', start);
    let depth = 0;
    for (; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') {
            depth--;
            if (depth === 0) return text.slice(start, i + 1);
        }
    }
    return null;
}

const names = ['getEulerOrder', 'efWriteRestLocalRotationKey', 'efWriteMatchKey', 'efLocalRotationKey', 'efDisplayDeltaToRestLocal', 'efWriteMatchedBoneRotation', 'efMatchController'];
const texts = [];
for (const n of names) {
    const t = extractFunction(source, n);
    if (t) texts.push(t);
}
const host = {
    THREE,
    Format: { euler_order: 'ZYX', quaternion_interpolation: true, per_animator_rotation_interpolation: true },
    Timeline: { time: 0 },
    console,
};
const factory = vm.runInNewContext(`(function(THREE, Format, Timeline){
    const withAnimationSampleTime = (time, fn) => { const p = Timeline.time; try { Timeline.time = time; return fn(); } finally { Timeline.time = p; } };
    ${texts.join('\n')}
    return { ${names.filter(n => texts.some(t => t.startsWith('function ' + n + '('))).join(', ')} };
})`, host);
const api = factory(host.THREE, host.Format, host.Timeline);

const MODE = { quat: 'quat', euler: 'euler' };
let hostMode = MODE.quat;

function makeKeyframe(data, animator) {
    const kf = {
        channel: data.channel, time: data.time, x: 0, y: 0, z: 0,
        ef_visual_rotation: undefined, ef_key_space: undefined,
        calc(axis) { return kf[axis]; },
        extend(d) {
            const dp = d && d.data_points ? d.data_points[0] : d;
            if (dp) for (const a of ['x', 'y', 'z']) if (dp[a] !== undefined) kf[a] = dp[a];
            return kf;
        },
        animator,
    };
    if (data.x !== undefined) kf.extend({ x: data.x, y: data.y, z: data.z });
    else if (data.data_points) kf.extend(data);
    return kf;
}
function makeAnimator(bone) {
    const animator = {
        group: bone, element: bone, quaternion_interpolation: true,
        rotation: [], position: [], scale: [],
        get keyframes() { return [...this.rotation, ...this.position, ...this.scale]; },
        addKeyframe(data) {
            const kf = makeKeyframe(data, animator);
            if (!animator[data.channel]) animator[data.channel] = [];
            animator[data.channel].push(kf);
            return kf;
        },
        getGroup() { return bone; },
        interpolate(channel) {
            const key = (this[channel] || []).find(k => Math.abs(k.time - host.Timeline.time) < 1 / 1200);
            if (!key) return false;
            if (channel !== 'rotation') return ['x', 'y', 'z'].map(a => key[a]);
            const fix = bone.mesh.fix_rotation;
            if (hostMode === MODE.euler) return ['x', 'y', 'z'].map(a => key[a]);
            const q = new THREE.Quaternion().setFromEuler(fix.clone())
                .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
                    THREE.MathUtils.degToRad(key.x), THREE.MathUtils.degToRad(key.y), THREE.MathUtils.degToRad(key.z), 'ZYX')));
            const e = new THREE.Euler().setFromQuaternion(q, fix.order);
            return [e.x - fix.x, e.y - fix.y, e.z - fix.z].map(v => THREE.MathUtils.radToDeg(v));
        },
    };
    return animator;
}
function makeClip(marker) {
    const animators = {};
    return {
        _ef_key_rotation_space: marker,
        getBoneAnimator(bone) {
            if (!animators[bone.uuid]) animators[bone.uuid] = makeAnimator(bone);
            return animators[bone.uuid];
        },
        animators,
    };
}
function makeBone(restDeg) {
    const mesh = new THREE.Object3D();
    mesh.rotation.order = 'ZYX';
    mesh.fix_rotation = new THREE.Euler(
        THREE.MathUtils.degToRad(restDeg[0]), THREE.MathUtils.degToRad(restDeg[1]), THREE.MathUtils.degToRad(restDeg[2]), 'ZYX');
    mesh.rotation.copy(mesh.fix_rotation);
    mesh.fix_position = new THREE.Vector3(0, 0, 0);
    const parent = new THREE.Object3D();
    parent.add(mesh);
    parent.updateMatrixWorld(true);
    return { uuid: 'bone', name: 'Shoulder_R', mesh, position: [0, 0, 0], ef_ik: {} };
}
const angleDeg = (a, b) => THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(a.normalize().dot(b.normalize())))));
function replayHost(bone, key) {
    const fix = bone.mesh.fix_rotation;
    if (hostMode === MODE.euler) {
        return new THREE.Quaternion().setFromEuler(new THREE.Euler(
            fix.x + THREE.MathUtils.degToRad(key.x), fix.y + THREE.MathUtils.degToRad(key.y), fix.z + THREE.MathUtils.degToRad(key.z), 'ZYX'));
    }
    return new THREE.Quaternion().setFromEuler(fix.clone())
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
            THREE.MathUtils.degToRad(key.x), THREE.MathUtils.degToRad(key.y), THREE.MathUtils.degToRad(key.z), 'ZYX')));
}
// How the round-2 exporter will read this key back (per-key space).
function exportSemantics(bone, key) {
    const fix = bone.mesh.fix_rotation;
    if (key.ef_key_space === 'rest-local') {
        return new THREE.Quaternion().setFromEuler(fix.clone())
            .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
                THREE.MathUtils.degToRad(key.x), THREE.MathUtils.degToRad(key.y), THREE.MathUtils.degToRad(key.z), 'ZYX')));
    }
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(
        fix.x + THREE.MathUtils.degToRad(key.x), fix.y + THREE.MathUtils.degToRad(key.y), fix.z + THREE.MathUtils.degToRad(key.z), 'ZYX'));
}
const asArray = key => [key.x, key.y, key.z];
const maxAbs = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

const rest = [130, 30, -20];
const targetLocal = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(25), THREE.MathUtils.degToRad(-40), THREE.MathUtils.degToRad(15), 'ZYX'));

const results = { plugin: SRC, hasRestLocalHelper: !!api.efDisplayDeltaToRestLocal, cases: {} };

function record(bone, key, target) {
    return {
        tag: key.ef_key_space === undefined ? null : key.ef_key_space,
        previewErrDeg: angleDeg(replayHost(bone, key), target.clone()),
        exportErrDeg: angleDeg(exportSemantics(bone, key), target.clone()),
        keyIsDisplayDelta: maxAbs(asArray(key), api.efLocalRotationKey(bone, target)) < 1e-6,
        efVisualRotation: key.ef_visual_rotation,
        key: asArray(key).map(v => +v.toFixed(3)),
    };
}

function caseDirect(label, marker, mode) {
    hostMode = mode;
    const bone = makeBone(rest);
    const clip = makeClip(marker);
    const key = api.efWriteMatchedBoneRotation(clip, bone, 0.25, api.efLocalRotationKey(bone, targetLocal));
    results.cases[label] = record(bone, key, targetLocal);
}
caseDirect('restLocalClip_quatHost', 'rest-local', MODE.quat);
caseDirect('legacyClip_quatHost', undefined, MODE.quat);
caseDirect('legacyClip_eulerHost', undefined, MODE.euler);
caseDirect('restLocalClip_eulerHost', 'rest-local', MODE.euler);

function caseController(label, marker, mode) {
    hostMode = mode;
    const bone = makeBone(rest);
    const parent = bone.mesh.parent;
    parent.position.set(9, 14, -20);
    parent.rotation.order = 'ZYX';
    parent.rotation.set(0.3, -0.4, 0.2, 'ZYX');
    parent.updateMatrixWorld(true);
    const clip = makeClip(marker);
    const worldPos = new THREE.Vector3(9.5, 14.2, -20.4);
    const worldQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.7, 0.2, -0.3, 'ZYX'));
    api.efMatchController(clip, bone, 0.25, worldPos, worldQuat);
    const rotKey = clip.animators[bone.uuid].rotation[0];
    const posKey = clip.animators[bone.uuid].position[0];
    const wantedLocal = parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldQuat);
    const wantedPos = parent.worldToLocal(worldPos.clone()).sub(bone.mesh.fix_position);
    results.cases[label] = Object.assign(record(bone, rotKey, wantedLocal), {
        posErr: Math.max(Math.abs(posKey.x - wantedPos.x), Math.abs(posKey.y - wantedPos.y), Math.abs(posKey.z - wantedPos.z)),
    });
}
caseController('matchController_restLocal_quatHost', 'rest-local', MODE.quat);
caseController('matchController_legacy_quatHost', undefined, MODE.quat);
caseController('matchController_legacy_eulerHost', undefined, MODE.euler);

console.log(JSON.stringify(results, null, 1));
