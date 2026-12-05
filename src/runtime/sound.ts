/**
 * Sound: the watch's own voice, the room around it, and the small
 * sounds of the controls. Off by default; the Sound switch in the header
 * turns it on for the whole site (stored, like the light mode).
 *
 *  - The tick is the escapement, synthesised once into two buffers (tick and
 *    tock): a real lever escapement makes three clicks per beat, the unlock,
 *    the impulse and the lock, a few milliseconds apart, each ringing the
 *    case's high metallic modes. Eight beats a second (28,800 vph).
 *  - Ticks are scheduled on the audio clock with a short lookahead (a timer
 *    every 25 ms queues every beat due in the next 120 ms), so main-thread
 *    work never makes them stumble. Beats sit on the wall-clock grid, the
 *    same grid the 3D seconds hand steps on, so you hear the beat you see.
 *  - The tick is only heard while a watch is on screen, louder as it fills
 *    the view, clearer at night (creative direction §8), and never faster
 *    when you scroll faster: the rate is the movement's, not the page's.
 *  - A very quiet room tone follows the light phase: a gallery by day, a
 *    deeper hush at night.
 *  - The page declares itself "ambient" audio (Audio Session API, where
 *    available), so it mixes with the visitor's own music instead of
 *    stopping it, and follows the phone's silent switch.
 *  - Hidden tab, back/forward cache: the audio clock is suspended.
 */

const KEY = 'aurel-sound';
const BEAT = 0.125;            // s, 28,800 vph
const LOOKAHEAD = 0.12;        // s of audio scheduled ahead
const TIMER = 25;              // ms between scheduler passes

type Ctx = AudioContext;

