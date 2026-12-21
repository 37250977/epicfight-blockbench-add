// Blockbench object-model stub + plugin loader for offline verification.
// Host semantics copied from Blockbench master (js/animations/keyframe.js getFixed,
// js/animations/timeline_animators.js BoneAnimator.interpolate/displayRotation,
// js/outliner/outliner.js mesh.rotation.order = Format.euler_order).
const vm = require('vm');
const fs = require('fs');
const THREE = require('three');

let uuidCounter = 0;
const guid = () => 'uuid-' + (++uuidCounter);

// ---- global Math helpers (Blockbench adds these) ----
Math.radToDeg = r => r * 180 / Math.PI;
Math.degToRad = d => d * Math.PI / 180;
Math.clamp = (v, min, max) => Math.max(min, Math.min(max, v));
Math.getLerp = (a, b, t) => (t - a) / (b - a);
Math.epsilon = (a, b, e) => Math.abs(a - b) <= e;
Math.roundTo = (v, p = 0) => Math.round(v * Math.pow(10, p)) / Math.pow(10, p);
Math.lerp = (a, b, t) => a + (b - a) * t;

const Format = {
    euler_order: 'ZYX',
    quaternion_interpolation: true,
    per_animator_rotation_interpolation: true,
    bone_rig: true,
    rotate_cubes: false,
    animation_loop_wrapping: false,
};
const Timeline = { time: 0, animators: [], playing: false, setTime(t) { this.time = t; }, snapTime(t) { return t; } };
const Project = {
    outliner: [],
    elements: [],
    texture_width: 16,
    texture_height: 16,
    nodes_3d: {},
};

// ---- Property (mirrors Blockbench registration used for .bbmodel persistence) ----
class Property {
    constructor(scope, type, name, options = {}) {
        this.scope = scope;
        this.class = scope;
        this.type = type;
        this.name = name;
        this.options = options;
        if (!scope.properties) scope.properties = {};
        scope.properties[name] = this;
    }
    delete() {
        if (this.scope.properties && this.scope.properties[this.name] === this) delete this.scope.properties[this.name];
        return this;
    }
}

// ---- outliner nodes ----
class OutlinerNode {
    constructor(data = {}) {
        this.uuid = guid();
        this.name = 'node';
        this.children = [];
        this.parent = null;
        Object.assign(this, data);
    }
    addTo(parent) {
        if (parent === undefined || parent === 'root') {
            Project.outliner.push(this);
            this.parent = 'root';
        } else {
            this.parent = parent;
            if (!parent.children) parent.children = [];
            parent.children.push(this);
        }
        return this;
    }
    init() {
        const obj = new THREE.Object3D();
        obj.rotation.order = Format.euler_order;
        this.scene_object = obj;
        this.mesh = obj;
        obj.position.fromArray(this.origin || [0, 0, 0]);
        const r = this.rotation || [0, 0, 0];
        obj.rotation.set(Math.degToRad(r[0] || 0), Math.degToRad(r[1] || 0), Math.degToRad(r[2] || 0), Format.euler_order);
        obj.fix_position = obj.position.clone();
        obj.fix_rotation = obj.rotation.clone();
        OutlinerNode.uuids[this.uuid] = this;
        if (this.children && this.parent && this.parent !== 'root') {
            for (const c of this.children) if (c.mesh) { /* children init separately */ }
        }
        return this;
    }
    remove() {
        const arr = this.parent && this.parent !== 'root' ? this.parent.children : Project.outliner;
        const i = arr.indexOf(this);
        if (i >= 0) arr.splice(i, 1);
        return this;
    }
    select() { return this; }
    getTypeBehavior() { return undefined; }
}
OutlinerNode.uuids = {};
OutlinerNode.all = [];
OutlinerNode.properties = {};

class Group extends OutlinerNode {}
Group.all = [];
Group.first_selected = null;

class Armature extends Group {
    init() { return super.init(); }
}
Armature.all = [];
Armature.properties = {};

class ArmatureBone extends OutlinerNode {
    constructor(data = {}) {
        super();
        this.type = 'armature_bone';
        this.origin = [0, 0, 0];
        this.rotation = [0, 0, 0];
        this.width = 1;
        this.length = 1;
        this.vertex_weights = {};
        Object.assign(this, data);
    }
    init() {
        super.init();
        ArmatureBone.all.push(this);
        ArmatureBone.selected = ArmatureBone.selected || [];
        return this;
    }
    setVertexWeight(mesh, key, weight) {
        this.vertex_weights[key] = weight;
        return this;
    }
}
ArmatureBone.all = [];
ArmatureBone.selected = [];
ArmatureBone.properties = {};
ArmatureBone.animator = null; // assigned after BoneAnimator is defined

