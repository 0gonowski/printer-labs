// A light that follows the pointer over a plumage (.coat), a little behind it, so that the feathers shine where one looks.
export function shine(coat, area = coat.parentElement) {
  if (!matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
  const light = document.createElement('i'), to = { x: 0, y: 0 }, at = { x: 0, y: 0 }; let frame = 0, on = false; coat.append(light);
  const step = () => {
    frame = 0; at.x += (to.x - at.x) * 0.1; at.y += (to.y - at.y) * 0.1; light.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
    if (Math.hypot(to.x - at.x, to.y - at.y) > 0.5) frame = requestAnimationFrame(step);
  };
  area.addEventListener('pointermove', e => {
    const r = coat.getBoundingClientRect(); to.x = e.clientX - r.left; to.y = e.clientY - r.top;
    if (!on) { on = true; Object.assign(at, to); light.style.opacity = 1; } frame ||= requestAnimationFrame(step);
  }, { passive: true });
  area.addEventListener('pointerleave', () => { on = false; light.style.opacity = 0; });
}
