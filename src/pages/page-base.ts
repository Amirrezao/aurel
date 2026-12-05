/**
 * What every page component shares: the sound switch, pointer polish for
 * mouse users, Display P3 colours, and the scroll position kept across page
 * changes (so Back returns to the same place, or to the card that was opened).
 */
import { DCLogic } from '../runtime/dc';

/** State keys every page reads. Each page adds its own. */
export interface BaseState {
  sound?: boolean;
}

type SoundName = 'wake' | 'tick' | 'click' | 'chime';

/** One remembered scroll position per page, keyed by its title. */
interface NavPos { y: number; t: number }
interface NavRecord {
  pos: Record<string, NavPos>;
  back: number;
  at: number;
  /** selector of the card that was opened, to bring back into view */
  card?: string;
}

interface Polish {
  raf: number;
  mag: HTMLElement | null;
  tilt: HTMLElement | null;
  gold?: HTMLElement[];
}

declare global {
  interface Window { __aurelNav?: NavRecord }
}

const STOP_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

export class PageBase<S extends BaseState = BaseState> extends DCLogic<S> {
  private soundMem = false;
  private wakeListener: (() => void) | null = null;
  private pol: Polish | null = null;
  private polMove: ((e: PointerEvent) => void) | null = null;
  private polOut: ((e: PointerEvent) => void) | null = null;
  private p3Known: boolean | null = null;
  private posLock = false;
  private posQ = 0;
  private posT = 0;
  private posSaveListener: (() => void) | null = null;
  private posScroll: (() => void) | null = null;
  private posClick: ((e: MouseEvent) => void) | null = null;
  private posShow: ((e: PageTransitionEvent) => void) | null = null;

  /* ---- Sound --------------------------------------------------------- */

  soundPref(): boolean {
    try { return window.localStorage.getItem('aurel-sound') === '1'; } catch { return this.soundMem; }
  }

  soundOn(): boolean {
    const s = this.state;
    return s?.sound != null ? !!s.sound : this.soundPref();
  }

  /** One sound engine for the whole site (runtime/sound.ts). */
  sfx(): Record<SoundName, (vol?: number, alt?: boolean) => void> {
    const S = window.__aurelSound;
    return {
      wake: () => { S?.changed(); },
      tick: (vol, alt) => { S?.tickOnce(vol, alt); },
      click: () => { S?.click(); },
      chime: () => { S?.chime(); },
    };
  }

  play(name: SoundName, a?: number, b?: boolean): void {
    if (this.soundOn()) this.sfx()[name](a, b);
  }

  toggleSound(): void {
    const on = !this.soundOn();
    this.soundMem = on;
    try { window.localStorage.setItem('aurel-sound', on ? '1' : '0'); } catch { /* storage blocked: kept in memory */ }
    this.setState({ sound: on } as Partial<S>);
    if (on) { this.sfx().wake(); this.sfx().click(); } else this.sfx().wake();
  }

  listenForSound(): void {
    this.wakeListener = () => { if (this.soundOn()) this.sfx().wake(); };
    document.addEventListener('pointerdown', this.wakeListener, true);
  }

  soundVals() {
    const on = this.soundOn();
    return {
      soundLabel: on ? 'on' : 'off',
      soundPressed: on ? 'true' : 'false',
      soundWaves: on ? '1' : '0',
      soundCross: on ? '0' : '1',
      toggleSound: () => { this.toggleSound(); },
      goBack: (e?: Event) => {
        const o = this.posRead(); o.back = Date.now(); this.posWrite(o);
        if (!window.AUREL) return;
        const ref = document.referrer;
        let same = false;
        try { same = !!ref && new URL(ref).origin === location.origin && ref.split('#')[0] !== location.href.split('#')[0]; } catch { /* not a URL */ }
        if (same && window.history.length > 1) { e?.preventDefault(); this.play('click'); window.history.back(); }
      },
    };
  }

