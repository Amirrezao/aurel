/**
 * The home page: the stand (drawn watch, or the 3D one when it is running),
 * its controls (drag, pinch, keys, views, tilt, lume), the silk behind it,
 * the opening curtain, the exploded view's chapters, and the collection.
 */
import { REFERENCES, type WatchSkin } from '../data/references';
import { PageBase, type BaseState } from './page-base';

type Intro = 'show' | 'leave' | 'gone';

interface HomeState extends BaseState {
  sel?: number;
  zoom?: number;
  bag?: number;
  /** exploded-view chapter, −1 when closed */
  story?: number;
  lume?: boolean;
  intro?: Intro;
  tilt?: boolean;
}

/** The view of the watch on the stand: current values eased towards targets (t…). */
interface StandView {
  rx: number; ry: number; z: number; px: number; py: number;
  trx: number; try_: number; tz: number; tpx: number; tpy: number;
  /** untouched: the idle sway may move it */
  idle: boolean;
  /** carried turn after a flick, degrees per second */
  spin?: number;
  spinVel?: number;
}

interface Lamp { x: number; y: number; tx: number; ty: number; over: boolean }

interface CatalogEntry {
  no: string; name: string; hour: string; price: string; short: string; desc: string;
  case: string; dial: string; strap: string; skin: WatchSkin;
}

interface ViewPreset { label: string; rx: number; ry: number; z: number; px?: number }

interface DialFinish { tex: string; texo: string; gloss: string; sheen: string; texmask?: string }

type SilkUniform = 'res' | 't' | 'light' | 'tint' | 'night';
interface Silk {
  dead: boolean;
  cv: HTMLCanvasElement | null;
  live?: { gl: WebGL2RenderingContext; tint: number[]; night: number; u: Record<SilkUniform, WebGLUniformLocation | null> };
}

interface FxNode { el: HTMLElement; keys: string[]; last: Record<string, string> }

type StandEl = 'stage' | 'viewer' | 'h' | 'm' | 's' | 'rotor' | 'bal' | 'read' | 'lamp';

interface Geometry {
  panels: { t: string; b: string }[];
  lugs: { left: string; top: string; radius: string; bg: string; t: string }[];
  crown: { d: string; off: string; bg: string; t: string }[];
  indices: { t: string }[];
  letters: { ch: string; t: string }[];
}

interface Dust { x: string; y: string; s: string; c: string; n: string; dur: string; del: string }

const VIEWS: ViewPreset[] = [
  { label: 'Dial', rx: 0, ry: 0, z: 1.9 },
  { label: 'Profile', rx: 4, ry: -78, z: 1.5 },
  { label: 'Crown', rx: 6, ry: -50, z: 2.6, px: -170 },
  { label: 'Caseback', rx: 0, ry: 180, z: 1.7 },
  { label: 'Reset', rx: -8, ry: 0, z: 1 },
];

const CHAPTERS = [
  { label: 'Case', title: 'The case', layers: ['ring', 'back'],
    body: 'The middle case is turned from a single bar of steel, brushed on the flanks and polished on the bevel, then closed with sapphire on both sides.',
    fact: '39 mm · sapphire front and back' },
  { label: 'Dial', title: 'The dial', layers: ['dial', 'hands', 'glass'],
    body: 'Each dial is finished by hand, then fitted with applied indices and a sunken small seconds at six. Under a lamp it shifts colour as the wrist turns.',
    fact: 'Applied indices · small seconds at six' },
  { label: 'Movement', title: 'The movement', layers: ['move'],
    body: 'A self-winding movement, regulated by the house before it is cased. The rotor swings with every turn of the wrist, and you can watch it through the caseback.',
    fact: 'Self-winding · visible through the caseback' },
  { label: 'Strap', title: 'The strap', layers: ['strap'],
    body: 'Calf leather, stitched by hand and fitted with quick-release bars, so the strap changes in seconds without a tool.',
    fact: 'Four colours · 20 mm between the lugs' },
];

/** How far each layer lifts in the exploded view, and where it rests when closed (px). */
const LIFT: Record<string, number> = { strap: -150, back: -88, move: -28, ring: 34, dial: 96, hands: 146, glass: 196 };
const REST: Record<string, number> = { strap: -14, back: -12, move: -9, ring: 0, dial: 1, hands: 3, glass: 5 };

const SILK_VS = '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const SILK_FS = [
  '#version 300 es',
  'precision highp float;',
  'uniform vec2 u_res;uniform float u_t;uniform vec2 u_light;uniform vec3 u_tint;uniform float u_night;',
  'out vec4 o;',
  'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
  'float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x),u.y);}',
  'float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<4;i++){v+=a*n(p);p=m*p;a*=.5;}return v;}',
  'void main(){',
  ' vec2 p=(gl_FragCoord.xy-.5*u_res)/u_res.y;',
  ' float t=u_t*.035;',
  ' vec2 q=vec2(fbm(p*1.5+vec2(0.,t)),fbm(p*1.5+vec2(5.2,-t)));',
  ' vec2 r=vec2(fbm(p*1.8+2.2*q+vec2(1.7,9.2)+t*.6),fbm(p*1.8+2.2*q+vec2(8.3,2.8)-t*.4));',
  ' float f=fbm(p*2.+2.6*r);',
  ' float silk=smoothstep(.42,.98,f)*(.55+.45*sin(9.*f+t*2.));',
  ' vec2 d=p-u_light;float lamp=exp(-2.6*dot(d,d));',
  ' vec3 col=u_tint*silk*(.10+.55*lamp)+vec3(.95,.87,.74)*silk*lamp*.14;',
  ' col+=vec3(.95,.87,.74)*pow(lamp,3.)*.035;',
  ' col*=1.-.85*u_night;',
  ' col*=smoothstep(1.25,.25,length(p*vec2(.9,1.)));',
  ' col+=(h(gl_FragCoord.xy+fract(u_t))-.5)/255.;',
  ' o=vec4(max(col,0.),1.);',
  '}',
].join('\n');

const mq = (q: string) => !!window.matchMedia && window.matchMedia(q).matches;
const wrapDeg = (a: number) => ((a + 180) % 360 + 360) % 360 - 180;

export class Component extends PageBase<HomeState> {
  /** the stand's view; set on mount */
  v: StandView | null = null;
  /** the lamp over the stand; set on mount */
  light: Lamp | null = null;
  /** prefers-reduced-motion */
  calm = false;
  /** pointers down on the stand (drag, pinch) */
  pts = new Map<number, { x: number; y: number }>();
  private el: Partial<Record<StandEl, HTMLElement | null>> = {};

