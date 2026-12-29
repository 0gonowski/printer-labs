// The interactive finch. Coordinates are in perch units, +x towards the bill, +y up.
import { PARTS, BEAK, EYE, TAIL_TIP, flank, normal, smooth, clamp, mix } from './shape.js?v=7bccd72c3a';
import { materials, LOOKS } from './materials.js?v=7bccd72c3a';
import { Group, Mesh, BufferGeometry, InstancedBufferGeometry, InstancedBufferAttribute, BufferAttribute, SphereGeometry, Vector3, Quaternion, Color, DynamicDrawUsage } from './vendor/three-0.188.0/three.js';

const vec = (x, y, z) => new Vector3(x, y, z);
const color = hex => new Color(hex);

// Pigment belongs to the feather, independent of the light and of the pose. A dark stripe through
// the eye, blue cap and bib, pale belly and warm flanks keep the silhouette legible at tab size.
function plumage(x, y, z, seed) {
  const noise = (seed - 0.5) * 0.017;
  const h = y + noise;
  const mantle = color('#12355c').lerp(color('#146dc2'), smooth(0.52, 1.28, h));
  const breast = color('#ffeed0').lerp(color('#f8fcff'), smooth(0.24, 0.70, x));
  breast.lerp(color('#dc9561'), smooth(0.24, 0.53, Math.abs(z)) * (1 - smooth(0.05, 0.47, x)));
  breast.lerp(color('#72c9e6'), smooth(0.63, 1.05, h - 0.08 * x));
  breast.lerp(color('#087eae'), smooth(0.81, 1.11, h));
  const bib = smooth(-0.15, 0.05, x - 1.14 * (h - 0.71));
  const body = mantle.lerp(breast, bib);
  const cap = color('#0a407b').lerp(color('#147bc8'), smooth(1.43, 1.79, h));
  const cheek = smooth(0.05, 0.31, x) * (1 - smooth(1.23, 1.43, h));
  cap.lerp(color('#119bbb'), cheek);
  const eyeLine = h - EYE[1] + 0.105 * (x - EYE[0]);
  const brow = smooth(0.067, 0.121, eyeLine) * (1 - smooth(0.118, 0.192, eyeLine));
  cap.lerp(color('#36c8ff'), brow * smooth(0.04, 0.48, x) * 0.74);
  const mask = 1 - smooth(0.048, 0.146, Math.abs(eyeLine) + Math.max(0, 0.40 - x) * 0.39);
  cap.lerp(color('#06142c'), mask * smooth(0.05, 0.29, x));
  return body.lerp(cap, smooth(1.075, 1.255, h));
}