class Cube extends OutlinerNode {}
Cube.all = [];

class MeshFace {
    constructor(mesh, data = {}) {
        this.uuid = guid();
        this.mesh = mesh;
        this.vertices = data.vertices || [];
        this.uv = data.uv || {};
        this.texture = data.texture;
    }
    getTexture() { return this.texture || null; }
}

class Mesh extends OutlinerNode {
    constructor(data = {}) {
        super(data);
        this.type = 'mesh';
        this.vertices = {};
        this.faces = {};
        this.seams = {};
        this.preview_controller = null;
    }
    init() { return super.init(); }
    addFaces(faces) {
        const list = Array.isArray(faces) ? faces : [faces];
        for (const f of list) {
            this.faces[f.uuid] = f;
            f.mesh = this;
        }
        return this;
    }
    getArmature() {
        let p = this.parent;
        while (p && p !== 'root') {
            if (p instanceof Armature) return p;
            p = p.parent;
        }
        return null;
    }
}
Mesh.all = [];
Mesh.preview_controller = {
    updateGeometry() {}, updateFaces() {}, updateUV() {}, updateTransform() {}, updateSelection() {}, updateVisibility() {},
};

class NullObject extends OutlinerNode {
    constructor(data = {}) {
        super(data);
        this.type = 'null_object';
        this.rotation = [0, 0, 0];
    }
}
NullObject.all = [];
NullObject.selected = [];
NullObject.properties = {};
NullObject.behavior = { rotatable: false };
NullObject.preview_controller = {
    updateTransform() {}, updateSelection() {}, updateGeometry() {}, updateFaces() {}, updateUV() {},
};
NullObject.prototype.showContextMenu = function () {};

class Locator extends OutlinerNode {}

// ---- animation ----
class Animation {
    constructor(data = {}) {
        this.uuid = guid();
        this.name = '';
        this.saved_name = '';
        this.saved = false;
        this.snapping = 20;
        this.length = 0;
        this.loop = 'once';
        this.animators = {};
        this.selected = false;
        this.scope = 0;
        this.path = '';
        this.extend(data);
    }
    extend(data) {
        for (const key of Object.keys(Animation.properties || {})) {
            if (data && data[key] !== undefined) this[key] = data[key];
        }
        for (const key of ['name', 'saved_name', 'saved', 'snapping', 'length', 'loop', 'uuid']) {
            if (data && data[key] !== undefined) this[key] = data[key];
        }
        return this;
    }
    add() { Animation.all.push(this); return this; }
    remove() {
        const i = Animation.all.indexOf(this);
        if (i >= 0) Animation.all.splice(i, 1);
        if (Animation.selected === this) Animation.selected = null;
        return this;
    }
    get time() {
        if (!this.length || this.loop === 'once') return Timeline.time;
        if (this.loop === 'loop') return ((Timeline.time - 0.001) % this.length) + 0.001;
        if (this.loop === 'hold') return Math.min(Timeline.time, this.length);
        return Timeline.time;
    }
    setLength(len) {
        this.length = Math.max(0, Number(len) || 0);
        return this;
    }
    getBoneAnimator(element) {
        if (!element) return undefined;
        if (!this.animators[element.uuid]) {
            this.animators[element.uuid] = new BoneAnimator(element.uuid, this, element);
        }
        return this.animators[element.uuid];
    }
    getUndoCopy() {
        const copy = { name: this.name, animators: {} };
        for (const key of Object.keys(Animation.properties || {})) {
            if (this[key] !== undefined) copy[key] = JSON.parse(JSON.stringify(this[key]));
        }
        for (const uuid in this.animators) copy.animators[uuid] = this.animators[uuid].getUndoCopy();
        return copy;
    }
}
Animation.all = [];
Animation.selected = null;
Animation.properties = {};

