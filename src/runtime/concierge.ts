/**
 * The adviser: the boutique's client adviser, as a small
 * conversation in the corner of every page.
 *
 * Everything it says is written by the house in advance: a guided
 * three-question fitting that ends on a real configuration (case, dial and
 * price from data/config.ts), plus answers on size, movement, water,
 * delivery, returns, warranty, engraving, straps and the salon. Typed
 * questions are matched by keyword to those answers; anything it does not
 * know gets an honest "I don't have a note on that" and the topics it does.
 *
 * Accessibility: a non-modal dialog opened from a disclosure button; the
 * conversation is a role="log" live region, so new lines are read once, in
 * order, without re-reading the history (ARIA23). Choices are real buttons,
 * the field has a label, Escape closes and returns focus. No typing delay
 * with reduced motion.
 *
 * The conversation follows the visitor between pages for the session
 * (sessionStorage), so a fitting started on the home page can finish on a
 * product page. Built with DOM calls only (no HTML strings), so it runs under
 * the Trusted Types policy, and marked data-dc-foreign so page morphs leave
 * it alone.
 */
import { REFERENCES, type Reference } from '../data/references';
import { CASES, DIALS, priceOf, money, defaultsFor } from '../data/config';

type Who = 'house' | 'you';
interface Link { label: string; href: string }
interface Line { who: Who; text: string; links?: Link[] }
interface Chip { label: string; go: string }
interface Reply { lines: (string | { text: string; links?: Link[] })[]; chips?: Chip[] }

interface Saved { log: Line[]; fit: Partial<Record<'wear' | 'metal' | 'mood', string>>; open: boolean; step: string }

const KEY = 'aurel-concierge';
const MAX_LINES = 60;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

const MENU: Chip[] = [
  { label: 'Help me choose', go: 'fit' },
  { label: 'Size and fit', go: 'size' },
  { label: 'Delivery and returns', go: 'delivery' },
  { label: 'Engraving', go: 'engrave' },
  { label: 'Visit the salon', go: 'salon' },
];

const pageOf = (slug: string) => `product-${slug}.html`;
const refLink = (r: Reference): Link => ({ label: `See the ${r.name}`, href: pageOf(r.slug) });

/** The page and query that show a case and dial together, catalogued or not. */
function configHref(caseId: string, dialId: string): { href: string; ref?: Reference } {
  const exact = REFERENCES.find((r) => {
    const d = defaultsFor(r.slug, r.strapIndex);
    return d.case === caseId && d.dial === dialId;
  });
  if (exact) return { href: pageOf(exact.slug), ref: exact };
  const dial = DIALS.find((d) => d.id === dialId) ?? DIALS[0];
  return { href: `${pageOf(dial.ref)}?case=${caseId}` };
}

/* ---- What the house can say ------------------------------------------- */