function stored(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** Three damped clicks of a lever escapement, ringing a few metallic modes. */
function escapement(ctx: Ctx, tock: boolean): AudioBuffer {
  const sr = ctx.sampleRate, len = Math.round(sr * 0.03);
  const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  // Case and movement modes (Hz) with their decay times (s).
  const shift = tock ? 0.93 : 1;
  const modes = [[3150, 0.006], [4720, 0.0045], [6880, 0.0032], [9300, 0.0022], [1850, 0.008]];
  // unlock, impulse, lock: times (s) and strengths
  const hits: [number, number][] = [[0, 0.45], [0.0024, 1], [0.0061, 0.7]];
  let seed = tock ? 7 : 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (const [t0, amp] of hits) {
    const i0 = Math.round(t0 * sr);
    for (const [f, tau] of modes) {
      const w = 2 * Math.PI * f * shift, ph = rnd() * 6.28;
      for (let i = i0; i < len; i++) {
        const t = (i - i0) / sr;
        d[i] += amp * Math.exp(-t / tau) * Math.sin(w * t + ph) * 0.22;
      }
    }
    // a little broadband grit at each contact
    for (let i = i0; i < Math.min(len, i0 + Math.round(sr * 0.0007)); i++) d[i] += rnd() * amp * 0.5;
  }
  return buf;
}

function brownNoise(ctx: Ctx, seconds: number): AudioBuffer {
  const len = Math.round(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  // fade the loop seam
  const f = Math.round(ctx.sampleRate * 0.05);
  for (let i = 0; i < f; i++) { const k = i / f; d[i] *= k; d[len - 1 - i] *= k; }
  return buf;
}

interface Presence { el: Element; ratio: number; boost: () => number }

class SoundEngine {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private tickBus: GainNode | null = null;
  private room: GainNode | null = null;
  private roomFilter: BiquadFilterNode | null = null;
  private pan: StereoPannerNode | null = null;
  private tick: [AudioBuffer, AudioBuffer] | null = null;
  private timer = 0;
  private nextBeat = 0;        // wall-clock beat index scheduled up to
  private offset: number | null = null; // wall time minus audio time, smoothed
  private watches: Presence[] = [];
  private io: IntersectionObserver | null = null;

  get on(): boolean { return stored(); }

  /** Create or resume the audio clock. Must run inside a user gesture the first time. */
  wake(): void {
    if (!this.on) return;
    if (!this.ctx) this.build();
    if (this.ctx && this.ctx.state !== 'running' && document.visibilityState === 'visible') void this.ctx.resume();
    this.startScheduler();
  }

  private build(): void {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
    } catch { /* not supported */ }
    let ctx: Ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { return; }
    this.ctx = ctx;
    // A gentle limiter at the end, so no combination of sounds ever clips.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -10; limit.knee.value = 8; limit.ratio.value = 6; limit.attack.value = 0.002; limit.release.value = 0.12;
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(limit).connect(ctx.destination);
    this.master = master;

    this.pan = ctx.createStereoPanner();
    this.tickBus = ctx.createGain();
    this.tickBus.gain.value = 0;
    this.tickBus.connect(this.pan).connect(master);
    this.tick = [escapement(ctx, false), escapement(ctx, true)];

    // Room tone: looped brown noise, low-passed by the light phase.
    const src = ctx.createBufferSource();
    src.buffer = brownNoise(ctx, 3);
    src.loop = true;
    this.roomFilter = ctx.createBiquadFilter();
    this.roomFilter.type = 'lowpass';
    this.room = ctx.createGain();
    this.room.gain.value = 0;
    src.connect(this.roomFilter).connect(this.room).connect(master);
    src.start();
    this.applyPhase();
    document.documentElement.addEventListener('aurel:phase', () => this.applyPhase());
  }

  private night(): boolean {
    return document.documentElement.dataset.phase === 'night';
  }

  private applyPhase(): void {
    if (!this.ctx || !this.room || !this.roomFilter) return;
    const t = this.ctx.currentTime, n = this.night();
    this.roomFilter.frequency.setTargetAtTime(n ? 170 : 420, t, 1.2);
    this.room.gain.setTargetAtTime(this.on ? (n ? 0.0045 : 0.007) : 0, t, 1.2);
  }

  /** A watch on this page: its tick is heard while the element is on screen. */
  watch(el: Element | null, boost: () => number = () => 1): void {
    if (!el) return;
    if (!this.io) {
      this.io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const p = this.watches.find((w) => w.el === e.target);
          if (p) p.ratio = e.isIntersecting ? e.intersectionRatio : 0;
        }
      }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    }
    this.watches.push({ el, ratio: 0, boost });
    this.io.observe(el);
  }

  private startScheduler(): void {
    if (this.timer || !this.ctx) return;
    this.nextBeat = Math.floor(Date.now() / (BEAT * 1000)) + 1;
    this.timer = window.setInterval(() => this.schedule(), TIMER);
  }

  private stopScheduler(): void {
    clearInterval(this.timer);
    this.timer = 0;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.tick || !this.tickBus || !this.pan) return;
    if (!this.on) {
      // Switched off: fade out, then let the audio hardware sleep.
      this.tickBus.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      this.applyPhase();
      this.stopScheduler();
      window.setTimeout(() => { if (!this.on) void ctx.suspend(); }, 2500);
      return;
    }
    // How present is a watch right now: the most visible one, by how much of
    // it is on screen, times its own boost (zoomed in, turned to the back).
    let level = 0, x = 0.5;
    for (const w of this.watches) {
      const l = w.ratio * w.boost();
      if (l > level) {
        level = l;
        const r = w.el.getBoundingClientRect();
        x = (r.left + r.width / 2) / Math.max(1, innerWidth);
      }
    }
    const t = ctx.currentTime;
    const gain = Math.min(1, level) * (this.night() ? 0.11 : 0.07);
    this.tickBus.gain.setTargetAtTime(gain, t, 0.12);
    this.pan.pan.setTargetAtTime(Math.max(-0.5, Math.min(0.5, (x - 0.5) * 0.8)), t, 0.2);
    if (gain < 0.001) { this.nextBeat = Math.floor(Date.now() / (BEAT * 1000)) + 1; return; }
    // Wall clock → audio clock. The two clocks are related through a smoothed
    // offset, never re-measured raw each pass (timer jitter would become beat
    // jitter); getOutputTimestamp pairs them exactly where it is available.
    const ts = (ctx as Ctx & { getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number } }).getOutputTimestamp?.();
    const wallNow = Date.now() / 1000;
    const sample = ts && ts.performanceTime && ts.contextTime != null
      ? (performance.timeOrigin + ts.performanceTime) / 1000 - ts.contextTime
      : wallNow - t;
    this.offset = this.offset === null || Math.abs(sample - this.offset) > 0.25 ? sample : this.offset + (sample - this.offset) * 0.02;
    const nowWall = t + this.offset;
    let beat = this.nextBeat;
    // Never queue a backlog after a stall: skip to the present.
    const current = Math.floor(nowWall / BEAT);
    if (beat <= current) beat = current + 1;
    for (;;) {
      const at = beat * BEAT - this.offset;
      if (at > t + LOOKAHEAD) break;
      if (at >= t) {
        const src = ctx.createBufferSource();
        src.buffer = this.tick[beat % 2];
        src.playbackRate.value = 1 + ((beat * 2654435761) % 97) / 97 * 0.012; // no two beats quite alike
        src.connect(this.tickBus);
        src.start(at);
      }
      beat++;
    }
    this.nextBeat = beat;
  }

  // ---- the controls' small sounds (same names the pages always used) ----

  private burst(freq: number, q: number, gain: number, dur: number, delay = 0): void {
    const ctx = this.ctx, out = this.master;
    if (!ctx || !out || !this.on) return;
    const t = ctx.currentTime + delay;
    const len = Math.round(ctx.sampleRate * (dur + 0.01));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t); src.stop(t + dur + 0.02);
  }

  private tone(freq: number, gain: number, dur: number, delay = 0): void {
    const ctx = this.ctx, out = this.master;
    if (!ctx || !out || !this.on) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }

  /** A single beat on demand (typing an engraving, a chapter turning). */
  tickOnce(vol = 0.06, alt = false): void {
    const ctx = this.ctx, out = this.master;
    if (!ctx || !out || !this.tick || !this.on) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = this.tick[alt ? 1 : 0];
    g.gain.value = Math.min(0.2, vol) * 1.6;
    src.connect(g).connect(out);
    src.start();
  }

  /** Crown click: a short detent, then the stem settling. */
  click(): void { this.burst(2400, 7, 0.08, 0.025); this.burst(1500, 5, 0.05, 0.035, 0.03); }

  /** Added to the bag: a small three-partial bell. */
  chime(): void { this.tone(1318.5, 0.045, 1.6); this.tone(1975.5, 0.025, 1.3, 0.004); this.tone(2637, 0.012, 0.9, 0.01); }

  init(): void {
    // First gesture after load unlocks audio if the visitor had it on.
    const unlock = () => { if (this.on) this.wake(); };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') { void this.ctx.suspend(); this.stopScheduler(); }
      else if (this.on) { void this.ctx.resume(); this.startScheduler(); }
    });
    addEventListener('pagehide', () => { void this.ctx?.suspend(); this.stopScheduler(); });
    addEventListener('storage', (e) => { if (e.key === KEY) { if (this.on) this.wake(); this.applyPhase(); } });
  }

  /** The switch changed (pages call this after storing the choice). */
  changed(): void {
    if (this.on) this.wake();
    this.applyPhase();
  }
}

export const sound = new SoundEngine();

declare global {
  interface Window { __aurelSound?: SoundEngine }
}

export function initSound(): SoundEngine {
  sound.init();
  window.__aurelSound = sound;
  return sound;
}
