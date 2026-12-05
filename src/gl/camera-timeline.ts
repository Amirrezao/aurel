/**
 * Camera timeline: keyframed shots, sampled by a progress value (scroll) or
 * by time (the opening reveal), and followed with inertia.
 *
 *  - Between keys the shot is interpolated with a CENTRIPETAL Catmull-Rom
 *    spline (alpha = 0.5, Barry-Goldman form). Of the Catmull-Rom family it
 *    is the only parameterisation proven to never form cusps or
 *    self-intersections inside a segment and it does not overshoot, so the
 *    camera passes through every key without wobbling past it (Yuksel,
 *    Schaefer & Keyser 2011). The whole shot is one point in shot-space, so
 *    yaw, pitch, dolly and light move as one gesture, not channel by channel.
 *  - The camera never jumps to the sampled shot: it follows it with a
 *    critically damped spring (the SmoothDamp form from Game Programming
 *    Gems 4, also used by Unity and Unreal). Critically damped means the
 *    fastest approach with no oscillation, and it is exact for any frame
 *    time, so 60 Hz and 120 Hz screens move identically.
 */

export interface Shot {
  /** orbit around the watch, degrees (+ = camera moves right) */
  yaw: number;
  /** orbit, degrees (+ = camera rises, looking down onto the dial) */
  pitch: number;
  /** camera roll, degrees */
  roll: number;
  /** distance factor (1 = the stand's own framing, < 1 closer) */
  dolly: number;
  /** key light and environment factors (1 = the phase's own level) */
  key: number;
  env: number;
}

export const NEUTRAL: Shot = { yaw: 0, pitch: 0, roll: 0, dolly: 1, key: 1, env: 1 };
const CHANNELS = ['yaw', 'pitch', 'roll', 'dolly', 'key', 'env'] as const;
/** Scale of each channel in shot-space distances (degrees vs factors). */
const WEIGHT: Record<(typeof CHANNELS)[number], number> = { yaw: 1 / 30, pitch: 1 / 30, roll: 1 / 30, dolly: 3, key: 2, env: 2 };

export interface Key { at: number; shot: Shot }

function dist(a: Shot, b: Shot): number {
  let s = 0;
  for (const c of CHANNELS) { const d = (a[c] - b[c]) * WEIGHT[c]; s += d * d; }
  return Math.sqrt(s);
}

function lerpShot(a: Shot, b: Shot, t: number): Shot {
  const o = { ...a };
  for (const c of CHANNELS) o[c] = a[c] + (b[c] - a[c]) * t;
  return o;
}

/** One centripetal Catmull-Rom segment between p1 and p2, u in 0..1. */
function centripetal(p0: Shot, p1: Shot, p2: Shot, p3: Shot, u: number): Shot {
  const k = (a: Shot, b: Shot) => Math.max(1e-4, Math.sqrt(dist(a, b))); // alpha = 0.5
  const t0 = 0, t1 = t0 + k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const mix = (a: Shot, b: Shot, ta: number, tb: number) => lerpShot(a, b, (t - ta) / (tb - ta));
  const a1 = mix(p0, p1, t0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, t0, t2), b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

export class CameraTimeline {
  private readonly keys: Key[];

  constructor(keys: Key[]) {
    this.keys = [...keys].sort((a, b) => a.at - b.at);
  }

  sample(p: number): Shot {
    const k = this.keys;
    if (p <= k[0].at) return { ...k[0].shot };
    if (p >= k[k.length - 1].at) return { ...k[k.length - 1].shot };
    let i = 0;
    while (k[i + 1].at < p) i++;
    const p1 = k[i].shot, p2 = k[i + 1].shot;
    // Ends: mirror the neighbour, so the curve leaves the end key straight.
    const p0 = i > 0 ? k[i - 1].shot : lerpShot(p2, p1, 2);
    const p3 = i + 2 < k.length ? k[i + 2].shot : lerpShot(p1, p2, 2);
    const u = (p - k[i].at) / (k[i + 1].at - k[i].at);
    return centripetal(p0, p1, p2, p3, u);
  }
}

/** A shot that follows its target with a critically damped spring per channel. */
export class ShotSpring {
  readonly value: Shot = { ...NEUTRAL };
  private readonly vel: Shot = { yaw: 0, pitch: 0, roll: 0, dolly: 0, key: 0, env: 0 };

  /** Step towards `target`. smoothTime ≈ seconds to (almost) arrive. Returns true while moving. */
  step(target: Shot, smoothTime: number, dt: number): boolean {
    let moving = false;
    if (smoothTime <= 0 || dt <= 0) {
      for (const c of CHANNELS) { this.value[c] = target[c]; this.vel[c] = 0; }
      return false;
    }
    const omega = 2 / smoothTime;
    const x = omega * dt;
    const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (const c of CHANNELS) {
      const change = this.value[c] - target[c];
      const temp = (this.vel[c] + omega * change) * dt;
      this.vel[c] = (this.vel[c] - omega * temp) * e;
      this.value[c] = target[c] + (change + temp) * e;
      const tol = c === 'dolly' || c === 'key' || c === 'env' ? 0.0005 : 0.02;
      if (Math.abs(this.value[c] - target[c]) > tol || Math.abs(this.vel[c]) > tol) moving = true;
      else { this.value[c] = target[c]; this.vel[c] = 0; }
    }
    return moving;
  }

  snap(target: Shot): void {
    this.step(target, 0, 0);
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Act I, "the watch comes out of the dark" (creative direction §4): first a
 * glint travels along the edge of the bezel, then the glass catches it, then
 * the whole studio comes up. Time-driven, 2.6 s, after the intro curtain.
 * Returns the shot plus the key light's sweep angle (degrees, 0 = home).
 */
export function revealAt(t: number): { shot: Shot; sweep: number; done: boolean } {
  const env = 0.04 + 0.96 * smooth(0.9, 2.6, t);
  // The key light swings in from far left: a moving highlight on the bezel.
  const sweep = -110 * (1 - smooth(0, 1.7, t));
  const key = 0.25 + 1.35 * smooth(0, 0.5, t) - 0.6 * smooth(1.1, 2.4, t);
  const settle = 1 - Math.pow(1 - Math.min(1, t / 2.6), 3); // ease-out cubic
  const shot: Shot = { yaw: 10 * (1 - settle), pitch: 7 * (1 - settle), roll: 0, dolly: 1 + 0.1 * (1 - settle), key, env };
  return { shot, sweep, done: t >= 2.6 };
}
