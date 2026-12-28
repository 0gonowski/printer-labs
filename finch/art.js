// The rest of the finches, far away in the sky of the home page. They come in from the left, turn a few times over the
// empty part of the sky, out of the pointer's way, and fly on over the right edge. Then the sky is still and nothing draws.
const TAU = Math.PI * 2, STAY = 16;                                               // seconds before they fly on
const some = (from, to) => from + Math.random() * (to - from);
const blend = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`;

// A wing seen from the side: the arm, then the hand that bends back to a point. `up` is where the tip is.
function wing(c, x, up, long) {
  c.moveTo(x + 0.24, 0); c.lineTo(x + 0.16, up * 0.55); c.lineTo(x - 0.42 * long, up * 1.06); c.lineTo(x - 0.16, up * 0.5); c.lineTo(x - 0.20, 0.02); c.closePath();
}
function bird(c, flap) {
  c.beginPath(); wing(c, 0.07, -flap - 0.24, 0.86); c.fill();
  c.beginPath(); c.ellipse(0, 0, 0.54, 0.15, 0, 0, TAU); c.fill();
  c.beginPath(); c.moveTo(-0.40, -0.08); c.lineTo(-0.40, 0.09); c.lineTo(-0.98, 0.04); c.closePath(); c.fill();
  c.beginPath(); wing(c, 0, 0.14 - flap * 1.16, 1); c.fill();
}

export function flock(host, { night = false, count = 56 } = {}) {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d'); host.append(canvas);
  let w, h, dense, inks, mouse = null, seen = true, frame = 0, last = 0, time = 0;
  const fit = () => { w = host.clientWidth; h = host.clientHeight; dense = Math.min(devicePixelRatio || 1, 2); canvas.width = w * dense; canvas.height = h * dense; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; };
  // The far ones are nearly the colour of the sky.
  const colour = on => { inks = Array.from({ length: 8 }, (_, i) => blend(on ? [34, 51, 79] : [194, 222, 238], on ? [219, 229, 250] : [24, 48, 72], 0.34 + i * 0.094)); };
  fit(); colour(night);
  const birds = Array.from({ length: count }, () => ({ x: some(-0.45, -0.05) * w, y: h * some(0.2, 0.42), vx: some(60, 110), vy: some(-30, 10), depth: Math.random(), beat: some(0, TAU), pace: some(15, 21), rest: some(0, TAU), way: some(0, TAU) })).sort((a, b) => a.depth - b.depth);

  function step(now) {
    frame = 0; const dt = Math.min(0.04, (now - last) / 1000 || 0); last = now; time += dt;
    // The place they turn about lies over the empty part of the sky, and in the end beyond its right edge.
    const goal = time < STAY ? { x: w * (0.27 + 0.18 * Math.sin(time * 0.3)), y: h * (0.2 + 0.08 * Math.sin(time * 0.4 + 1.2)) } : { x: w * 1.5, y: h * 0.06 };
    c.setTransform(dense, 0, 0, dense, 0, 0); c.clearRect(0, 0, w, h);
    for (const a of birds) {
      let ax = (goal.x - a.x) * 0.55, ay = (goal.y - a.y) * 0.8, near = 0, mx = 0, my = 0, vx = 0, vy = 0;
      for (const b of birds) {
        if (a === b) continue; const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 > 8100) continue; near++; mx += dx; my += dy; vx += b.vx; vy += b.vy;
        if (d2 < 484) { const push = 1040 / (d2 + 40); ax -= dx * push; ay -= dy * push; }
      }
      if (near) { ax += mx / near * 0.9 + (vx / near - a.vx) * 1.5; ay += my / near * 0.9 + (vy / near - a.vy) * 1.5; }
      ax += Math.sin(time * 0.9 + a.way) * 90; ay += Math.cos(time * 0.7 + a.way * 2) * 70;
      if (mouse) { const dx = a.x - mouse.x, dy = a.y - mouse.y, d = Math.hypot(dx, dy) + 1; if (d < 170) { ax += dx / d * (170 - d) * 14; ay += dy / d * (170 - d) * 14; } }
      a.vx += ax * dt; a.vy += ay * dt; const speed = Math.hypot(a.vx, a.vy) + 0.01, keep = Math.min(Math.max(speed, 62), time < STAY ? 168 : 230) / speed; a.vx *= keep; a.vy *= keep;
      const far = 0.45 + 0.55 * a.depth; a.x += a.vx * far * dt; a.y += a.vy * far * dt;
      a.beat += a.pace * dt * (a.vy < 0 ? 1.25 : 0.8); a.rest += dt * 1.7;
      const size = 4 + 8 * a.depth * a.depth;
      c.save(); c.translate(a.x, a.y); c.scale(a.vx < 0 ? -size : size, size); c.rotate(Math.atan2(a.vy, Math.abs(a.vx)) * 0.7);
      c.fillStyle = inks[Math.min(7, Math.floor(a.depth * 8))]; bird(c, Math.sin(a.beat) * (Math.sin(a.rest) > 0.55 ? 0.15 : 1)); c.restore();
    }
    if (time > STAY && birds.every(b => b.x > w + 20)) { canvas.remove(); removeEventListener('pointermove', move); removeEventListener('resize', fit); return; }
    go();
  }
  const go = () => { if (seen && !document.hidden && canvas.isConnected) frame ||= requestAnimationFrame(step); };
  const wake = () => { last = performance.now(); go(); };
  const move = e => { const r = host.getBoundingClientRect(); mouse = e.pointerType === 'touch' ? null : { x: e.clientX - r.left, y: e.clientY - r.top }; };
  addEventListener('pointermove', move, { passive: true }); addEventListener('resize', fit); document.addEventListener('visibilitychange', wake);
  new IntersectionObserver(changes => { seen = changes.at(-1).isIntersecting; wake(); }).observe(host);
  return { night: colour };
}