// A vane, instanced once per feather. The outer columns taper round the tip.
function blade(rows, blunt, down = false) {
  const at = [], index = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows, tip = clamp((v - blunt) / (1 - blunt));
    const wide = v < blunt ? mix(0.52, 1, Math.sin(v / blunt * Math.PI / 2)) : Math.sqrt(1 - tip * tip * 0.99);
    for (const u of [-1, 0, 1]) at.push(u, v, wide);
    if (r) for (const c of [0, 1]) { const a = (r - 1) * 3 + c, b = a + 3; index.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  if (down) {
    // Four fine, tapered groups of barbs break up the contour, especially in rim light.
    // Negative width identifies their free ends in the vertex shader.
    for (const u of [-0.76, -0.19, 0.26, 0.68]) {
      const first = at.length / 3;
      at.push(u - 0.14, 0.43, -1, u + 0.14, 0.43, -1, u, 1.0, -0.74);
      index.push(first, first + 1, first + 2);
    }
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(index);
  return g;
}

function feathers(mesh, data, moving = false) {
  mesh.instanceCount = data.mark.length / 4;
  for (const [name, array] of Object.entries(data)) {
    const attr = new InstancedBufferAttribute(array, array.length / mesh.instanceCount);
    if (moving && name !== 'mark' && name !== 'tint') attr.setUsage(DynamicDrawUsage);
    mesh.setAttribute('i' + name[0].toUpperCase() + name.slice(1), attr);
  }
  return mesh;
}

const SPINE = vec(0.83, 0.56, 0).normalize(), DORSAL = vec(-SPINE.y, SPINE.x, 0);
const SHOULDER = vec(0.15, 1.075, 0.32), SIDE = vec(0, 0, 1);
const TAIL_ROOT = vec(-0.635, 0.626, 0), TAIL_WAY = vec(...TAIL_TIP).sub(TAIL_ROOT).normalize();
const TAIL_UP = vec(TAIL_WAY.y, -TAIL_WAY.x, 0);

// The leading edge is a chain measured out from the shoulder. Each joint has its own
// elevation, sweep (positive aft) and pitch of the feather bed. The two sides share
// these frames; roll of the trunk banks the bird as a unit.
const SPAN = [0, 0.36, 0.78, 1.22, 2.10]; // shoulder, elbow, wrist, hand, longest primary
function binding([span, aft, height]) {
  const i = span < SPAN[1] ? 0 : span < SPAN[2] ? 1 : span < SPAN[3] ? 2 : 3;
  return { i, t: (span - SPAN[i]) / (SPAN[i + 1] - SPAN[i]), aft, height };
}

class Wing {
  constructor() {
    this.joints = SPAN.map(() => ({ at: vec(), aft: vec(), up: vec() }));
    this.radial = vec();
  }
  joint(i, angle, sweep, twist) {
    const { at, aft, up } = this.joints[i];
    const radial = this.radial.copy(SIDE).multiplyScalar(Math.cos(angle)).addScaledVector(DORSAL, Math.sin(angle));
    if (i === 0) at.copy(SHOULDER);
    else {
      const length = SPAN[i] - SPAN[i - 1];
      at.copy(this.joints[i - 1].at).addScaledVector(radial, length * Math.cos(sweep))
        .addScaledVector(SPINE, -length * Math.sin(sweep));
    }
    // Rotate the trailing edge about the span. Keep the secondaries together at the elbow.
    up.copy(DORSAL).multiplyScalar(Math.cos(angle)).addScaledVector(SIDE, -Math.sin(angle));
    const yaw = i < 2 ? 0 : sweep * (i === 2 ? 0.22 : 0.73);
    aft.copy(SPINE).multiplyScalar(-Math.cos(yaw)).addScaledVector(radial, -Math.sin(yaw));
    const c = Math.cos(twist), s = Math.sin(twist);
    radial.copy(aft);
    aft.multiplyScalar(c).addScaledVector(up, -s);
    up.multiplyScalar(c).addScaledVector(radial, s);
  }
  pose({ shoulder, forearm, hand, tip, flex, sweep, twist }) {
    this.joint(0, shoulder, 0, twist * 0.15);
    this.joint(1, shoulder, 0.48 * flex + sweep, twist * 0.35);
    this.joint(2, forearm, -0.46 * flex + sweep, twist * 0.60);
    this.joint(3, hand, 0.65 * flex + sweep, twist);
    this.joint(4, tip, 0.97 * flex + sweep, twist * 1.21);
  }
  // Sample the same articulated surface for the root and tip of every quill. Primaries
  // span multiple joints, so their tips can keep moving as the wrist reverses.
  sample(out, { i, t, aft, height }, normal) {
    const a = this.joints[i], b = this.joints[i + 1];
    out.lerpVectors(a.at, b.at, t)
      .addScaledVector(a.aft, aft * (1 - t)).addScaledVector(b.aft, aft * t)
      .addScaledVector(a.up, height * (1 - t)).addScaledVector(b.up, height * t);
    if (normal) normal.lerpVectors(a.up, b.up, t);
  }
}

// Match the root AND the tip of each flight feather between the flank and the spread wing.
// On the spread wing, coordinates run out from the shoulder and aft from the leading edge.
function quills() {
  const list = [];
  const row = (count, kind, colorAt, at) => {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const [root, tip, arm, end, width, arc] = at(t);
      const s = arm[0];
      const nor = vec(-0.20, (0.5 - t) * 0.75, 1).normalize();
      list.push({ root: vec(...root), tip: vec(...tip), nor, arm: binding(arm), end: binding(end),
        width, arc, kind, tint: colorAt(t), s, seed: (list.length * 0.618) % 1 });
    }
  };
  // Primaries on the hand. The outer vanes are swept back together when perched.
  row(9, 1, t => color('#112947').lerp(color('#0b1830'), t), t => [
    [-0.42 + 0.19 * t, 0.818 - 0.21 * t, 0.46 - 0.025 * t],
    [-1.025 - 0.255 * Math.sin(t * 2.2), 0.626 - 0.229 * t, 0.213 - 0.088 * t],
    [0.78 + 0.41 * t, -0.13 + 0.11 * t, -0.022 * t],
    [0.92 + 1.18 * Math.sin(1.53 * t), 0.68 - 0.55 * t * t, -0.052 - t * 0.035],
    0.176, 0.21,
  ]);
  // Secondaries on the forearm and the inner, shorter tertials.
  row(10, 1, t => color('#224d76').lerp(color('#142943'), t), t => [
    [-0.38 + 0.26 * t, 1.042 - 0.38 * t, 0.362 + 0.132 * Math.sin(t * 2.1)],
    [-0.94 - 0.16 * Math.sin(t * 2.69), 0.707 - 0.284 * t, 0.214 + 0.095 * Math.sin(t * 2.04)],
    [0.035 + 0.745 * t, 0.09 * Math.sin(t * 4.1) - 0.05 * t, 0.004],
    [0.025 + 0.88 * t, 0.65 + 0.26 * Math.sin(t * 3.1), -0.047],
    0.175, 0.25,
  ]);
  // Cross sections of the folded wing from the trailing edge back up to the shoulder.
  // Each row overlaps the roots of the next. The pale tips line up into two wing bars.
  const bow = [
    [-0.846, 0.80, 0.21, -0.43, 0.49, 0.364],
    [-0.670, 0.91, 0.28, -0.23, 0.54, 0.41],
    [-0.508, 1.00, 0.34, -0.076, 0.59, 0.445],
    [-0.383, 1.09, 0.369, 0.075, 0.66, 0.471],
    [-0.241, 1.145, 0.378, 0.17, 0.74, 0.495],
    [-0.151, 1.19, 0.346, 0.25, 0.81, 0.45],
    [-0.018, 1.20, 0.285, 0.29, 0.90, 0.405],
  ];
  const section = (k, t) => {
    const [x, y, z, x1, y1, z1] = bow[k], arc = Math.sin(t * Math.PI);
    return [mix(x, x1, t) - 0.032 * arc, mix(y, y1, t) - 0.028 * arc,
      mix(z, z1, t) + (0.123 + 0.033 * Math.sin(0.61 * k)) * arc];
  };
  const blues = ['#13294d', '#184780', '#0d396e', '#125497', '#1165a1'];
  blues.forEach((blue, k) => row(14 - k, k === 0 || k === 2 ? 2 : 3,
    t => color(blue).lerp(color('#101c3b'), 0.28 * t), t => {
      const s = t * (1.13 - k * 0.065), c = 0.10 * Math.sin(s * 5.6) - 0.049 * k;
      const reach = 0.44 - k * 0.071;
      const start = section(k + 2, t);
      start[2] -= 0.078;
      return [start, section(k, t), [s, c, 0.023 + k * 0.011],
        [s + 0.37 * reach * t, c + reach, 0.021 + k * 0.012],
        k < 2 ? 0.138 : 0.115, 0.24];
    }));
  // A shorter, softer lining sits on the underside of the open wing, over the quill roots.
  for (let k = 0; k < 2; k++) row(14, 3, t => color(k ? '#567fa3' : '#9aafbe').lerp(color('#153861'), t * 0.73), t => {
    const s = t * (1.14 - k * 0.13), c = 0.10 * Math.sin(s * 5.6) - 0.09 - k * 0.08;
    const root = section(k + 3, t), tip = section(k + 1, t);
    root[2] *= 0.60; tip[2] *= 0.60;
    return [root, tip, [s, c, -0.045 - k * 0.02], [s + 0.13 * t, c + 0.45 - k * 0.14, -0.072 - k * 0.02], 0.155, 0];
  });
  return list;
}

function surface(rows, cols, point) {
  const at = [], indices = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    at.push(...point(r / rows, c / cols));
    if (r && c) {
      const a = (r - 1) * (cols + 1) + c - 1, b = a + cols + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

// The mandibles have a common cutting edge and a narrow, dark interior. They taper
// from a broad seed-cracking base to a slightly overhanging upper tip.
function bill(upper) {
  const height = upper ? 0.177 : -0.123, length = upper ? 0.424 : 0.406;
  const radius = (t, a) => 0.169 * (1 - 0.10 * Math.sin(a)) * (1 - Math.pow(t, 1.12));
  return surface(26, 28, (t, v) => {
    const a = Math.PI * v;
    const seam = -0.037 * t * t + 0.011 * Math.sin(t * Math.PI);
    const arch = Math.sin(a) ** 0.84 * (1 - t) * (1 + t * (upper ? 0.34 : 0.05));
    return [length * t, seam + height * arch, Math.cos(a) * radius(t, a)];
  });
}

// Vary the thickness along a curved toe. Small ridges suggest scales without separate meshes.
function digit(points, radius, leg) {
  const [a, b, c] = points.map(p => vec(...p)), origin = vec(0, 0, 0);
  const tangent = vec(0, 0, 0), across = vec(0, 0, 0), up = vec(0, 0, 0);
  return surface(leg ? 32 : 20, 9, (t, v) => {
    origin.copy(a).multiplyScalar((1 - t) ** 2).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(c, t * t);
    tangent.subVectors(b, a).multiplyScalar(1 - t).addScaledVector(up.subVectors(c, b), t).normalize();
    across.crossVectors(SIDE, tangent).normalize();
    up.crossVectors(tangent, across);
    const angle = v * Math.PI * 2;
    const width = leg ? 0.92 + 0.20 * Math.cos(t * 6.28) + 0.30 * smooth(0.5, 0.8, t)
      : 1 - 0.37 * t + 0.085 * Math.cos(t * 16.0) - 0.55 * smooth(0.64, 1.0, t);
    const r = radius * width * (1 + 0.065 * Math.cos(t * Math.PI * (leg ? 22 : 14)));
    return origin.addScaledVector(across, Math.cos(angle) * r).addScaledVector(up, Math.sin(angle) * r).toArray();
  });
}

export class Finch {
  constructor(coat) {
    this.group = new Group();
    this.tilt = new Group(); this.group.add(this.tilt);
    Object.assign(this, materials());

    this.mesh(feathers(blade(4, 0.42, true), coat), this.skin);
    this.wing = quills(); this.rig = new Wing();
    const half = this.wing.length, count = 2 * half + 12;
    const mark = new Float32Array(count * 4), tint = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const q = this.wing[i % half], tail = i >= half * 2, k = i - 2 * half;
      mark.set(tail ? [0.83, 0.8, (k * 0.618) % 1, 4] : [1, 1, q.seed, q.kind], i * 4);
      (tail ? color(k === 0 || k === 11 ? '#29598c' : '#112649') : q.tint).toArray(tint, i * 3);
    }
    const triples = () => new Float32Array(count * 3);
    const wing = feathers(blade(11, 0.69), { pos: triples(), nor: triples(), dir: triples(), size: new Float32Array(count * 4), mark, tint }, true);
    this.quill = wing.attributes;
    this.mesh(wing, this.skin);

    this.head = new Group(); this.tilt.add(this.head); this.head.position.copy(this.uniforms.uNeck.value);
    this.colored = [];
    this.buildHead(); this.buildFeet(); this.buildCore();
    this.quillsAt({ open: 0, fan: 0, tail: 0 });
  }
  mesh(geometry, material, parent = this.tilt) {
    const m = new Mesh(geometry, material);
    m.frustumCulled = false; parent.add(m); return m;
  }
  paint(mesh, colorOf) {
    const n = mesh.geometry.attributes.position.count;
    mesh.geometry.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3));
    this.colored.push([mesh, colorOf]);
    return mesh;
  }
  buildCore() {
    // The undercoat is just inside the same volumes that the build uses to grow feathers.
    for (const part of Object.values(PARTS)) {
      const head = part === PARTS.head;
      const m = this.paint(this.mesh(new SphereGeometry(1, 24, 16), this.dull, head ? this.head : this.tilt), look => look.under);
      m.position.set(...part.c);
      if (head) m.position.sub(this.head.position);
      m.rotation.z = part.a;
      m.scale.set(...part.r).multiplyScalar(head ? 0.94 : 0.82);
    }
  }
  buildHead() {
    const place = (mesh, point) => { mesh.position.set(...point).sub(this.head.position); return mesh; };
    for (const upper of [true, false]) {
      const horn = this.paint(place(this.mesh(bill(upper), this.solid, this.head), BEAK), (_, x, y, z) => {
        const t = x / (upper ? 0.424 : 0.406), seam = -0.037 * t * t + 0.011 * Math.sin(t * Math.PI);
        const c = color(upper ? '#c54810' : '#ad3812').lerp(color(upper ? '#ff9428' : '#ff7122'), smooth(0.04, 0.55, t));
        c.lerp(color('#ffd384'), smooth(0.38, 0.95, t) * (1 - smooth(0.0, 0.10, Math.abs(z))) * 0.60);
        return c.lerp(color('#401818'), (1 - smooth(0.001, 0.017, Math.abs(y - seam))) * (1 - smooth(0.69, 0.99, t)));
      });
      if (upper) this.upper = horn;
      else { this.lower = horn; horn.position.y -= 0.004; }
    }
    const mouth = this.paint(place(this.mesh(surface(24, 4, (t, v) =>
      [0.412 * t, -0.037 * t * t + 0.011 * Math.sin(t * Math.PI) - 0.005 * v, (1 - Math.pow(t, 1.12)) * 0.167]), this.dull, this.head), BEAK), () => '#38131b');
    const farSide = mouth.clone(); farSide.scale.z = -1; this.head.add(farSide);
    for (const side of [1, -1]) {
      const nostril = this.paint(this.mesh(new SphereGeometry(1, 16, 10), this.dull, this.upper), () => '#6a270e');
      nostril.position.set(0.156, 0.072, side * 0.096);
      nostril.scale.set(0.028, 0.008, 0.005);
      nostril.rotation.set(-side * 0.54, side * 0.36, -0.37, 'YXZ');

      const [x, y] = EYE, z = flank(x, y), socket = new Group();
      place(socket, [x, y, side * z]); this.head.add(socket);
      // Keep both lid seams level and the inner corner of each eye towards the bill.
      const [nx, ny, nz] = normal(x, y, side * z);
      socket.rotation.set(-Math.asin(ny), Math.atan2(nx, nz), 0, 'YXZ');
      // Aim the eye a little forward, keeping its rim in the plumage.
      socket.translateZ(-0.034);
      socket.rotateY(side * 0.08);
      const rim = this.paint(this.mesh(new SphereGeometry(1, 32, 18), this.dull, socket), (_, x, y) =>
        color('#112038').lerp(color('#a6baba'), smooth(-0.15, -0.84, y) * 0.64));
      rim.scale.set(0.104, 0.101, 0.053);
      const eye = this.mesh(new SphereGeometry(1, 36, 24), this.eye, socket);
      eye.scale.set(side * 0.091, 0.088, 0.053); eye.position.z = 0.020;
    }
  }
  buildFeet() {
    this.feet = [];
    for (const side of [1, -1]) {
      const foot = new Group(), toes = [];
      foot.position.set(0.056 + side * 0.03, 0, side * 0.18); this.group.add(foot);
      // Three toes forward, one opposing toe. The centre toe reaches furthest over the lip.
      const palm = [0, 0.025, 0];
      const toe = (reach, spread) => {
        const points = [palm, [reach * 0.87, 0.060, spread * 0.75], [reach, -0.057, spread]];
        const finger = this.mesh(digit(points, 0.024, false), this.dull, foot);
        toes.push({ finger, direction: Math.sign(reach) });
        this.paint(finger, (look, x, y) => {
          const t = x / reach;
          return color(look.feet).lerp(color('#ffe3a3'), smooth(0, 0.05, y) * 0.29)
            .lerp(color('#321e28'), smooth(0.79, 0.92, t));
        });
      };
      toe(0.242, 0.009 * side); toe(0.184, 0.115 * side); toe(0.177, -0.096 * side); toe(-0.152, -0.011 * side);
      // Hock behind the foot, feathered tibia above it.
      const ankle = this.paint(this.mesh(digit([palm, [-0.117, 0.21, 0], [-0.166, 0.47, 0]], 0.024, true).rotateZ(-Math.atan2(0.166, 0.47)), this.dull, foot),
        (look, _, y) => color(look.feet).lerp(color('#4d2530'), smooth(0.05, 0.31, y)).multiplyScalar(0.89 + 0.11 * Math.cos(y * 145)));
      this.feet.push({ foot, ankle, toes, x: foot.position.x });
    }
  }
  setFeet({ pitch, height, tuck, reach, grip = 0 }, yaw = 0) {
    // Solve the shank between the planted toes and the moving hock. Extend the toes
    // on approach, curl them in free flight and hold a carried object throughout.
    const c = Math.cos(pitch), s = Math.sin(pitch);
    for (const { foot, ankle, toes, x } of this.feet) {
      foot.position.x = x + 0.14 * reach - 0.19 * tuck;
      const across = Math.cos(yaw) * x + Math.sin(yaw) * foot.position.z;
      foot.position.y = -height + 0.44 * tuck - Math.tan(grip) * across;
      foot.rotation.z = -1.32 * tuck + 0.14 * reach - grip * Math.cos(yaw);
      for (const { finger, direction } of toes) finger.rotation.z = direction * (0.25 * reach - 0.62 * tuck);
      const dx = (x - 0.166) * c - 0.47 * s - foot.position.x;
      const dy = (x - 0.166) * s + 0.47 * c - foot.position.y;
      ankle.rotation.z = Math.atan2(dy, dx) - Math.PI / 2 - foot.rotation.z;
      const length = Math.hypot(dx, dy) / Math.hypot(0.166, 0.47);
      ankle.scale.y = length;
    }
  }
  look(name) {
    const look = typeof name === 'string' ? LOOKS[name] : name, u = this.uniforms;
    u.uSunColor.value.set(look.sun); u.uSky.value.set(look.sky); u.uGround.value.set(look.ground); u.uRimColor.value.set(look.rim);
    u.uSunPower.value = look.strength; u.uAmbient.value = look.fill; u.uRimPower.value = look.edge;
    for (const [mesh, colorOf] of this.colored) {
      const at = mesh.geometry.attributes.position, colors = mesh.geometry.attributes.color;
      for (let i = 0; i < at.count; i++) {
        const c = new Color(colorOf(look, at.getX(i), at.getY(i), at.getZ(i)));
        colors.setXYZ(i, c.r, c.g, c.b);
      }
      colors.needsUpdate = true;
    }
  }

  quillsAt({ open, stroke, fan, tail, sway = 0, tailLag = 0, ruffle = 0 }) {
    this.uniforms.uFold.value = 1 - open;
    const { iPos, iDir, iNor, iSize } = this.quill, half = this.wing.length;
    const p = vec(), d = vec(), n = vec(), end = vec(), turn = new Quaternion();
    const put = (i, side, length, width, arc) => {
      iPos.setXYZ(i, p.x, p.y, p.z * side);
      iNor.setXYZ(i, n.x, n.y, n.z * side);
      iDir.setXYZ(i, d.x, d.y, d.z * side);
      iSize.setXYZW(i, length, width, arc, arc);
    };
    const o = open, bow = Math.sin(o * Math.PI);
    if (o > 0) this.rig.pose(stroke);
    // Closed wings need no resampling while the bird looks about or flicks its tail.
    if (o > 0 || ruffle || !this.folded) this.wing.forEach((q, i) => {
      if (o > 0) {
        this.rig.sample(p, q.arm, n);
        this.rig.sample(end, q.end);
        p.lerp(q.root, 1 - o); end.lerp(q.tip, 1 - o);
        p.z += bow * 0.11; end.z += bow * (0.25 + q.s * 0.22);
        n.lerp(q.nor, 1 - o);
      } else {
        p.copy(q.root); end.copy(q.tip); n.copy(q.nor);
        // Lift the closed wing off the expanding coat, hinged at the shoulder.
        p.z += 0.046 * ruffle;
        end.z += 0.102 * ruffle;
        end.y += 0.041 * ruffle;
      }
      d.subVectors(end, p);
      const length = d.length(); d.normalize();
      n.addScaledVector(d, -n.dot(d)).normalize();
      const arc = mix(q.arc, stroke?.camber ?? 0.11, o), width = q.width * (0.73 + (q.kind === 1 ? 0.51 : 0.55) * o);
      put(i, 1, length, width, arc); put(i + half, -1, length, width, arc);
    });
    this.folded = o === 0 && !ruffle;
    // The longer outside vanes trail a flick. Sweep the fan sideways from its
    // root while keeping each quill at its full length.
    const way = vec(), up = vec();
    for (let k = 0; k < 12; k++) {
      const side = (k - 5.5) / 5.5, angle = sway + side * (0.049 + fan * 0.60);
      turn.setFromAxisAngle(SIDE, tail + tailLag * (0.16 + 0.63 * Math.abs(side)));
      way.copy(TAIL_WAY).applyQuaternion(turn); up.copy(TAIL_UP).applyQuaternion(turn);
      d.copy(way).multiplyScalar(Math.cos(angle)).addScaledVector(SIDE, Math.sin(angle));
      n.copy(up).addScaledVector(SIDE, side * (0.50 - 0.34 * fan)).normalize();
      p.copy(TAIL_ROOT).addScaledVector(SIDE, side * 0.094).addScaledVector(up, 0.025 - side * side * 0.056);
      put(half * 2 + k, 1, 1.108 + Math.abs(side) * 0.092, 0.155, 0.068);
    }
    iPos.needsUpdate = iNor.needsUpdate = iDir.needsUpdate = iSize.needsUpdate = true;
  }
  turnHead(yaw, pitch, roll, forward = 0, rise = 0) {
    const { uNeck, uHeadOffset } = this.uniforms;
    uHeadOffset.value.set(forward, rise, 0);
    this.head.position.copy(uNeck.value).add(uHeadOffset.value);
    this.head.rotation.set(roll, yaw, pitch, 'YZX');
    this.head.quaternion.toArray(this.uniforms.uHead.value);
  }
  blink(closed, membrane = 0, gaze = 0) {
    const u = this.eye.uniforms;
    u.uLid.value = closed; u.uMembrane.value = membrane; u.uGaze.value = gaze;
  }
  gape(open) { this.lower.rotation.z = -open * 0.32; this.upper.rotation.z = open * 0.05; }
}

