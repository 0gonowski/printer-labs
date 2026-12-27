// The rest of the finches, far away in the sky of the home page, drawn with p5.js: they keep together, circle over the
// empty part of the sky and stay out of the pointer's way.
import p5 from './vendor/p5-2.4.0/p5.js';

const TAU = Math.PI * 2;

// A wing seen from the side: the arm, then the hand that bends back to a point. `up` is where the tip is.
function wing(p, x, up, long) { p.quad(x + 0.24, 0, x + 0.16, up * 0.55, x - 0.16, up * 0.5, x - 0.20, 0.02); p.triangle(x + 0.16, up * 0.55, x - 0.42 * long, up * 1.06, x - 0.16, up * 0.5); }

export function flock(host, { night = false, count = 64 } = {}) {
  let inks, birds = [], mouse = null, seen = true, time = 0;
  const sketch = new p5(p => {
    const place = () => ({ w: host.clientWidth, h: host.clientHeight });
    p.setup = () => {
      const { w, h } = place(); p.createCanvas(w, h); p.pixelDensity(Math.min(devicePixelRatio || 1, 2)); api.night(night);
      // They come in from the left, low over the horizon.
      for (let i = 0; i < count; i++) { const depth = p.random(); birds.push({ x: p.random(-0.45, -0.05) * w, y: h * p.random(0.22, 0.5), vx: p.random(60, 110), vy: p.random(-30, 10), depth, beat: p.random(TAU), pace: p.random(15, 21), rest: p.random(TAU) }); }
      birds.sort((a, b) => a.depth - b.depth);
    };
    p.windowResized = () => { const { w, h } = place(); p.resizeCanvas(w, h); };
    p.draw = () => {
      const { w, h } = place(), dt = Math.min(0.04, p.deltaTime / 1000); time += dt; p.clear();
      // The place they circle about wanders over the empty part of the sky.
      const goal = { x: w * (0.27 + 0.20 * Math.sin(time * 0.21) + 0.06 * Math.sin(time * 0.53)), y: h * (0.22 + 0.10 * Math.sin(time * 0.33 + 1.2)) };
      for (const a of birds) {
        let ax = (goal.x - a.x) * 0.55, ay = (goal.y - a.y) * 0.8, near = 0, mx = 0, my = 0, vx = 0, vy = 0;
        for (const b of birds) {
          if (a === b) continue; const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
          if (d2 > 8100) continue; near++; mx += dx; my += dy; vx += b.vx; vy += b.vy;
          if (d2 < 484) { const push = 2600 / (d2 + 40); ax -= dx * push * 0.4; ay -= dy * push * 0.4; }
        }
        if (near) { ax += mx / near * 0.9 + (vx / near - a.vx) * 1.5; ay += my / near * 0.9 + (vy / near - a.vy) * 1.5; }
        ax += (p.noise(a.x * 0.004, a.y * 0.004, time * 0.25) - 0.5) * 420; ay += (p.noise(a.y * 0.004 + 40, a.x * 0.004, time * 0.25) - 0.5) * 300;
        if (mouse) { const dx = a.x - mouse.x, dy = a.y - mouse.y, d = Math.hypot(dx, dy) + 1; if (d < 170) { ax += dx / d * (170 - d) * 14; ay += dy / d * (170 - d) * 14; } }
        a.vx += ax * dt; a.vy += ay * dt; const speed = Math.hypot(a.vx, a.vy) + 0.01, keep = Math.min(Math.max(speed, 62), 168) / speed; a.vx *= keep; a.vy *= keep;
        const far = 0.45 + 0.55 * a.depth; a.x += a.vx * far * dt; a.y += a.vy * far * dt;
        a.beat += a.pace * dt * (a.vy < 0 ? 1.25 : 0.8); a.rest += dt * 1.7;
        const bound = Math.sin(a.rest) > 0.55 ? 0.15 : 1, flap = Math.sin(a.beat) * bound, s = 4 + 8 * a.depth * a.depth, lean = Math.atan2(a.vy, Math.abs(a.vx)) * 0.7, way = a.vx < 0 ? -1 : 1;
        p.push(); p.translate(a.x, a.y); p.scale(way * s, s); p.rotate(lean); p.noStroke(); p.fill(inks[Math.min(7, Math.floor(a.depth * 8))]);
        wing(p, 0.07, -flap - 0.24, 0.86); p.ellipse(0, 0, 1.08, 0.30); p.triangle(-0.40, -0.08, -0.40, 0.09, -0.98, 0.04); wing(p, 0, 0.14 - flap * 1.16, 1);
        p.pop();
      }
    };
  }, host);
  const api = {
    // The far ones are nearly the colour of the sky.
    night(on) { inks = Array.from({ length: 8 }, (_, i) => sketch.lerpColor(sketch.color(on ? '#22334f' : '#c3dbe9'), sketch.color(on ? '#dbe5fa' : '#1c3a52'), 0.34 + i * 0.094)); },
    pause(on) { if (on) sketch.noLoop(); else sketch.loop(); },
  };
  const move = e => { const r = host.getBoundingClientRect(); mouse = e.pointerType === 'touch' ? null : { x: e.clientX - r.left, y: e.clientY - r.top }; };
  addEventListener('pointermove', move, { passive: true });
  const check = () => api.pause(!seen || document.hidden);
  new IntersectionObserver(changes => { seen = changes.at(-1).isIntersecting; check(); }).observe(host); document.addEventListener('visibilitychange', check);
  return api;
}
