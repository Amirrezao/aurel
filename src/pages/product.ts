/**
 * The product page: one reference on its stage, with the configurator (case,
 * dial, strap, engraving), the wrist-fit drawing, sharing and the bag.
 * The 3D watch (gl/product-boot.ts) reads the same choices.
 */
import { REFERENCES, type Slug } from '../data/references';
import { CASES, DIALS, defaultsFor, priceOf, money, readConfig, writeConfig } from '../data/config';
import type { ProductInput } from '../gl/product-stage';
import { PageBase, type BaseState } from './page-base';

interface ProductState extends BaseState {
  /** 0 whole, 1 dial, 2 small seconds, 3 crown, 4 caseback */
  view?: number;
  sel?: number;
  strap?: number | null;
  /** wrist circumference, cm */
  wrist?: number;
  /** the buy bar, once the buy button has scrolled away */
  bar?: boolean;
  engrave?: string;
  /** strap swaps so far: alternates the swap animation */
  swap?: number;
  cfgCase?: string;
  cfgDial?: string;
  shareMsg?: string;
}

/** One reference as the page draws it. */
interface CatalogEntry {
  no: string; slug: Slug; name: string; price: string; strap: number; desc: string;
  case: string; dial: string; buckle: string; glow: string;
  m1: string; m2: string; m3: string; d1: string; d2: string; dt: string; h1: string; h2: string;
}

interface DialFinish { tex: string; texo: string; gloss: string; sheen: string; texmask?: string }

const VIEW_NAMES = ['the whole watch', 'the dial', 'the small seconds', 'the crown', 'the caseback'];
const VIEW_DEFS = [
  { label: 'Whole watch', t: 'scale(1) translate(0px, 0px)' },
  { label: 'Dial', t: 'scale(2.1) translate(0px, 0px)' },
  { label: 'Small seconds', t: 'scale(3.6) translate(0px, -58px)' },
  { label: 'Crown', t: 'scale(3.4) translate(-128px, 0px)' },
  { label: 'Caseback', t: 'scale(1.18) translate(0px, 0px)' },
];
const STRAP_DEFS = [
  { name: 'Petrol calf leather', a: '#1B2B30', b: '#0F1A1E', st: '#5C7A80' },
  { name: 'Black calf leather', a: '#1A1B1D', b: '#0C0D0E', st: '#6E7377' },
  { name: 'Chestnut calf leather', a: '#6B4630', b: '#47301F', st: '#C9A77A' },
  { name: 'Burgundy calf leather', a: '#2A1114', b: '#1A0A0C', st: '#9A4A52' },
];
const HOUSE = 'MAISON AUREL · LONDON';

export class Component extends PageBase<ProductState> {
  private barRaf = 0;
  private sayT = 0;
  /** set once the shared link has been read, so it is not overwritten before */
  private cfgReady = false;
  private barCheck: (() => void) | null = null;
  private lightMove: ((e: PointerEvent) => void) | null = null;
  private lightLeave: (() => void) | null = null;
  private hashListener: (() => void) | null = null;
  /** The visitor's zoom on the current view (1 to 3); back to 1 with each new view. */
  private uz = 1;
  private uzView = -1;

  catalog(): CatalogEntry[] {
    return REFERENCES.map((r) => {
      const k = r.skin;
      return { no: r.no, slug: r.slug, name: r.name, price: r.price, strap: r.strapIndex, desc: r.story,
        case: r.caseLabel, dial: r.dial, buckle: r.buckle, glow: r.glow,
        m1: k.m1, m2: k.m2, m3: k.m3, d1: k.d1, d2: k.d2, dt: k.dt, h1: k.h1, h2: k.h2 };
    });
  }

  pickFromHash(): number {
    let slug = '';
    try { slug = (window.location.hash || '').replace('#', '').toLowerCase(); } catch { /* no location */ }
    const cat = this.catalog();
    const byHash = cat.findIndex((c) => c.slug === slug);
    if (byHash >= 0) return byHash;
    const byPage = cat.findIndex((c) => c.slug === this.defaultRef());
    return byPage >= 0 ? byPage : 0;
  }

  defaultRef(): string { return document.documentElement.dataset.ref || 'nocturne'; }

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