class Keyframe {
    constructor(data = {}, uuid, animator) {
        this.uuid = uuid || guid();
        this.time = 0;
        this.channel = 'rotation';
        this.interpolation = 'linear';
        this.x = 0;
        this.y = 0;
        this.z = 0;
        this.animator = animator;
        this.data_points = [{ x: 0, y: 0, z: 0 }];
        if (data && typeof data === 'object') this.extend(data);
    }
    extend(data) {
        if (data.channel !== undefined) this.channel = data.channel;
        if (data.time !== undefined) this.time = data.time;
        for (const k of Object.keys(Keyframe.properties || {})) {
            if (data[k] !== undefined) this[k] = data[k];
        }
        const dp = data.data_points && data.data_points[0] ? data.data_points[0] : data;
        for (const axis of ['x', 'y', 'z']) {
            if (dp[axis] !== undefined) {
                this[axis] = dp[axis];
                this.data_points[0][axis] = dp[axis];
            }
        }
        return this;
    }
    get(axis) { return this[axis]; }
    calc(axis) {
        const v = this[axis];
        return typeof v === 'number' ? v : (parseFloat(v) || 0);
    }
    getLerp(after, axis, alpha) {
        return Math.lerp(this.calc(axis), after.calc(axis), alpha);
    }
    // Verbatim semantics of Blockbench master Keyframe.getFixed.
    getFixed(data_point = 0, return_quaternion = true) {
        if (this.channel === 'rotation') {
            const group = this.animator.getGroup ? this.animator.getGroup() : this.animator.group;
            const fix = group.mesh.fix_rotation;
            const use_quaternions = Format.per_animator_rotation_interpolation ? this.animator.quaternion_interpolation : Format.quaternion_interpolation;
            if (use_quaternions) {
                const euler = new THREE.Euler(
                    Math.degToRad(this.calc('x')),
                    Math.degToRad(this.calc('y')),
                    Math.degToRad(this.calc('z')),
                    Format.euler_order
                );
                const quat = new THREE.Quaternion().setFromEuler(fix);
                quat.multiply(new THREE.Quaternion().setFromEuler(euler));
                return return_quaternion ? quat : euler.setFromQuaternion(quat);
            }
            const euler2 = new THREE.Euler(
                (fix.x || 0) + Math.degToRad(this.calc('x')),
                (fix.y || 0) + Math.degToRad(this.calc('y')),
                (fix.z || 0) + Math.degToRad(this.calc('z')),
                Format.euler_order
            );
            return return_quaternion ? new THREE.Quaternion().setFromEuler(euler2) : euler2;
        }
        if (this.channel === 'position') {
            const fix = this.animator.group.mesh.fix_position;
            return new THREE.Vector3(fix.x + this.calc('x'), fix.y + this.calc('y'), fix.z + this.calc('z'));
        }
        return new THREE.Vector3(this.calc('x'), this.calc('y'), this.calc('z'));
    }
    remove() {
        const arr = this.animator && this.animator[this.channel];
        if (arr) { const i = arr.indexOf(this); if (i >= 0) arr.splice(i, 1); }
        return this;
    }
}
Keyframe.properties = {};

const CHANNELS = {
    position: { name: 'position', mutable: true, transform: true },
    rotation: { name: 'rotation', mutable: true, transform: true },
    scale: { name: 'scale', mutable: true, transform: true },
};

class GeneralAnimator {
    constructor(uuid, animation, element) {
        this.uuid = uuid;
        this.animation = animation;
        this.element = element;
        this.channels = CHANNELS;
        this.position = [];
        this.rotation = [];
        this.scale = [];
        this.muted = {};
    }
    get keyframes() {
        const arr = [];
        for (const channel in this.channels) if (this[channel] && this[channel].length) arr.push(...this[channel]);
        return arr;
    }
    createKeyframe(value, time, channel, undo, select) {
        if (!this[channel]) this[channel] = [];
        const kf = new Keyframe(Object.assign({ channel, time }, value || {}), null, this);
        this[channel].push(kf);
        kf.animator = this;
        return kf;
    }
    addToTimeline() { if (!Timeline.animators.includes(this)) Timeline.animators.push(this); return this; }
    getUndoCopy() {
        return {
            keyframes: this.keyframes.map(kf => ({
                channel: kf.channel, time: kf.time, x: kf.x, y: kf.y, z: kf.z,
                interpolation: kf.interpolation, ef_visual_rotation: kf.ef_visual_rotation,
                ef_key_space: kf.ef_key_space,
            })),
        };
    }
}