  private cat: CatalogEntry[] | null = null;
  private geo: Geometry | null = null;
  private sgeo: { discs: { t: string; b: string }[]; idx: { t: string }[] } | null = null;
  private dust: Dust[] | null = null;
  private intro0: Intro | null = null;
  private introT1 = 0;
  private introT2 = 0;
  private announceT = 0;
  private storyLock = 0;
  private storyRaf = 0;
  private standT: number | null = null;
  private standPoll = 0;
  private tint = '';
  private silk: Silk | null = null;
  private silkAt = 0;
  private tiltZero: { x: number; y: number; ry: number; rx: number } | null = null;
  private onTilt: ((e: DeviceOrientationEvent) => void) | null = null;
  private onStorage: ((e?: StorageEvent) => void) | null = null;
  private onHash: (() => void) | null = null;
  private onScroll: (() => void) | null = null;
  private onResize: (() => void) | null = null;
  private sio: IntersectionObserver | null = null;
  private vio: IntersectionObserver | null = null;
  private offscreen = false;
  private raf = 0;
  private tickFn: ((now: number) => void) | null = null;
  private unbind: (() => void) | null = null;
  private lastTickT = 0;
  private swayFrom: number | null = null;
  private swayFor: number | null = null;
  private touch: boolean | null = null;
  private fx: FxNode[] | null = null;
  private zoomFlag: boolean | null = null;
  private lastNow = 0;
  private ema: number | null = null;
  private frames = 0;
  private readout = '';

  catalog(): CatalogEntry[] {
    if (this.cat) return this.cat;
    this.cat = REFERENCES.map((r) => ({
      no: r.no, name: r.name, hour: r.hour, price: r.price, short: r.short, desc: r.desc,
      case: r.caseLabel, dial: r.dialShort, strap: r.strapName, skin: { ...r.skin },
    }));
    return this.cat;
  }

