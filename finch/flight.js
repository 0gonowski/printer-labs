// Kinematics in perch units, seconds and radians. Evaluate from flight time, so the wrist,
// the tail and contact with the perch stay in sync even if a phone skips a frame.
import { clamp, mix, smooth } from './shape.js?v=01653f8f9a';

const { sin, cos, PI, min, max, abs } = Math;
const TAU = 2 * PI;

// A cycle begins at the top. On the power stroke the wing reaches full span. On recovery
// the elbow folds back, the wrist leads and the outer primaries trail, then fan out again.
export function stroke(cycles, brake = 0, bound = 0, loaded = false, tight = 0) {
  const phase = cycles * TAU;
  const a = phase + 0.19 * (1 - cos(phase));
  const recovery = smooth(-0.15, 0.96, -sin(a - 0.18));
  const drive = sin(a);
  const amplitude = (loaded ? 0.775 : 0.96) * (1 - 0.28 * brake) * (1 - bound);
  const base = mix(loaded ? 0.26 : 0.16, 0.38, brake);
  // Under a low header the last beats reach wider and lower. The downstroke is free.
  const lift = angle => angle - 0.41 * tight * max(0, angle);
  return {
    shoulder: lift(base + amplitude * cos(a)),
    forearm: lift(base + amplitude * (cos(a - 0.20) + 0.18 * recovery)),
    hand: lift(base + amplitude * (cos(a - 0.47) - 0.38 * recovery)),
    tip: lift(base + amplitude * (cos(a - 0.77) - 0.55 * recovery)),
    flex: mix(0.055 + 0.80 * recovery, 0.96, bound),
    sweep: 0.065 - 0.14 * drive + 0.10 * recovery - 0.14 * brake,
    twist: 0.06 + 0.23 * drive - 0.32 * recovery + 0.18 * brake,
    camber: 0.105 + 0.065 * drive - 0.14 * recovery,
  };
}

// A short leg push precedes the first downstroke. With a walk-on from outside the
// viewport the bird is already airborne. Leave the time of arrival fixed for the page.
export function flightPath(f, end, unit) {
  const dx = end.x - f.start.x, dy = end.y - f.start.y;
  const elapsed = f.t * f.time;
  const prep = f.entering ? 0 : min(0.112, f.time * 0.20);
  const air = f.time - prep, t = f.t >= 1 ? 1 : clamp((elapsed - prep) / air);
  const push = prep ? smooth(0, prep, elapsed) : 1;
  const brake = f.away ? 0 : smooth(1 - min(0.42 / air, 0.48), 1, t);
  // Carry momentum into the approach. Only the horizontal component slows to zero;
  // the legs will absorb the remaining vertical speed on contact.
  const s = f.away ? t * (0.46 + 0.54 * t) : (t - max(0, t - 0.54) ** 2 / 0.92) / 0.77;
  // Descend early on tall pages. Limit the final sink speed independently of the drop
  // from the top of the viewport, including when a scroll changes the destination.
  const arch = 4 * clamp(abs(dx) * 0.21, 0.48 * unit, 1.94 * unit) * f.high;
  const drop = min(arch, air * unit * 2.1);
  const x = f.start.x + dx * s;
  const y = f.away ? f.start.y + dy * s : f.start.y + dy * t * (2 - t) - drop * t * (1 - t);
  const beats = max(2, Math.round(air * (f.item ? 6.55 : 7.25)));
  // The last beat slows into a high braking stroke, always reaching its apex at touchdown.
  const cycles = beats * (t + (f.away ? 0 : 0.47 * (1 - t) * t ** 5))
    + 0.055 * sin(4 * PI * t) * sin(PI * t);
  const bound = (f.item || f.away || air < 0.85) ? 0 : smooth(0.20, 0.34, t) * (1 - smooth(0.39, 0.51, t));
  const airborne = (f.entering ? 1 : smooth(0, 0.13, t)) * (1 - brake);
  const speed = clamp(f.far / (air * unit * 5), 0, 1);
  const lean = mix(-0.35, -0.57, speed);
  const wave = cos(cycles * TAU - 0.82) * airborne * (1 - bound);
  const pitch = mix(mix(-0.12 * push, lean, f.entering ? 1 : smooth(0, 0.18, t)), 0.165, brake) - wave * 0.022;
  const height = 0.14 * push - 0.165 * sin(PI * push) - wave * 0.034 - bound * 0.045;
  const extend = f.item ? 1 : smooth(0.14, 0.86, brake);
  const tuck = f.item ? 0 : (f.entering ? 1 : smooth(0, 0.14, t)) * (1 - extend);
  const fan = mix(0.13 + 0.29 * (1 - speed) - 0.12 * bound, 1, brake) * push;
  return {
    x, y, t, push, brake, airborne, pitch, height, tuck, fan,
    reach: f.item || f.away ? 0 : extend * (1 - smooth(0.79, 1, brake)),
    open: push * (1 - 0.70 * bound),
    stroke: stroke(cycles, brake, bound, !!f.item, (f.tight || 0) * smooth(0.52, 0.82, t)),
    tail: push * (0.075 * airborne + 0.115 * sin(PI * brake) - 0.15 * brake) + wave * 0.035,
  };
}

// The feet stay planted. Drop the whole ribcage between the legs, then recover with a
// smaller counter-movement. Close the hand before settling the shoulder and tail.
export const SETTLE = 0.39;
export function touchdown(time, loaded, hop = false, tight = 0) {
  const compression = clamp(time / 0.106);
  const contact = (1 - compression) ** 2 * (1 + 1.26 * compression);
  const recover = smooth(0.106, 0.268, time);
  const lift = sin(PI * smooth(0.17, SETTLE, time));
  const fold = smooth(0.027, hop ? 0.195 : 0.28, time);
  const finish = smooth(0, 0.30, time);
  const strength = hop ? 0.64 : 1;
  const wing = stroke(0, 1, 0, loaded, tight);
  const wrist = smooth(0.005, 0.18, time), shoulder = smooth(0.045, 0.265, time);
  wing.shoulder = mix(wing.shoulder, 0.02, shoulder);
  wing.forearm = mix(wing.forearm, 0.03, shoulder);
  wing.hand = mix(wing.hand, -0.19, wrist);
  wing.tip = mix(wing.tip, -0.39, wrist);
  wing.flex += 0.83 * wrist;
  wing.sweep += 0.32 * wrist;
  wing.twist *= 1 - wrist;
  return {
    pitch: (0.165 * contact - 0.092 * (1 - contact) * (1 - recover) + lift * 0.018) * strength,
    height: (0.14 * contact - 0.099 * (1 - contact) * (1 - recover) + lift * 0.016) * strength,
    fan: (1 - finish) * strength, open: (1 - fold) * (hop ? 0.57 : 1), stroke: wing,
    tail: strength * (-0.15 * contact - 0.065 * sin(PI * smooth(0, 0.23, time)) + lift * 0.018),
    tuck: 0, reach: 0,
  };
}

export const REST = { open: 0, fan: 0, tail: 0, pitch: 0, height: 0, tuck: 0, reach: 0 };
