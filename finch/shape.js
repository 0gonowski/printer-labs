// The finch's body is a set of smoothly joined ellipsoids. tools/finch/grow.mjs grows feathers on
// this surface at build time. The bird looks along +x, y is height above the perch, z points to its left.
const { hypot, min, max, cos, sin } = Math;
export const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const norm = v => { const l = hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// Long axis of the body runs from rump to breast. Keep the keel clear of the perch, with the
// hocks tucked up under the plumage. The eyes and bill move about the base of the skull.
export const PARTS = {
  head: { c: [0.40, 1.405, 0], r: [0.43, 0.40, 0.405], a: 0.05 },
  neck: { c: [0.255, 1.12, 0], r: [0.45, 0.42, 0.405], a: 0.48 },
  breast: { c: [0.245, 0.875, 0], r: [0.54, 0.50, 0.48], a: 0.74 },
  belly: { c: [-0.07, 0.765, 0], r: [0.615, 0.45, 0.465], a: 0.32 },
  back: { c: [-0.15, 0.925, 0], r: [0.64, 0.345, 0.41], a: 0.48 },
  rump: { c: [-0.50, 0.655, 0], r: [0.435, 0.225, 0.285], a: 0.345 },
};
const LIST = Object.values(PARTS);
const JOIN = 0.155;
export const NECK = [0.37, 1.345, 0], BEAK = [0.71, 1.387, 0], TAIL_TIP = [-1.735, 0.145, 0], EYE = [0.56, 1.46];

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
// The surface seen from the bird's left at (x, y): used to seat the eyes in the skull.
export function flank(x, y) {
  let z = 0.75;
  for (let i = 0; i < 40; i++) { const d = distance(x, y, z); if (d < 0.002) return z; z -= max(d * 0.7, 0.004); if (z < 0.05) break; }
  return max(z, 0.05);
}