const ANSWERS: Record<string, () => Reply> = {
  hello: () => ({
    lines: ['Good evening. I can help you choose between the four, or answer anything about size, delivery, engraving or the salon.'],
    chips: MENU,
  }),
  thanks: () => ({ lines: ['A pleasure. I am here whenever you need me.'], chips: MENU }),
  size: () => ({
    lines: [
      'Every Aurel shares one case: 39 mm across, 47 mm from lug to lug, with sapphire front and back.',
      'That sits comfortably on most wrists between about 15 and 19 cm. On the product page you can set your own wrist size and see the watch drawn to scale against it.',
    ],
    chips: [{ label: 'Help me choose', go: 'fit' }, { label: 'Straps', go: 'strap' }],
  }),
  price: () => ({
    lines: [{
      text: REFERENCES.map((r) => `${r.name} ${r.price}`).join(' · ') + '. A custom case and dial is priced from its parts, and the product page shows the total as you change it.',
      links: REFERENCES.map(refLink),
    }],
    chips: [{ label: 'Help me choose', go: 'fit' }],
  }),
  movement: () => ({
    lines: ['A self-winding movement with small seconds at six, regulated by the house in five positions before it is cased. The bridges carry Geneva stripes, and the rotor turns behind the sapphire caseback.',
      { text: 'You can watch it come apart, layer by layer, on the home page.', links: [{ label: 'Inside the watch', href: 'index.html#inside' }] }],
  }),
  water: () => ({
    lines: ['Water resistant to 50 metres: rain, hand washing and a splash are no trouble. The calf leather straps are the reason to take it off before a swim, not the case.'],
  }),
  delivery: () => ({
    lines: ['Insured hand delivery worldwide within five working days, in a signed box. Engraving adds two working days.',
      'If it is not right, return it unworn within 30 days for a full refund.'],
    chips: [{ label: 'Warranty', go: 'warranty' }, { label: 'Engraving', go: 'engrave' }],
  }),
  warranty: () => ({
    lines: ['Five years on the movement. The first service is carried out by the house, and every watch can be brought to the Mayfair salon for servicing.'],
  }),
  engrave: () => ({
    lines: [{ text: 'Up to 20 characters, cut by hand on the caseback. You can type it on any product page and see it on the 3D watch as you write. It adds two working days.', links: [{ label: 'Try it on the Nocturne', href: pageOf('nocturne') + '#pd-engrave' }] }],
    chips: [{ label: 'Gift ideas', go: 'gift' }],
  }),
  strap: () => ({
    lines: ['Four calf leather straps: petrol, black, chestnut and burgundy. Every one has quick-release bars, so you can change it in seconds without a tool.'],
  }),
  salon: () => ({
    lines: ['By appointment at the Mayfair salon, Tuesday to Saturday.',
      { text: 'Maison Aurel is a concept house, so the salon lives on this site for now. The story of the house is here:', links: [{ label: 'The house', href: 'about.html' }] }],
  }),
  gift: () => ({
    lines: ['For a gift, the Ivoire is the dress watch of the four, and the Nocturne the one most people wear every day. A short engraving on the caseback, a date or initials, turns either into something only they own.'],
    chips: [{ label: 'Help me choose', go: 'fit' }, { label: 'Engraving', go: 'engrave' }],
  }),
  compare: () => ({
    lines: [{ text: REFERENCES.map((r) => `${r.name}: ${r.short}`).join(' '), links: REFERENCES.map(refLink) }],
    chips: [{ label: 'Help me choose', go: 'fit' }],
  }),
  night: () => ({
    lines: ['Every dial carries Super-LumiNova. Turn on Midnight at the top of the page and the hands glow, then fade slowly the way real lume does.'],
  }),
  view: () => ({
    lines: [{ text: 'On the home page the watch is fully three-dimensional: drag to turn it, or use the arrow keys, plus and minus to zoom, and 1 to 4 for the set views. On each watch\'s own page you can pinch, double tap or use plus and minus to zoom in too.', links: [{ label: 'Open the stand', href: 'index.html#viewer' }] }],
  }),
  bag: () => ({ lines: [{ text: 'Your bag keeps strap, size and engraving on every line, from page to page.', links: [{ label: 'Open the bag', href: 'bag.html' }] }] }),
  unknown: () => ({
    lines: ['I don\'t have a note on that, I\'m afraid. I can tell you about the four references, size, the movement, water resistance, delivery, returns, warranty, engraving, straps and the salon.'],
    chips: MENU,
  }),
};

