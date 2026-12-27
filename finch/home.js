// What moves on the home page. The finch flies in with the button that is missing from the headline; then, scene by scene,
// it brings each website the button our extension adds to it, presses it and waits on the browser's tab; further down it
// sits with the other products, on the visitor's browser and, at the end of the page, falls asleep on our name.
// Three.js draws it (bird.js, actor.js), GSAP moves the words and the scenes with the scrolling, Motion springs the
// answers open and p5.js draws the flock in the sky (art.js). Without this script the page is whole and still.
import { gsap, ScrollTrigger, SplitText } from './vendor/gsap-3.15.1/gsap.js';
import { animate, spring } from './vendor/motion-15.0.3/motion.js';
import { shine } from './light.js?v=556d9e71c7';

const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const all = (selector, inside = document) => [...inside.querySelectorAll(selector)];
const one = (selector, inside = document) => inside.querySelector(selector);
const wait = ms => new Promise(done => setTimeout(done, ms));
const night = matchMedia('(prefers-color-scheme: dark)'), wide = matchMedia('(min-width: 1000px) and (min-height: 700px)');
gsap.registerPlugin(ScrollTrigger, SplitText);

// The header lies on the sky until the page moves.
const top = () => root.classList.toggle('top', scrollY < 12);
addEventListener('scroll', top, { passive: true }); top();

// ---- The places the finch stands on ----
const { LEFT, RIGHT, Actor } = root.classList.contains('live') ? await import('./actor.js?v=556d9e71c7').catch(() => ({})) : {};
const sky = one('[data-sky]'), slot = one('.slot', sky), pill = one('.pill', sky), wire = one('[data-wire]'), mainStop = one('[data-perch]'), name = one('[data-wordmark]');
const size = () => parseFloat(getComputedStyle(one('h1', sky)).fontSize);
const phone = () => innerWidth < 760;

const scenes = all('[data-scene]').map((el, index) => {
  const frame = one('[data-window]', el), unit = () => parseFloat(getComputedStyle(el).getPropertyValue('--unit')), scene = {
    el, watch: frame, unit, side: index % 2 ? 1 : -1, name: el.dataset.product, item: one('[data-item]', el), results: all('[data-result]', el), file: one('[data-file]', el),
    hole: () => ({ el: one('[data-hole]', el), host: frame, unit: unit(), yaw: LEFT }),
    perch: () => ({ el: one('.tab-on', el), host: frame, unit: unit(), yaw: index % 2 ? RIGHT : LEFT }),
  };
  return scene;
});
// A thin place on the wire, between two of the products.
const onWire = document.createElement('i'); onWire.style.cssText = 'position:absolute;width:40px;height:3px';
function placeOnWire() {
  const items = all('li', wire), count = items.length, at = 3 / count, sag = parseFloat(getComputedStyle(wire).getPropertyValue('--sag')), list = one('ul', wire).getBoundingClientRect(), box = wire.getBoundingClientRect();
  const x = list.left - box.left + list.width * at; onWire.style.left = `${x - 8}px`; onWire.style.top = `${78 + 2 * sag * (x / box.width) * (1 - x / box.width)}px`;
  // Each product hangs on the curve where it stands.
  items.forEach(item => { const r = item.getBoundingClientRect(), t = (r.left + r.width / 2 - box.left) / box.width; item.style.transform = innerWidth > 1000 ? `translateY(${(2 * sag * t * (1 - t)).toFixed(1)}px)` : ''; });
}
if (wire) { wire.append(onWire); placeOnWire(); addEventListener('resize', placeOnWire); }

const places = [
  { el: sky, watch: sky, side: 1, reach: [0.45, 1], perch: () => ({ el: slot, at: 0.52, host: sky, unit: size() * (phone() ? 1.04 : 1.16), yaw: LEFT }) },
  ...scenes,
  wire && { el: wire, watch: wire, side: 1, narrow: false, perch: () => ({ el: onWire, host: wire, unit: 44, yaw: RIGHT }) },
  mainStop && { el: mainStop, watch: mainStop, side: -1, perch: () => ({ el: mainStop, host: mainStop, unit: 52, yaw: RIGHT }) },
  name && { el: name, watch: name, side: 1, reach: [0.05, 0.92], sleepy: true, perch: () => ({ el: one('i', name), at: 0.52, host: name, unit: Math.min(92, innerWidth * 0.085), yaw: RIGHT }) },
].filter(Boolean);

