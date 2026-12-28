// The finch: a small bird of a few thousand feathers, drawn by three.js. tools/finch/grow.mjs worked out where every
// feather of its body grows; the wings, the tail and everything that moves are here.
// 1 unit is 20 units of the logo's drawing: the bird stands on y = 0, looks along x and is about 1.9 tall.
import { flank, normal, smooth, clamp, mix } from './shape.js?v=1d4c1a1e59';
import { Group, Mesh, BufferGeometry, InstancedBufferGeometry, InstancedBufferAttribute, BufferAttribute, ShaderMaterial, SphereGeometry, Vector3, Quaternion, Matrix4, Euler, Color, DynamicDrawUsage, DoubleSide } from './vendor/three-0.188.0/three.js';

const vec = (x, y, z) => new Vector3(x, y, z);

// The logo's ink with the products' colours shining in it; by night the light is cooler and catches its edges.
export const LOOKS = {
  day: { root: '#0a0b0f', tip: '#23262f', edge: '#6d7484', under: '#0b0c10', sun: '#fff3e2', sunPower: 1.55, sky: '#c4dcf3', ground: '#e7b98f', ambient: 0.62, rim: '#ffe6c7', rimPower: 0.75, shine: 1.0, eye: '#08090b', ring: '#fbf6ea', beak: '#fb7a1c', beakRoot: '#d8500a', feet: '#c65a24' },
  night: { root: '#0b0d14', tip: '#283048', edge: '#93a6d2', under: '#0b0d14', sun: '#f3efff', sunPower: 1.75, sky: '#8fb0f2', ground: '#4a4668', ambient: 0.72, rim: '#c3d6ff', rimPower: 3.2, shine: 1.7, eye: '#08090b', ring: '#fbf6ea', beak: '#ff8a2b', beakRoot: '#cf5a12', feet: '#d9743a' },
};
const SHINE = ['#12b3a0', '#1f7bff', '#6a5cff', '#ff3d58'];   // DocShift, AdPluck, PicShift, BubbleBoost

const LIGHT = /* glsl */`
  uniform vec3 uSun, uSunColor, uSky, uGround, uRimColor;
  uniform float uSunPower, uAmbient, uRimPower;
  vec3 lit(vec3 albedo, vec3 n, float open, float sun) {
    float day = clamp((dot(n, uSun) + 0.30) / 1.30, 0.0, 1.0);
    vec3 around = mix(uGround, uSky, n.y * 0.5 + 0.5) * uAmbient * mix(0.35, 1.0, open);
    return albedo * (around + uSunColor * uSunPower * day * day * sun);
  }`;

const FEATHER_VERTEX = /* glsl */`
  attribute vec3 iPos, iNor, iDir;
  attribute vec4 iSize;   // length, width, lift, curl
  attribute vec4 iMark;   // open to the sky, seen by the sun, random, kind (0 body, 1 wing or tail)
  uniform mat3 uHead; uniform vec3 uNeck, uTouch; uniform float uPuff, uTime, uBreath, uTouchPower, uWind;
  varying vec3 vNor, vDir, vSide, vEye; varying vec2 vUv; varying vec4 vMark; varying float vHeight;
  void main() {
    vec3 p = iPos, n = iNor, d = iDir;
    float body = 1.0 - iMark.w;
    p += n * uBreath * smoothstep(1.1, 0.5, p.y) * body;
    float w = smoothstep(0.90, 1.22, p.y) * body;            // the head turns, the neck follows in part
    p = mix(p, uHead * (p - uNeck) + uNeck, w); n = normalize(mix(n, uHead * n, w)); d = normalize(mix(d, uHead * d, w));
    float stir = sin(uTime * 2.1 + iPos.x * 5.0 + iPos.y * 3.0 + iMark.z * 6.0) * 0.5 + 0.5;
    float lift = iSize.z + (uPuff * (0.42 + 0.3 * iMark.z) + uWind * stir * 0.22) * body;
    vec3 off = p - uTouch; float touch = exp(-dot(off, off) * 9.0) * uTouchPower * body;
    lift += touch * 0.55; d = normalize(d + normalize(off - n * dot(off, n) + 1e-4) * touch * 0.8);
    p += n * uPuff * 0.045 * body;
    vec3 along = normalize(d * cos(lift) + n * sin(lift)), up = normalize(n * cos(lift) - d * sin(lift)), side = normalize(cross(up, along));
    float v = position.y, u = position.x, half_ = iSize.y * 0.5 * position.z;
    float curl = iSize.w * v * v;
    vec3 at = p + along * (v * iSize.x) + side * (u * half_) - up * (curl * iSize.x + u * u * half_ * 0.42);
    vec3 nor = normalize(up + along * curl * 2.0 + side * u * 0.62);
    vec4 eye = modelViewMatrix * vec4(at, 1.0);
    vNor = normalize(normalMatrix * nor); vDir = normalize(normalMatrix * along); vSide = normalize(normalMatrix * side);
    vEye = -eye.xyz; vUv = vec2(u, v); vMark = iMark; vHeight = iPos.y;
    gl_Position = projectionMatrix * eye;
  }`;