/** Keyword rules, first match wins. Reference names are checked before these. */
const RULES: [RegExp, string][] = [
  [/\b(hi|hello|hey|good (morning|afternoon|evening))\b/i, 'hello'],
  [/\b(thank|thanks|cheers)\b/i, 'thanks'],
  [/\b(choose|recommend|suggest|which one|help me|right one|best)\b/i, 'fit'],
  [/\b(size|wrist|mm|diameter|big|small|lug|fit)\b/i, 'size'],
  [/\b(price|cost|how much|£|expensive|cheap)\b/i, 'price'],
  [/\b(movement|automatic|self.?winding|calibre|caliber|rotor|wind)\b/i, 'movement'],
  [/\b(water|swim|shower|rain|resist)/i, 'water'],
  [/\b(deliver|delivery|ship|shipping|arrive|post)\b/i, 'delivery'],
  [/\b(return|refund|exchange)\b/i, 'delivery'],
  [/\b(warranty|guarantee|service|repair)\b/i, 'warranty'],
  [/\b(engrav|initials|caseback)/i, 'engrave'],
  [/\b(strap|leather|band|bracelet|buckle)\b/i, 'strap'],
  [/\b(salon|visit|appointment|mayfair|shop|store|boutique|london)\b/i, 'salon'],
  [/\b(gift|present|birthday|anniversary|wedding)\b/i, 'gift'],
  [/\b(compare|difference|differ|versus|vs)\b/i, 'compare'],
  [/\b(lume|glow|night|dark|midnight)\b/i, 'night'],
  [/\b(3d|turn|rotate|view|zoom)\b/i, 'view'],
  [/\b(bag|basket|cart|checkout|order)\b/i, 'bag'],
];

/* ---- The fitting: three questions, one configuration -------------------- */

const FIT: Record<'wear' | 'metal' | 'mood', { q: string; options: [string, string][] }> = {
  wear: { q: 'Where will it be worn most?', options: [['every', 'Every day'], ['evening', 'Evenings and occasions'], ['dark', 'Mostly after dark']] },
  metal: { q: 'Which metal draws you?', options: [['steel', 'Brushed steel'], ['black', 'Blackened steel'], ['gold', 'Rose gold']] },
  mood: { q: 'And the dial: quiet, colour, or dark?', options: [['light', 'Quiet and light'], ['colour', 'Deep colour'], ['dark', 'Dark, with gold']] },
};

function fitResult(fit: Saved['fit']): Reply {
  const caseId = fit.metal ?? 'steel';
  const dialId = fit.mood === 'light' ? 'bone' : fit.mood === 'dark' ? 'black' : fit.wear === 'every' ? 'petrol' : 'oxblood';
  const c = CASES.find((x) => x.id === caseId) ?? CASES[0];
  const d = DIALS.find((x) => x.id === dialId) ?? DIALS[0];
  const { href, ref } = configHref(caseId, dialId);
  const price = money(priceOf(caseId, dialId));
  const why = fit.wear === 'every' ? 'easy to live with from morning to night'
    : fit.wear === 'evening' ? 'made for a shirt cuff and low light' : 'at its best under a lamp, when the lume takes over';
  const text = ref
    ? `I would start with the ${ref.name}: ${c.label.toLowerCase()} with the ${d.label.toLowerCase()} dial, ${why}. ${price}.`
    : `I would make you one that is not in the catalogue: ${c.label.toLowerCase()} with the ${d.label.toLowerCase()} dial, ${why}. ${price}, built from its parts.`;
  return {
    lines: [{ text, links: [{ label: ref ? `See the ${ref.name}` : 'See this configuration', href }] }],
    chips: [{ label: 'Start again', go: 'fit' }, { label: 'Size and fit', go: 'size' }, { label: 'Engraving', go: 'engrave' }],
  };
}

/* ---- State ------------------------------------------------------------- */

function load(): Saved {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (s && Array.isArray(s.log)) return { log: s.log.slice(-MAX_LINES), fit: s.fit ?? {}, open: !!s.open, step: s.step ?? '' };
  } catch { /* storage blocked */ }
  return { log: [], fit: {}, open: false, step: '' };
}

let state: Saved = load();
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* blocked */ } };

/* ---- DOM ------------------------------------------------------------------ */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

let opener: HTMLButtonElement;
let panel: HTMLElement;
let log: HTMLElement;
let chipsBox: HTMLElement;
let field: HTMLInputElement;
let typing: HTMLElement;
let busy = 0;

