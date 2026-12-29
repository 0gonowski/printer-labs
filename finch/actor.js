// The finch as an actor on a page: it flies to things, carries them, stands on them, looks around and falls asleep.
// It lives in a small square canvas. While it stands, the canvas is part of the box it stands in and scrolls with it;
// while it flies, the canvas is fixed to the window and moves with the bird.
// A place to stand is { el, at, host, unit, yaw }: the top edge of `el`, `at` (0…1) along it, the positioned box
// `host` the canvas goes into, the bird's size there (px for 1 unit; it is 1.9 units tall) and the way it faces.
import { WebGLRenderer, Scene, PerspectiveCamera, Mesh, BufferGeometry, BufferAttribute, ShaderMaterial, MeshBasicMaterial, SphereGeometry, Vector3 } from './vendor/three-0.188.0/three.js';
import { Finch, unpack } from './bird.js?v=7bccd72c3a';
import { flightPath, touchdown, stroke, SETTLE, REST } from './flight.js?v=7bccd72c3a';
import { PerchMotion } from './perch.js?v=7bccd72c3a';
import { clamp, mix, smooth } from './shape.js?v=7bccd72c3a';

const TAU = Math.PI * 2, BOX = 5.6, FEET = 0.66, FOV = 22;
export const RIGHT = -0.42, LEFT = -Math.PI + 0.42;            // facing right or left, turned a little to the viewer
const still = matchMedia('(prefers-reduced-motion: reduce)');

class Spring {   // follows `to`; `speed` in 1/s, `damp` below 1 swings past it
  constructor(value, speed, damp = 1) { this.value = this.to = value; this.speed = speed; this.damp = damp; this.pace = 0; }
  step(dt) { for (let left = dt; left > 0; left -= 0.008) { const h = Math.min(left, 0.008); this.pace += ((this.to - this.value) * this.speed ** 2 - 2 * this.damp * this.speed * this.pace) * h; this.value += this.pace * h; } return this.value; }
  set(value) { this.value = this.to = value; this.pace = 0; }
}

