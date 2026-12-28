// The finch as an actor on a page: it flies to things, carries them, stands on them, looks around and falls asleep.
// It lives in a small square canvas. While it stands, the canvas is part of the box it stands in and scrolls with it;
// while it flies, the canvas is fixed to the window and moves with the bird.
// A place to stand is { el, at, host, unit, yaw }: the top edge of `el`, `at` (0…1) along it, the positioned box
// `host` the canvas goes into, the bird's size there (px for 1 unit; it is 1.9 units tall) and the way it faces.
import { WebGLRenderer, Scene, PerspectiveCamera, Mesh, BufferGeometry, BufferAttribute, ShaderMaterial, MeshBasicMaterial, SphereGeometry, Vector3 } from './vendor/three-0.188.0/three.js';
import { Finch, unpack } from './bird.js?v=fd3f922bc9';
import { clamp, mix, smooth } from './shape.js?v=fd3f922bc9';

const TAU = Math.PI * 2, BOX = 5.6, FEET = 0.66, FOV = 22;
export const RIGHT = -0.42, LEFT = -Math.PI + 0.42;            // facing right or left, turned a little to the viewer
const still = matchMedia('(prefers-reduced-motion: reduce)');
const random = (a, b) => a + Math.random() * (b - a);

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
    // The front of what it stands on: draws nothing, only hides the tail behind it.
    this.front = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(18), 3)), new MeshBasicMaterial({ colorWrite: false, side: 2 }));
    this.front.renderOrder = -1; this.front.frustumCulled = false; this.scene.add(this.front);
    this.shade = new Mesh(new SphereGeometry(1, 20, 12), new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uPower: { value: 0 } },
      vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 at; uniform float uPower; void main() { float a = max(0.0, 1.0 - length(at)); gl_FragColor = vec4(0.02, 0.02, 0.05, a * a * uPower); }' }));
    this.scene.add(this.shade);
    this.ratio = 2; this.speed = { sum: 0, count: -20 };                                    // drawn at twice the size for smooth edges, unless that is too slow
    this.at = { x: -9999, y: -9999 }; this.perch = null; this.flight = null; this.item = null; this.asleep = false; this.input = performance.now();
    this.yaw = new Spring(LEFT, 9); this.pitch = new Spring(0, 11, 0.8); this.open = new Spring(0, 15); this.fan = new Spring(0, 12, 0.7); this.legs = new Spring(0, 16);
    this.look = { yaw: new Spring(0, 24, 0.9), pitch: new Spring(0, 24, 0.9), roll: new Spring(0, 18, 0.8) };
    this.bounce = new Spring(0, 24, 0.32); this.tail = new Spring(0, 26, 0.35); this.puff = new Spring(0, 14, 0.75); this.lids = new Spring(0, 60); this.swing = new Spring(0, 7, 0.22);
    this.beat = 0; this.shake = 0; this.clock = 0; this.next = { glance: 1, blink: 2, ruffle: random(7, 12) }; this.gaze = null; this.touch = { power: 0, at: new Vector3(9, 9, 9) }; this.pointer = null;
    this.size(unit);
    addEventListener('pointermove', e => {
      const now = performance.now();
      if (!this.pointer || now - this.pointer.time > 500) this.next.glance = this.clock + 0.06;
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
  show(x, y) { this.at = { x, y }; this.canvas.style.transform = `translate3d(${(x - this.side / 2).toFixed(1)}px, ${(y - this.side * FEET).toFixed(1)}px, 0)`; }
  release() {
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
  fly(perch, { from, item, time, high = 1 } = {}) {
    this.cancel(); this.stir();
    if (from) { this.canvas.style.visibility = ''; this.at = { ...from }; if (this.canvas.parentNode !== document.body) document.body.append(this.canvas); this.canvas.style.position = 'fixed'; this.perch = null; this.edge(null); this.open.set(1); }
    else this.release();
    this.size(perch.unit); const start = { ...this.at }, end = this.spot(perch), far = Math.hypot(end.x - start.x, end.y - start.y);
    if (from) this.yaw.set(end.x < start.x ? LEFT : RIGHT);
    if (item) { this.item = item; item.style.transformOrigin = '50% 0'; item.style.willChange = 'transform'; this.swing.set(0); }
    return new Promise(done => { this.flight = { perch, start, item, high, far, entering: !!from, t: 0, time: time || clamp(0.55 + far / 900, 0.6, 1.9), done, last: { ...this.at } }; this.run(); });
  }
  // Leaves the window upwards, towards the side its next place is on.
  async leave(side = 1) {
    if (!this.perch && !this.flight) return true;
    const now = this.now(), u = this.unit, away = { x: now.x + side * Math.max(260, innerWidth * 0.18), y: -3.2 * u };
    if (now.y < -u || now.y > innerHeight + 2.2 * u) { this.cancel(); this.release(); this.canvas.style.visibility = 'hidden'; return true; }
    this.cancel(); this.release(); const start = { ...this.at };
    const ok = await new Promise(done => { this.flight = { away, start, t: 0, time: clamp(Math.hypot(away.x - start.x, away.y - start.y) / 1100, 0.45, 0.8), done, last: { ...this.at }, high: 1 }; this.run(); });
    if (ok) this.canvas.style.visibility = 'hidden';
    return ok;
  }
  // Jumps on the spot; `pressed` is called when it lands, which presses the button it stands on.
  jump(height = 0.42, pressed) { if (this.flight || !this.perch) return pressed?.(); this.stir(); this.hop = { t: 0, time: 0.34, height, pressed }; this.open.to = 0.55; this.run(); }
  startle() { this.jump(0.5); this.puff.pace = 9; this.next.ruffle = this.clock + 0.4; }
  lookAt(el, seconds = 1.6) { this.gaze = { el, until: this.clock + seconds }; this.next.glance = 0; }
  cancel() {
    const f = this.flight; this.flight = null; if (!f) return;
    if (f.item) this.drop(f.item); f.done(false);
  }
  drop(item) { item.style.transform = ''; item.style.willChange = ''; if (this.item === item) this.item = null; }
  near(e) { const s = this.now(); return Math.hypot(e.clientX - s.x, (e.clientY - (s.y - 0.95 * this.unit)) * 0.9) / this.unit; }
  pet(e) {   // the pointer parts the feathers it touches
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    const d = this.near(e); if (d > 1.15) { this.touch.over = false; return; }
    const s = this.now(), u = this.unit, a = -this.yaw.value, x = (e.clientX - s.x) / u, y = (s.y - e.clientY) / u, z = Math.sqrt(Math.max(0.05, 0.45 - x * x * 0.6));
    this.touch.at.set(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)); this.touch.over = true; this.touch.power = Math.min(1, this.touch.power + 0.22);
  }
  doze() { this.input = performance.now() - 27000; this.pointer = null; this.run(); }
  stir() { this.input = performance.now(); if (this.asleep) { this.asleep = false; this.puff.pace = 5; this.next.blink = this.clock + 0.5; } this.run(); }

  // ---- every frame ----
  run() { if (this.going || document.hidden || (!this.seen && !this.flight)) return; this.going = true; this.time = performance.now(); requestAnimationFrame(this.frame); }
  frame(time) {
    this.going = false; const idle = time - this.input, dt = Math.min(0.05, (time - this.time) / 1000);
    if (still.matches) { this.draw(0); return; }
    const calm = !this.flight && !this.hop && idle > 26000;
    if (calm && !this.asleep) this.asleep = true;
    if (calm && idle > 34000) { this.draw(dt); return; }                                  // asleep: no more frames until something stirs
    if (!this.flight && !this.hop && idle > 6000 && dt < 0.030) { this.going = true; requestAnimationFrame(this.frame); return; }   // half the frames when nobody moves
    this.time = time; if (idle < 6000) this.measure(dt); this.draw(dt); this.going = true; if (document.hidden || (!this.seen && !this.flight)) { this.going = false; return; } requestAnimationFrame(this.frame);
  }
  // Too few frames a second: a smaller picture. The first twenty do not count, the page is still loading then.
  measure(dt) {
    const s = this.speed; if (++s.count > 0) s.sum += dt; if (s.count < 40) return;
    if (s.sum / s.count > 0.024 && this.ratio > 1) { this.ratio -= 0.5; const unit = this.unit; this.unit = 0; this.size(unit); }
    s.sum = s.count = 0;
  }
  draw(dt) {
    this.clock += dt; const { bird } = this, u = this.unit, c = this.clock; let lift = 0, flap = 0, lag = 0;
    if (this.flight) [flap, lag] = this.travel(dt); else [lift, flap, lag] = this.rest(dt);
    const yaw = this.yaw.step(dt), pitch = this.pitch.step(dt), legs = this.legs.step(dt), squash = this.bounce.step(dt), puff = clamp(this.puff.step(dt), 0, 1.2);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.9);
    const shiver = Math.sin(c * 74) * this.shake * 0.075, u1 = bird.uniforms;
    bird.group.position.set(0, this.side * (FEET - 0.5) * -1 + (legs * 0.17 + lift) * u, 0); bird.group.rotation.set(0, yaw + shiver, 0);
    bird.tilt.rotation.set(0, 0, pitch); bird.tilt.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5); bird.tilt.position.y = 0;
    bird.setFeet(pitch, legs, !!this.item);
    bird.turnHead(this.look.yaw.step(dt) + shiver * 2, this.look.pitch.step(dt), this.look.roll.step(dt));
    u1.uTime.value = c; u1.uPuff.value = puff; u1.uBreath.value = (Math.sin(c * (this.asleep ? 1.9 : 4.4)) * 0.5 + 0.5) * (this.asleep ? 0.035 : 0.014); u1.uWind.value = this.flight ? 1 : 0.22;
    if (!this.touch.over) this.touch.power = Math.max(0, this.touch.power - dt * 2.4); else this.touch.power = Math.max(0, this.touch.power - dt * 0.5);
    u1.uTouch.value.copy(this.touch.at); u1.uTouchPower.value = this.touch.power;
    bird.blink(clamp(this.lids.step(dt))); const open = clamp(this.open.step(dt));
    bird.quillsAt({ open, flap: flap * open, lag: lag * open, fan: clamp(this.fan.step(dt), -0.1, 1), tail: this.tail.step(dt) * 0.4 - Math.max(0, pitch) * 0.85 });
    const base = this.side * (FEET - 0.5) * -1; this.front.position.set(0, base, 0); this.shade.position.set(0.10 * Math.cos(yaw) * u, base - 0.006 * u, 0.26 * u); this.shade.scale.set(0.64 * u, 0.105 * u, 1);
    this.shade.material.uniforms.uPower.value = (this.held || this.item) ? 0.61 * (1 - clamp(lift * 2)) : 0;
    this.renderer.render(this.scene, this.camera);
  }
  travel(dt) {
    const f = this.flight; f.t = Math.min(1, f.t + dt / f.time); const u = this.unit, t = f.t, end = f.away || this.spot(f.perch), dx = end.x - f.start.x, dy = end.y - f.start.y, way = Math.sign(dx) || -1;
    // Up from the perch, over, and down onto the next one from above.
    const s = f.away ? t * t * (1.6 - 0.6 * t) : f.entering ? 1 - (1 - t) ** 2.1 : smooth(0, 1, t) * 0.55 + (1 - (1 - t) ** 2) * 0.45, q = 1 - s;
    const rise = f.away ? 0 : clamp(Math.abs(dx) * 0.22, 0.5 * u, 2.4 * u) * f.high, b1 = [f.start.x + dx * 0.22, f.start.y + Math.min(0, dy) * 0.45 - rise], b2 = f.away ? [end.x - dx * 0.35, end.y - dy * 0.5] : [end.x - way * Math.min(Math.abs(dx) * 0.22, 1.5 * u), end.y - 1.25 * u * f.high];
    const wave = Math.sin(t * TAU * (f.far > 500 ? 2 : 1)) * (f.away ? 0 : 0.10 * u) * (1 - t) * (f.item ? 0.8 : 1.6);
    const x = q ** 3 * f.start.x + 3 * q * q * s * b1[0] + 3 * q * s * s * b2[0] + s ** 3 * end.x, y = q ** 3 * f.start.y + 3 * q * q * s * b1[1] + 3 * q * s * s * b2[1] + s ** 3 * end.y + wave;
    const vx = dt ? (x - f.last.x) / dt : 0, vy = dt ? (y - f.last.y) / dt : 0, ax = vx - (f.vx ?? vx); f.vx = vx; f.last = { x, y }; this.show(x, y);
    const landing = f.away ? 0 : smooth(0.70, 0.95, t), speed = clamp(Math.abs(vx) / (4.5 * u));
    this.yaw.to = f.away ? (dx > 0 ? RIGHT : LEFT) : landing > 0.6 ? (f.perch.yaw ?? LEFT) : dx > 0 ? RIGHT : LEFT;
    this.pitch.to = mix(-0.30 - 0.40 * speed, 0.26, landing); this.look.pitch.to = mix(0.34 + 0.2 * speed, -0.32, landing); this.look.yaw.to = landing * (way > 0 ? -0.10 : 0.10); this.look.roll.to = 0; this.look.yaw.speed = this.look.pitch.speed = 14;
    this.open.to = 1; this.fan.to = mix(0.25, 1, landing); this.legs.to = f.item || landing > 0.1 ? 1 : 0.1; this.lids.to = 0;
    const beats = mix(f.item ? 8.6 : 7.6, 10.5, landing); this.beat += dt * beats * TAU;
    // Finches fly in bounds: a few wing beats up, then a short glide down. Not with something in its feet.
    const glide = f.item || f.away ? 0 : smooth(0.25, 0.9, Math.sin(t * TAU * (f.far > 500 ? 2 : 1) - 0.6)) * (1 - landing) * smooth(0.1, 0.3, t);
    this.open.to = 1 - glide * 0.55; const reach = mix(mix(0.92, 0.70, landing), 0.12, glide);
    if (f.item) {
      this.swing.pace += clamp(-ax * 0.0016, -0.5, 0.5); this.swing.to = clamp(-vx * 0.00022, -0.22, 0.22) * (1 - landing); this.swing.damp = mix(0.22, 0.9, landing); const a = this.swing.step(dt);
      f.item.style.transform = `translate3d(${(x - end.x).toFixed(1)}px, ${(y - end.y).toFixed(1)}px, 0) rotate(${(a * (1 - smooth(0.93, 1, t))).toFixed(4)}rad)`;
    }
    if (t >= 1) {
      this.flight = null;
      if (f.item) this.drop(f.item);
      if (!f.away) { this.dock(f.perch); this.bounce.pace = -5.2; this.pitch.to = 0; this.open.to = 0; this.fan.to = 0; this.legs.to = 0; this.look.pitch.to = 0; this.look.yaw.speed = this.look.pitch.speed = 24; this.tail.pace = 9; this.next.glance = this.clock + (this.pointer ? 0.32 : 1.32); this.next.ruffle = this.clock + random(1.0, 1.4); }
      f.done(true);
    }
    return [Math.sin(this.beat) * reach + 0.18, Math.cos(this.beat) * 0.34 * reach];
  }
  rest(dt) {
    const c = this.clock, n = this.next; let lift = 0, flap = 0.1, lag = 0; this.yaw.to = this.perch?.yaw ?? LEFT; this.pitch.to = 0; this.legs.to = 0;
    if (this.hop) {
      const h = this.hop; h.t = Math.min(1, h.t + dt / h.time); lift = 4 * h.t * (1 - h.t) * h.height; this.beat += dt * 11 * TAU; flap = 0.2 + Math.sin(this.beat) * 0.6; this.fan.to = 0.5;
      if (h.t >= 1) { this.hop = null; this.open.to = 0; this.fan.to = 0; this.bounce.pace = -5.5; this.tail.pace = 8; h.pressed?.(); }
    } else { this.open.to = 0; this.fan.to = 0; }
    if (this.asleep) { this.lids.to = 1; this.puff.to = 0.62; this.look.pitch.to = -0.30; this.look.yaw.to = 0.25; this.look.roll.to = 0.12; this.look.pitch.speed = this.look.yaw.speed = 3; return [lift, flap, lag]; }
    this.look.pitch.speed = this.look.yaw.speed = 24; this.puff.to = 0.04; this.lids.to = c > n.blink && c < n.blink + 0.09 ? 1 : 0; if (c > n.blink + 0.09) n.blink = c + (Math.random() < 0.2 ? 0.16 : random(1.8, 5));
    if (c > n.ruffle) { n.ruffle = c + random(11, 19); this.puff.pace = 17; this.shake = 1; }
    // A bird does not follow things smoothly: it looks, holds still, and looks again.
    const mouse = this.pointer && performance.now() - this.pointer.time < 5000 && this.pointer.kind !== 'touch', watched = this.gaze && c < this.gaze.until ? this.gaze.el : null;
    let to = null;
    if (watched) { const r = watched.getBoundingClientRect(); to = this.towards(r.left + r.width / 2, r.top + r.height / 2); } else if (mouse) to = this.towards(this.pointer.x, this.pointer.y);
    if (to) { if (c > n.glance && Math.hypot(to[0] - this.look.yaw.to, to[1] - this.look.pitch.to) > 0.11) { [this.look.yaw.to, this.look.pitch.to] = to; this.look.roll.to = random(-0.10, 0.10) + (this.touch.over ? 0.28 : 0); n.glance = c + random(0.10, 0.26); if (Math.random() < 0.10) this.tail.pace += 7; } }
    else if (c > n.glance) { this.look.yaw.to = random(-0.46, 0.59) * (Math.cos(this.yaw.value) < 0 ? 1 : -1); this.look.pitch.to = random(-0.20, 0.22); this.look.roll.to = Math.random() < 0.3 ? random(-0.34, 0.34) : 0; n.glance = c + random(0.6, 2.6); if (Math.random() < 0.35) this.tail.pace += 8; }
    return [lift, flap, lag];
  }
  // The turn of the head towards a point of the window, as seen from the bird.
  towards(px, py) {
    const s = this.now(), u = this.unit, dx = px - s.x, dy = s.y - 1.4 * u - py, dz = 3.2 * u, a = this.yaw.value, x = dx * Math.cos(a) - dz * Math.sin(a), z = dx * Math.sin(a) + dz * Math.cos(a);
    return [clamp(Math.atan2(-z, x), -1.64, 1.64), clamp(Math.atan2(dy, Math.hypot(x, z)), -0.55, 0.6)];
  }
}