// The coat's bytes (tools/finch/grow.mjs) as the arrays the graphics card reads.
export function unpack(buffer) {
  const records = Math.floor(buffer.byteLength / 18), d = new DataView(buffer);
  // Overlap the mobile throat with a stationary mantle underneath. The neck can turn to
  // face the viewer without stretching the feathers of the shoulder across the joint.
  const collar = [];
  for (let i = 0; i < records; i++) {
    const y = d.getInt16(i * 18 + 2, true) / 12000;
    if (y > 0.965 && y < 1.43 && d.getInt16(i * 18, true) / 12000 > -0.058) collar.push(i);
  }
  const count = records + collar.length;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), dir = new Float32Array(count * 3);
  const size = new Float32Array(count * 4), mark = new Float32Array(count * 4), tint = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const fixed = i >= records;
    const o = (fixed ? collar[i - records] : i) * 18, u = k => d.getUint8(o + 12 + k) / 255;
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = d.getInt16(o + k * 2, true) / 12000;
      nor[i * 3 + k] = d.getInt8(o + 6 + k) / 127;
      dir[i * 3 + k] = d.getInt8(o + 9 + k) / 127;
    }
    if (fixed) {
      const t = smooth(1.13, 1.43, pos[i * 3 + 1]);
      pos[i * 3] = mix(pos[i * 3], 0.20, 0.046 + t * 0.18);
      pos[i * 3 + 1] -= 0.02 + 0.07 * t;
      pos[i * 3 + 2] *= 0.95 - 0.12 * t;
    }
    size.set([u(0) * 0.4, u(1) * 0.3, u(2), 0.18], i * 4);
    mark.set([u(3), u(4), u(5), fixed ? -1 : 0], i * 4);
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    plumage(x, y, z, u(5)).toArray(tint, i * 3);
  }
  return { pos, nor, dir, size, mark, tint };
}