export class Actor {
  // In steps with a pause after each, so that a slow phone can answer its visitor in between; the last one lets the
  // graphics card prepare the feathers on its own time.
  static async create(options) {
    const pause = () => new Promise(done => setTimeout(done)), coat = await (await fetch(new URL('./coat.bin' + new URL(import.meta.url).search, import.meta.url))).arrayBuffer();
    const feathers = unpack(coat); await pause();
    const bird = new Finch(feathers); await pause();
    const actor = new Actor(bird, options); await pause();
    await actor.renderer.compileAsync(actor.scene, actor.camera);
    return actor;
  }
  constructor(bird, { unit = 100, look = 'day' } = {}) {
    this.bird = bird; bird.look(look);
    const canvas = this.canvas = document.createElement('canvas'); canvas.className = 'finch'; canvas.setAttribute('aria-hidden', 'true');
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.scene = new Scene(); this.scene.add(bird.group); this.camera = new PerspectiveCamera(FOV, 1, 10, 20000);
    // Hide the tail or the far wing behind the front face of the perch, even in flight.
    this.front = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(18), 3)), new MeshBasicMaterial({ colorWrite: false, side: 2 }));
    this.front.renderOrder = -1; this.front.frustumCulled = false; this.scene.add(this.front);
    this.shade = new Mesh(new SphereGeometry(1, 20, 12), new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uPower: { value: 0 } },
      vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 at; uniform float uPower; void main() { float a = max(0.0, 1.0 - length(at)); gl_FragColor = vec4(0.02, 0.02, 0.05, a * a * uPower); }' }));
    this.scene.add(this.shade);
    this.ratio = 2; this.speed = { sum: 0, count: -20 };                                    // drawn at twice the size for smooth edges, unless that is too slow
    this.at = { x: -9999, y: -9999 }; this.perch = null; this.flight = null; this.item = null; this.asleep = false; this.input = performance.now();
    this.yaw = new Spring(LEFT, 9);
    this.look = { yaw: new Spring(0, 24, 0.9), pitch: new Spring(0, 24, 0.9), roll: new Spring(0, 18, 0.8) };
    this.idle = new PerchMotion();
    this.lean = new Spring(0, 15); this.bank = new Spring(0, 15);
    this.forward = new Spring(0, 28); this.stretch = new Spring(0, 24);
    this.tail = new Spring(0, 62, 0.88); this.puff = new Spring(0, 14, 0.75); this.lids = new Spring(0, 18); this.swing = new Spring(0, 7, 0.22);
    this.landing = null; this.clock = 0; this.gaze = null; this.touch = { power: 0, at: new Vector3(9, 9, 9) }; this.pointer = null;
    this.size(unit);
    addEventListener('pointermove', e => {
      const now = performance.now();
      this.pointer = { x: e.clientX, y: e.clientY, time: now, kind: e.pointerType };
      this.stir(); if (!this.flight) this.pet(e);
    }, { passive: true });
    addEventListener('pointerdown', e => { this.pointer = { x: e.clientX, y: e.clientY, time: performance.now(), kind: e.pointerType }; this.stir(); if (!this.flight && this.near(e) < 1.05) this.startle(); }, { passive: true });
    addEventListener('scroll', () => this.stir(), { passive: true });
    addEventListener('resize', () => { if (this.perch && !this.flight) this.dock(this.perch); });
    document.addEventListener('visibilitychange', () => this.run());
    // A busy browser hands over several changes at once: the last one is how things are now.
    new IntersectionObserver(changes => { this.seen = changes.at(-1).isIntersecting; this.run(); }, { rootMargin: '80px' }).observe(canvas);
    this.seen = true; this.frame = this.frame.bind(this);
  }

  // ---- size and place ----
  size(unit) {
    if (this.unit === unit) return;
    this.unit = unit; const side = this.side = Math.round(unit * BOX / 2) * 2;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(side, side);
    this.camera.position.z = side / 2 / Math.tan(FOV / 2 * Math.PI / 180); this.camera.updateProjectionMatrix(); this.bird.group.scale.setScalar(unit);
  }
  spot({ el, at = 0.5 }) { const r = el.getBoundingClientRect(); return { x: r.left + r.width * at, y: r.top }; }
  // Where a standing bird is in the window now.
  now() { if (this.perch && !this.flight) return this.spot(this.perch); return this.at; }
  show(x, y, scale = 1) {
    this.at = { x, y };
    // Scale about the feet so the approaching cargo and its carrier share a depth.
    const top = y - this.side * (0.5 + (FEET - 0.5) * scale);
    this.canvas.style.transform = `translate3d(${(x - this.side / 2).toFixed(1)}px, ${top.toFixed(1)}px, 0) scale(${scale})`;
  }
  release() {
    for (const motion of this.canvas.getAnimations()) motion.cancel();
    const now = this.now(); if (this.canvas.parentNode !== document.body) document.body.append(this.canvas);
    this.canvas.style.position = 'fixed'; this.perch = null; this.edge(null); this.show(now.x, now.y);
  }
  dock(perch) {
    this.perch = perch; this.size(perch.unit);
    const host = perch.host, s = this.spot(perch), box = host.getBoundingClientRect(), css = this.canvas.style;
    // Everything is measured before the canvas moves. A measurement in between would lay out the page with the canvas already
    // in its host and still at its place in the window: on a tablet, a page wider than the screen for a moment.
    const x = Math.round(s.x - box.left - host.clientLeft - this.side / 2), y = Math.round(s.y - box.top - host.clientTop - this.side * FEET);
    if (this.canvas.parentNode !== host) host.append(this.canvas);
    css.position = 'absolute'; css.transform = `translate3d(${x}px, ${y}px, 0)`;
    this.edge(perch);
  }
  edge(perch) {
    const put = this.front.geometry.attributes.position; this.front.visible = !!perch; this.held = perch ? 1 : 0; if (!perch) return;
    const r = perch.el.getBoundingClientRect(), s = this.spot(perch), u = this.unit, l = (r.left - s.x), w = (r.right - s.x), z = 0.24 * u, b = -Math.min(r.height, 4 * u);
    put.array.set([l, 0, z, w, 0, z, w, b, z, l, 0, z, w, b, z, l, b, z]); put.needsUpdate = true;
  }

  // ---- what it can do ----
  // Stands there at once: the picture for people who prefer no motion.
  stand(perch) { this.yaw.set(perch.yaw ?? LEFT); this.dock(perch); this.draw(0); this.run(); }
  // Flies to a place, from another one (`from`, in the window) if given, carrying `item` by its top edge if given. Resolves
  // true when it has landed, false when something else was asked of it on the way.
  fly(perch, { from, item, time, high = 1, startScale = 1, tight = 0 } = {}) {
    this.cancel(); this.stir(); this.hop = this.landing = null;
    if (from) { this.canvas.style.visibility = ''; this.at = { ...from }; if (this.canvas.parentNode !== document.body) document.body.append(this.canvas); this.canvas.style.position = 'fixed'; this.perch = null; this.edge(null); }
    else this.release();
    this.size(perch.unit); const start = { ...this.at }, end = this.spot(perch), far = Math.hypot(end.x - start.x, end.y - start.y);
    const heading = end.x < start.x ? LEFT : RIGHT;
    if (from) this.yaw.set(heading);
    if (item) {
      this.item = item; this.edge(perch);
      const r = item.getBoundingClientRect();
      item.style.transformOrigin = `${end.x - r.left}px ${end.y - r.top}px`;
      item.style.willChange = 'transform'; this.swing.set(0);
    }
    return new Promise(done => { this.flight = { perch, start, item, high, startScale, tight, far, heading, initialYaw: this.yaw.value, entering: !!from, t: 0, time: time || clamp(0.55 + far / 900, 0.6, 1.9), done, last: { ...this.at } }; this.run(); });
  }
  // Leaves the window upwards, towards the side its next place is on.
  async leave(side = 1) {
    if (!this.perch && !this.flight) return true;
    const now = this.now(), u = this.unit, away = { x: now.x + side * Math.max(260, innerWidth * 0.18), y: -3.2 * u };
    if (now.y < -u || now.y > innerHeight + 2.2 * u) { this.cancel(); this.release(); this.canvas.style.visibility = 'hidden'; return true; }
    const entering = !!this.flight, heading = side > 0 ? RIGHT : LEFT;
    this.cancel(); this.release(); this.hop = this.landing = null;
    const start = { ...this.at }, far = Math.hypot(away.x - start.x, away.y - start.y);
    const ok = await new Promise(done => { this.flight = { away, start, far, heading, entering, initialYaw: this.yaw.value, t: 0, time: clamp(far / 1100, 0.58, 0.92), done, last: { ...this.at }, high: 1 }; this.run(); });
    if (ok) this.canvas.style.visibility = 'hidden';
    return ok;
  }
  // Jumps on the spot; `pressed` is called when it lands, which presses the button it stands on.
  jump(height = 0.42, pressed) {
    if (this.flight || !this.perch) return pressed?.();
    this.stir();
    if (this.hop) { this.hop.pressed ||= pressed; return; }
    this.hop = { t: 0, time: 0.39, height, pressed }; this.run();
  }
  startle() { this.jump(0.5); this.puff.pace = 9; }
  lookAt(el, seconds = 1.6) { this.gaze = { el, until: this.clock + seconds }; this.idle.nextLook = 0; }
  cancel() {
    const f = this.flight; this.flight = null; if (!f) return;
    if (f.item) this.drop(f.item); f.done(false);
  }
  drop(item) { item.style.transform = ''; item.style.transformOrigin = ''; item.style.willChange = ''; if (this.item === item) this.item = null; }
  near(e) { const s = this.now(); return Math.hypot(e.clientX - s.x, (e.clientY - (s.y - 0.95 * this.unit)) * 0.9) / this.unit; }
  pet(e) {   // the pointer parts the feathers it touches
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    const d = this.near(e); if (d > 1.15) { this.touch.over = false; return; }
    const s = this.now(), u = this.unit, a = -this.yaw.value, x = (e.clientX - s.x) / u, y = (s.y - e.clientY) / u, z = Math.sqrt(Math.max(0.05, 0.45 - x * x * 0.6));
    this.touch.at.set(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)); this.touch.over = true; this.touch.power = Math.min(1, this.touch.power + 0.22);
  }
  doze() { this.input = performance.now() - 27000; this.pointer = null; this.run(); }
  stir() { this.input = performance.now(); if (this.asleep) { this.asleep = false; this.puff.pace = 5; this.idle.reset(this.clock); } this.run(); }

  // ---- every frame ----
  run() { if (this.going || document.hidden || (!this.seen && !this.flight)) return; this.going = true; this.time = performance.now(); requestAnimationFrame(this.frame); }
  frame(time) {
    this.going = false; const idle = time - this.input, dt = clamp((time - this.time) / 1000, 0, 0.05);
    if (still.matches) { this.draw(0); return; }
    const calm = !this.flight && !this.hop && idle > 26000;
    if (calm && !this.asleep) this.asleep = true;
    if (calm && idle > 34000) { this.draw(dt); return; }                                  // asleep: no more frames until something stirs
    if (!this.flight && !this.hop && idle > 6000 && dt < 0.030 && !this.idle.moving(this.clock)) { this.going = true; requestAnimationFrame(this.frame); return; }   // half the frames when nobody moves
    this.time = time; if (idle < 6000) this.measure(dt); this.draw(dt); this.going = true; if (document.hidden || (!this.seen && !this.flight)) { this.going = false; return; } requestAnimationFrame(this.frame);
  }
  // Too few frames a second: a smaller picture. The first twenty do not count, the page is still loading then.
  measure(dt) {
    const s = this.speed; if (++s.count > 0) s.sum += dt; if (s.count < 40) return;
    if (s.sum / s.count > 0.024 && this.ratio > 1) { this.ratio -= 0.5; const unit = this.unit; this.unit = 0; this.size(unit); }
    s.sum = s.count = 0;
  }
  draw(dt) {
    this.clock += dt;
    const { bird } = this, u = this.unit, c = this.clock;
    const pose = this.flight ? this.travel(dt) : this.rest(dt);
    const rest = pose.rest;
    this.lean.to = rest?.lean ?? 0; this.bank.to = rest?.bank ?? 0;
    this.forward.to = rest?.forward ?? 0; this.stretch.to = rest?.stretch ?? 0;
    this.tail.to = rest?.tail ?? 0;
    const shake = rest?.shake ?? 0, fluff = rest?.fluff ?? 0;
    const lean = this.lean.step(dt), pitch = pose.pitch + lean + shake * 0.018;
    const bank = (pose.bank ?? 0) + this.bank.step(dt) + shake * 0.068;
    const breath = 0.5 - 0.5 * Math.cos(c * (this.asleep ? 1.9 : 4.4) + 0.23 * Math.sin(c * 1.3));
    const height = pose.height + (rest ? 0.009 * breath - 0.022 * fluff : 0);
    const lift = pose.lift ?? 0;
    const yaw = this.yaw.step(dt), puff = clamp(this.puff.step(dt), 0, 1.2);
    const u1 = bird.uniforms;
    const base = this.side * (0.5 - FEET);
    bird.group.position.set(0, base + (height + lift) * u, 0);
    bird.group.rotation.set(0, yaw, 0);
    // Bank about the body centre. The feet have their own transforms under the root,
    // so the breast can dip over planted toes without deforming the skull and ribcage.
    bird.tilt.rotation.set(bank, 0, pitch, 'ZXY');
    bird.tilt.position.z = -0.86 * Math.sin(bank);
    bird.setFeet({ ...pose, pitch, height }, yaw);
    const turn = this.look.yaw.step(dt), nod = this.look.pitch.step(dt);
    bird.turnHead(turn, nod - pitch * 0.88, this.look.roll.step(dt) - bank * 0.75,
      this.forward.step(dt), this.stretch.step(dt) - fluff * 0.032);
    u1.uTime.value = c; u1.uPuff.value = puff + 0.49 * fluff;
    u1.uBreath.value = breath * (this.asleep ? 0.035 : 0.017); u1.uWind.value = this.flight ? 1 : 0.22;
    if (!this.touch.over) this.touch.power = Math.max(0, this.touch.power - dt * 2.4); else this.touch.power = Math.max(0, this.touch.power - dt * 0.5);
    u1.uTouch.value.copy(this.touch.at); u1.uTouchPower.value = this.touch.power;
    bird.blink(Math.max(rest?.lid ?? 0, clamp(this.lids.step(dt))), rest?.membrane ?? 0,
      clamp(this.look.pitch.to - nod, -0.5, 0.5) * 0.24 + nod * 0.11);
    const tip = this.tail.step(dt);
    bird.quillsAt({ ...pose, tail: pose.tail + this.tail.to - lean * 0.9,
      fan: pose.fan + (rest?.fan ?? 0), sway: rest?.sway, tailLag: tip - this.tail.to, ruffle: fluff + 0.24 * shake });
    this.front.position.set(0, base, 0);
    this.front.rotation.z = -(pose.grip || 0);
    this.shade.position.set(0.10 * Math.cos(yaw) * u, base - 0.006 * u, 0.26 * u);
    this.shade.rotation.z = -(pose.grip || 0);
    this.shade.scale.set(0.64 * u, 0.105 * u, 1);
    this.shade.material.uniforms.uPower.value = (this.held || this.item) ? 0.61 * (1 - clamp(lift * 2)) : 0;
    this.renderer.render(this.scene, this.camera);
  }

  travel(dt) {
    const f = this.flight;
    f.t += dt / f.time;
    if (f.t > 1 - 1e-8) f.t = 1;
    const end = f.away || this.spot(f.perch);
    const pose = flightPath(f, end, this.unit);
    const { x, y, t, brake, airborne } = pose;
    const vx = dt ? (x - f.last.x) / dt : 0, ax = vx - (f.vx ?? vx);
    const scale = mix(f.startScale ?? 1, 1, smooth(0.55, 1, t));
    f.vx = vx; f.last = { x, y }; this.show(x, y, scale);

    // Begin a turn before the flare. A slight bank shows the span of both wings,
    // with the head staying level while the body rolls and pitches under it.
    const facing = f.heading === LEFT ? 1 : -1;
    const target = f.perch?.yaw ?? f.heading;
    const yaw = mix(f.initialYaw, f.heading, smooth(0, 0.34, t));
    const turn = f.away ? 0 : smooth(0.54, 0.96, t);
    this.yaw.set(mix(yaw, target, turn) + facing * 0.22 * airborne);
    pose.bank = facing * airborne * (0.085 + 0.07 * Math.sin(TAU * t)) + 0.085 * (target - f.heading) * Math.sin(Math.PI * turn);
    this.look.pitch.to = -0.065 - 0.11 * Math.sin(Math.PI * brake);
    this.look.yaw.to = (target - f.heading) * 0.13 * Math.sin(Math.PI * turn) + brake * (target === LEFT ? 0.10 : -0.10);
    this.look.roll.to = 0; this.look.yaw.speed = this.look.pitch.speed = 14; this.lids.to = 0;
    if (f.item) {
      this.swing.pace += clamp(-ax * 0.0016, -0.5, 0.5);
      this.swing.to = clamp(-vx * 0.00015, -0.145, 0.145) * (1 - brake);
      this.swing.damp = mix(0.38, 0.95, brake);
      const angle = pose.grip = this.swing.step(dt) * (1 - smooth(0.79, 1, t));
      f.item.style.transform = `translate3d(${(x - end.x).toFixed(1)}px, ${(y - end.y).toFixed(1)}px, 0) rotate(${angle.toFixed(4)}rad) scale(${scale})`;
    }
    if (f.t >= 1) {
      this.flight = null;
      if (f.item) this.drop(f.item);
      if (!f.away) {
        this.dock(f.perch); this.land(!!f.item, false, f.tight);
        this.look.yaw.speed = this.look.pitch.speed = 24;
      }
      f.done(true);
    }
    return pose;
  }

  land(loaded, hop = false, tight = 0) {
    this.landing = { at: this.clock, loaded, hop, tight };
    this.idle.reset(this.clock);
    if (hop) this.idle.nextRuffle = this.clock + 0.46;
    this.look.pitch.to = 0;
    this.puff.pace += 2.1;
  }
  rest(dt) {
    const c = this.clock;
    this.yaw.to = this.perch?.yaw ?? LEFT;
    if (this.hop) {
      const h = this.hop;
      h.t = Math.min(1, h.t + dt / h.time);
      const push = smooth(0, 0.19, h.t), air = clamp((h.t - 0.19) / 0.81);
      if (h.t < 1) return {
        lift: 4 * air * (1 - air) * h.height, height: 0.0896 * push - 0.106 * Math.sin(Math.PI * push),
        open: 0.57 * push, stroke: stroke(2 * air, smooth(0.60, 1, air)),
        fan: 0.64 * push, tail: -0.096 * push, pitch: 0.1056 * push, tuck: 0, reach: 0,
      };
      this.hop = null; this.land(false, true); h.pressed?.();
    }
    if (this.landing) {
      const { at, loaded, hop, tight } = this.landing;
      if (c - at < SETTLE) return touchdown(c - at, loaded, hop, tight);
      this.landing = null;
    }
    const facing = Math.cos(this.yaw.value) < 0 ? 1 : -1;
    if (this.asleep) {
      this.lids.to = 1; this.puff.to = 0.62;
      this.look.pitch.to = -0.30; this.look.yaw.to = facing * 0.25; this.look.roll.to = facing * 0.12;
      this.look.pitch.speed = this.look.yaw.speed = 3;
      return REST;
    }
    const watching = this.gaze && c < this.gaze.until;
    const mouse = this.pointer && this.pointer.kind !== 'touch' && performance.now() - this.pointer.time < 1650;
    let target = null;
    if (watching) {
      const r = this.gaze.el.getBoundingClientRect();
      target = this.towards(r.left + r.width / 2, r.top + r.height / 2);
    } else if (mouse) target = this.towards(this.pointer.x, this.pointer.y);
    if (target) target[0] *= facing;
    const rest = this.idle.update(c, target, mouse && this.touch.over);
    this.look.yaw.speed = 44; this.look.pitch.speed = 40;
    this.look.yaw.to = rest.yaw * facing; this.look.pitch.to = rest.pitch;
    this.look.roll.to = rest.roll * facing;
    this.lids.to = 0; this.puff.to = 0.04;
    return { ...REST, rest };
  }
  // The turn of the head towards a point of the window, as seen from the bird.
  towards(px, py) {
    const s = this.now(), u = this.unit, dx = px - s.x, dy = s.y - 1.4 * u - py, dz = 3.2 * u, a = this.yaw.value, x = dx * Math.cos(a) - dz * Math.sin(a), z = dx * Math.sin(a) + dz * Math.cos(a);
    return [clamp(Math.atan2(-z, x), -1.64, 1.64), clamp(Math.atan2(dy, Math.hypot(x, z)), -0.55, 0.6)];
  }
}