// ---- The headline ----
// The words feel the landing: a wave goes out from the button.
function wave() {
  const from = slot.getBoundingClientRect(), x = from.left + from.width / 2, y = from.top + from.height / 2, step = size();
  for (const word of all('.h1-a > span:not(.slot), .h1-b > span', sky)) {
    const r = word.getBoundingClientRect(), far = Math.hypot(r.left + r.width / 2 - x, (r.top + r.height / 2 - y) * 1.4) / innerWidth;
    gsap.timeline({ delay: far * 0.55 }).to(word, { y: step * 0.09 * (1.15 - Math.min(1, far)), duration: 0.09, ease: 'power2.out' }).to(word, { y: 0, duration: 0.9, ease: 'elastic.out(1, 0.42)' });
  }
  gsap.timeline().to(pill, { y: step * 0.055, duration: 0.07, ease: 'power3.out' }).to(pill, { y: 0, duration: 0.7, ease: 'elastic.out(1, 0.4)' });
}

// ---- What a pressed button does ----
const press = scene => gsap.timeline().to(scene.item, { scale: 0.93, duration: 0.07 }).to(scene.item, { scale: 1, duration: 0.5, ease: 'elastic.out(1, 0.5)', clearProps: 'transform' });
const plays = {
  docshift(t, { results: [sheet] }) { t.fromTo(sheet, { yPercent: 34, rotation: 5, autoAlpha: 0 }, { yPercent: 0, rotation: -1.4, autoAlpha: 1, duration: 0.8, ease: 'back.out(1.5)' }); },
  adpluck(t, { results }) { t.fromTo(results, { scale: 0, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.5, ease: 'back.out(2.2)', stagger: 0.12 }); },
  picshift() {},
  bubbleboost(t, { results, item }) {
    const from = item.getBoundingClientRect(), away = results.map(tag => { const r = tag.getBoundingClientRect(); return { x: from.left - r.left + 20, y: from.top - r.top }; });
    t.fromTo(results, { x: i => away[i].x, y: i => away[i].y, scale: 0.4, autoAlpha: 0 }, { x: 0, y: 0, scale: 1, autoAlpha: 1, duration: 0.6, ease: 'back.out(1.5)', stagger: 0.055 });
  },
};
function finish(scene, played) {
  if (scene.done) return; scene.done = true; scene.el.classList.add('has', 'done');
  if (!played) return;
  const t = gsap.timeline(); plays[scene.name]?.(t, scene);
  t.fromTo(scene.file, { y: 46, scale: 0.8, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.6, ease: 'back.out(1.8)' }, scene.name === 'picshift' ? 0.1 : '-=0.25');
}

// ---- The finch's way through the page ----
let finch, place = null, turn = 0;
// Which place is the visitor looking at? The last one that has come far enough into the window.
function here() {
  const tall = innerHeight; let found = null;
  for (const p of places) { if (p.narrow === false && innerWidth <= 1000) continue; const r = p.watch.getBoundingClientRect(), [low, high] = p.reach || [0.22, 0.62]; if (r.top < tall * high && r.bottom > tall * low) found = p; }
  return found;
}
// It comes in over the top of the window, from the side.
const entrance = (perch, side) => { const r = perch.el.getBoundingClientRect(); return { x: Math.min(innerWidth + perch.unit * 2, Math.max(-perch.unit * 2, r.left + r.width / 2 + side * innerWidth * 0.3)), y: -perch.unit * 1.2 }; };
// Every step asks whether it is still wanted: a visitor who scrolls on takes the finch with them.
async function visit(next) {
  if (place === next || !finch) return;
  const was = place; place = next; const mine = ++turn, wanted = () => mine === turn;
  if (was?.item && !was.done) finish(was);                                       // left behind unfinished: put in place at once
  await wait(130); if (!wanted()) return;
  if (!await finch.leave(next?.side ?? 1) || !wanted() || !next) return;
  if (!next.item || next.done) {
    const perch = next.perch();
    if (!await finch.fly(perch, { from: entrance(perch, next.side), time: 1.05 }) || !wanted() || !next.sleepy) return;
    await wait(3200); if (wanted()) finch.doze(); return;
  }
  next.el.classList.add('has'); const hole = next.hole();
  if (!await finch.fly(hole, { from: entrance(hole, next.side), item: next.item, time: 1.35 }) || !wanted()) return;
  await wait(260); if (!wanted()) return;
  finch.jump(0.5, () => { press(next); if (wanted()) finish(next, true); });
  await wait(900); if (!wanted()) return;
  if (next.results[0]) finch.lookAt(next.results[0], 1.2);
  await wait(500); if (!wanted()) return;
  await finch.fly(next.perch(), { time: 0.85, high: 1.1 });
}

