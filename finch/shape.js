// The finch's body: the bird of the logo (site/_brand/mark.svg) in three dimensions, as a few smoothly joined
// ellipsoids. tools/finch/grow.mjs grows the feathers on this surface when the site is built; bird.js lays the folded
// wings on it. Units: 1 is 20 units of the logo's drawing. x points where the bird looks, y up from the perch, z to its
// left side.
const { hypot, min, max, cos, sin } = Math;
export const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const norm = v => { const l = hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// Centre, half axes and turn (around z) of each part, read off the logo's outline.
export const PARTS = {
  head: { c: [0.17, 1.35, 0], r: [0.50, 0.485, 0.45], a: 0 },
  neck: { c: [0.14, 0.98, 0], r: [0.49, 0.46, 0.44], a: 0 },
  breast: { c: [0.22, 0.62, 0], r: [0.485, 0.50, 0.47], a: 0 },
  belly: { c: [0.04, 0.44, 0], r: [0.54, 0.42, 0.47], a: 0 },
  back: { c: [-0.14, 0.72, 0], r: [0.43, 0.60, 0.41], a: -0.32 },
  rump: { c: [-0.44, 0.37, 0], r: [0.38, 0.19, 0.22], a: 0.765 },
};
const LIST = Object.values(PARTS);
const JOIN = 0.13;
export const BEAK = [0.56, 1.33, 0], TAIL_TIP = [-1.12, -0.22, 0], EYE = [0.375, 1.44];

export function distance(x, y, z) {
  let d = 9;
  for (const { c, r, a } of LIST) {
    let px = x - c[0], py = y - c[1]; const pz = z - c[2];
    if (a) { const s = sin(a), k = cos(a); [px, py] = [px * k + py * s, py * k - px * s]; }
    const k0 = hypot(px / r[0], py / r[1], pz / r[2]), k1 = hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
    const e = k1 ? k0 * (k0 - 1) / k1 : -0.4;
    const h = clamp(0.5 + 0.5 * (d - e) / JOIN);
    d = mix(d, e, h) - JOIN * h * (1 - h);
  }
  return d;
}
export const normal = (x, y, z) => {
  const e = 0.004;
  return norm([distance(x + e, y, z) - distance(x - e, y, z), distance(x, y + e, z) - distance(x, y - e, z), distance(x, y, z + e) - distance(x, y, z - e)]);
};
// The surface seen from the bird's left at (x, y): used to lay the folded wing on the flank.
export function flank(x, y) {
  let z = 0.75;
  for (let i = 0; i < 40; i++) { const d = distance(x, y, z); if (d < 0.002) return z; z -= max(d * 0.7, 0.004); if (z < 0.05) break; }
  return max(z, 0.05);
}
