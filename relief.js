// The relief map behind a product's hero: light that runs along its contour lines, as in optical fibres, for the first
// LIGHT_FOR seconds the hero is on screen, and a small shift of the whole map with the mouse. The stylesheet draws the
// lines (img/relief.svg as a mask, see style.css); this script reads the same file, so the light stays on them.
// Nothing here runs for visitors who ask for less motion,
// and the drawing stops while the hero is off screen (and, by the browser, while the tab is hidden). The script
// touches nothing until the page has loaded and the browser has a quiet moment, so it never holds up the page itself;
// on touch screens, mostly phones, the light is drawn 30 times a second at the screen's CSS resolution, which looks the
// same at a fraction of the work.
(() => {
  const map = document.querySelector('.relief');
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  if (!map || !motion.matches) return;
  const hero = map.closest('.phero');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const mouse = matchMedia('(hover: hover) and (pointer: fine)');
  const coarse = matchMedia('(pointer: coarse)');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  // A tail fades in BANDS steps, each step drawn as one path for all the pulses at once.
  const BANDS = 8;
  // The light is the page’s entrance: after this many seconds on screen a pulse that ends is not replaced, and once
  // the last one has faded the canvas stays clear and nothing more is drawn.
  const LIGHT_FOR = 15;
  let file = '', lines = [], box = { width: 1920, height: 1080 }, blocks = [];
  let width = 0, height = 0, ratio = 1, scale = 1, originX = 0, originY = 0;
  let pulses = [], glow = '', frame = 0, timer = 0, last = 0, onScreen = true, lit = 0;
  let aimX = 0, aimY = 0, shiftX = 0, shiftY = 0, shift = '', driftX = 0, driftY = 0, drifted = 0, moveX = 0, moveY = 0;

  // tools/lib/relief.mjs writes each line as "M x y" followed by relative "l" steps. Lines too short to carry a pulse
  // are skipped; a closed line ends where it starts, so a pulse can go round it.
  const parse = text => {
    const [, w, h] = text.match(/viewBox="0 0 (\d+) (\d+)"/);
    box = { width: +w, height: +h };
    lines = [];
    for (const part of text.match(/ d="([^"]*)"/)[1].split('M').slice(1)) {
      const n = part.match(/-?(?:\d*\.\d+|\d+)/g).map(Number);
      const xs = [n[0]], ys = [n[1]], along = [0];
      for (let i = 2; i + 1 < n.length; i += 2) {
        xs.push(xs[xs.length - 1] + n[i]);
        ys.push(ys[ys.length - 1] + n[i + 1]);
        along.push(along[along.length - 1] + Math.hypot(n[i], n[i + 1]));
      }
      const length = along[along.length - 1];
      const closed = Math.hypot(xs[xs.length - 1] - xs[0], ys[ys.length - 1] - ys[0]) < 0.5;
      if (length > 300) lines.push({ xs, ys, along, length, closed });
    }
  };

  // The point `at` px along a line, in the map's own units.
  const point = (line, at) => {
    const { xs, ys, along, length } = line;
    at = line.closed ? ((at % length) + length) % length : Math.min(Math.max(at, 0), length);
    let lo = 0, hi = along.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (along[mid] <= at) lo = mid; else hi = mid;
    }
    const k = (at - along[lo]) / (along[hi] - along[lo] || 1);
    return [xs[lo] + (xs[hi] - xs[lo]) * k, ys[lo] + (ys[hi] - ys[lo]) * k];
  };

  // The hero's text and picture in the map box's own px, where they stay however the page scrolls: each line of text
  // as far as it runs (not its whole column, so light still shows beside a short line), and the picture.
  const measure = () => {
    const bg = map.parentElement.getBoundingClientRect();
    const x0 = bg.left + map.offsetLeft, y0 = bg.top + map.offsetTop;
    blocks = [...hero.querySelectorAll('.phero-text > *, .phero-media')].map(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return el.matches('.phero-media') ? el.getBoundingClientRect() : range.getBoundingClientRect();
    }).filter(r => r.width && r.height).map(r => [r.left - x0, r.top - y0, r.right - x0, r.bottom - y0]);
  };

  // How much of the light shows at a point of the map box: none on the text and the picture, coming back over 40 px
  // around them, so the light seems to run under them and never crosses the words.
  const clear = (x, y) => {
    let k = 1;
    for (const [left, top, right, bottom] of blocks) {
      if (x < left - 56 || x > right + 56 || y < top - 56 || y > bottom + 56) continue;
      const d = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
      k = Math.min(k, Math.max(0, (d - 16) / 40));
    }
    return k;
  };

  // A point of the map (its own units) in the map box's px, as the box is moved right now.
  const place = ([x, y]) => [originX + x * scale + moveX, originY + y * scale + moveY];

  // The stylesheet fills the box with the map ("cover", centred); the canvas uses the same fit. The number of pulses
  // follows the part of the hero a window shows: about one per 350 × 350 px, from 3 to 8.
  const fit = () => {
    scale = Math.max(width / box.width, height / box.height);
    originX = (width - box.width * scale) / 2;
    originY = (height - box.height * scale) / 2;
    measure();
    const bg = map.parentElement;
    const count = Math.round(Math.min(8, Math.max(3, (Math.min(bg.clientWidth, innerWidth) * Math.min(bg.clientHeight, innerHeight)) / 120000)));
    while (lit < LIGHT_FOR && pulses.length < count && lines.length) pulses.push(spawn(true));
    pulses.length = Math.min(pulses.length, count);
  };

  // A pulse travels part of one line (a longer line is more likely), brightening at the start and fading at the end.
  // It is placed, when that can be found in a few tries, where the visitor sees most of its way: inside the window
  // and away from the text and the picture. A "warm" one starts partway through, so the map is already alive when the
  // page opens.
  const spawn = warm => {
    const total = lines.reduce((sum, line) => sum + line.length, 0);
    const bg = map.parentElement.getBoundingClientRect();
    const x0 = bg.left + map.offsetLeft, y0 = bg.top + map.offsetTop;
    const seen = at => {
      const [x, y] = place(at);
      return x0 + x > Math.max(bg.left, 0) && x0 + x < Math.min(bg.right, innerWidth)
        && y0 + y > Math.max(bg.top, 0) && y0 + y < Math.min(bg.bottom, innerHeight) && clear(x, y) > 0.5;
    };
    for (let tries = 0; ; tries++) {
      let pick = Math.random() * total, line = lines[0];
      for (line of lines) if ((pick -= line.length) < 0) break;
      const tail = 90 + Math.random() * 100, speed = 55 + Math.random() * 75, dir = Math.random() < 0.5 ? 1 : -1;
      const span = Math.min(300 + Math.random() * 600, line.closed ? Infinity : line.length * 0.9);
      const start = line.closed ? Math.random() * line.length : Math.random() * (line.length - span) + (dir < 0 ? span : 0);
      const shown = [0.2, 0.5, 0.8].map(k => seen(point(line, start + dir * span * k)));
      if ((shown[1] && (shown[0] || shown[2])) || tries > 16) {
        return { line, tail, speed, dir, span, start, age: warm ? (Math.random() * span) / speed : 0 };
      }
    }
  };

  const draw = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, originX * ratio, originY * ratio);
    const bands = Array.from({ length: BANDS + 1 }, () => new Path2D());
    const heads = [];
    for (const p of pulses) {
      const travelled = p.age * p.speed, done = travelled / p.span;
      const strength = Math.max(0, Math.min(1, done / 0.2, (1 - done) / 0.3));
      const head = p.start + p.dir * travelled, steps = Math.ceil(p.tail / 4);
      let from = point(p.line, head), band = 0;
      heads.push([from, strength * clear(...place(from))]);
      for (let i = 1; i <= steps; i++) {
        const to = point(p.line, head - (p.dir * p.tail * i) / steps);
        const b = Math.ceil(strength * clear(...place(to)) * (1 - (i - 0.5) / steps) ** 1.6 * BANDS);
        if (b > 0) {
          if (b !== band) bands[b].moveTo(from[0], from[1]);
          bands[b].lineTo(to[0], to[1]);
        }
        band = b;
        from = to;
      }
    }
    // A white thread runs through the middle of the coloured light, its hottest part, so the light is brighter than
    // the line it runs on. It keeps a sharp edge with no glow around it, in the dark too, where a halo reads as neon.
    const layers = dark.matches ? [[glow, 1.6, 0.7], ['#fff', 0.7, 0.45]]
      : [[glow, 3, 1], ['#fff', 1.8, 0.45], ['#fff', 0.8, 0.9]];
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    for (const [colour, lineWidth, alpha] of layers) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = lineWidth;
      for (let b = 1; b <= BANDS; b++) {
        ctx.globalAlpha = (alpha * b) / BANDS;
        ctx.stroke(bands[b]);
      }
    }
    const spots = dark.matches ? [[glow, 1.2, 0.7], ['#fff', 0.6, 0.6]] : [[glow, 1.5, 1], ['#fff', 0.9, 0.45], ['#fff', 0.4, 0.9]];
    for (const [[x, y], strength] of heads) {
      if (!strength) continue;
      for (const [colour, radius, alpha] of spots) {
        ctx.globalAlpha = alpha * strength;
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = timer = 0;
  };

  const tick = now => {
    // Up to about 100 frames a second, 30 on touch screens: a faster screen would only multiply the work, not the
    // smoothness. The pulses move by the time that passed, so their speed stays the same. On touch screens the next
    // frame is asked for only when it is nearly due, so the browser is not woken up for the frames in between.
    if (coarse.matches) timer = setTimeout(() => { timer = 0; frame = requestAnimationFrame(tick); }, 24);
    else frame = requestAnimationFrame(tick);
    if (!coarse.matches && last && now - last < 10) return;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    // The map follows the mouse with a little delay, up to about 2.5 % of its size either way.
    let followX = 0, followY = 0;
    if (mouse.matches) {
      const ease = 1 - Math.exp(-dt / 0.45);
      shiftX += (aimX - shiftX) * ease;
      shiftY += (aimY - shiftY) * ease;
      followX = shiftX * width * 0.05;
      followY = shiftY * height * 0.06;
      const next = `translate3d(${followX.toFixed(1)}px, ${followY.toFixed(1)}px, 0)`;
      if (next !== shift) map.style.transform = shift = next;
    }
    // Where the box is now: the stylesheet's slow drift (a percentage of the box, read ten times a second, which is
    // often enough for a 30 s sway) plus the shift with the mouse.
    if (now - drifted > 100) {
      const [x, y = '0'] = getComputedStyle(map).translate.split(' ');
      const amount = (value, size) => (value.endsWith('%') ? (parseFloat(value) * size) / 100 : parseFloat(value) || 0);
      driftX = amount(x, width);
      driftY = amount(y, height);
      drifted = now;
    }
    moveX = driftX + followX;
    moveY = driftY + followY;
    // Once the light is over, the loop runs only while the map still eases towards the mouse; a move starts it again.
    if (!pulses.length) {
      if (lit >= LIGHT_FOR && Math.abs(aimX - shiftX) < 1e-3 && Math.abs(aimY - shiftY) < 1e-3) stop();
      return;
    }
    lit += dt;
    for (let i = pulses.length - 1; i >= 0; i--) {
      pulses[i].age += dt;
      if (pulses[i].age * pulses[i].speed < pulses[i].span) continue;
      if (lit < LIGHT_FOR) pulses[i] = spawn(false);
      else pulses.splice(i, 1);
    }
    draw();
  };

  const run = () => {
    const go = onScreen && motion.matches;
    if (go && !frame && !timer) {
      last = 0;
      frame = requestAnimationFrame(tick);
    } else if (!go && (frame || timer)) {
      stop();
    }
    if (!motion.matches) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      map.style.transform = shift = '';
    }
  };

  // The stylesheet picks the wide or the tall map by the hero's shape; load the lines of the one in use.
  const load = async () => {
    const style = getComputedStyle(map, '::before');
    const next = (style.maskImage || style.webkitMaskImage || '').match(/url\(["']?([^"')]+)/)?.[1];
    if (!next || next === file) return;
    file = next;
    const text = await (await fetch(next)).text();
    if (next !== file) return;
    parse(text);
    pulses = [];
    fit();
  };

  const paint = () => { glow = getComputedStyle(map).color; };

  // All of it waits for the page's load event and then for an idle moment (Safari has no requestIdleCallback). While
  // the page is still being built, even asking whether the web font is ready makes the browser lay out the whole page
  // at once, and again when the font arrives: on a slow phone that blocked the page for over a second before its
  // first paint.
  const begin = () => {
    map.append(canvas);
    paint();
    // Sizes from the layout, which the map's transforms leave alone. The canvas keeps to about 8 million pixels, so a
    // large sharp screen does not multiply the work, and to one pixel per CSS pixel on touch screens.
    new ResizeObserver(() => {
      width = map.clientWidth;
      height = map.clientHeight;
      ratio = Math.min(coarse.matches ? 1 : devicePixelRatio || 1, 2, Math.sqrt(8e6 / Math.max(1, width * height)));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      fit();
      load();
    }).observe(map);
    new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      run();
    }).observe(map.parentElement);
    // The web font changes where the lines of text end.
    document.fonts.ready.then(measure);
    dark.addEventListener('change', paint);
    motion.addEventListener('change', run);
  };
  const idle = () => (window.requestIdleCallback ? requestIdleCallback(begin, { timeout: 2000 }) : setTimeout(begin, 200));
  if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    aimX = event.clientX / innerWidth - 0.5;
    aimY = event.clientY / innerHeight - 0.5;
    if (!frame && !timer && canvas.isConnected) run();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    aimX = aimY = 0;
    if (!frame && !timer && canvas.isConnected) run();
  });
})();
