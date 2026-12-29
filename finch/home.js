// What moves on the home page, and nothing else does. The finch flies in with the button that is missing from the headline;
// then, scene by scene, it brings each website the button our extension adds to it, presses it, shows what comes out and
// waits on the browser's tab; further down it sits with the other products, on the visitor's browser and, at the end of the
// page, falls asleep on our name. Three.js draws it (bird.js, actor.js); a flock crosses the sky once (art.js). Without this
// script the page is whole and still.
const root = document.documentElement;
const all = (selector, inside = document) => [...inside.querySelectorAll(selector)];
const one = (selector, inside = document) => inside.querySelector(selector);
const wait = ms => new Promise(done => setTimeout(done, ms));
const night = matchMedia('(prefers-color-scheme: dark)');
// One movement for everything that answers the finch: it starts at once and comes to rest without a bounce.
const play = (el, frames, duration, delay = 0) => el.animate(frames, { duration, delay, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' });
const appear = (el, rise, duration, delay) => play(el, [{ opacity: 0, transform: `translateY(${rise}px)` }, { opacity: 1, transform: 'none' }], duration, delay);

// The header lies on the sky until the page moves.
const top = () => root.classList.toggle('top', scrollY < 12);
addEventListener('scroll', top, { passive: true }); top();

// ---- The places the finch stands on ----
const { LEFT, RIGHT, Actor } = root.classList.contains('live') ? await import('./actor.js?v=7bccd72c3a').catch(() => ({})) : {};
const sky = one('[data-sky]'), slot = one('.slot', sky), pill = one('.pill', sky), wire = one('[data-wire]'), mainStop = one('[data-perch]'), name = one('[data-wordmark]');
const size = () => parseFloat(getComputedStyle(one('h1', sky)).fontSize);
const phone = () => innerWidth < 760;

const scenes = all('[data-scene]').map((el, index) => {
  const frame = one('[data-window]', el), unit = () => parseFloat(getComputedStyle(el).getPropertyValue('--unit')), scene = {
    el, watch: frame, unit, side: index % 2 ? 1 : -1, name: el.dataset.product, item: one('[data-item]', el), results: all('[data-result]', el), file: one('[data-file]', el),
    hole: () => { const place = one('[data-hole]', el); return { el: place, at: Number(place.dataset.hole) || 0.5, host: frame, unit: unit(), yaw: LEFT }; },
    perch: () => ({ el: one('.tab-on', el), host: frame, unit: unit(), yaw: index % 2 ? RIGHT : LEFT }),
    // Lower in the same window, for when the tab goes up under the header.
    low: () => ({ el: scene.file || one('[data-hole]', el), at: 0.5, host: frame, unit: unit(), yaw: LEFT }),
  };
  return scene;
});
// A thin place on the wire, in the gap between the third product and the fourth.
const onWire = document.createElement('i'); onWire.style.cssText = 'position:absolute;width:40px;height:3px';
function placeOnWire() {
  const items = all('li', wire), sag = parseFloat(getComputedStyle(wire).getPropertyValue('--sag')), box = wire.getBoundingClientRect();
  const x = (items[2].getBoundingClientRect().right + items[3].getBoundingClientRect().left) / 2 - box.left; onWire.style.left = `${x - 8}px`; onWire.style.top = `${78 + 2 * sag * (x / box.width) * (1 - x / box.width)}px`;
  // Each product hangs on the curve where it stands.
  items.forEach(item => { const r = item.getBoundingClientRect(), t = (r.left + r.width / 2 - box.left) / box.width; item.style.transform = innerWidth > 1000 ? `translateY(${(2 * sag * t * (1 - t)).toFixed(1)}px)` : ''; });
}
if (wire) { wire.append(onWire); placeOnWire(); addEventListener('resize', placeOnWire); }

const places = [
  { el: sky, watch: sky, side: 1, reach: [0.45, 1], perch: () => ({ el: slot, at: phone() ? 0.44 : 0.52, host: sky, unit: size() * (phone() ? 1.04 : 1.16), yaw: LEFT }) },
  ...scenes,
  wire && { el: wire, watch: wire, side: 1, reach: [0.22, 0.84], narrow: false, perch: () => ({ el: onWire, host: wire, unit: 44, yaw: RIGHT }) },
  mainStop && { el: mainStop, watch: mainStop, side: -1, perch: () => ({ el: mainStop, at: 0.8, host: mainStop, unit: 34, yaw: LEFT }) },
  name && { el: name, watch: name, side: 1, reach: [0.05, 0.92], sleepy: true, perch: () => ({ el: one('i', name), at: 0.52, host: name, unit: parseFloat(getComputedStyle(name).fontSize) * 0.27, yaw: RIGHT }) },
].filter(Boolean);

// ---- The headline ----
// The words feel the landing: they give way a little, the nearest ones first.
function wave() {
  const from = slot.getBoundingClientRect(), x = from.left + from.width / 2, y = from.top + from.height / 2, step = size();
  const dip = (el, by, delay) => play(el, [{ transform: 'none' }, { transform: `translateY(${by}px)`, offset: 0.2 }, { transform: 'none' }], 460, delay);
  for (const word of all('.h1-a > span:not(.slot), .h1-b > span', sky)) {
    const r = word.getBoundingClientRect(), far = Math.min(1, Math.hypot(r.left + r.width / 2 - x, (r.top + r.height / 2 - y) * 1.4) / innerWidth);
    dip(word, step * 0.05 * (1.1 - far), far * 260);
  }
  // Match the bend of the button to the leg compression, keeping the claws on its edge.
  const contact = [{ translate: 'none', easing: 'ease-out' }, { translate: `0 ${step * 0.045}px`, offset: 0.32, easing: 'ease-in-out' }, { translate: 'none' }];
  for (const el of [pill, finch.canvas]) el.animate(contact, { duration: 330, easing: 'linear' });
}

// ---- What a pressed button does ----
const press = scene => play(scene.item, [{ transform: 'none' }, { transform: 'scale(.95)', offset: 0.35 }, { transform: 'none' }], 240);
function finish(scene, played) {
  if (scene.done) return; scene.done = true; scene.el.classList.add('has', 'done');
  if (!played) return;
  scene.results.forEach((el, i) => { if (el !== scene.file) appear(el, scene.results.length > 1 ? 6 : 20, 340, i * 45); });
  if (scene.file) appear(scene.file, 14, 340, 180 + scene.results.length * 45);
}

// ---- The finch's way through the page ----
let finch, place = null, turn = 0, seat = null;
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
  const was = place; place = next; seat = null; const mine = ++turn, wanted = () => mine === turn;
  if (was?.item && !was.done) finish(was);                                       // left behind unfinished: put in place at once
  await wait(130); if (!wanted()) return;
  if (!await finch.leave(next?.side ?? 1) || !wanted() || !next) return;
  if (!next.item || next.done) {
    const perch = next.perch();
    if (!await finch.fly(perch, { from: entrance(perch, next.side), time: 1.05 }) || !wanted()) return;
    seat = perch; if (!next.sleepy) return stay();
    await wait(3200); if (wanted()) finch.doze(); return;
  }
  next.el.classList.add('has'); const hole = next.hole();
  if (!await finch.fly(hole, { from: entrance(hole, next.side), item: next.item, time: 1.35 }) || !wanted()) return;
  await wait(260); if (!wanted()) return;
  finch.jump(0.5, () => { press(next); if (wanted()) finish(next, true); });
  await wait(900); if (!wanted()) return;
  if (next.results[0]) finch.lookAt(next.results[0], 1.2);
  await wait(500); if (!wanted()) return;
  const perch = next.perch(); if (await finch.fly(perch, { time: 0.85, high: 1.1 }) && wanted()) { seat = perch; stay(); }
}
// The header would cut off its head: it moves to a lower place in the same window while there is still time.
function stay() {
  if (!seat || !place?.low || seat.low) return;
  const under = one('header').getBoundingClientRect().bottom, top = seat.el.getBoundingClientRect().top;
  if (top > under + seat.unit * 1.9) return;
  const low = place.low(), room = low.el.getBoundingClientRect().top;
  if (room > under + low.unit * 2.4 && room < innerHeight) { seat = { ...low, low: true }; finch.fly(low, { time: 0.85, high: 1.1 }); }
}

async function start() {
  // Without it a picture of the finch sits on the button (.finch-still) and everything it brings is in its place.
  if (!Actor) { root.classList.remove('live', 'waiting'); return; }
  try { finch = await Actor.create({ unit: size() * 1.16, look: night.matches ? 'night' : 'day' }); } catch { root.classList.remove('live', 'waiting'); return; }
  night.addEventListener('change', () => { finch?.bird.look(night.matches ? 'night' : 'day'); finch?.stir(); });
  // A phone may take the drawing from a page in the background and never give it back: then the still finch stands in.
  finch.canvas.addEventListener('webglcontextlost', async function lost() {
    await wait(2500);
    if (document.hidden) document.addEventListener('visibilitychange', lost, { once: true });
    else if (finch?.renderer.getContext().isContextLost()) { turn++; finch.canvas.remove(); finch = null; root.classList.remove('live', 'waiting'); }
  });
  root.classList.add('ready');
  await Promise.race([document.fonts.ready, wait(1200)]);
  root.classList.remove('waiting');
  if (here() === places[0] && scrollY < innerHeight * 0.4) {
    place = places[0]; const mine = ++turn, perch = place.perch();
    // Under the header, in from the side: the button is in its place a second and a half after the finch is ready.
    const top = slot.getBoundingClientRect().top, room = (top - one('header').getBoundingClientRect().bottom) / perch.unit;
    const tight = Math.min(1, Math.max(0, (3.02 - room) / 0.9));
    const startScale = Math.min(0.87, Math.max(0.60, (room - 0.36) / 3.2));
    const landed = await finch.fly(perch, { from: { x: innerWidth + perch.unit * 1.5, y: top + perch.unit * 0.25 }, item: pill, time: 1.5, high: 0.35 - 0.14 * tight, startScale, tight });
    root.classList.add('landed'); if (landed && mine === turn) wave();
  }
  root.classList.add('landed');
  const look = () => { visit(here()); stay(); };
  addEventListener('scroll', look, { passive: true }); addEventListener('resize', look); look();
  // The flock comes last, once everything else is there, and only where there is a sky to fill.
  if (innerWidth >= 1000) (window.requestIdleCallback || setTimeout)(async () => {
    const { flock } = await import('./art.js?v=7bccd72c3a'), birds = flock(one('.air', sky), { night: night.matches });
    night.addEventListener('change', () => birds.night(night.matches));
  });
}

start();