async function start() {
  // Without it a picture of the finch sits on the button (.finch-still) and everything it brings is in its place.
  if (!Actor) { root.classList.remove('live', 'waiting'); return; }
  try { finch = await Actor.create({ unit: size() * 1.16, look: night.matches ? 'night' : 'day' }); } catch { root.classList.remove('live', 'waiting'); return; }
  night.addEventListener('change', () => { finch.bird.look(night.matches ? 'night' : 'day'); finch.stir(); });
  root.classList.add('ready');
  await Promise.race([document.fonts.ready, wait(1200)]);
  root.classList.remove('waiting');
  if (here() === places[0] && scrollY < innerHeight * 0.4) {
    place = places[0]; const mine = ++turn, perch = place.perch();
    // Under the header, in from the side: the button is in its place a second and a half after the finch is ready.
    const landed = await finch.fly(perch, { from: { x: innerWidth + perch.unit * 1.5, y: slot.getBoundingClientRect().top + perch.unit * 0.25 }, item: pill, time: 1.5, high: 0.35 });
    root.classList.add('landed'); if (landed && mine === turn) wave();
  }
  root.classList.add('landed');
  const look = () => visit(here());
  addEventListener('scroll', look, { passive: true }); addEventListener('resize', look); look();
  // The flock comes last, once everything else is there, and only where there is a sky to fill.
  if (innerWidth >= 1000) (window.requestIdleCallback || setTimeout)(async () => {
    const { flock } = await import('./art.js?v=556d9e71c7'), birds = flock(one('.air', sky), { night: night.matches });
    night.addEventListener('change', () => birds.night(night.matches));
  });
}

// ---- What scrolling does ----
if (!still) {
  for (const scene of scenes) shine(one('.coat', scene.el), scene.el);
  // A covered scene steps back a little.
  gsap.matchMedia().add('(min-width: 1000px) and (min-height: 700px)', () => {
    scenes.forEach((scene, i) => {
      const next = scenes[i + 1]; if (!next) return;
      gsap.timeline({ scrollTrigger: { trigger: next.el, start: 'top bottom', end: 'top top+=64', scrub: true } })
        .to(one('.scene-in', scene.el), { scale: 0.95, ease: 'none' }, 0).to(scene.el, { '--dim': 0.34, ease: 'none' }, 0);
    });
  });
  // The big headings rise line by line.
  document.fonts.ready.then(async () => {
    for (const heading of all('.section-head h2, .wanted h2')) {
      await wait(0);
      SplitText.create(heading, {
        type: 'lines', mask: 'lines', linesClass: 'ln', autoSplit: true,
        onSplit: self => gsap.from(self.lines, { yPercent: 105, duration: 0.9, ease: 'power4.out', stagger: 0.09, scrollTrigger: { trigger: heading, start: 'top 86%', once: true } }),
      });
    }
  });
  // The free tools run past, faster while the page scrolls, and wait under the pointer or the keyboard's focus.
  for (const line of all('.line')) {
    const copy = one('ul', line).cloneNode(true); copy.setAttribute('aria-hidden', 'true'); for (const link of all('a', copy)) link.tabIndex = -1; line.append(copy);
    const back = line.classList.contains('line-back'), run = gsap.fromTo(line, { xPercent: back ? -50 : 0 }, { xPercent: back ? 0 : -50, duration: 52, ease: 'none', repeat: -1 });
    let held = false; const pace = to => gsap.to(run, { timeScale: to, duration: 0.5, overwrite: true });
    line.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') { held = true; pace(0); } }); line.addEventListener('pointerleave', () => { held = false; pace(1); });
    line.addEventListener('focusin', () => { held = true; run.pause(0); }); line.addEventListener('focusout', () => { held = false; run.play(); pace(1); });
    ScrollTrigger.create({ trigger: line, start: 'top bottom', end: 'bottom top', onToggle: self => { if (!held) run.paused(!self.isActive); }, onUpdate: self => { if (!held) { run.timeScale(1 + Math.min(5, Math.abs(self.getVelocity()) / 500)); pace(1); } } });
  }
  new IntersectionObserver(changes => changes[0].target.classList.toggle('running', changes.at(-1).isIntersecting)).observe(one('[data-route]'));
  // Answers open and close on a spring.
  for (const box of all('.faq details')) {
    const answer = one('.answer', box); let moving;
    one('summary', box).addEventListener('click', event => {
      event.preventDefault(); moving?.stop(); const opening = !box.open || box.dataset.closing === '1', from = box.open ? answer.offsetHeight : 0;
      box.dataset.closing = opening ? '' : '1'; box.open = true; answer.style.height = ''; answer.style.overflow = 'clip'; const full = answer.offsetHeight;
      moving = animate(answer, { height: [`${from}px`, `${opening ? full : 0}px`], opacity: opening ? 1 : 0 }, { type: spring, stiffness: 380, damping: 36 });
      const mine = moving; moving.finished.then(() => { if (mine !== moving) return; if (!opening) { box.open = false; box.dataset.closing = ''; } answer.style.cssText = ''; }, () => {});
    });
  }
}

start();