const FEATHER_FRAGMENT = /* glsl */`
  precision highp float;
  uniform vec3 uRoot, uTip, uEdge, uShine[4]; uniform float uShinePower;
  varying vec3 vNor, vDir, vSide, vEye; varying vec2 vUv; varying vec4 vMark; varying float vHeight;
  ${LIGHT}
  vec3 hue(float t) { t = clamp(t, 0.0, 0.999) * 3.0; return t < 1.0 ? mix(uShine[0], uShine[1], t) : t < 2.0 ? mix(uShine[1], uShine[2], t - 1.0) : mix(uShine[2], uShine[3], t - 2.0); }
  void main() {
    float u = vUv.x, v = vUv.y, a = abs(u), quill = vMark.w;
    vec3 n = normalize(vNor), e = normalize(vEye); if (dot(n, e) < 0.0) n = -n;
    // Barbs: fine lines from the shaft outwards, towards the tip.
    float line = sin((v * mix(26.0, 60.0, quill) + a * mix(5.0, 9.0, quill)) * 3.14159 + vMark.z * 6.0);
    vec3 barb = normalize(vSide * sign(u) + vDir * 0.8);
    n = normalize(n + vDir * line * 0.10);
    float shaft = smoothstep(0.10, 0.02, a) * smoothstep(1.0, 0.7, v);
    vec3 albedo = mix(uRoot, uTip, smoothstep(0.15, 0.95, v) * (0.75 + 0.35 * vMark.z));
    albedo = mix(albedo, uEdge, (shaft * 0.10 + smoothstep(0.80, 0.98, a) * 0.16 * quill + smoothstep(0.90, 1.0, v) * 0.10));
    albedo *= 0.92 + 0.08 * line;
    float shade = mix(0.42, 1.0, smoothstep(0.05, 0.75, v));   // the root lies under the feathers above it
    vec3 color = lit(albedo, n, vMark.x * shade, vMark.y * shade);
    // The sheen runs across the barbs, and its colour turns with the angle: the four products' colours.
    vec3 h = normalize(uSun + e); float th = dot(barb, h), gloss = pow(sqrt(max(0.0, 1.0 - th * th)), 26.0) * smoothstep(-0.1, 0.5, dot(n, uSun));
    float facing = max(dot(n, e), 0.0);
    vec3 tint = hue(0.06 + (1.0 - facing) * 0.62 + (vHeight - 0.7) * 0.22 + (vMark.z - 0.5) * 0.16);
    color += tint * uShinePower * (gloss * 0.42 + pow(1.0 - facing, 2.0) * 0.20 + 0.055) * shade * vMark.x * mix(0.35, 1.0, vMark.y);
    float rim = pow(1.0 - facing, 3.0) * smoothstep(-0.2, 0.7, n.y + n.x * -0.3);
    color += uRimColor * uRimPower * rim * 0.32 * shade * vMark.x;
    gl_FragColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
  }`;
const SOLID_VERTEX = /* glsl */`
  attribute vec3 color; varying vec3 vNor, vEye, vColor;
  void main() { vec4 eye = modelViewMatrix * vec4(position, 1.0); vNor = normalize(normalMatrix * normal); vEye = -eye.xyz; vColor = color; gl_Position = projectionMatrix * eye; }`;
