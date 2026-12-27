// The finch comes for a visit. Once the page is quiet it flies in, sits on the thing marked data-visit (a product's window,
// a card, a row of cards; the value says where along its top edge, 0…1) and looks at the button that installs the product,
// or at the headline. On phones, and for visitors who ask for less motion or less data, the page does without it.
import { shine } from './light.js?v=556d9e71c7';

const place = document.querySelector('[data-visit]'), button = document.querySelector('.phero .btn') || document.querySelector('h1'), unit = 64;
for (const coat of document.querySelectorAll('.coat')) shine(coat);

// Where along the edge it sits: at the marked spot, or at the nearest one with no words right above it. Null when there is
// no room at all, under the header or between the lines: then it stays away.
function seat() {
  const edge = place.getBoundingClientRect(), high = unit * 2.1, wide = unit * 1.1, want = +place.dataset.visit, words = [];
  if (edge.top - document.querySelector('header').getBoundingClientRect().bottom < high) return null;
  const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT), line = document.createRange();
  while (walk.nextNode()) {
    if (!walk.currentNode.data.trim()) continue;
    line.selectNodeContents(walk.currentNode);
    for (const r of line.getClientRects()) if (r.bottom > edge.top - high && r.top < edge.top) words.push(r);
  }
  const free = at => { const x = edge.left + edge.width * at; return x > wide && x < innerWidth - wide && !words.some(r => r.right > x - wide && r.left < x + wide); };
  for (let step = 0; step < 0.9; step += 0.02) for (const at of [want + step, want - step]) if (at > 0.06 && at < 0.94 && free(at)) return at;
  return null;
}

async function visit(at) {
  const { Actor, LEFT } = await import('./actor.js?v=556d9e71c7'), night = matchMedia('(prefers-color-scheme: dark)');
  const finch = await Actor.create({ unit, look: night.matches ? 'night' : 'day' });
  night.addEventListener('change', () => { finch.bird.look(night.matches ? 'night' : 'day'); finch.stir(); });
  // A card cuts off what sticks out of it, so there the finch belongs to the row of cards.
  const perch = { el: place, at, host: place.closest('.pgrid, .guides') || place, unit, yaw: LEFT };
  if (await finch.fly(perch, { from: { x: innerWidth + unit * 2, y: unit }, time: 1.6, high: 0.8 }) && button) finch.lookAt(button, 2.6);
}
if (place && window.WebGL2RenderingContext && matchMedia('(min-width: 760px) and (prefers-reduced-motion: no-preference)').matches && !navigator.connection?.saveData) {
  const quiet = () => (window.requestIdleCallback || setTimeout)(() => {
    const at = place.getBoundingClientRect().top < innerHeight ? seat() : null;
    if (at !== null) visit(at).catch(() => {});
  });
  if (document.readyState === 'complete') quiet(); else addEventListener('load', quiet);
}