  /** The drawn watch's repeated parts, built once. */
  geometry(): Geometry {
    if (this.geo) return this.geo;
    const panels: Geometry['panels'] = [], lugs: Geometry['lugs'] = [], crown: Geometry['crown'] = [];
    for (let i = 0; i < 48; i++) {
      const a = i * 7.5;
      const c = Math.cos((a - 40) * Math.PI / 180);
      panels.push({ t: 'rotateZ(' + a + 'deg) translateY(-150px) rotateX(90deg)', b: (0.62 + 0.55 * c * c).toFixed(2) });
    }
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (let k = 0; k < 10; k++) {
          lugs.push({
            left: (sx * 96 - 10) + 'px',
            top: (sy > 0 ? 116 : -176) + 'px',
            radius: sy > 0 ? '0 0 6px 6px' : '6px 6px 0 0',
            bg: k === 9 ? 'linear-gradient(90deg, var(--m1), var(--m2))' : (k % 2 ? 'var(--m2)' : 'var(--m3)'),
            t: 'translateZ(' + (-9 + 2 * k) + 'px)',
          });
        }
      }
    }
    for (let i = 0; i < 9; i++) {
      const d = i % 2 ? 27 : 30;
      crown.push({
        d: d + 'px', off: (-d / 2) + 'px',
        bg: i === 8 ? 'radial-gradient(circle, var(--m2) 0 5px, var(--m1) 6px)' : (i % 2 ? 'var(--m3)' : 'var(--m1)'),
        t: 'translateX(' + (150 + i * 2) + 'px) rotateY(90deg)',
      });
    }
    const indices = Array.from({ length: 12 }, (_, i) => ({ t: 'translateZ(16.5px) rotate(' + (i * 30) + 'deg)' }));
    const text = 'MAISON AUREL  ·  AUTOMATIC  ·  SAPPHIRE CRYSTAL  ·  STEEL CASEBACK  ·  ';
    const step = 360 / text.length;
    const letters = Array.from(text, (ch, i) => ({ ch, t: 'rotateY(180deg) translateZ(20.6px) rotate(' + (i * step).toFixed(2) + 'deg)' }));
    this.geo = { panels, lugs, crown, indices, letters };
    return this.geo;
  }

  pageFor(w: CatalogEntry): string {
    const slug = w.name.toLowerCase();
    if (window.AUREL) return 'product-' + slug + '.html';
    return w.no === '01' ? 'product-nocturne.html' : 'Product-' + slug + '.dc.html';
  }

  /** The page state with its defaults filled in. */
  st() {
    const s = this.state ?? {};
    return {
      sel: s.sel ?? 0, zoom: s.zoom ?? 1, bag: s.bag ?? 0, story: s.story ?? -1, lume: !!s.lume,
      intro: s.intro ?? this.introFirst(), tilt: !!s.tilt,
    };
  }

  /* ---- Tilt to turn: the phone's orientation turns the watch and moves the lamp. */
  tiltAvailable(): boolean {
    return typeof window.DeviceOrientationEvent !== 'undefined' && mq('(pointer: coarse)');
  }

  startTilt(): void {
    const go = () => {
      this.tiltZero = null;
      this.onTilt = (e) => {
        if (e.beta == null || e.gamma == null) return;
        const ang = screen.orientation?.angle || (window as { orientation?: number }).orientation || 0;
        let x = e.gamma, y = e.beta;
        if (ang === 90) { x = e.beta; y = -e.gamma; } else if (ang === -90 || ang === 270) { x = -e.beta; y = e.gamma; }
        const v = this.v, L = this.light;
        if (!v || this.pts.size) { this.tiltZero = null; return; }
        if (!this.tiltZero) this.tiltZero = { x, y, ry: v.try_, rx: v.trx };
        const dx = Math.max(-40, Math.min(40, x - this.tiltZero.x)), dy = Math.max(-35, Math.min(35, y - this.tiltZero.y));
        v.idle = false;
        v.try_ = this.tiltZero.ry + dx * 1.8;
        v.trx = Math.max(-40, Math.min(30, this.tiltZero.rx - dy * 0.7));
        if (L) { L.over = true; L.tx = Math.max(-1.3, Math.min(1.3, dx / 28)); L.ty = Math.max(-1.3, Math.min(1.3, -0.4 + dy / 30)); }
      };
      window.addEventListener('deviceorientation', this.onTilt);
      this.setState({ tilt: true });
    };
    // iOS asks for permission first; other browsers do not.
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (D && typeof D.requestPermission === 'function') {
      D.requestPermission().then((r) => { if (r === 'granted') go(); }).catch(() => { /* refused */ });
    } else go();
  }

  stopTilt(): void {
    if (this.onTilt) window.removeEventListener('deviceorientation', this.onTilt);
    this.onTilt = null;
    if (this.light) this.light.over = false;
    if (this.v) this.v.idle = true;
    this.setState({ tilt: false });
  }

  /* ---- Silk: a library-free WebGL2 fragment shader behind the stand. */
  initSilk(): void {
    const cv = document.getElementById('aw-silk') as HTMLCanvasElement | null;
    this.silk = { dead: true, cv };
    if (!cv) return;
    let gl: WebGL2RenderingContext | null = null;
    try { gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }); } catch { /* no WebGL2 */ }
    if (!gl) { cv.style.display = 'none'; return; }
    const ctx = gl;
    const sh = (type: number, src: string) => {
      const x = ctx.createShader(type);
      if (!x) return null;
      ctx.shaderSource(x, src); ctx.compileShader(x);
      return ctx.getShaderParameter(x, ctx.COMPILE_STATUS) ? x : null;
    };
    const a = sh(ctx.VERTEX_SHADER, SILK_VS), b = sh(ctx.FRAGMENT_SHADER, SILK_FS);
    if (!a || !b) { cv.style.display = 'none'; return; }
    const pr = ctx.createProgram(); ctx.attachShader(pr, a); ctx.attachShader(pr, b); ctx.linkProgram(pr);
    if (!ctx.getProgramParameter(pr, ctx.LINK_STATUS)) { cv.style.display = 'none'; return; }
    ctx.useProgram(pr);
    const buf = ctx.createBuffer(); ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
    ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
    const loc = ctx.getAttribLocation(pr, 'p'); ctx.enableVertexAttribArray(loc); ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (this.silk) this.silk.dead = true; cv.style.display = 'none'; });
    this.silk = {
      dead: false, cv,
      live: {
        gl: ctx, tint: [0.2, 0.4, 0.45], night: 0,
        u: { res: ctx.getUniformLocation(pr, 'u_res'), t: ctx.getUniformLocation(pr, 'u_t'), light: ctx.getUniformLocation(pr, 'u_light'), tint: ctx.getUniformLocation(pr, 'u_tint'), night: ctx.getUniformLocation(pr, 'u_night') },
      },
    };
  }

  retireSilk(): void {
    const S = this.silk;
    if (!S) return;
    S.dead = true;
    try { S.live?.gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already lost */ }
    /* Out of the page too: an empty canvas with a blend mode would still be
       blended over everything beneath it on every frame. */
    if (S.cv) S.cv.style.display = 'none';
  }

  drawSilk(t: number, L: { x: number; y: number }): void {
    let S = this.silk;
    if (!S || (S.cv && !S.cv.isConnected)) { this.initSilk(); S = this.silk; }
    if (!S || S.dead || !S.cv || !S.live) return;
    const cv = S.cv, { gl, u } = S.live, live = S.live;
    const k = mq('(pointer: coarse)') ? 0.33 : 0.42;
    const w = Math.max(2, Math.round(cv.clientWidth * k)), h = Math.max(2, Math.round(cv.clientHeight * k));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
    const hex = this.tint || '#2A5560', n = parseInt(hex.slice(1), 16);
    const tgt = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    const mx = Math.max(tgt[0], tgt[1], tgt[2], 0.01);
    for (let i = 0; i < 3; i++) live.tint[i] += (Math.min(1, tgt[i] / mx * 0.9) - live.tint[i]) * 0.05;
    live.night += ((this.st().lume ? 1 : 0) - live.night) * 0.05;
    const aspect = w / h;
    gl.uniform2f(u.res, w, h);
    gl.uniform1f(u.t, this.calm ? 0 : t);
    gl.uniform2f(u.light, L.x * 0.5 * aspect, -L.y * 0.5);
    gl.uniform3f(u.tint, live.tint[0], live.tint[1], live.tint[2]);
    gl.uniform1f(u.night, live.night);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* Each reference has its own dial finish: sunray, Clous de Paris guilloche,
     deep lacquer with a moving specular, and a matt stone grain. */
  texFor(slug: string): DialFinish & { texmask: string } {
    const guil = 'repeating-linear-gradient(45deg, rgba(120,92,60,0.12) 0 1px, rgba(255,255,255,0.26) 1px 2.4px, rgba(0,0,0,0) 2.4px 5.5px), repeating-linear-gradient(-45deg, rgba(120,92,60,0.12) 0 1px, rgba(255,255,255,0.26) 1px 2.4px, rgba(0,0,0,0) 2.4px 5.5px)';
    const t: Record<string, DialFinish> = {
      nocturne: { tex: 'repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.075) 0deg 0.5deg, rgba(0,0,0,0.07) 0.5deg 1deg)', texo: '0.9', gloss: '0', sheen: '0.62', texmask: 'radial-gradient(circle, transparent 14%, #000 46%)' },
      ivoire: { tex: guil, texo: '1', gloss: '0', sheen: '0.28' },
      sanguine: { tex: 'radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.45) 100%)', texo: '1', gloss: '1', sheen: '0.12' },
      onyx: { tex: 'url(noise.png) 0 0 / 60px 60px', texo: '0.2', gloss: '0', sheen: '0.22' },
    };
    const r = t[slug] || t.nocturne;
    return { ...r, texmask: r.texmask || 'none' };
  }

  /** A #rrggbb colour darkened (f < 1). */
  shade(hex: string, f: number): string {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  /** Paint reference i onto the drawn watches (stand and exploded view), lit or by lume. */
  applySkin(i: number, lumeOn?: boolean): void {
    const ref = this.catalog()[i];
    const base: Record<string, string> = { lg: 'rgba(120,255,160,0)', halo: 'rgba(110,255,160,0)', glow: '0px', hlo: '1', ...ref.skin, ...this.texFor(ref.name.toLowerCase()) };
    const night: Record<string, string> = { ...base };
    const lit = lumeOn == null ? this.st().lume : lumeOn;
    if (lit) {
      for (const k of ['m1', 'm2', 'm3']) night[k] = this.shade(base[k], 0.3);
      for (const k of ['d1', 'd2']) night[k] = this.shade(base[k], 0.26);
      for (const k of ['s1', 's2', 'st']) night[k] = this.shade(base[k], 0.4);
      night.dt = this.shade(base.dt, 0.4);
      night.h1 = this.p3ok() ? 'color(display-p3 0.82 1 0.87)' : '#D9FFE4';
      night.h2 = this.p3ok() ? 'color(display-p3 0.45 0.98 0.6)' : '#8FE8AC';
      night.lg = this.p3ok() ? 'color(display-p3 0.4 1 0.55 / 0.45)' : 'rgba(120,255,160,0.42)'; night.halo = 'rgba(110,255,160,0.06)'; night.glow = '6px'; night.hlo = '0.1';
    } else {
      for (const k of ['d1', 'd2', 's1', 's2', 'h1', 'h2', 'dt']) night[k] = this.p3(night[k]);
    }
    const rich: Record<string, string> = { ...base };
    for (const k of ['d1', 'd2', 's1', 's2', 'h1', 'h2', 'dt']) rich[k] = this.p3(rich[k]);
    this.tint = base.d1;
    for (const [id, vals] of [['aw-skin', night], ['st-skin', rich]] as const) {
      const el = document.getElementById(id);
      if (!el) continue;
      for (const key of Object.keys(vals)) el.style.setProperty('--' + key, vals[key]);
    }
  }

  /** The opening curtain: shown once per visit, never with reduced motion. */
  introFirst(): Intro {
    if (this.intro0) return this.intro0;
    let show = false;
    try { show = !window.sessionStorage.getItem('aurel-intro'); } catch { /* blocked */ }
    if (mq('(prefers-reduced-motion: reduce)')) show = false;
    this.intro0 = show ? 'show' : 'gone';
    return this.intro0;
  }

  endIntro(fast: boolean): void {
    if (this.st().intro === 'gone') return;
    clearTimeout(this.introT1); clearTimeout(this.introT2);
    this.setState({ intro: 'leave' });
    this.introT2 = window.setTimeout(() => { this.setState({ intro: 'gone' }); }, fast ? 700 : 850);
  }

  /** Dust in the lamp's beam, from a fixed seed so every render matches. */
  dustList(): Dust[] {
    if (this.dust) return this.dust;
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const list: Dust[] = [];
    for (let i = 0; i < 26; i++) {
      const size = 1.2 + rnd() * 2.2, a = 0.35 + rnd() * 0.5;
      list.push({
        x: (30 + rnd() * 40).toFixed(1) + '%', y: (22 + rnd() * 72).toFixed(1) + '%', s: size.toFixed(1) + 'px',
        c: 'rgba(242,230,208,' + a.toFixed(2) + ')', n: ['aw-dust-a', 'aw-dust-b', 'aw-dust-c'][i % 3],
        dur: (7 + rnd() * 8).toFixed(1) + 's', del: (-rnd() * 15).toFixed(1) + 's',
      });
    }
    this.dust = list;
    return list;
  }

  /** What the watch shows now, in words: the side that faces you, the tilt, the zoom. */
  describeView(): string {
    const v = this.v; if (!v) return '';
    const ry = wrapDeg(v.try_), a = Math.abs(ry);
    const face = a <= 25 ? 'the dial faces you' : a >= 155 ? 'the caseback faces you, with the rotor behind sapphire'
      : a < 65 ? (ry < 0 ? 'turned a little, crown side towards you' : 'turned a little, the dial still in view')
      : a < 115 ? (ry < 0 ? 'in profile, crown side' : 'in profile, the side opposite the crown') : (ry < 0 ? 'turned towards the back, crown side' : 'turned towards the back');
    const tilt = v.trx < -20 ? ', tipped away' : v.trx > 20 ? ', tipped towards you' : '';
    const zoom = v.tz > 1.05 ? ', zoomed ' + (Math.round(v.tz * 10) / 10) + ' times' : '';
    const name = this.catalog()[this.st().sel].name;
    return name + ': ' + face + tilt + zoom + '.';
  }

  announceSoon(): void {
    clearTimeout(this.announceT);
    this.announceT = window.setTimeout(() => {
      const live = document.getElementById('aw-live');
      if (live) live.textContent = this.describeView();
    }, 450);
  }

  setZoom(z: number): void {
    z = Math.max(1, Math.min(4, z));
    if (this.v) { this.v.tz = z; if (z === 1) { this.v.tpx = 0; this.v.tpy = 0; } }
    this.setState({ zoom: z });
  }

  goView(view: ViewPreset): void {
    const v = this.v; if (!v) return;
    this.play('click');
    v.idle = false;
    v.ry = wrapDeg(v.ry);
    v.trx = view.rx; v.try_ = view.ry; v.tpx = view.px || 0; v.tpy = 0;
    this.setZoom(view.z);
    v.tpx = view.px || 0;
    this.announceSoon();
  }

  /* ---- The exploded view's chapters ----------------------------------- */

  storyGeo() {
    if (this.sgeo) return this.sgeo;
    const discs = Array.from({ length: 6 }, (_, i) => ({ t: 'translateZ(' + (i * 2.4 - 12) + 'px)', b: i === 5 ? '1' : (0.55 + i * 0.06).toFixed(2) }));
    const idx = Array.from({ length: 12 }, (_, i) => ({ t: 'rotate(' + (i * 30) + 'deg)' }));
    this.sgeo = { discs, idx };
    return this.sgeo;
  }

  goChapter(i: number): void {
    this.storyLock = Date.now() + 1100;
    if (i !== this.st().story) this.play('tick', 0.09);
    this.setState({ story: i });
    const el = document.getElementById('st-ch-0' + (i + 1));
    const scrolls = document.documentElement.scrollHeight > window.innerHeight + 4;
    if (el && scrolls) el.scrollIntoView({ behavior: this.calm ? 'auto' : 'smooth', block: 'center' });
  }

  /** Which chapter the scroll is on (the one nearest the reading line), or −1 outside. */
  readStory(): void {
    this.storyRaf = 0;
    if (this.storyLock && Date.now() < this.storyLock) return;
    const wrap = document.getElementById('st-wrap'), pin = document.getElementById('st-pin'), list = document.getElementById('st-chapters');
    if (!wrap || !pin) return;
    const vh = window.innerHeight || 800;
    const scrolls = document.documentElement.scrollHeight > vh + 4;
    let next = this.st().story;
    if (!scrolls) {
      if (next < 0) next = 0;
    } else {
      const r = wrap.getBoundingClientRect();
      if (r.top > vh * 0.45 || r.bottom < vh * 0.35) next = -1;
      else {
        const pr = pin.getBoundingClientRect();
        const stacked = !!list && pr.left === list.getBoundingClientRect().left;
        const ref = stacked ? pr.bottom + (vh - pr.bottom) / 2 : vh / 2;
        let best = 0, gap = Infinity;
        for (let i = 0; i < 4; i++) {
          const ch = document.getElementById('st-ch-0' + (i + 1));
          if (!ch) continue;
          const cr = ch.getBoundingClientRect();
          const d = Math.abs(cr.top + cr.height / 2 - ref);
          if (d < gap) { gap = d; best = i; }
        }
        next = best;
      }
    }
    if (next !== this.st().story) {
      if (next >= 0) this.play('tick', 0.09);
      this.setState({ story: next });
    }
  }

  fitStory(): void {
    const box = document.getElementById('st-box'), sc = document.getElementById('st-scale');
    if (!box || !sc) return;
    const k = Math.min(1, box.clientWidth / 640, box.clientHeight / 660);
    sc.style.transform = 'scale(' + k.toFixed(3) + ')';
  }

  /* The watch on the stand is kept in the browser, so the stand opens
     on the same watch across visits and open tabs. */
  readStand(): { slug: string; t: number } | null {
    try { return JSON.parse(window.localStorage.getItem('aurel-stand') || 'null') as { slug: string; t: number } | null; } catch { return null; }
  }

  writeStand(i: number): void {
    const rec = { slug: this.catalog()[i].name.toLowerCase(), t: Date.now() };
    this.standT = rec.t;
    try { window.localStorage.setItem('aurel-stand', JSON.stringify(rec)); } catch { /* blocked */ }
  }

  indexOf(slug: string): number {
    return this.catalog().findIndex((w) => w.name.toLowerCase() === slug);
  }

  placeOnStand(i: number): void {
    if (i < 0 || i === this.st().sel) return;
    this.applySkin(i);
    this.setState({ sel: i });
    if (this.v) { this.v.idle = false; this.v.trx = -8; this.v.try_ = this.v.ry + 360; this.v.tpx = 0; }
  }

  syncStand(): void {
    const rec = this.readStand();
    if (!rec || rec.t === this.standT) return;
    this.standT = rec.t;
    this.placeOnStand(this.indexOf(rec.slug));
  }

  componentDidMount(): void {
    this.posInit();
    this.onStorage = (e) => { if (!e || e.key === 'aurel-stand') this.syncStand(); };
    this.onHash = () => { const i = this.indexOf((window.location.hash || '').replace('#', '').toLowerCase()); if (i >= 0) { this.placeOnStand(i); this.writeStand(i); } };
    window.addEventListener('hashchange', this.onHash);
    window.addEventListener('storage', this.onStorage);
    const onScroll = this.onScroll = () => { if (!this.storyRaf) this.storyRaf = requestAnimationFrame(() => { this.readStory(); }); };
    this.onResize = () => { this.fitStory(); onScroll(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', this.onResize);
    this.listenForSound();
    setTimeout(() => { this.fitStory(); this.readStory(); }, 0);
    if (this.st().intro === 'show') {
      /* A page prerendered by Speculation Rules must not play (and
         use up) the curtain before anyone sees it: start on activation. */
      const startIntro = () => {
        try { window.sessionStorage.setItem('aurel-intro', '1'); } catch { /* blocked */ }
        this.introT1 = window.setTimeout(() => { this.endIntro(false); }, 1750);
      };
      if ((document as { prerendering?: boolean }).prerendering) document.addEventListener('prerenderingchange', startIntro, { once: true });
      else startIntro();
    }
    this.light = { x: 0, y: -0.4, tx: 0, ty: -0.4, over: false };
    this.v = { rx: -8, ry: 0, z: 1, px: 0, py: 0, trx: -8, try_: 0, tz: 1, tpx: 0, tpy: 0, idle: true };
    this.calm = mq('(prefers-reduced-motion: reduce)');
    this.pts = new Map();
    this.el = {};
    let slug = '';
    try { slug = (window.location.hash || '').replace('#', '').toLowerCase(); } catch { /* no location */ }
    let found = this.indexOf(slug);
    const saved = this.readStand();
    if (saved) this.standT = saved.t;
    if (found < 0 && saved) found = this.indexOf(saved.slug);
    if (found >= 0) this.setState({ sel: found });
    let choice: string | null = null;
    try { choice = window.sessionStorage.getItem('aurel-lume'); } catch { /* blocked */ }
    const night = choice === null ? document.documentElement.getAttribute('data-phase') === 'night' : choice === '1';
    /* Midnight mode: when night falls or lifts, by the clock or
       by the switch, the dial follows; a Lume press before that is dropped. */
    document.documentElement.addEventListener('aurel:phase', (ev) => {
      const on = (ev as CustomEvent<{ phase?: string } | null>).detail?.phase === 'night';
      try { window.sessionStorage.removeItem('aurel-lume'); } catch { /* blocked */ }
      if (on === this.st().lume) return;
      this.applySkin(this.st().sel, on);
      this.setState({ lume: on });
    });
    if (night) this.setState({ lume: true });
    this.applySkin(found >= 0 ? found : this.st().sel, night);
    this.polishInit();
    const vwr = document.getElementById('viewer');
    if (vwr && this.tiltAvailable()) vwr.setAttribute('data-tilt-ok', '');
    const col = document.getElementById('collection');
    if (col && window.IntersectionObserver && !mq('(prefers-reduced-motion: reduce)') && col.getBoundingClientRect().top > window.innerHeight * 0.9) {
      col.setAttribute('data-stagger', 'armed');
      const sio = this.sio = new IntersectionObserver((entries) => {
        if (entries[entries.length - 1].isIntersecting) { col.setAttribute('data-stagger', 'go'); sio.disconnect(); }
      }, { threshold: 0.12 });
      sio.observe(col);
    }
    if (window.IntersectionObserver) {
      this.vio = new IntersectionObserver((entries) => {
        const e = entries[entries.length - 1];
        this.offscreen = !e.isIntersecting;
        const vw = document.getElementById('viewer');
        if (vw) { if (this.offscreen) vw.setAttribute('data-off', ''); else vw.removeAttribute('data-off'); }
      });
      if (vwr) this.vio.observe(vwr);
    }
    const tick = this.tickFn = (now: number) => { this.tick(now); };
    this.raf = requestAnimationFrame(tick);
  }

  componentWillUnmount(): void {
    cancelAnimationFrame(this.raf);
    this.vio?.disconnect();
    this.sio?.disconnect();
    if (this.onTilt) window.removeEventListener('deviceorientation', this.onTilt);
    if (this.onScroll) window.removeEventListener('scroll', this.onScroll);
    if (this.onStorage) window.removeEventListener('storage', this.onStorage);
    if (this.onHash) window.removeEventListener('hashchange', this.onHash);
    clearTimeout(this.introT1); clearTimeout(this.introT2);
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.unbind?.();
    this.baseUnmount();
  }

  /** Wire the stand's pointer, wheel and keyboard controls. False until the stand exists. */
  bind(): boolean {
    const el = this.el;
    const ids: Record<Exclude<StandEl, 'lamp'>, string> = { stage: 'aw-stage', viewer: 'aw-viewer', h: 'aw-h', m: 'aw-m', s: 'aw-s', rotor: 'aw-rotor', bal: 'aw-bal', read: 'aw-read' };
    for (const k of Object.keys(ids) as (keyof typeof ids)[]) el[k] = document.getElementById(ids[k]);
    const vw = el.viewer, v = this.v;
    if (!el.stage || !vw || !v) return false;
    let pinch = 0;
    const dist = () => { const p = Array.from(this.pts.values()); return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
    /* Momentum: the turn speed is followed while dragging (a short rolling
       average, so one jerky event does not decide it) and carried on after
       release, slowing like a weighted object. */
    let lastMove = 0;
    const down = (e: PointerEvent) => {
      v.idle = false;
      v.spin = 0; v.spinVel = 0;
      lastMove = e.timeStamp;
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { vw.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      if (this.pts.size === 2) pinch = dist();
    };
    const move = (e: PointerEvent) => {
      const p = this.pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pts.size === 2) {
        const d = dist();
        if (pinch > 0) this.setZoom(v.tz * d / pinch);
        pinch = d;
        return;
      }
      v.try_ += dx * 0.45;
      v.trx = Math.max(-75, Math.min(75, v.trx - dy * 0.4));
      const gap = Math.max(1, e.timeStamp - lastMove);
      lastMove = e.timeStamp;
      const inst = Math.max(-1400, Math.min(1400, dx * 0.45 / gap * 1000));   // degrees per second
      v.spinVel = (v.spinVel || 0) * 0.6 + inst * 0.4;
    };
    const up = (e: PointerEvent) => {
      this.pts.delete(e.pointerId); pinch = 0;
      // Let go after a flick: keep turning. A finger that stopped before lifting stops the watch.
      const still = e.timeStamp - lastMove > 120;
      if (!this.pts.size && !this.calm && !still && Math.abs(v.spinVel || 0) > 40) v.spin = v.spinVel;
      v.spinVel = 0;
    };
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      this.setZoom(v.tz * Math.exp(-e.deltaY * 0.01));
    };
    const dbl = () => { this.setZoom(v.tz > 1.4 ? 1 : 2.4); };
    /* Keyboard and screen readers. Arrows turn and tilt, +/- zoom,
       1-4 jump to the four views, 0 resets; what the watch now shows is
       announced through a polite live region (once it settles, not on
       every frame). The view buttons below the stand remain the
       single-pointer alternative to dragging (WCAG 2.5.7). */
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const step = e.shiftKey ? 45 : 15;
      let used = true;
      v.idle = false;
      switch (e.key) {
        case 'ArrowLeft': v.try_ -= step; break;
        case 'ArrowRight': v.try_ += step; break;
        case 'ArrowUp': v.trx = Math.max(-75, v.trx - 10); break;
        case 'ArrowDown': v.trx = Math.min(75, v.trx + 10); break;
        case '+': case '=': this.setZoom(v.tz + 0.25); break;
        case '-': case '_': this.setZoom(v.tz - 0.25); break;
        case '1': case '2': case '3': case '4': this.goView(VIEWS[+e.key - 1]); break;
        case '0': case 'Home': this.goView(VIEWS[4]); break;
        default: used = false;
      }
      if (used) { e.preventDefault(); this.announceSoon(); }
    };
    vw.addEventListener('keydown', key);
    vw.addEventListener('pointerdown', down);
    vw.addEventListener('pointermove', move);
    vw.addEventListener('pointerup', up);
    vw.addEventListener('pointercancel', up);
    vw.addEventListener('wheel', wheel, { passive: false });
    vw.addEventListener('dblclick', dbl);
    const hero = document.getElementById('hero');
    const lightMove = (e: PointerEvent) => {
      const r = vw.getBoundingClientRect(), L = this.light;
      if (!L || !r.width) return;
      L.tx = Math.max(-1.3, Math.min(1.3, (e.clientX - (r.left + r.width / 2)) / (r.width / 2)));
      L.ty = Math.max(-1.3, Math.min(1.3, (e.clientY - (r.top + r.height / 2)) / (r.height / 2)));
      L.over = true;
    };
    const lightLeave = () => { if (this.light) this.light.over = false; };
    if (hero) { hero.addEventListener('pointermove', lightMove); hero.addEventListener('pointerleave', lightLeave); }
    this.unbind = () => {
      if (hero) { hero.removeEventListener('pointermove', lightMove); hero.removeEventListener('pointerleave', lightLeave); }
      vw.removeEventListener('pointerdown', down);
      vw.removeEventListener('pointermove', move);
      vw.removeEventListener('pointerup', up);
      vw.removeEventListener('pointercancel', up);
      vw.removeEventListener('wheel', wheel);
      vw.removeEventListener('dblclick', dbl);
    };
    return true;
  }

  /** One animation frame: ease the view and the lamp, feed the 3D stand, draw what the 3D does not. */
  tick(now: number): void {
    if (this.tickFn) this.raf = requestAnimationFrame(this.tickFn);
    const el = this.el, v = this.v;
    if (!v) return;
    if (!el.stage || !el.stage.isConnected) { if (this.unbind) { this.unbind(); this.unbind = null; } if (!this.bind()) return; }
    const stage = el.stage, viewer = el.viewer;
    if (!stage || !viewer) return;
    const t = now / 1000;
    /* Seconds since the last frame: every easing below is measured in time,
       not in frames, so it moves the same on a 60, 90, 120 or 144 Hz screen
       and an uneven frame does not show as a stutter. */
    const dt = this.lastTickT ? Math.min(0.1, Math.max(0, t - this.lastTickT)) : 1 / 60;
    this.lastTickT = t;
    if (!this.standPoll || now - this.standPoll > 500) { this.standPoll = now; this.syncStand(); }
    /* The exploded view lives in another section and
       must hear the chapter even while the stand is off screen. */
    const G = window.__aurelStandGL;
    if (this.offscreen && G && !document.hidden) {
      const s0 = this.st(), L1 = this.light || { x: 0, y: -0.4 };
      G.input({ rx: v.rx, ry: v.ry, z: v.z, px: v.px, lx: L1.x, ly: L1.y, sel: s0.sel, night: s0.lume, story: s0.story >= 0, intro: s0.intro, chapter: s0.story });
    }
    if ((this.offscreen && !this.pts.size) || document.hidden) return;
    /* The idle sway stops after 30 s so an untouched page lets the GPU rest.
       On phones it is shorter (8 s): every swaying frame is a 3D frame,
       and the first seconds are when the visitor starts to scroll. */
    if (this.swayFrom == null) this.swayFrom = now;
    if (this.swayFor == null) this.swayFor = mq('(pointer: coarse)') ? 8000 : 30000;
    if (v.idle && !this.calm && now - this.swayFrom < this.swayFor) { v.try_ = Math.sin(t * 0.5) * 24; v.trx = -8 + Math.sin(t * 0.37) * 5; }
    if (v.spin) {
      v.try_ += v.spin * dt;
      v.spin *= Math.exp(-3.4 * dt);   // friction: about a second and a half to come to rest
      if (Math.abs(v.spin) < 3) v.spin = 0;
    }
    const k = this.calm ? 1 : 1 - Math.exp(-7.7 * dt);
    v.rx += (v.trx - v.rx) * k; v.ry += (v.try_ - v.ry) * k;
    v.z += (v.tz - v.z) * k; v.px += (v.tpx - v.px) * k; v.py += (v.tpy - v.py) * k;
    const base = Math.min(1, viewer.clientWidth / 430, viewer.clientHeight / 476);
    const wrapped = wrapDeg(v.ry);
    const L0 = this.light || { x: 0, y: -0.4 };
    /* The 3D stand reads the same control values every frame. While
       it draws (and the exploded view is closed) the CSS watch is not updated. */
    const st0 = this.st();
    const story = st0.story >= 0;
    document.documentElement.classList.toggle('gl-story', story);
    G?.input({ rx: v.rx, ry: v.ry, z: v.z, px: v.px, lx: L0.x, ly: L0.y, sel: st0.sel, night: st0.lume, story, intro: st0.intro, chapter: st0.story });
    const gl3d = !!(G && G.active && !story);
    if (!gl3d) stage.style.transform = 'translate3d(' + (v.px * base).toFixed(1) + 'px,' + v.py.toFixed(1) + 'px,0) scale(' + (base * v.z).toFixed(4) + ') rotateX(' + v.rx.toFixed(2) + 'deg) rotateY(' + v.ry.toFixed(2) + 'deg)';
    const L = this.light || { x: 0, y: -0.4, tx: 0, ty: -0.4, over: false };
    /* The light drifts on its own only where a mouse can also steer it. On a
       touch screen it rests: every drifting frame is a 3D frame, competing
       with the scroll for the GPU. */
    if (this.touch == null) this.touch = mq('(pointer: coarse)');
    if (!L.over && !this.calm && !this.touch) { L.tx = Math.sin(t * 0.3) * 0.5; L.ty = -0.4 + Math.cos(t * 0.23) * 0.15; }
    const kl = 1 - Math.exp(-4.35 * dt);
    L.x += (L.tx - L.x) * kl; L.y += (L.ty - L.y) * kl;
    /* Light values go only to the few elements that draw with them (the
       properties are registered with inherits: false), so the browser never
       restyles the whole watch for a moving highlight. */
    const fxv: Record<string, string> = {
      a: (-v.ry * 1.4 - v.rx + L.x * 70).toFixed(1) + 'deg',
      g: (50 - wrapped * 0.7 - L.x * 35).toFixed(1) + '%',
      dx: (50 + L.x * 36 + wrapped * 0.2).toFixed(1) + '%',
      dy: (46 + L.y * 36).toFixed(1) + '%',
      lx: (50 + L.x * 40).toFixed(1) + '%',
      ly: (46 + L.y * 40).toFixed(1) + '%',
      bx: (L.x * 46).toFixed(1) + 'px',
    };
    if (!this.fx || !this.fx.length || !this.fx[0].el.isConnected) {
      this.fx = Array.from(document.querySelectorAll<HTMLElement>('#viewer [data-fx]'), (n) => ({ el: n, keys: (n.getAttribute('data-fx') ?? '').split(' '), last: {} }));
    }
    /* While the 3D stand draws, the drawn watch is hidden: no need to restyle it every frame. */
    if (!gl3d) {
      for (const f of this.fx) {
        for (const key of f.keys) {
          if (f.last[key] !== fxv[key]) { f.last[key] = fxv[key]; f.el.style.setProperty('--' + key, fxv[key]); }
        }
      }
    }
    if (!el.lamp || !el.lamp.isConnected) el.lamp = document.getElementById('viewer');
    if (el.lamp) {
      const zoomed = v.z > 1.12;
      if (zoomed !== this.zoomFlag) { this.zoomFlag = zoomed; if (zoomed) el.lamp.setAttribute('data-zoomed', ''); else el.lamp.removeAttribute('data-zoomed'); }
    }
    /* Frame-time guard: if the device keeps dropping frames, retire the shader. */
    if (this.lastNow) {
      const frameMs = Math.min(100, now - this.lastNow);
      this.ema = this.ema == null ? frameMs : this.ema * 0.96 + frameMs * 0.04;
      this.frames += 1;
      if (this.frames > 120 && this.ema > 26 && this.silk && !this.silk.dead) {
        this.silk.dead = true;
        if (this.silk.cv) { this.silk.cv.style.transition = 'opacity 1.2s ease'; this.silk.cv.style.opacity = '0'; }
      }
    }
    this.lastNow = now;
    /* Once the 3D stand draws, it draws the silk too (one GPU
       context instead of two): the page's own silk context is released. */
    if (G && G.active) { if (this.silk && !this.silk.dead) this.retireSilk(); }
    else if (!this.silkAt || now - this.silkAt > 32) { this.silkAt = now; this.drawSilk(t, L); }

    const d = new Date();
    let s = d.getSeconds() + d.getMilliseconds() / 1000;
    const m = d.getMinutes() + s / 60;
    const h = (d.getHours() % 12) + m / 60;
    if (this.calm) s = Math.floor(s);
    /* While the 3D stand draws, it draws the hands, rotor and balance. */
    if (!gl3d) {
      if (el.s) el.s.style.transform = 'translateZ(17px) rotate(' + (s * 6).toFixed(2) + 'deg)';
      if (el.m) el.m.style.transform = 'translateZ(19.5px) rotate(' + (m * 6).toFixed(2) + 'deg)';
      if (el.h) el.h.style.transform = 'translateZ(18.5px) rotate(' + (h * 30).toFixed(2) + 'deg)';
      if (!this.calm) {
        if (el.rotor) el.rotor.style.transform = 'rotateY(180deg) translateZ(22.5px) rotate(' + (t * 24 + v.ry * 1.5).toFixed(1) + 'deg)';
        if (el.bal) el.bal.style.transform = 'rotateY(180deg) translateZ(21.5px) rotate(' + (Math.sin(t * 18.85) * 130).toFixed(1) + 'deg)';
      }
    }
    /* The tick is scheduled on the audio clock by runtime/sound.ts. */
    if (el.read) {
      const txt = 'Y ' + Math.round(wrapped) + '° · X ' + Math.round(v.rx) + '°';
      if (txt !== this.readout) { el.read.textContent = txt; this.readout = txt; }
    }
  }

  renderVals() {
    const s = this.st(), cat = this.catalog(), geo = this.geometry();
    const accent = this.p3(typeof this.props.accent === 'string' ? this.props.accent : '#C9A77A');
    const watches = cat.map((w, i) => {
      const k = w.skin, fin = this.texFor(w.name.toLowerCase());
      return {
        no: w.no, name: w.name, hour: w.hour, price: w.price, short: w.short, accent,
        hasPage: true, slug: w.name.toLowerCase(), href: this.pageFor(w), delay: (i * 120) + 'ms',
        tex: fin.tex, texo: fin.texo, gloss: fin.gloss, sheen: fin.sheen, texmask: fin.texmask,
        status: i === s.sel ? 'On the stand' : 'In the vault',
        ring: i === s.sel ? accent : 'rgba(236,230,218,0.14)',
        caseBg: 'conic-gradient(from 30deg, ' + [k.m1, k.m3, k.m2, k.m1, k.m3, k.m2, k.m1].join(', ') + ')',
        dialBg: 'radial-gradient(circle at 50% 50%, ' + k.d1 + ', ' + k.d2 + ' 92%)',
        strapBg: 'linear-gradient(90deg, ' + k.s2 + ', ' + k.s1 + ' 25%, ' + k.s1 + ' 75%, ' + k.s2 + ')',
        hand: k.h1, m3: k.m3, dt: k.dt, st: k.st,
        handBg: 'linear-gradient(90deg, ' + k.h1 + ' 0 50%, ' + k.h2 + ' 50% 100%)',
        lugL: 'linear-gradient(90deg, ' + k.m1 + ', ' + k.m2 + ')',
        lugR: 'linear-gradient(90deg, ' + k.m2 + ', ' + k.m1 + ')',
        crownBg: 'repeating-linear-gradient(to bottom, ' + k.m1 + ' 0 2px, ' + k.m3 + ' 2px 4px)',
        trackBg: 'repeating-conic-gradient(from -0.5deg, ' + k.dt + ' 0 1deg, transparent 1deg 6deg)',
        subBg: 'repeating-radial-gradient(circle, rgba(0,0,0,0.26) 0 1.5px, rgba(0,0,0,0.12) 1.5px 3px), ' + k.d2,
        idx: Array.from({ length: 12 }, (_, n) => ({ t: 'rotate(' + (n * 30) + 'deg)', bg: 'linear-gradient(90deg, ' + k.h1 + ' 0 50%, ' + k.h2 + ' 50% 100%)' })),
        pick: () => {
          this.applySkin(i);
          this.play('click');
          this.writeStand(i);
          this.setState({ sel: i });
          if (this.v) { this.v.idle = false; this.v.trx = -8; this.v.try_ = this.v.ry + 360; this.v.tpx = 0; }
          document.getElementById('viewer')?.scrollIntoView({ behavior: this.calm ? 'auto' : 'smooth', block: 'center' });
        },
      };
    });
    const views = VIEWS.map((view) => ({ label: view.label, go: () => { this.goView(view); } }));
    const sg = this.storyGeo(), story = s.story;
    const active = story >= 0 ? CHAPTERS[story].layers : [];
    const lay: Record<string, { t: string; op: string; sh: string }> = {};
    for (const key of Object.keys(LIFT)) {
      const on = active.includes(key);
      const z = story >= 0 ? LIFT[key] + (on ? 26 : 0) : REST[key];
      lay[key] = { t: 'translateZ(' + z + 'px)', op: story >= 0 && !on ? '0.5' : '1', sh: story >= 0 ? '1' : '0' };
    }
    const chapters = CHAPTERS.map((c, i) => ({
      no: '0' + (i + 1), label: c.label, title: c.title, body: c.body, fact: c.fact,
      op: story < 0 || story === i ? '1' : '0.32',
      ring: story === i ? accent : 'rgba(236,230,218,0.3)',
      pressed: story === i ? 'true' : 'false',
      go: () => { this.goChapter(i); },
    }));
    const lume = s.lume, intro = s.intro;
    return Object.assign(this.soundVals(), {
      introOn: intro !== 'gone',
      introOp: intro === 'show' ? '1' : '0',
      introT: intro === 'show' ? 'none' : 'translateY(-2%)',
      introPe: intro === 'show' ? 'auto' : 'none',
      introHidden: intro === 'show' ? 'false' : 'true',
      introTab: intro === 'show' ? '0' : '-1',
      skipIntro: () => { this.endIntro(true); },
      ktDelay: this.introFirst() === 'show' ? '1.9s' : '0.25s',
      dust: this.dustList(),
      lampOp: lume ? '0.15' : '1',
      beamOp: lume ? '0' : '1',
      nightOp: lume ? '1' : '0',
      lumePressed: lume ? 'true' : 'false',
      silkOp: lume ? '0.35' : '1',
      tiltPressed: s.tilt ? 'true' : 'false',
      tiltLabel: s.tilt ? 'Tilt on' : 'Tilt to turn',
      tiltBg: s.tilt ? 'rgba(201,167,122,0.14)' : 'transparent',
      tiltRing: s.tilt ? accent : 'rgba(236,230,218,0.3)',
      toggleTilt: () => { this.play('click'); if (this.st().tilt) this.stopTilt(); else this.startTilt(); },
      lumeBg: lume ? 'rgba(143,232,172,0.12)' : 'transparent',
      lumeInk: lume ? '#BFF5CF' : '#ECE6DA',
      lumeRing: lume ? 'rgba(143,232,172,0.6)' : 'rgba(236,230,218,0.3)',
      toggleLume: () => {
        this.play('click');
        this.applySkin(s.sel, !lume);
        try { window.sessionStorage.setItem('aurel-lume', lume ? '0' : '1'); } catch { /* blocked */ }
        this.setState({ lume: !lume });
      },
      lay,
      ringDiscs: sg.discs,
      storyIdx: sg.idx,
      chapters,
      storyCaption: story >= 0 ? '0' + (story + 1) + ' / 04 · ' + CHAPTERS[story].title : 'Assembled · ' + cat[s.sel].name,
      accent,
      bag: window.AUREL ? window.AUREL.count() : s.bag,
      cur: cat[s.sel],
      curSlug: cat[s.sel].name.toLowerCase(),
      curHref: this.pageFor(cat[s.sel]),
      watches,
      views,
      zoom: s.zoom,
      zoomLabel: s.zoom.toFixed(1) + '×',
      panels: geo.panels, lugs: geo.lugs, crown: geo.crown, indices: geo.indices, letters: geo.letters,
      addToBag: () => {
        this.play('chime');
        if (window.AUREL) window.AUREL.add({ no: cat[s.sel].no, strap: cat[s.sel].strap });
        this.setState({ bag: s.bag + 1 });
      },
      onZoom: (e: Event) => { if (e.target instanceof HTMLInputElement) this.setZoom(parseFloat(e.target.value)); },
      zoomIn: () => { this.play('click'); this.setZoom((this.v ? this.v.tz : s.zoom) + 0.5); },
      zoomOut: () => { this.play('click'); this.setZoom((this.v ? this.v.tz : s.zoom) - 0.5); },
    });
  }
}
