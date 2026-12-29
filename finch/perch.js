// Perched attention and balance, in seconds and radians. Yaw is positive towards
// the viewer here. Actor mirrors it when the bird sits facing the other way.
import { clamp, smooth } from './shape.js?v=7bccd72c3a';

const between = (lo, hi) => lo + Math.random() * (hi - lo);
const pulse = (t, rise, hold, end) => smooth(0, rise, t) * (1 - smooth(hold, end, t));

// Sweep the third eyelid first. The upper lid closes quickly and takes a little
// longer to lift. Evaluate directly so even a short blink closes at 30 fps.
export function blink(t) {
  return {
    membrane: pulse(t, 0.036, 0.077, 0.128),
    lid: pulse(t - 0.012, 0.039, 0.073, 0.151),
  };
}

// A quick lift, a slower return, then a small settling motion. Long feathers
// follow the base of the tail a fraction later.
export function flick(t) {
  return pulse(t, 0.095, 0.126, 0.34) - 0.12 * pulse(t - 0.29, 0.09, 0.09, 0.23);
}

export class PerchMotion {
  constructor() { this.reset(0); }
  reset(now) {
    this.nextLook = now + 0.53;
    this.nextBlink = now + between(0.55, 0.68);
    this.nextFlick = now + between(0.77, 1.06);
    this.nextRuffle = now + between(6, 10);
    this.blinkAt = this.flickAt = this.ruffleAt = -Infinity;
    this.turnAt = -Infinity;
    this.power = this.side = 0;
    this.again = false;
    this.interested = false;
    this.view = this.previous = null;
    this.follow = null;
    this.goal = { yaw: 0.10, pitch: 0, roll: 0 };
  }
  // Alternate a wider survey with a closer look. Each has a second point of
  // interest, separated from the first by a brief, very still fixation.
  scan(now) {
    if (this.follow) {
      this.goal = this.follow;
      this.follow = null;
      this.nextLook = now + (this.view === 'visitor' ? between(0.47, 0.84) : between(0.78, 1.55));
      return;
    }
    const views = ['visitor', 'sky', 'below', 'side'].filter(v => v !== this.view && v !== this.previous);
    this.previous = this.view;
    this.view = this.view ? views[Math.floor(Math.random() * views.length)] : 'visitor';
    const tilt = Math.random() < 0.5 ? -1 : 1;
    switch (this.view) {
      case 'visitor':
        this.goal = { yaw: between(0.43, 0.58), pitch: 0.04, roll: 0 };
        this.follow = { yaw: between(0.84, 1.03), pitch: -0.084, roll: tilt * between(0.21, 0.32) };
        break;
      case 'sky':
        this.goal = { yaw: -0.21, pitch: between(0.19, 0.32), roll: 0.08 };
        this.follow = { yaw: between(0.14, 0.47), pitch: 0.17, roll: -0.12 };
        break;
      case 'below':
        this.goal = { yaw: between(0.08, 0.31), pitch: -0.38, roll: 0.12 };
        this.follow = { yaw: -0.14, pitch: -0.16, roll: -0.04 };
        break;
      case 'side':
        this.goal = { yaw: between(-0.65, -0.43), pitch: 0.065, roll: -0.04 };
        this.follow = { yaw: between(-0.11, 0.10), pitch: 0.035, roll: 0 };
        break;
    }
    if (this.view !== 'visitor' && Math.random() < 0.28) this.follow = null;
    this.nextLook = now + (this.follow ? between(0.28, 0.57) : between(0.85, 1.44));
  }

  moving(now) {
    return now - this.turnAt < 0.25 || now - this.blinkAt < 0.17 ||
      now - this.flickAt < (this.again ? 0.86 : 0.55) || now - this.ruffleAt < 0.62;
  }

  update(now, target, pet) {
    const old = this.goal;
    if (target) {
      const [yaw, pitch] = target;
      const moved = Math.hypot(yaw - old.yaw, pitch - old.pitch) > 0.095;
      if (!this.interested || (moved && now >= this.nextLook)) {
        this.goal = { yaw, pitch, roll: pet ? 0.23 : between(-0.095, 0.095) };
        this.nextLook = now + between(0.09, 0.16);
        this.follow = null;
      }
    } else if (this.interested) {
      this.nextLook = now + 0.18;
    } else if (now >= this.nextLook) this.scan(now);
    this.interested = !!target;

    const { yaw, pitch, roll } = this.goal;
    const turn = Math.hypot(yaw - old.yaw, pitch - old.pitch);
    if (turn > 0.32 && now - this.blinkAt > 0.95 && (now > this.nextBlink - 0.5 || Math.random() < 0.55)) {
      this.nextBlink = now;
    }
    if (now >= this.nextBlink) {
      const double = now - this.blinkAt > 0.5 && Math.random() < 0.12;
      this.blinkAt = now;
      this.nextBlink = now + (double ? 0.26 : between(1.9, 4.4));
    }
    if (now >= this.nextFlick) {
      this.flickAt = now;
      this.power = between(0.17, 0.29);
      this.side = between(-0.14, 0.14);
      this.again = Math.random() < 0.24;
      this.nextFlick = now + between(2.1, 4.8);
    }
    if (now >= this.nextRuffle && now - this.flickAt > 0.62 && !target) {
      this.ruffleAt = now;
      this.nextRuffle = now + between(10, 17);
      this.nextLook = now + 0.64;
      this.nextFlick = Math.max(this.nextFlick, now + 0.7);
      if (now - this.blinkAt > 0.55) this.blinkAt = now;
      this.nextBlink = now + between(1.8, 3.3);
    }
    const tailTime = now - this.flickAt, shakeTime = now - this.ruffleAt;
    const lift = flick(tailTime) + (this.again ? 0.58 * flick(tailTime - 0.31) : 0);
    const fluff = pulse(shakeTime, 0.12, 0.21, 0.61);
    const shake = fluff ? Math.sin(shakeTime * 62) * pulse(shakeTime, 0.10, 0.17, 0.46) : 0;
    // The actor can skip alternate frames during long holds, never mid-gesture.
    if (this.goal !== old) this.turnAt = now;
    const down = clamp(-pitch / 0.45), high = clamp(pitch / 0.32);
    return {
      yaw, pitch, roll, ...blink(now - this.blinkAt),
      lean: 0.028 * high - 0.065 * down - 0.02 * lift, bank: 0.082 * roll + 0.17 * this.side * lift,
      stretch: 0.044 * high - 0.028 * down, forward: 0.062 * down + 0.024 * Math.abs(roll),
      tail: -this.power * lift - 0.045 * fluff,
      sway: this.side * lift,
      fan: 0.175 * Math.max(0, lift) + 0.12 * fluff, fluff, shake,
    };
  }
}