class BoneAnimator extends GeneralAnimator {
    constructor(uuid, animation, element) {
        super(uuid, animation, element);
        this.group = element;
        this.type = 'bone';
        this.quaternion_interpolation = false;
        this.rotation_global = false;
        this._name = element && element.name;
    }
    get name() { return this._name; }
    set name(v) { this._name = v; }
    getGroup() {
        if (!this.group) this.group = this.element;
        return this.group;
    }
    // Verbatim semantics of Blockbench master BoneAnimator.interpolate (linear keys, quaternion mode).
    interpolate(channel, allow_expression, axis) {
        const time = this.animation.time;
        let before = false, after = false, before_time = 0, after_time = 0, result = false;
        const epsilon = 1 / 1200;
        let use_quaternions = false;
        if (channel === 'rotation') {
            use_quaternions = Format.per_animator_rotation_interpolation ? this.quaternion_interpolation : Format.quaternion_interpolation;
            if (use_quaternions && this.getGroup) this.getGroup();
        }
        if (!(this[channel] instanceof Array)) return false;
        for (const keyframe of this[channel]) {
            const kf_time = keyframe.time;
            if (kf_time < time) {
                if (!before || kf_time > before_time) { before = keyframe; before_time = before.time; }
            } else if (!after || kf_time < after_time) { after = keyframe; after_time = after.time; }
        }
        const mapAxes = cb => ['x', 'y', 'z'].map(a => cb(a));
        if (before && Math.epsilon(before_time, time, epsilon)) result = before;
        else if (after && Math.epsilon(after_time, time, epsilon)) result = after;
        else if (before && before.interpolation === 'step') result = before;
        else if (before && !after) result = before;
        else if (after && !before) result = after;
        else if (before && after) {
            const alpha = Math.getLerp(before_time, after_time, time);
            if (use_quaternions) {
                const quat_before = before.getFixed(1, true);
                const quat_after = after.getFixed(0, true);
                const slerp = quat_before.slerp(quat_after, alpha);
                const euler = new THREE.Euler().setFromQuaternion(slerp, this.group.scene_object.rotation.order);
                const fix = this.group.scene_object.fix_rotation;
                euler.x -= fix.x; euler.y -= fix.y; euler.z -= fix.z;
                return ['x', 'y', 'z'].map(a => Math.radToDeg(euler[a]));
            }
            return mapAxes(a => before.getLerp(after, a, alpha));
        }
        if (result instanceof Keyframe) {
            if (use_quaternions) {
                const quat = result.getFixed(0, true);
                const fix = this.group.scene_object.fix_rotation;
                const euler = new THREE.Euler().setFromQuaternion(quat, fix.order);
                euler.x -= fix.x; euler.y -= fix.y; euler.z -= fix.z;
                return ['x', 'y', 'z'].map(a => Math.radToDeg(euler[a]));
            }
            return mapAxes(a => result.calc(a));
        }
        return false;
    }
    displayFrame() {}
}
BoneAnimator.prototype.channels = CHANNELS;
BoneAnimator.prototype.displayRotation = function () { return this; };
NullObject.animator = null;

class NullObjectAnimator extends BoneAnimator {}
NullObjectAnimator.prototype.channels = Object.assign({}, CHANNELS);

class Animator {
    static preview() {}
    static animations = [];
    static _last_values = {};
    static MolangParser = { parse: v => (typeof v === 'number' ? v : parseFloat(v) || 0), context: {} };
}
Animator.prototype.doRender = function () { return true; };

class Action {
    constructor(id, options = {}) {
        this.id = id;
        Object.assign(this, options);
        Action.actions[id] = this;
    }
    delete() { delete Action.actions[this.id]; }
}
Action.actions = {};
const MenuBar = { addAction() {}, menus: {} };
class Menu { constructor() { this.structure = []; } }
class MenuSeparator { constructor(id) { this.id = id; } }
class Dialog { constructor(id, opts) { Object.assign(this, opts); Dialog.instances[id] = this; } show() {} }
Dialog.instances = {};

// Minimal UI widget stubs for plugin setup code paths (never interacted with in tests).
class Toggle {
    constructor(id, opts = {}) { Object.assign(this, opts); this.id = id; this.value = false; }
    updateEnabledState() {}
    delete() {}
}
class NumSlider {
    constructor(id, opts = {}) { Object.assign(this, opts); this.id = id; this.value = opts.value === undefined ? 0 : opts.value; }
    get() { return this.value; }
    set(v) { this.value = v; }
    update() {}
    delete() {}
}
class Toolbar {
    constructor(id, opts = {}) { Object.assign(this, opts); this.id = id; Toolbar.all[id] = this; }
    delete() {}
}
Toolbar.all = {};
class Tool {
    constructor(id, opts = {}) { Object.assign(this, opts); this.id = id; Tool.all[id] = this; }
    delete() {}
}
Tool.all = {};
const Toolbox = { selected: null };
const Canvas = { updateView() {}, screenshots: {} };