  /** Zoom the watch on the stage: the 3D watch, or the drawn one where 3D is off. */
  setUserZoom(z: number): void {
    z = Math.max(1, Math.min(3, z));
    if (Math.abs(z - this.uz) < 0.001) return;
    this.uz = z;
    window.__aurelProductGL?.zoom(z);
    const drawn = document.getElementById('pd-zoom');
    if (drawn) drawn.style.transform = this.zoomTransform(this.state?.view ?? 0);
  }

  zoomTransform(view: number): string {
    const t = VIEW_DEFS[view].t;
    return this.uz > 1.001 ? t + ' scale(' + this.uz.toFixed(3) + ')' : t;
  }

  componentDidMount(): void {
    this.posInit();
    this.polishInit();
    this.listenForSound();

    // The buy bar slides in once the buy button has scrolled out of view.
    this.barCheck = () => {
      if (this.barRaf) return;
      this.barRaf = requestAnimationFrame(() => {
        this.barRaf = 0;
        const buy = document.getElementById('pd-buy');
        if (!buy) return;
        const show = buy.getBoundingClientRect().bottom < 0;
        if (show !== !!this.state?.bar) this.setState({ bar: show });
      });
    };
    window.addEventListener('scroll', this.barCheck, { passive: true });

    // The light on the drawn watch follows the pointer, eased over time.
    const L = { x: 0, y: -0.4, tx: 0, ty: -0.4 };
    let raf = 0, lastPaint = 0;
    const paint = (now: number) => {
      raf = 0;
      const dt = lastPaint ? Math.min(0.1, (now - lastPaint) / 1000) : 1 / 60;
      lastPaint = now;
      const st = document.getElementById('pd-stage');
      if (!st) return;
      const kl = 1 - Math.exp(-7.7 * dt);   // time-based: the same on any refresh rate
      L.x += (L.tx - L.x) * kl; L.y += (L.ty - L.y) * kl;
      const vals: Record<string, string> = { lx: (50 + L.x * 40).toFixed(1) + '%', ly: (46 + L.y * 40).toFixed(1) + '%', dx: (50 + L.x * 36).toFixed(1) + '%', dy: (46 + L.y * 36).toFixed(1) + '%', gx: (50 - L.x * 40).toFixed(1) + '%' };
      for (const node of st.querySelectorAll<HTMLElement>('[data-fx]')) {
        for (const key of (node.getAttribute('data-fx') ?? '').split(' ')) node.style.setProperty('--' + key, vals[key]);
      }
      if (Math.abs(L.tx - L.x) + Math.abs(L.ty - L.y) > 0.002) raf = requestAnimationFrame(paint);
      else lastPaint = 0;   // the next run starts fresh, without a jump
    };
    this.lightMove = (e) => {
      const st = document.getElementById('pd-stage');
      if (!st) return;
      const r = st.getBoundingClientRect();
      L.tx = Math.max(-1.3, Math.min(1.3, (e.clientX - (r.left + r.width / 2)) / (r.width / 2)));
      L.ty = Math.max(-1.3, Math.min(1.3, (e.clientY - (r.top + r.height / 2)) / (r.height / 2)));
      if (!raf) raf = requestAnimationFrame(paint);
    };
    this.lightLeave = () => { L.tx = 0; L.ty = -0.4; if (!raf) raf = requestAnimationFrame(paint); };
    document.addEventListener('pointermove', this.lightMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.lightLeave);
    window.addEventListener('resize', this.barCheck);
    this.barCheck();

    /* Keyboard on the stage. 1-5 choose the five views, arrows turn
       the 3D watch; the result is announced (politely, once it settles). */
    const stageEl = document.getElementById('pd-stage');
    let turned = 0;
    const say = (msg: string) => {
      clearTimeout(this.sayT);
      this.sayT = window.setTimeout(() => { const l = document.getElementById('pd-live'); if (l) l.textContent = msg; }, 450);
    };
    const sayZoom = () => {
      const view = this.state?.view ?? 0;
      say('Showing ' + VIEW_NAMES[view] + (this.uz > 1.05 ? ', zoomed ' + (Math.round(this.uz * 10) / 10) + ' times' : '') + '.');
    };
    window.__aurelProductZoomed = () => { window.__aurelProductGL?.zoom(this.uz); };

    /* Zoom, as on the home stand: pinch with two fingers, double tap (or
       double click) to zoom in and back out, ctrl + wheel or a trackpad
       pinch on a computer, and + / - on the keyboard. One finger still
       turns the watch sideways and scrolls the page up and down. */
    if (stageEl) {
      const pts = new Map<number, { x: number; y: number }>();
      let pinch = 0;
      const gap = () => { const p = Array.from(pts.values()); return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
      stageEl.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) { pinch = gap(); stageEl.setAttribute('data-pinching', ''); }
      });
      stageEl.addEventListener('pointermove', (e) => {
        const p = pts.get(e.pointerId); if (!p) return;
        p.x = e.clientX; p.y = e.clientY;
        if (pts.size !== 2) return;
        const d = gap();
        if (pinch > 0 && d > 0) this.setUserZoom(this.uz * d / pinch);
        pinch = d;
      });
      const lift = (e: PointerEvent) => {
        if (!pts.delete(e.pointerId)) return;
        pinch = 0;
        if (pts.size < 2) { stageEl.removeAttribute('data-pinching'); sayZoom(); }
      };
      stageEl.addEventListener('pointerup', lift);
      stageEl.addEventListener('pointercancel', lift);
      stageEl.addEventListener('dblclick', () => { this.play('click'); this.setUserZoom(this.uz > 1.4 ? 1 : 2); sayZoom(); });
      stageEl.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;   // a plain wheel scrolls the page
        e.preventDefault();
        this.setUserZoom(this.uz * Math.exp(-e.deltaY * 0.01));
        sayZoom();
      }, { passive: false });
    }

    stageEl?.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const view = this.state?.view ?? 0;
      if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
        e.preventDefault();
        this.setUserZoom(this.uz + (e.key === '+' || e.key === '=' ? 0.25 : -0.25));
        sayZoom();
      } else if (e.key >= '1' && e.key <= '5') {
        e.preventDefault(); turned = 0;
        this.play('click'); this.setState({ view: +e.key - 1 });
        say('Showing ' + VIEW_NAMES[+e.key - 1] + '.');
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && window.__aurelProductGL) {
        e.preventDefault();
        const d = (e.key === 'ArrowLeft' ? -15 : 15) * (e.shiftKey ? 3 : 1);
        turned = Math.max(-170, Math.min(170, turned + d));
        window.__aurelProductGL.turn(d);
        say('Showing ' + VIEW_NAMES[view] + (turned ? ', turned ' + Math.abs(turned) + ' degrees ' + (turned < 0 ? 'left' : 'right') : '') + '.');
      }
    });

    /* A shared link carries a configuration (?case=&dial=&strap=&engrave=). */
    this.hashListener = () => {
      const i = this.pickFromHash(), w0 = this.catalog()[i];
      const base = defaultsFor(w0.slug, w0.strap);
      const cfg = readConfig(window.location.search, base);
      this.cfgReady = true;
      this.setState({ sel: i, strap: cfg.strap, view: cfg.engrave ? 4 : 0, cfgCase: cfg.case, cfgDial: cfg.dial, engrave: cfg.engrave });
      if (cfg.engrave) { const f = document.getElementById('pd-engrave'); if (f instanceof HTMLInputElement) f.value = cfg.engrave; }
    };
    window.addEventListener('hashchange', this.hashListener);
    this.hashListener();
  }

  componentWillUnmount(): void {
    if (this.hashListener) window.removeEventListener('hashchange', this.hashListener);
    if (this.barCheck) { window.removeEventListener('scroll', this.barCheck); window.removeEventListener('resize', this.barCheck); }
    if (this.lightMove) document.removeEventListener('pointermove', this.lightMove);
    if (this.lightLeave) document.documentElement.removeEventListener('pointerleave', this.lightLeave);
    window.__aurelProductZoomed = undefined;
    this.baseUnmount();
  }

  renderVals() {
    const cat = this.catalog();
    const st = this.state ?? {};
    const s = {
      view: st.view ?? 0, sel: st.sel ?? 0, strap: st.strap ?? null, wrist: st.wrist ?? 17, bar: !!st.bar,
      engrave: st.engrave ?? '', swap: st.swap ?? 0, cfgCase: st.cfgCase, cfgDial: st.cfgDial, shareMsg: st.shareMsg,
    };
    const w0 = cat[s.sel];
    // A new view starts unzoomed: the view itself is the framing.
    if (s.view !== this.uzView) { this.uzView = s.view; this.uz = 1; }
    const strapIndex = s.strap == null ? w0.strap : s.strap;
    /* The configuration. Case colours come from the reference that
       wears that case, dial colours from the one that wears that dial; the
       name stays the page's reference. */
    const base = defaultsFor(w0.slug, w0.strap);
    const cfgCase = s.cfgCase || base.case, cfgDial = s.cfgDial || base.dial;
    const caseOpt = CASES.find((c) => c.id === cfgCase) || CASES[0];
    const dialOpt = DIALS.find((d) => d.id === cfgDial) || DIALS[0];
    const caseRef = cat.find((c) => c.slug === caseOpt.ref) || w0;
    const dialRef = cat.find((c) => c.slug === dialOpt.ref) || w0;
    const custom = cfgCase !== base.case || cfgDial !== base.dial;
    const w = {
      ...w0,
      m1: caseRef.m1, m2: caseRef.m2, m3: caseRef.m3,
      d1: dialRef.d1, d2: dialRef.d2, dt: dialRef.dt, h1: dialRef.h1, h2: dialRef.h2, glow: dialRef.glow,
      price: money(priceOf(cfgCase, cfgDial)), case: cfgCase !== base.case ? caseOpt.label + ', 39 mm' : w0.case, dial: cfgDial !== base.dial ? dialOpt.label : w0.dial,
    };
    const cfgNow = { case: cfgCase, dial: cfgDial, strap: strapIndex, engrave: s.engrave };
    const query = writeConfig(cfgNow, base, window.location.search);
    /* Only once the shared link has been read, or it would be overwritten. */
    if (this.cfgReady && query !== window.location.search) {
      try { window.history.replaceState(window.history.state, '', window.location.pathname + query + window.location.hash); } catch { /* not allowed here */ }
    }
    const accentHex = typeof this.props.accent === 'string' ? this.props.accent : '#C9A77A', accent = this.p3(accentHex);
    const dim = 'rgba(236,230,218,0.3)';
    const cur = STRAP_DEFS[strapIndex];
    const indices = Array.from({ length: 12 }, (_, i) => ({ t: 'rotate(' + (i * 30) + 'deg)' }));

    // Wrist fit, to scale: circumference → width of the wrist → its flat top.
    const wrist = s.wrist, circ = wrist * 10;
    const width = circ / 2.734, flat = width * 0.8, ratio = 47 / flat;
    const fit = ratio > 1.04 ? ['Wears bold', 'The lugs reach past the flat top of your wrist, so it will sit large and confident.']
      : ratio > 0.97 ? ['A full fit', 'The lugs end right at the edge of the wrist: present, with nothing hanging over.']
      : ratio > 0.82 ? ['Sits just right', 'Case and lugs stay inside the top of your wrist, the way a 39 mm watch is meant to wear.']
      : ['Neat and discreet', 'Plenty of wrist shows on either side: the classic fit that slides under a shirt cuff.'];
    const size = circ < 160 ? { letter: 'S', name: 'Small', note: 'For wrists of 14 to 16 cm.' }
      : circ < 190 ? { letter: 'M', name: 'Medium', note: 'For wrists of 16 to 19 cm.' }
      : { letter: 'L', name: 'Large', note: 'For wrists of 19 to 22 cm.' };
    const half = width / 2, dimX = Math.max(73.5, 50 + Math.min(half, 30) - 4);
    const fitIdx = Array.from({ length: 12 }, (_, k) => {
      const ang = k * Math.PI / 6, sx = Math.sin(ang), cy = -Math.cos(ang);
      return { x1: (50 + sx * 13.6).toFixed(2), y1: (37 + cy * 13.6).toFixed(2), x2: (50 + sx * 16).toFixed(2), y2: (37 + cy * 16).toFixed(2) };
    });

    const text = s.engrave, step = 7.6;
    /* The 3D watch reads the same choices (product-boot.ts). */
    const pin: ProductInput = { sel: s.sel, view: s.view, strap: { a: cur.a, b: cur.b, st: cur.st }, engrave: text || '', night: document.documentElement.getAttribute('data-phase') === 'night',
      metal: cat.indexOf(caseRef), dial: cat.indexOf(dialRef) };
    window.__aurelProductInput = pin;
    window.__aurelProductGL?.input(pin);
    const engraveChars = text.split('').map((c, n) => ({
      c: c === ' ' ? ' ' : c, t: 'rotate(' + ((n - (text.length - 1) / 2) * step).toFixed(2) + 'deg) translateY(-107px)',
    }));
    const houseChars = HOUSE.split('').map((c, n) => ({
      c: c === ' ' ? ' ' : c, t: 'rotate(' + ((-(n - (HOUSE.length - 1) / 2)) * 5.4).toFixed(2) + 'deg) translateY(110px)',
    }));
    const setWrist = (v: number) => { this.setState({ wrist: Math.max(14, Math.min(22, Math.round(v * 2) / 2)) }); };
    const valueOf = (e: Event) => (e.target instanceof HTMLInputElement ? e.target.value : '');
    const shown = s.bar;
    return Object.assign(this.soundVals(), {
      wrist,
      wristCm: wrist.toFixed(1),
      wristIn: (wrist / 2.54).toFixed(1),
      onWrist: (e: Event) => { setWrist(parseFloat(valueOf(e))); },
      wristLess: () => { this.play('click'); setWrist(wrist - 0.5); },
      wristMore: () => { this.play('click'); setWrist(wrist + 0.5); },
      fitTitle: fit[0],
      fitNote: fit[1],
      fitAria: 'To-scale drawing of the ' + w.name + ' on a ' + wrist.toFixed(1) + ' cm wrist. ' + fit[0] + '.',
      sizeName: size.name + ' (' + size.letter + ')',
      sizeLetter: size.letter,
      sizeNote: size.note,
      flatMm: Math.round(flat),
      arm: { x: (50 - half).toFixed(2), x2: (50 + half).toFixed(2), w: width.toFixed(2), f1: (50 - flat / 2).toFixed(2), f2: (50 + flat / 2).toFixed(2) },
      dim: { x: dimX.toFixed(2), a: (dimX - 1.2).toFixed(2), b: (dimX + 1.2).toFixed(2), t: (dimX + 1.8).toFixed(2) },
      fitIdx,
      strapA: cur.a,
      barHidden: shown ? 'false' : 'true',
      barT: shown ? 'translateY(0)' : 'translateY(110%)',
      barVis: shown ? 'visible' : 'hidden',
      barTr: shown ? 'transform 0.5s cubic-bezier(0.2,0.7,0.2,1), visibility 0s' : 'transform 0.4s ease-in, visibility 0s linear 0.4s',
      accClick: () => { this.play('click'); },
      accentHex,
      fin: this.texFor(dialRef.slug),
      flipDeg: s.view === 4 ? '180deg' : '0deg',
      posterSlug: w0.slug,
      posterOn: !custom && strapIndex === w0.strap ? 'true' : 'false',
      stageLabel: w.name + (s.view === 4 ? ', caseback' + (text ? ' engraved “' + text + '”' : '') : ', front view'),
      engraveChars,
      houseChars,
      engraveCount: text.length,
      engraveInk: 'rgba(14,17,19,0.72)',
      ringBg: 'repeating-radial-gradient(circle at 50% 50%, rgba(255,255,255,0.06) 0 1px, rgba(0,0,0,0.05) 1px 2px), conic-gradient(from 200deg, ' + w.m1 + ', ' + w.m3 + ', ' + w.m2 + ', ' + w.m1 + ', ' + w.m3 + ', ' + w.m2 + ', ' + w.m1 + ')',
      strapBack: 'linear-gradient(90deg, ' + cur.b + ', ' + cur.a + ' 22%, ' + cur.a + ' 78%, ' + cur.b + ')',
      swapClass: s.swap ? (s.swap % 2 ? 'pd-swap-a' : 'pd-swap-b') : '',
      onEngrave: (e: Event) => {
        const v = valueOf(e).toUpperCase().slice(0, 20);
        if (v.length > text.length) this.play('tick', 0.07);
        this.setState({ engrave: v, view: 4 });
      },
      showBack: () => { if (s.view !== 4) { this.play('click'); this.setState({ view: 4 }); } },
      accent,
      w,
      indices,
      zoomT: this.zoomTransform(s.view),
      viewLabel: VIEW_DEFS[s.view].label,
      views: VIEW_DEFS.map((v, i) => ({
        label: v.label, ring: i === s.view ? accent : dim, go: () => { this.play('click'); this.setState({ view: i }); },
      })),
      straps: STRAP_DEFS.map((d, i) => ({
        name: d.name, ring: i === strapIndex ? accent : dim, swatch: 'linear-gradient(135deg, ' + d.a + ', ' + d.b + ')',
        pick: () => { if (i === strapIndex) return; this.play('click'); this.setState({ strap: i, swap: (this.state?.swap || 0) + 1 }); },
      })),
      strapName: cur.name,
      caseName: caseOpt.label,
      dialName: dialOpt.label,
      customNote: custom ? 'Your configuration' : 'As catalogued',
      cases: CASES.map((c) => {
        const r = cat.find((x) => x.slug === c.ref) ?? w0;
        return { name: c.label, pressed: c.id === cfgCase ? 'true' : 'false', ring: c.id === cfgCase ? accent : dim,
          swatch: 'conic-gradient(from 30deg, ' + [r.m1, r.m3, r.m1, r.m2, r.m3, r.m1].join(', ') + ')',
          pick: () => { if (c.id === cfgCase) return; this.play('click'); this.setState({ cfgCase: c.id, shareMsg: '' }); } };
      }),
      dials: DIALS.map((d) => {
        const r = cat.find((x) => x.slug === d.ref) ?? w0;
        return { name: d.label, pressed: d.id === cfgDial ? 'true' : 'false', ring: d.id === cfgDial ? accent : dim,
          swatch: 'radial-gradient(circle at 40% 35%, ' + r.d1 + ', ' + r.d2 + ' 90%)',
          pick: () => { if (d.id === cfgDial) return; this.play('click'); this.setState({ cfgDial: d.id, view: s.view === 4 ? 0 : s.view, shareMsg: '' }); } };
      }),
      shareMsg: s.shareMsg || '',
      shareConfig: () => {
        this.play('click');
        const url = window.location.href;
        const data = { title: 'Maison Aurel · ' + w0.name, text: w0.name + ': ' + caseOpt.label + ', ' + dialOpt.label + ', ' + cur.name + '.', url };
        const done = (msg: string) => { this.setState({ shareMsg: msg }); };
        const copy = () => {
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(url).then(() => { done('Link copied. Anyone who opens it sees this exact watch.'); }, () => { done('Copy this link: ' + url); });
          } else done('Copy this link: ' + url);
        };
        if ('share' in navigator && (!navigator.canShare || navigator.canShare(data))) {
          navigator.share(data).then(() => { done('Shared.'); }, (err: unknown) => { if (err && (err as { name?: string }).name !== 'AbortError') copy(); });
        } else copy();
      },
      addToBag: (e?: Event) => {
        this.play('chime');
        if (!window.AUREL) return;
        const field = document.getElementById('pd-engrave');
        window.AUREL.add({ no: w.no, strap: cur.name, size: size.letter, engrave: field instanceof HTMLInputElement ? field.value.trim().slice(0, 20) : '',
          cfg: custom ? { case: cfgCase, dial: cfgDial } : undefined });
        const link = e?.currentTarget;
        if (this.soundOn() && link instanceof Element && e) {
          e.preventDefault();
          setTimeout(() => { window.location.href = link.getAttribute('href') ?? ''; }, 420);
        }
      },
      strapBg: 'linear-gradient(90deg, ' + cur.b + ', ' + cur.a + ' 22%, ' + cur.a + ' 78%, ' + cur.b + ')',
      stitch: cur.st,
      lugL: 'linear-gradient(90deg, ' + w.m1 + ', ' + w.m2 + ')',
      lugR: 'linear-gradient(90deg, ' + w.m2 + ', ' + w.m1 + ')',
      crownBg: 'repeating-linear-gradient(to bottom, ' + w.m1 + ' 0 2px, ' + w.m3 + ' 2px 4px)',
      caseBg: 'conic-gradient(from 30deg, ' + [w.m1, w.m3, w.m1, w.m2, w.m3, w.m1, w.m2, w.m3, w.m1].join(', ') + ')',
      dialBg: 'radial-gradient(circle at 50% 50%, ' + w.d1 + ', ' + w.d2 + ' 92%)',
      trackBg: 'repeating-conic-gradient(from -0.5deg, ' + w.dt + ' 0 1deg, transparent 1deg 6deg)',
      handBg: 'linear-gradient(90deg, ' + w.h1 + ' 0 50%, ' + w.h2 + ' 50% 100%)',
      pinBg: 'radial-gradient(circle at 35% 30%, ' + w.h1 + ', ' + w.h2 + ')',
      stageBg: 'radial-gradient(circle at 50% 46%, ' + w.glow + ' 0%, #0F181C 46%, #0B1114 78%)',
    });
  }
}
