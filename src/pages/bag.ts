/** The bag page: the visitor's watches, quantities and the (concept) checkout. */
import { CASES, DIALS, priceOf } from '../data/config';
import type { BagRow } from '../runtime/bag';
import { PageBase, type BaseState } from './page-base';

interface BagState extends BaseState {
  rows?: BagRow[] | null;
  done?: boolean;
}

/** How a reference is drawn in a bag row. */
interface Look {
  name: string;
  price: number;
  /** case metal: light, dark, mid */
  m: string[];
  /** dial: centre, edge */
  d: string[];
  hand: string;
  h2: string;
  dt: string;
  cfgNote?: string;
}

const STEEL = ['#E9ECEE', '#5E666C', '#A9B0B5'];
const WATCHES: Record<string, Look> = {
  '01': { name: 'Nocturne', price: 6400, m: STEEL, d: ['#1F5560', '#0A2229'], hand: '#F4F5F6', h2: '#AEB5BA', dt: '#E8E2D4' },
  '02': { name: 'Ivoire', price: 14800, m: ['#F3D2BC', '#7D5340', '#C99577'], d: ['#F4EEDF', '#D9CDB4'], hand: '#C99577', h2: '#8A5E48', dt: '#3A2E25' },
  '03': { name: 'Sanguine', price: 6900, m: STEEL, d: ['#7A1E2A', '#2E090F'], hand: '#F4F5F6', h2: '#AEB5BA', dt: '#F1E4D6' },
  '04': { name: 'Onyx', price: 7200, m: ['#5A5F63', '#111315', '#2B2E31'], d: ['#2A2C2E', '#0A0B0C'], hand: '#E2C9A4', h2: '#A8875C', dt: '#C9A77A' },
};
const REF_NO: Record<string, string> = { nocturne: '01', ivoire: '02', sanguine: '03', onyx: '04' };
/** strap: main, shadow, stitch */
const STRAPS: Record<string, string[]> = {
  'Petrol calf leather': ['#1B2B30', '#0F1A1E', '#5C7A80'],
  'Black calf leather': ['#1A1B1D', '#0C0D0E', '#6E7377'],
  'Chestnut calf leather': ['#6B4630', '#47301F', '#C9A77A'],
  'Burgundy calf leather': ['#2A1114', '#1A0A0C', '#9A4A52'],
};
/** Shown where the bag cannot be read (a preview without the bag runtime). */
const SAMPLE: BagRow[] = [
  { no: '01', strap: 'Petrol calf leather', size: 'M', engrave: '', qty: 1 },
  { no: '02', strap: 'Chestnut calf leather', size: 'S', engrave: '', qty: 1 },
];

const money = (n: number) => '£' + n.toLocaleString('en-GB');

export class Component extends PageBase<BagState> {
  componentDidMount(): void { this.baseMount(); }
  componentWillUnmount(): void { this.baseUnmount(); }

  renderVals() {
    const live = !!window.AUREL;
    const s = this.state ?? {};
    const accent = this.p3(typeof this.props.accent === 'string' ? this.props.accent : '#C9A77A');
    const rows = (s.rows || (live ? window.AUREL.read() : SAMPLE))
      .filter((r) => r && WATCHES[r.no] && STRAPS[r.strap] && r.qty > 0);
    const setQty = (i: number, q: number) => {
      this.play('click');
      const next = rows.map((r) => ({ ...r }));
      next[i].qty = Math.max(0, Math.min(9, q));
      const kept = next.filter((r) => r.qty > 0);
      if (live) window.AUREL.write(kept);
      this.setState({ rows: kept, done: false });
    };
    let subtotal = 0, count = 0;
    const lines = rows.map((r, i) => {
      let it = WATCHES[r.no];
      const st = STRAPS[r.strap], q = r.qty;
      /* A configured watch takes its case from the reference that
         wears that case, its dial from the one that wears that dial. */
      if (r.cfg) {
        const cfg = r.cfg;
        const co = CASES.find((c) => c.id === cfg.case), dl = DIALS.find((d) => d.id === cfg.dial);
        if (co && dl) {
          const wc = WATCHES[REF_NO[co.ref]], wd = WATCHES[REF_NO[dl.ref]];
          it = { ...it, m: wc.m, d: wd.d, hand: wd.hand, h2: wd.h2, dt: wd.dt, price: priceOf(co.id, dl.id), cfgNote: ' · ' + co.label + ' · ' + dl.label };
        }
      }
      const facet = 'linear-gradient(90deg, ' + it.hand + ' 0 50%, ' + it.h2 + ' 50% 100%)';
      subtotal += q * it.price; count += q;
      return {
        no: r.no, name: it.name, strap: r.strap, qty: q, total: money(q * it.price), hand: it.hand,
        note: (it.cfgNote || '') + (r.size ? ' · Size ' + r.size : '') + (r.engrave ? ' · Engraved: ' + r.engrave : ''),
        caseBg: 'conic-gradient(from 30deg, ' + [it.m[0], it.m[1], it.m[2], it.m[0], it.m[1], it.m[2], it.m[0]].join(', ') + ')',
        dialBg: 'radial-gradient(circle at 50% 50%, ' + it.d[0] + ', ' + it.d[1] + ' 92%)',
        strapBg: 'linear-gradient(90deg, ' + st[1] + ', ' + st[0] + ' 25%, ' + st[0] + ' 75%, ' + st[1] + ')',
        m3: it.m[1], st: st[2], handBg: facet,
        lugL: 'linear-gradient(90deg, ' + it.m[0] + ', ' + it.m[2] + ')',
        lugR: 'linear-gradient(90deg, ' + it.m[2] + ', ' + it.m[0] + ')',
        crownBg: 'repeating-linear-gradient(to bottom, ' + it.m[0] + ' 0 2px, ' + it.m[1] + ' 2px 4px)',
        trackBg: 'repeating-conic-gradient(from -0.5deg, ' + it.dt + ' 0 1.4deg, transparent 1.4deg 6deg)',
        subBg: 'repeating-radial-gradient(circle, rgba(0,0,0,0.26) 0 1.5px, rgba(0,0,0,0.12) 1.5px 3px), ' + it.d[1],
        idx: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => ({ t: 'rotate(' + (n * 30) + 'deg)', bg: facet })),
        less: () => { setQty(i, q - 1); },
        more: () => { setQty(i, q + 1); },
        remove: () => { setQty(i, 0); },
      };
    });
    return Object.assign(this.soundVals(), {
      accent,
      lines,
      count,
      subtotal: money(subtotal),
      empty: lines.length === 0,
      hasItems: lines.length > 0,
      done: !!s.done,
      checkout: () => { this.play('chime'); this.setState({ done: true }); },
    });
  }
}