const SOLID_FRAGMENT = /* glsl */`
  precision highp float; varying vec3 vNor, vEye, vColor; uniform float uGloss; ${LIGHT}
  void main() {
    vec3 n = normalize(vNor), e = normalize(vEye); if (dot(n, e) < 0.0) n = -n;
    vec3 h = normalize(uSun + e); float s = max(dot(n, h), 0.0), edge = pow(1.0 - max(dot(n, e), 0.0), 3.0);
    vec3 color = lit(vColor, n, 1.0, 1.0) + uSunColor * (pow(s, 90.0) * 1.1 + pow(s, 14.0) * 0.12) * uGloss + uSky * edge * 0.16 * uGloss;
    gl_FragColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
  }`;

// One feather: `rows` steps from root to tip, three points across; z holds how wide it is at that height.
function blade(rows, blunt) {
  const at = [], index = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows, tip = clamp((v - blunt) / (1 - blunt)), wide = v < blunt ? mix(0.42, 1, Math.sin(v / blunt * Math.PI / 2)) : Math.sqrt(Math.max(0.012, 1 - tip * tip * 0.99));
    for (const u of [-1, 0, 1]) at.push(u, v, wide);
    if (r) for (const c of [0, 1]) { const a = (r - 1) * 3 + c, b = a + 3; index.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.setIndex(index); return g;
}
const instanced = (array, size, moving) => { const a = new InstancedBufferAttribute(array, size); if (moving) a.setUsage(DynamicDrawUsage); return a; };

// The wings and the tail: every quill knows its place in the folded wing (against the flank) and in the open one.
const SHOULDER = vec(0.06, 0.98, 0.34), SPINE = vec(0.59, 0.81, 0).normalize(), DORSAL = vec(-0.81, 0.59, 0).normalize();
function quills() {
  const list = [];
  const foldedAt = (a, b, layer) => { const x = 0.24 - 0.70 * a + 0.70 * b, y = 1.03 - 0.71 * a - 0.69 * b, z = flank(x, y); const n = vec(...normal(x, y, z)); if (n.z < 0.35) n.set(n.x, n.y, 0.55).normalize(); return [vec(x, y, z).addScaledVector(n, layer), n]; };
  const down = vec(-0.70, -0.71, -0.10).normalize();
  // s: along the open wing from the shoulder, c: behind its front edge; angle: how far the feather points back (90 = straight back).
  const add = (a, b, layer, turn, s, c, angle, length, width, open) => {
    const [folded, n] = foldedAt(a, b, layer), dirF = down.clone().applyAxisAngle(n, turn);
    dirF.addScaledVector(n, -dirF.dot(n)).normalize();
    const r = angle * Math.PI / 180, dirO = vec(0, 0, Math.cos(r)).addScaledVector(SPINE, -Math.sin(r)).normalize();
    const at = SHOULDER.clone().add(vec(0, 0, s)).addScaledVector(SPINE, -c).addScaledVector(DORSAL, open);
    const nor = DORSAL.clone().addScaledVector(vec(0, 0, 1), 0.10).normalize();
    list.push({ folded, dirF, norF: n, at, dirO, norO: nor, length, width, s, rand: (list.length * 0.618) % 1, lift: 0.03, curl: 0.10 });
  };
  const row = (n, fn) => { for (let i = 0; i < n; i++) fn(n > 1 ? i / (n - 1) : 0, i); };
  // Joints of the open wing: elbow, wrist, hand.
  const arm = t => t < 0.45 ? [mix(0, 0.38, t / 0.45), mix(0, 0.10, t / 0.45)] : [mix(0.38, 0.76, (t - 0.45) / 0.55), mix(0.10, -0.12, (t - 0.45) / 0.55)];
  const hand = t => [mix(0.76, 1.02, t), mix(-0.12, 0.00, t)];
  row(9, t => { const [s, c] = hand(t); add(mix(0.52, 0.60, t), mix(0.17, 0.25, t), mix(0.036, 0.022, t), mix(0.05, -0.02, t), s, c, mix(74, 12, t), mix(0.66, 0.92, Math.sin(t * 2.4)), 0.125, -0.012 * t); });
  row(8, t => { const [s, c] = arm(mix(0.40, 1, t)); add(mix(0.46, 0.50, t), mix(-0.13, 0.15, t), mix(0.062, 0.040, t), mix(-0.05, 0.05, t), s, c, mix(97, 78, t), mix(0.50, 0.60, t), 0.15, 0.004); });
  row(3, t => { const [s, c] = arm(mix(0.05, 0.36, t)); add(mix(0.42, 0.46, t), mix(-0.22, -0.13, t), 0.068, -0.08, s, c, 98, 0.44, 0.15, 0.008); });
  row(13, t => { const [s, c] = t < 0.6 ? arm(mix(0.1, 1, t / 0.6)) : hand((t - 0.6) / 0.4); add(mix(0.30, 0.42, t), mix(-0.22, 0.20, t), mix(0.078, 0.052, t), mix(-0.06, 0.05, t), s, c - 0.01, mix(97, 30, t * t), 0.27, 0.10, 0.018); });
  row(12, t => { const [s, c] = t < 0.7 ? arm(mix(0.05, 1, t / 0.7)) : hand((t - 0.7) / 0.3 * 0.8); add(mix(0.17, 0.28, t), mix(-0.23, 0.19, t), mix(0.088, 0.062, t), mix(-0.08, 0.06, t), s, c - 0.02, mix(96, 40, t * t), 0.18, 0.09, 0.028); });
  for (let k = 0; k < 3; k++) row(11, t => { const [s, c] = t < 0.75 ? arm(mix(0.02, 1, t / 0.75)) : hand((t - 0.75) / 0.25 * 0.7); add(mix(0.10, 0.19, t) - k * 0.07, mix(-0.22, 0.17, t), 0.090 + k * 0.004, mix(-0.10, 0.06, t), s, c - 0.03 - k * 0.012, mix(94, 48, t * t), 0.125, 0.082, 0.036 + k * 0.006); });
  return list;
}
const TAIL_ROOT = vec(-0.60, 0.29, 0), TAIL_WAY = vec(-0.72, -0.69, 0).normalize(), TAIL_UP = vec(-0.69, 0.72, 0).normalize();

export class Finch {
  constructor(feathers) {
    this.group = new Group(); this.tilt = new Group(); this.group.add(this.tilt);
    const light = { uSun: { value: vec(0.42, 0.72, 0.55).normalize() }, uSunColor: { value: new Color() }, uSky: { value: new Color() }, uGround: { value: new Color() }, uRimColor: { value: new Color() }, uSunPower: { value: 1 }, uAmbient: { value: 1 }, uRimPower: { value: 1 } };
    this.uniforms = { ...light, uRoot: { value: new Color() }, uTip: { value: new Color() }, uEdge: { value: new Color() }, uShine: { value: SHINE.map(c => new Color(c)) }, uShinePower: { value: 1 },
      uHead: { value: new Matrix4() }, uNeck: { value: vec(0.10, 1.04, 0) }, uTouch: { value: vec(9, 9, 9) }, uTouchPower: { value: 0 }, uPuff: { value: 0 }, uBreath: { value: 0 }, uWind: { value: 0.25 }, uTime: { value: 0 } };
    this.uniforms.uHead.value = { elements: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), isMatrix3: true };
    this.skin = new ShaderMaterial({ uniforms: this.uniforms, vertexShader: FEATHER_VERTEX, fragmentShader: FEATHER_FRAGMENT, side: DoubleSide });
    this.solid = new ShaderMaterial({ uniforms: { ...light, uGloss: { value: 1 } }, vertexShader: SOLID_VERTEX, fragmentShader: SOLID_FRAGMENT, side: DoubleSide });
    this.dull = new ShaderMaterial({ uniforms: { ...light, uGloss: { value: 0.05 } }, vertexShader: SOLID_VERTEX, fragmentShader: SOLID_FRAGMENT });

    const coat = blade(5, 0.58); coat.instanceCount = feathers.count;
    coat.setAttribute('iPos', instanced(feathers.pos, 3)); coat.setAttribute('iNor', instanced(feathers.nor, 3)); coat.setAttribute('iDir', instanced(feathers.dir, 3));
    coat.setAttribute('iSize', instanced(feathers.size, 4)); coat.setAttribute('iMark', instanced(feathers.mark, 4));
    this.coat = this.mesh(coat, this.skin);

    this.wing = quills(); const n = this.wing.length * 2 + 12;
    const long = blade(9, 0.74); long.instanceCount = n;
    const size = new Float32Array(n * 4), mark = new Float32Array(n * 4);
    this.quillPos = instanced(new Float32Array(n * 3), 3, true); this.quillNor = instanced(new Float32Array(n * 3), 3, true); this.quillDir = instanced(new Float32Array(n * 3), 3, true);
    for (let i = 0; i < n; i++) {
      const q = this.wing[i % this.wing.length], tail = i >= this.wing.length * 2, k = i - this.wing.length * 2;
      size.set(tail ? [0.60 + Math.abs(k - 5.5) * 0.026, 0.15, 0.02, 0.04] : [q.length, q.width, q.lift, q.curl], i * 4);
      mark.set([1, 1, tail ? 0.5 : q.rand, 1], i * 4);
    }
    long.setAttribute('iPos', this.quillPos); long.setAttribute('iNor', this.quillNor); long.setAttribute('iDir', this.quillDir);
    long.setAttribute('iSize', instanced(size, 4)); long.setAttribute('iMark', instanced(mark, 4));
    this.mesh(long, this.skin);

    this.head = new Group(); this.tilt.add(this.head); this.head.position.copy(this.uniforms.uNeck.value);
    this.colored = [];
    this.buildHead(); this.buildFeet(); this.buildCore();
    this.look('day'); this.pose = { open: 0, flap: 0, lag: 0, fan: 0, tail: 0 }; this.quillsAt(this.pose);
  }
  mesh(geometry, material, parent = this.tilt) { const m = new Mesh(geometry, material); m.frustumCulled = false; parent.add(m); return m; }
  // A plain part in one or two colours of the look: `paint(name)` is asked again whenever the look changes.
  paint(mesh, colorOf) { const n = mesh.geometry.attributes.position.count; mesh.geometry.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3)); this.colored.push([mesh, colorOf]); return mesh; }

  buildCore() {   // what shows between the feathers
    const neck = this.uniforms.uNeck.value, skull = this.paint(this.mesh(new SphereGeometry(1, 28, 20), this.dull, this.head), look => look.under);
    skull.position.set(0.17 - neck.x, 1.35 - neck.y, 0); skull.scale.set(0.455, 0.44, 0.405);
    const parts = [[0.13, 0.96, 0.40, 0.40, 0.37], [0.21, 0.62, 0.44, 0.46, 0.43], [0.04, 0.45, 0.50, 0.38, 0.43], [-0.13, 0.70, 0.38, 0.52, 0.37]];
    for (const [x, y, a, b, c] of parts) { const m = this.paint(this.mesh(new SphereGeometry(1, 28, 20), this.dull), look => look.under); m.position.set(x, y, 0); m.scale.set(a, b, c); }
  }
  buildHead() {
    const neck = this.uniforms.uNeck.value, put = (mesh, x, y, z) => { mesh.position.set(x - neck.x, y - neck.y, z - neck.z); return mesh; };
    // The bill: two half cones, the upper one arched, with a thin dark gap between them.
    const half = (sign, height, width, arch) => {
      const at = [], index = [], rows = 14, cols = 12;
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
        const t = r / rows, taper = 1 - Math.pow(t, arch), f = c / cols * Math.PI;
        at.push(0.60 * t, sign * Math.sin(f) * height * taper - 0.035 * t * t * (sign > 0 ? 1.3 : 0.4), Math.cos(f) * width * (1 - Math.pow(t, 1.25)));
        if (r && c) { const a = (r - 1) * (cols + 1) + c - 1, b = a + cols + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
      }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.setIndex(index); g.computeVertexNormals(); return g;
    };
    const shade = (look, x, y, z, geometry) => { const t = clamp(x / 0.5); return new Color(look.beakRoot).lerp(new Color(look.beak), smooth(0.05, 0.55, t)); };
    this.upper = this.paint(put(this.mesh(half(1, 0.245, 0.215, 1.45), this.solid, this.head), 0.50, 1.325, 0), shade);
    this.lower = this.paint(put(this.mesh(half(-1, 0.185, 0.195, 1.25), this.solid, this.head), 0.50, 1.316, 0), shade); this.lower.scale.x = 0.93;
    this.eyes = [];
    for (const side of [1, -1]) {
      const x = 0.375, y = 1.44, z = flank(x, y), eye = new Group(); eye.position.set(x - neck.x, y - neck.y, side * (z - 0.012)); eye.rotation.y = side * 0.42; eye.rotation.x = side * -0.16; this.head.add(eye);
      const ball = this.paint(this.mesh(new SphereGeometry(0.086, 28, 20), this.solid, eye), look => look.eye); ball.scale.z = 0.66;
      const ring = this.paint(this.mesh(new SphereGeometry(0.101, 28, 16), this.dull, eye), look => look.ring); ring.scale.z = 0.34; ring.position.z = side * -0.014;
      this.eyes.push(eye);
    }
  }
  buildFeet() {
    this.feet = [];
    const tube = (points, radius) => {
      const at = [], index = [], around = 7, steps = 10, p = vec(0, 0, 0), q = vec(0, 0, 0), dir = vec(0, 0, 0), a = vec(0, 0, 0), b = vec(0, 0, 0);
      const bez = (t, out) => out.set(0, 0, 0).addScaledVector(points[0], (1 - t) ** 2).addScaledVector(points[1], 2 * t * (1 - t)).addScaledVector(points[2], t * t);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps; bez(t, p); bez(Math.min(1, t + 0.02), q); dir.copy(q).sub(bez(Math.max(0, t - 0.02), b)).normalize(); a.set(0, 1, 0).cross(dir); if (a.lengthSq() < 1e-4) a.set(1, 0, 0); a.normalize(); b.copy(dir).cross(a);
        const r = radius * (t > 0.78 ? mix(1, 0.12, (t - 0.78) / 0.22) : 1);
        for (let k = 0; k <= around; k++) { const f = k / around * Math.PI * 2; at.push(p.x + (a.x * Math.cos(f) + b.x * Math.sin(f)) * r, p.y + (a.y * Math.cos(f) + b.y * Math.sin(f)) * r, p.z + (a.z * Math.cos(f) + b.z * Math.sin(f)) * r); if (s && k) { const i = (s - 1) * (around + 1) + k - 1, j = i + around + 1; index.push(i, i + 1, j, i + 1, j + 1, j); } }
      }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.setIndex(index); g.computeVertexNormals(); return g;
    };
    for (const side of [1, -1]) {
      const foot = new Group(); foot.position.set(0.10, 0, side * 0.17); this.tilt.add(foot);
      const add = (points, r) => this.paint(this.mesh(tube(points.map(p => vec(...p)), r), this.solid, foot), look => look.feet);
      add([[0, 0.05, 0], [0.12, 0.06, 0.01], [0.25, -0.025, 0.015]], 0.026); add([[0, 0.05, 0], [0.10, 0.06, 0.07], [0.20, -0.025, 0.115]], 0.024); add([[0, 0.05, 0], [0.10, 0.06, -0.07], [0.20, -0.025, -0.105]], 0.024); add([[0, 0.05, 0], [-0.07, 0.05, 0], [-0.14, -0.02, 0]], 0.022);
      add([[0, 0.05, 0], [-0.03, 0.18, 0], [-0.09, 0.34, side * -0.02]], 0.026); this.feet.push(foot);
    }
  }
  look(name) {
    const look = typeof name === 'string' ? LOOKS[name] : name, u = this.uniforms;
    u.uRoot.value.set(look.root); u.uTip.value.set(look.tip); u.uEdge.value.set(look.edge); u.uSunColor.value.set(look.sun); u.uSky.value.set(look.sky); u.uGround.value.set(look.ground); u.uRimColor.value.set(look.rim);
    u.uSunPower.value = look.sunPower; u.uAmbient.value = look.ambient; u.uRimPower.value = look.rimPower; u.uShinePower.value = look.shine;
    for (const [mesh, colorOf] of this.colored) {
      const at = mesh.geometry.attributes.position, colors = mesh.geometry.attributes.color;
      for (let i = 0; i < at.count; i++) { const c = new Color(colorOf(look, at.getX(i), at.getY(i), at.getZ(i))); colors.setXYZ(i, c.r, c.g, c.b); }
      colors.needsUpdate = true;
    }
  }
  // open: 0 folded … 1 spread; flap: angle of the wings; lag: how far their tips trail; fan: the tail's spread; tail: its angle.
  quillsAt({ open, flap, lag, fan, tail }) {
    const p = vec(0, 0, 0), n = vec(0, 0, 0), d = vec(0, 0, 0), turn = new Quaternion(), half = this.wing.length;
    const put = (i, side) => { this.quillPos.setXYZ(i, p.x, p.y, p.z * side); this.quillNor.setXYZ(i, n.x, n.y, n.z * side); this.quillDir.setXYZ(i, d.x, d.y, d.z * side); };
    this.wing.forEach((q, i) => {
      const o = smooth(0, 1, clamp(open * 1.25 - 0.25 * (1 - q.s)));
      p.copy(q.at).sub(SHOULDER); n.copy(q.norO); d.copy(q.dirO);
      turn.setFromAxisAngle(SPINE, -(flap - lag * q.s * q.s)); p.applyQuaternion(turn).add(SHOULDER); n.applyQuaternion(turn); d.applyQuaternion(turn);
      const bow = Math.sin(o * Math.PI) * 0.10;
      p.lerpVectors(q.folded, p, o); p.z += bow; n.lerpVectors(q.norF, n, o).normalize(); d.lerpVectors(q.dirF, d, o).normalize();
      put(i, 1); put(i + half, -1);
    });
    for (let k = 0; k < 12; k++) {
      const side = (k - 5.5) / 5.5, angle = side * (0.11 + fan * 0.62);
      turn.setFromAxisAngle(vec(0, 0, 1), tail); const way = TAIL_WAY.clone().applyQuaternion(turn), up = TAIL_UP.clone().applyQuaternion(turn);
      const drop = Math.abs(side) * (0.10 + fan * 0.05);
      d.copy(way).multiplyScalar(Math.cos(angle)).add(vec(0, 0, Math.sin(angle))).addScaledVector(up, -drop * 0.9).normalize(); n.copy(up).addScaledVector(vec(0, 0, 1), side * 1.25 * (1 - fan * 0.7)).normalize();
      p.copy(TAIL_ROOT).addScaledVector(vec(0, 0, 1), side * 0.075).addScaledVector(up, 0.045 - drop + (k % 2) * 0.004); put(half * 2 + k, 1);
    }
    this.quillPos.needsUpdate = this.quillNor.needsUpdate = this.quillDir.needsUpdate = true;
  }
  turnHead(yaw, pitch, roll) {
    this.head.rotation.set(roll, yaw, pitch, 'YZX'); this.head.updateMatrix();
    const m = this.head.matrix.elements, h = this.uniforms.uHead.value.elements; h[0] = m[0]; h[1] = m[1]; h[2] = m[2]; h[3] = m[4]; h[4] = m[5]; h[5] = m[6]; h[6] = m[8]; h[7] = m[9]; h[8] = m[10];
  }
  blink(closed) { for (const eye of this.eyes) eye.scale.y = mix(1, 0.06, closed); }
  gape(open) { this.lower.rotation.z = -open * 0.32; this.upper.rotation.z = open * 0.05; }
}

// The coat's bytes (tools/finch/grow.mjs) as the arrays the graphics card reads.
export function unpack(buffer) {
  const n = Math.floor(buffer.byteLength / 18), d = new DataView(buffer), out = { count: n, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), dir: new Float32Array(n * 3), size: new Float32Array(n * 4), mark: new Float32Array(n * 4) };
  for (let i = 0; i < n; i++) {
    const o = i * 18, u = k => d.getUint8(o + 12 + k) / 255;
    for (let k = 0; k < 3; k++) { out.pos[i * 3 + k] = d.getInt16(o + k * 2, true) / 12000; out.nor[i * 3 + k] = d.getInt8(o + 6 + k) / 127; out.dir[i * 3 + k] = d.getInt8(o + 9 + k) / 127; }
    out.size.set([u(0) * 0.4, u(1) * 0.3, u(2), 0.22], i * 4); out.mark.set([u(3), u(4), u(5), 0], i * 4);
  }
  return out;
}