const Blockbench = {
    Keyframe,
    Mesh,
    MeshFace,
    on() { return 1; },
    removeListener() {},
    dispatchEvent() {},
    hasFlag() { return false; },
    showMessageBox() {},
    showQuickMessage() {},
    textPrompt() {},
    read() {},
    isPluginInstalled() { return false; },
};
Blockbench.Keyframe = Keyframe;

const Codecs = { project: { on() { return { delete() {} }; } } };
const Modes = { edit: null, animate: { id: 'animate' }, options: { animate: { select() {} } } };
const BarItems = { rotation_space: { change() {} } };
const Undo = {
    initEdit() { return 1; }, finishEdit() {}, cancelEdit() {},
    initSelection() {}, finishSelection() {}, cancelSelection() {},
    current_save: null, current_selection_save: null,
};
const Transformer = { visible: false, hoverAxis: null, canvas: {}, updateSelection() {} };
const AnimationTransform = { onStart: null, onMove: null, onEnd: null, onCancel: null, updateGizmo: null };
const Preview = class Preview { raycast() {} };
const settings = { default_keyframe_interpolation: { value: 'linear' } };
const Vue = { nextTick: fn => fn && fn() };
const TickUpdates = {};

const documentStub = {
    addEventListener() {}, removeEventListener() {},
    createElement() { return { style: {}, appendChild() {}, setAttribute() {}, getContext() { return {}; } }; },
    body: { appendChild() {}, removeChild() {} },
};
const windowStub = { addEventListener() {}, removeEventListener() {} };

// ---- stub for the debug hook the plugin still ships (fetch to 127.0.0.1:7777) ----
const fetchStub = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) });

function loadPlugin(pluginPath) {
    const source = fs.readFileSync(pluginPath, 'utf8');
    const holder = { options: null };
    const Plugin = { register(id, opts) { holder.options = opts; return { id }; } };
    const sandbox = {
        Plugin,
        console,
        THREE,
        Format,
        Timeline,
        Project,
        Property,
        OutlinerNode,
        Group,
        Armature,
        ArmatureBone,
        Cube,
        Mesh,
        MeshFace,
        Locator,
        NullObject,
        Animation,
        Keyframe,
        GeneralAnimator,
        BoneAnimator,
        NullObjectAnimator,
        Animator,
        Action,
        MenuBar,
        Menu,
        MenuSeparator,
        Dialog,
        Toggle,
        NumSlider,
        Toolbar,
        Tool,
        Toolbox,
        Canvas,
        Blockbench,
        Codecs,
        Modes,
        BarItems,
        Undo,
        Transformer,
        AnimationTransform,
        Preview,
        settings,
        Vue,
        TickUpdates,
        document: documentStub,
        window: windowStub,
        fetch: fetchStub,
        setTimeout,
        clearTimeout,
        tl: key => key,
    };
    sandbox.Blockbench = Blockbench;
    Blockbench.Mesh = Mesh;
    Blockbench.MeshFace = MeshFace;
    ArmatureBone.animator = BoneAnimator;
    NullObject.animator = NullObjectAnimator;

    const ctx = vm.createContext(sandbox);
    // Blockbench extends the host Math object; mirror that inside the VM realm.
    vm.runInContext(`
        Math.radToDeg = r => r * 180 / Math.PI;
        Math.degToRad = d => d * Math.PI / 180;
        Math.clamp = (v, min, max) => Math.max(min, Math.min(max, v));
        Math.getLerp = (a, b, t) => (t - a) / (b - a);
        Math.epsilon = (a, b, e) => Math.abs(a - b) <= e;
        Math.roundTo = (v, p = 0) => Math.round(v * Math.pow(10, p)) / Math.pow(10, p);
        Math.lerp = (a, b, t) => a + (b - a) * t;
    `, ctx);
    vm.runInContext(source, ctx, { filename: pluginPath });
    return { ctx, sandbox, plugin: holder.options, source, THREE, Plugin };
}

module.exports = {
    THREE, Format, Timeline, Project, Property, OutlinerNode, Group, Armature, ArmatureBone, Cube,
    Mesh, MeshFace, NullObject, Animation, Keyframe, GeneralAnimator, BoneAnimator, NullObjectAnimator, Animator,
    Action, MenuBar, Blockbench, Codecs, Modes, BarItems, Undo, Preview, settings,
    loadPlugin, documentStub, windowStub,
};