function lineNode(line: Line): HTMLElement {
  const p = el('p', 'cc-line cc-' + line.who);
  p.append(el('span', 'aurel-sr', line.who === 'house' ? 'Adviser: ' : 'You: '));
  p.append(document.createTextNode(line.text));
  if (line.links?.length) {
    const row = el('span', 'cc-links');
    for (const l of line.links) {
      const a = el('a', 'cc-link', l.label);
      a.href = l.href;
      row.append(a);
    }
    p.append(row);
  }
  return p;
}

function setChips(chips: Chip[] | undefined) {
  chipsBox.replaceChildren();
  for (const c of chips ?? []) {
    const b = el('button', 'cc-chip', c.label);
    b.type = 'button';
    b.addEventListener('click', () => choose(c));
    chipsBox.append(b);
  }
  if (log) log.scrollTop = log.scrollHeight;   // the chips change the log's height
}

function push(line: Line) {
  state.log.push(line);
  if (state.log.length > MAX_LINES) { state.log.shift(); log.firstElementChild?.remove(); }
  log.append(lineNode(line));
  log.scrollTop = log.scrollHeight;
  save();
}

/** The house answers line by line, with a short pause unless motion is reduced. */
function say(reply: Reply) {
  const lines = reply.lines.map((l) => (typeof l === 'string' ? { text: l } : l));
  const run = ++busy;
  setChips(undefined);
  let i = 0;
  const next = () => {
    if (run !== busy) return;
    if (i >= lines.length) { typing.hidden = true; setChips(reply.chips); state.step = JSON.stringify(reply.chips ?? []); save(); return; }
    const l = lines[i++];
    push({ who: 'house', text: l.text, links: l.links });
    if (reduce.matches) next();
    else { typing.hidden = i >= lines.length; setTimeout(next, Math.min(1100, 260 + l.text.length * 6)); }
  };
  if (reduce.matches) next();
  else { typing.hidden = false; setTimeout(next, 420); }
}

function ask(stage: 'wear' | 'metal' | 'mood') {
  const f = FIT[stage];
  say({ lines: [f.q], chips: f.options.map(([id, label]) => ({ label, go: `fit:${stage}:${id}` })) });
}

function route(go: string) {
  window.__aurelSound?.click();
  if (go === 'fit') { state.fit = {}; ask('wear'); return; }
  if (go.startsWith('fit:')) {
    const [, stage, id] = go.split(':') as [string, 'wear' | 'metal' | 'mood', string];
    state.fit[stage] = id;
    if (stage === 'wear') ask('metal');
    else if (stage === 'metal') ask('mood');
    else say(fitResult(state.fit));
    return;
  }
  say((ANSWERS[go] ?? ANSWERS.unknown)());
}

function choose(c: Chip) {
  push({ who: 'you', text: c.label });
  route(c.go);
}

/** Typed questions: a reference by name first, then the keyword rules. */
export function understand(text: string): string | Reference {
  const t = text.toLowerCase();
  const ref = REFERENCES.find((r) => t.includes(r.name.toLowerCase()));
  if (ref && !/\b(compare|difference|versus|vs)\b/.test(t)) return ref;
  for (const [re, go] of RULES) if (re.test(text)) return go;
  return 'unknown';
}

function submit(e: Event) {
  e.preventDefault();
  const text = field.value.trim().slice(0, 200);
  if (!text) return;
  field.value = '';
  push({ who: 'you', text });
  const hit = understand(text);
  if (typeof hit === 'string') { route(hit); return; }
  window.__aurelSound?.click();
  say({
    lines: [{ text: `${hit.name}, ${hit.price}. ${hit.desc}`, links: [refLink(hit)] }],
    chips: [{ label: 'Compare the four', go: 'compare' }, { label: 'Help me choose', go: 'fit' }],
  });
}

