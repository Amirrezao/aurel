/**
 * The shopping bag, kept in the visitor's browser so it follows them between
 * pages. Exposed as `window.AUREL` for the page logic.
 */

export interface BagRow {
  no: string;
  strap: string;
  size: string;
  engrave: string;
  qty: number;
  /** A configured watch (case and dial ids from data/config.ts) */
  cfg?: { case: string; dial: string };
}
export type BagInput = Pick<BagRow, 'no' | 'strap'> & Partial<Pick<BagRow, 'size' | 'engrave' | 'cfg'>>;

export interface BagStore {
  read(): BagRow[];
  write(rows: BagRow[]): void;
  add(row: BagInput): void;
  count(): number;
}

const KEY = 'aurel-bag';
const MAX_QTY = 9;
let memory: BagRow[] = [];

function isRow(value: unknown): value is BagRow {
  return typeof value === 'object' && value !== null && typeof (value as BagRow).no === 'string';
}

export const bag: BagStore = {
  read() {
    try {
      const rows: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(rows) ? rows.filter(isRow) : [];
    } catch {
      return memory;
    }
  },
  write(rows) {
    memory = rows;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(rows));
    } catch {
      /* storage blocked: keep the in-memory copy */
    }
  },
  add(input) {
    const rows = bag.read();
    const row = { ...input, engrave: input.engrave ?? '', size: input.size ?? '' };
    const key = (c?: { case: string; dial: string }) => (c ? `${c.case}|${c.dial}` : '');
    const hit = rows.find(
      (r) => r.no === row.no && r.strap === row.strap && (r.engrave ?? '') === row.engrave && (r.size ?? '') === row.size
        && key(r.cfg) === key(row.cfg),
    );
    if (hit) hit.qty = Math.min(MAX_QTY, (hit.qty || 1) + 1);
    else rows.push({ no: row.no, strap: row.strap, size: row.size, engrave: row.engrave, qty: 1, ...(row.cfg ? { cfg: row.cfg } : {}) });
    bag.write(rows);
  },
  count() {
    return bag.read().reduce((n, r) => n + (r.qty || 0), 0);
  },
};

declare global {
  interface Window {
    AUREL: BagStore;
  }
}
window.AUREL = bag;