  /* ---- Pointer polish for mouse users: buttons that lean toward the
     pointer, collection cards that tilt. ------------------------------- */

  polishInit(): void {
    const mq = (q: string) => !!window.matchMedia && window.matchMedia(q).matches;
    const fine = mq('(hover: hover) and (pointer: fine)'), calm = mq('(prefers-reduced-motion: reduce)');
    const P: Polish = this.pol = { raf: 0, mag: null, tilt: null };
    if (!fine) return;
    const untilt = (card: HTMLElement) => {
      const inner = card.firstElementChild as HTMLElement | null;
      if (inner) { inner.style.transition = 'transform 0.8s cubic-bezier(0.2,0.7,0.2,1)'; inner.style.transform = card.getAttribute('data-tilt') ?? ''; }
      card.querySelector<HTMLElement>('[data-sheen]')?.style.setProperty('--so', '0');
    };
    this.polMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const t = e.target instanceof Element ? e.target : null;
      const gp = (16 + 72 * e.clientX / Math.max(1, window.innerWidth)).toFixed(1) + '%';
      if (!P.gold || (P.gold[0] && !P.gold[0].isConnected)) P.gold = Array.from(document.querySelectorAll<HTMLElement>('.gold'));
      for (const g of P.gold) g.style.setProperty('--gold', gp);
      const m = t?.closest<HTMLElement>('[data-magnet]') ?? null;
      if (P.mag && P.mag !== m) P.mag.style.translate = '';
      P.mag = m;
      if (m && !calm) {
        const r = m.getBoundingClientRect();
        const dx = Math.max(-10, Math.min(10, (e.clientX - (r.left + r.width / 2)) * 0.2));
        const dy = Math.max(-6, Math.min(6, (e.clientY - (r.top + r.height / 2)) * 0.3));
        m.style.translate = dx.toFixed(1) + 'px ' + dy.toFixed(1) + 'px';
      }
      const card = t?.closest<HTMLElement>('[data-tilt]') ?? null;
      if (P.tilt && P.tilt !== card) untilt(P.tilt);
      P.tilt = card;
      if (card && !calm) {
        const c = card.getBoundingClientRect(), inner = card.firstElementChild as HTMLElement | null;
        const px = (e.clientX - c.left) / c.width - 0.5, py = (e.clientY - c.top) / c.height - 0.5;
        if (inner) {
          inner.style.transition = 'transform 0.2s ease-out';
          inner.style.transform = 'perspective(700px) rotateX(' + (-py * 16).toFixed(2) + 'deg) rotateY(' + (px * 18).toFixed(2) + 'deg) '
            + (card.getAttribute('data-tilt') ?? '').replace(/scale\(([\d.]+)\)/, (_all, n: string) => 'scale(' + (parseFloat(n) * 1.05).toFixed(3) + ')');
        }
        const sh = card.querySelector<HTMLElement>('[data-sheen]');
        if (sh) {
          sh.style.setProperty('--sx', ((px + 0.5) * 100).toFixed(1) + '%');
          sh.style.setProperty('--sy', ((py + 0.5) * 100).toFixed(1) + '%');
          sh.style.setProperty('--so', '1');
        }
      }
    };
    this.polOut = (e) => {
      if (e.relatedTarget) return;
      if (P.tilt) { untilt(P.tilt); P.tilt = null; }
      if (P.mag) { P.mag.style.translate = ''; P.mag = null; }
    };
    document.addEventListener('pointermove', this.polMove, { passive: true });
    document.addEventListener('pointerout', this.polOut);
    /* Wheel smoothing lives in runtime/scroll.ts, site-wide. */
  }

  polishOff(): void {
    if (this.polMove) document.removeEventListener('pointermove', this.polMove);
    if (this.polOut) document.removeEventListener('pointerout', this.polOut);
    if (this.pol?.raf) cancelAnimationFrame(this.pol.raf);
  }

  /* ---- Colour: on wide-gamut screens the same colour numbers in Display
     P3 read richer; elsewhere the plain sRGB value is kept. ------------ */

  p3ok(): boolean {
    if (this.p3Known == null) {
      try { this.p3Known = !!(window.matchMedia && window.matchMedia('(color-gamut: p3)').matches && window.CSS && CSS.supports('color', 'color(display-p3 1 0 0)')); } catch { this.p3Known = false; }
    }
    return this.p3Known;
  }

  p3(hex: string): string {
    if (!this.p3ok() || typeof hex !== 'string' || hex.charAt(0) !== '#' || hex.length !== 7) return hex;
    const n = parseInt(hex.slice(1), 16);
    return 'color(display-p3 ' + (((n >> 16) & 255) / 255).toFixed(3) + ' ' + (((n >> 8) & 255) / 255).toFixed(3) + ' ' + ((n & 255) / 255).toFixed(3) + ')';
  }

  /* ---- Scroll position across page changes ---------------------------- */

  posKey(): string {
    const h = document.querySelector('h1');
    return String(h?.textContent || window.location.pathname).replace(/\s+/g, ' ').trim().slice(0, 48);
  }

  posRead(): NavRecord {
    // Several stores, newest wins: some previews block storage, and window.name survives a page change.
    const c: unknown[] = [];
    try { c.push(JSON.parse(window.localStorage.getItem('aurel-nav') || 'null')); } catch { /* blocked */ }
    try { c.push(JSON.parse(window.sessionStorage.getItem('aurel-nav') || 'null')); } catch { /* blocked */ }
    try { const s = String(window.name || ''); if (s.indexOf('aurel-nav:') === 0) c.push(JSON.parse(s.slice(10))); } catch { /* not ours */ }
    c.push(window.__aurelNav || null);
    let o: NavRecord | null = null;
    for (const x of c) {
      const r = x as NavRecord | null;
      if (r && typeof r === 'object' && r.pos && (!o || (r.at || 0) > (o.at || 0))) o = r;
    }
    return o || { pos: {}, back: 0, at: 0 };
  }

  posWrite(o: NavRecord): void {
    o.at = Date.now();
    window.__aurelNav = o;
    const s = JSON.stringify(o);
    try { window.localStorage.setItem('aurel-nav', s); } catch { /* blocked */ }
    try { window.sessionStorage.setItem('aurel-nav', s); } catch { /* blocked */ }
    try { if (!window.name || String(window.name).indexOf('aurel-nav:') === 0) window.name = 'aurel-nav:' + s; } catch { /* blocked */ }
  }

  /** Keep a #anchor in view while late content settles, until the visitor takes over. */
  posHash(): void {
    const hash = (window.location.hash || '').slice(1);
    let el: HTMLElement | null = null;
    try { el = hash ? document.getElementById(decodeURIComponent(hash)) : null; } catch { /* bad escape */ }
    if (!el) return;
    const target = el;
    let off = false;
    const quit = () => { off = true; STOP_EVENTS.forEach((ev) => window.removeEventListener(ev, quit)); };
    STOP_EVENTS.forEach((ev) => window.addEventListener(ev, quit, { passive: true }));
    [0, 120, 400, 900].forEach((d) => { setTimeout(() => { if (!off) target.scrollIntoView({ block: 'start', behavior: 'instant' }); }, d); });
    setTimeout(quit, 1000);
  }

  posSave(): void {
    if (this.posLock) return;
    const o = this.posRead(), k = this.posKey(), keys = Object.keys(o.pos);
    o.pos[k] = { y: Math.round(window.scrollY || document.documentElement.scrollTop || 0), t: Date.now() };
    if (keys.length > 24) { keys.sort((a, b) => o.pos[a].t - o.pos[b].t); delete o.pos[keys[0]]; }
    this.posWrite(o);
  }

  posInit(): void {
    this.posSaveListener = () => { this.posSave(); };
    this.posScroll = () => {
      /* Once the scroll has rested, not during it: saving writes to storage,
         which is synchronous, and leaving the page saves anyway. */
      clearTimeout(this.posQ);
      this.posQ = window.setTimeout(() => { this.posQ = 0; this.posSave(); }, 400);
    };
    this.posClick = (e) => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a || a.classList.contains('aw-back')) return;
      this.posSave();
      const c = a.getAttribute('data-vt');
      if (c) { const q = this.posRead(); q.card = c; this.posWrite(q); }
    };
    this.posShow = (e) => { if (e.persisted) { const q = this.posRead(); if (q.back) { q.back = 0; this.posWrite(q); } } };
    window.addEventListener('pageshow', this.posShow);
    window.addEventListener('pagehide', this.posSaveListener);
    window.addEventListener('scroll', this.posScroll, { passive: true });
    window.addEventListener('click', this.posClick, true);
    const o = this.posRead(), rec = o.pos[this.posKey()];
    const back = o.back && Date.now() - o.back < 60000;
    if (o.back) { o.back = 0; this.posWrite(o); }
    if (!back) { this.posHash(); return; }
    const y = rec ? rec.y : NaN;
    const maxY = () => document.documentElement.scrollHeight - window.innerHeight;
    if (!(y > 0) || maxY() <= 4) {
      // The page is scrolled from outside (as inside a design canvas) or no position was kept:
      // bring the card that was opened, or the anchor, back into view instead.
      const hash = (window.location.hash || '').slice(1);
      let el: HTMLElement | null = null;
      try { el = (o.card ? document.querySelector<HTMLElement>(o.card) : null) || (hash ? document.getElementById(hash) : null); } catch { /* bad selector */ }
      if (!el) { this.posHash(); return; }
      const target = el;
      let off = false;
      const quit = () => { off = true; STOP_EVENTS.forEach((ev) => window.removeEventListener(ev, quit)); };
      STOP_EVENTS.forEach((ev) => window.addEventListener(ev, quit, { passive: true }));
      const show = () => { if (!off) { try { target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); } catch { target.scrollIntoView(); } } };
      [0, 80, 220, 480, 900, 1400].forEach((d) => { setTimeout(show, d); });
      setTimeout(quit, 1500);
      return;
    }
    try { window.history.scrollRestoration = 'manual'; } catch { /* not allowed */ }
    this.posLock = true;
    let stop = false, ro: ResizeObserver | null = null;
    const halt = () => {
      if (stop) return; stop = true; this.posLock = false;
      STOP_EVENTS.forEach((ev) => window.removeEventListener(ev, halt));
      ro?.disconnect();
      clearTimeout(this.posT);
    };
    STOP_EVENTS.forEach((ev) => window.addEventListener(ev, halt, { passive: true }));
    const place = () => { if (!stop) window.scrollTo(0, Math.min(y, document.documentElement.scrollHeight - window.innerHeight)); };
    const t0 = Date.now();
    const go = () => { place(); if (!stop && Date.now() - t0 < 1500) requestAnimationFrame(go); };
    go();
    if (window.ResizeObserver) { ro = new ResizeObserver(place); ro.observe(document.body); }
    if (document.fonts?.ready) void document.fonts.ready.then(place);
    this.posT = window.setTimeout(() => { place(); halt(); this.posSave(); }, 1600);
  }

  posOff(): void {
    this.posSave();
    if (this.posShow) window.removeEventListener('pageshow', this.posShow);
    if (this.posSaveListener) window.removeEventListener('pagehide', this.posSaveListener);
    if (this.posScroll) window.removeEventListener('scroll', this.posScroll);
    if (this.posClick) window.removeEventListener('click', this.posClick, true);
    clearTimeout(this.posT); clearTimeout(this.posQ);
  }

  /** Listeners every page starts with, and stops on leaving. */
  baseMount(): void { this.listenForSound(); this.polishInit(); this.posInit(); }
  baseUnmount(): void {
    this.posOff(); this.polishOff();
    if (this.wakeListener) document.removeEventListener('pointerdown', this.wakeListener, true);
  }
}