function setOpen(open: boolean, focus = true) {
  state.open = open;
  save();
  panel.hidden = !open;
  opener.setAttribute('aria-expanded', String(open));
  document.documentElement.classList.toggle('cc-on', open);
  if (open) {
    if (!state.log.length) say(ANSWERS.hello());
    log.scrollTop = log.scrollHeight;
    if (focus) field.focus({ preventScroll: true });
  } else if (focus) opener.focus({ preventScroll: true });
}

export function initConcierge(): void {
  if (document.getElementById('cc-panel')) return;
  const root = el('div', 'cc');
  root.setAttribute('data-dc-foreign', '');

  opener = el('button', 'cc-open');
  opener.type = 'button';
  opener.setAttribute('aria-expanded', 'false');
  opener.setAttribute('aria-controls', 'cc-panel');
  opener.setAttribute('aria-label', 'Adviser');   // the visible word hides on phones while open
  const mark = el('span', 'cc-mark');
  mark.setAttribute('aria-hidden', 'true');
  opener.append(mark, el('span', 'cc-open-label', 'Adviser'));
  opener.addEventListener('click', () => setOpen(!state.open));

  panel = el('section', 'cc-panel');
  panel.id = 'cc-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'cc-title');

  const head = el('div', 'cc-head');
  const title = el('h2', 'cc-title', 'Your adviser');
  title.id = 'cc-title';
  const sub = el('p', 'cc-sub', 'Answers from the house, written by the people who make the watches.');
  const close = el('button', 'cc-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close the adviser');
  close.append(Object.assign(el('span'), { textContent: '×' }));
  close.addEventListener('click', () => setOpen(false));
  const titles = el('div');
  titles.append(title, sub);
  head.append(titles, close);

  log = el('div', 'cc-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', 'Conversation with the adviser');
  log.tabIndex = 0;
  for (const l of state.log) log.append(lineNode(l));

  typing = el('p', 'cc-typing');
  typing.setAttribute('aria-hidden', 'true');
  typing.append(el('i'), el('i'), el('i'));
  typing.hidden = true;

  chipsBox = el('div', 'cc-chips');
  chipsBox.setAttribute('role', 'group');
  chipsBox.setAttribute('aria-label', 'Suggested replies');
  try { setChips(state.step ? (JSON.parse(state.step) as Chip[]) : MENU); } catch { setChips(MENU); }

  const form = el('form', 'cc-form');
  const label = el('label', 'aurel-sr', 'Ask the adviser');
  label.htmlFor = 'cc-field';
  field = el('input', 'cc-field');
  field.id = 'cc-field';
  field.type = 'text';
  field.maxLength = 200;
  field.autocomplete = 'off';
  field.placeholder = 'Ask about size, delivery, engraving…';
  field.setAttribute('enterkeyhint', 'send');
  const send = el('button', 'cc-send', 'Send');
  send.type = 'submit';
  form.append(label, field, send);
  form.addEventListener('submit', submit);

  panel.append(head, log, typing, chipsBox, form);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !state.open || e.defaultPrevented) return;
    const inside = root.contains(document.activeElement);
    const idle = !document.activeElement || document.activeElement === document.body;
    if (!inside && !idle) return;   // Escape belongs to whatever else has focus
    e.preventDefault();
    setOpen(false, inside);
  });

  root.append(panel, opener);
  document.body.append(root);

  // Product pages slide an "Add to bag" bar up from the bottom once the buy
  // button scrolls away: the adviser steps up above it instead of covering it.
  const bar = document.getElementById('pd-bar');
  if (bar) {
    const lift = () => {
      const on = bar.getAttribute('aria-hidden') === 'false';
      root.style.setProperty('--cc-lift', on ? `${bar.offsetHeight}px` : '0px');
    };
    new MutationObserver(lift).observe(bar, { attributes: true, attributeFilter: ['aria-hidden'] });
    new ResizeObserver(lift).observe(bar);
    lift();
  }
  if (state.open) setOpen(true, false);
}
