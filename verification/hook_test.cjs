// Verifies the createKeyframe hook lifecycle: installed on load, prototype restored on unload.
const vm = require('vm');
const { loadPlugin } = require('./bb_stub.cjs');

const PLUGIN = process.argv[2];
const H = loadPlugin(PLUGIN);
const S = H.sandbox;
const proto = S.GeneralAnimator.prototype;
const original = proto.createKeyframe;
const before = {
    hasOwn: Object.prototype.hasOwnProperty.call(proto, 'createKeyframe'),
    source: String(original).slice(0, 60),
};

H.plugin.onload();
const installed = {
    replaced: proto.createKeyframe !== original,
    hasBackup: Object.prototype.hasOwnProperty.call(proto, 'ef_original_createKeyframe'),
    animationMarkerProperty: !!S.Animation.properties._ef_key_rotation_space,
    keySpaceProperty: !!S.Keyframe.properties.ef_key_space,
};

// Skip the UI/IK cleanup that depends on real Blockbench panels; everything else in onunload runs.
vm.runInContext('efIKCleanup = null; efConstraintCleanup = null; efMeshMergeCleanup = null; efWeightPaintCleanup = null;', H.ctx);
let unloadError = null;
try { H.plugin.onunload(); } catch (e) { unloadError = e.message; }

const restored = {
    sameFunction: proto.createKeyframe === original,
    hasBackup: Object.prototype.hasOwnProperty.call(proto, 'ef_original_createKeyframe'),
    animationMarkerProperty: !!S.Animation.properties._ef_key_rotation_space,
    keySpaceProperty: !!S.Keyframe.properties.ef_key_space,
};

console.log(JSON.stringify({ plugin: PLUGIN, before, installed, unloadError, restored }, null, 1));
