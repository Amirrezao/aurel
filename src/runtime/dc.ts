/**
 * Maison Aurel page runtime.
 *
 * Each page ships two things:
 *  1. a static snapshot of the markup inside <x-dc>, so search engines and
 *     visitors without JavaScript see the full page, and the first frame
 *     paints before any script runs;
 *  2. a template (a string with {{holes}}, <sc-for> and <sc-if>) that the page
 *     logic fills from `renderVals()`.
 *
 * On start the runtime *hydrates*: it walks the snapshot and the freshly
 * rendered template side by side and keeps every snapshot node that matches,
 * only patching what differs. The painted page is never thrown away, so
 * nothing flashes and CSS entrance animations are not restarted.
 */

type Handler = (event: Event) => void;
type Scope = Record<string, unknown>;

/** Bookkeeping the runtime keeps on every node it manages. */
interface ManagedElement extends Element {
  _a: Record<string, string>; // rendered attribute values
  _h: Record<string, Handler | undefined>; // current event handlers
  _l: Record<string, true>; // events that already have a listener
}
interface ManagedText extends Text {
  _t: string;
}
type ManagedNode = ManagedElement | ManagedText;

export type Props = Record<string, unknown>;

/** Base class for page logic: React-like `state` / `setState`. */
export class DCLogic<S extends object = Record<string, unknown>> {
  props: Props;
  state?: S;
  __render?: () => void;

  constructor(props?: Props) {
    this.props = props ?? {};
  }

  setState(patch: Partial<S> | ((prev: S) => Partial<S>)): void {
    const prev = (this.state ?? {}) as S;
    const next = typeof patch === 'function' ? patch(prev) : patch;
    this.state = Object.assign({}, prev, next);
    this.__render?.();
  }

  forceUpdate(): void {
    this.__render?.();
  }
}

export interface PageLogic {
  props?: Props;
  renderVals(): Scope;
  componentDidMount?(): void;
  __render?: () => void;
}
export type PageClass = new (props: Props) => PageLogic;

const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
const WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
const HTML_NS = 'http://www.w3.org/1999/xhtml';

function lookup(rawPath: string, scope: unknown): unknown {
  const path = String(rawPath).trim();
  if (path === 'true') return true;
  if (path === 'false') return false;
  if (path === 'null') return null;
  if (path !== '' && !Number.isNaN(Number(path))) return Number(path);
  let value: unknown = scope;
  for (const part of path.split('.')) {
    if (value == null) return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

function fill(text: string, scope: Scope): string {
  return text.replace(HOLE, (_all, path: string) => {
    const value = lookup(path, scope);
    return value == null ? '' : String(value);
  });
}

function listen(el: ManagedElement, ev: string): void {
  el._l[ev] = true;
  el.addEventListener(ev, (e) => {
    const handler = el._h[ev];
    if (typeof handler === 'function') handler(e);
  });
}

function manageElement(el: Element): ManagedElement {
  const m = el as ManagedElement;
  m._a = {};
  m._h = {};
  m._l = {};
  return m;
}

function buildChildren(node: Node, scope: Scope, out: Node[]): void {
  for (let c = node.firstChild; c; c = c.nextSibling) build(c, scope, out);
}

function build(node: Node, scope: Scope, out: Node[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = document.createTextNode(fill((node as Text).data, scope)) as ManagedText;
    text._t = text.data;
    out.push(text);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const src = node as Element;
  const tag = src.nodeName.toLowerCase();

  if (tag === 'sc-for') {
    const m = WHOLE.exec(src.getAttribute('list') ?? '');
    const list = ((m ? lookup(m[1], scope) : null) ?? []) as unknown[];
    const as = src.getAttribute('as') ?? 'item';
    list.forEach((item, i) => {
      const inner = Object.create(scope) as Scope;
      inner[as] = item;
      inner.$index = i;
      buildChildren(src, inner, out);
    });
    return;
  }
  if (tag === 'sc-if') {
    const c = WHOLE.exec(src.getAttribute('value') ?? '');
    if (c && lookup(c[1], scope)) buildChildren(src, scope, out);
    return;
  }

  const el = manageElement(
    src.namespaceURI && src.namespaceURI !== HTML_NS
      ? document.createElementNS(src.namespaceURI, src.localName)
      : document.createElement(tag),
  );
  for (const attr of Array.from(src.attributes)) {
    const { name, value: raw } = attr;
    if (name.startsWith('hint-')) continue;
    const whole = WHOLE.exec(raw);
    // Events are written data-on-click="{{handler}}" so the template never
    // holds inline handler attributes (which a strict CSP rightly blocks).
    const isEvent = name.startsWith('data-on-') || name.startsWith('on');
    if (isEvent && whole) {
      let ev = name.startsWith('data-on-') ? name.slice(8) : name.slice(2);
      if (ev === 'change' && tag === 'input') ev = 'input';
      el._h[ev] = lookup(whole[1], scope) as Handler | undefined;
      listen(el, ev);
      continue;
    }
    const value = whole ? lookup(whole[1], scope) : fill(raw, scope);
    if (value === false || value == null) continue;
    const str = String(value);
    el._a[name] = str;
    el.setAttribute(name, str);
  }
  const kids: Node[] = [];
  buildChildren(src, scope, kids);
  for (const k of kids) el.appendChild(k);
  out.push(el);
}

function isManaged(node: Node): node is ManagedNode {
  return node.nodeType === Node.TEXT_NODE ? '_t' in node : '_a' in node;
}

/** Take over a node from the static snapshot instead of replacing it. */
function adopt(node: Node): ManagedNode {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node as ManagedText;
    t._t = t.data;
    return t;
  }
  const el = manageElement(node as Element);
  for (const attr of Array.from(el.attributes)) el._a[attr.name] = attr.value;
  return el;
}

export const stats = { adopted: 0, replaced: 0, firstMismatch: '', where: [] as string[] };

/**
 * Patch the live children of `parent` to match `fresh`. Only attributes whose
 * rendered value changed are written, so inline styles set by page scripts
 * (animation frames, pointer effects) survive a re-render.
 */
function isLooseWhitespace(node: Node): boolean {
  return node.nodeType === Node.TEXT_NODE && !isManaged(node) && !(node as Text).data.trim();
}

/**
 * Nodes a page script owns (data-dc-foreign): the 3D canvas that travels
 * between sections, the exploded view's label layer. The template knows
 * nothing of them, so a re-render must neither remove nor align against them.
 */
function isForeign(node: Node): boolean {
  return node.nodeType === Node.ELEMENT_NODE && (node as Element).hasAttribute('data-dc-foreign');
}

function morph(parent: Node, fresh: Node[]): void {
  const old = Array.from(parent.childNodes).filter((n) => !isForeign(n));
  for (let i = 0; i < fresh.length; i++) {
    const n = fresh[i] as ManagedNode;
    // The snapshot may carry whitespace the template does not (or the other
    // way round). Drop stray snapshot whitespace before an element so the
    // painted elements line up and are kept instead of rebuilt.
    while (old[i] && n.nodeType === Node.ELEMENT_NODE && isLooseWhitespace(old[i])) {
      parent.removeChild(old[i]);
      old.splice(i, 1);
    }
    let o = old[i];
    if (o && n.nodeType === Node.TEXT_NODE && !(n as Text).data.trim() && o.nodeType === Node.ELEMENT_NODE && !isManaged(o)) {
      parent.insertBefore(n, o); // template whitespace the snapshot lacks
      old.splice(i, 0, n);
      continue;
    }
    if (!o) {
      parent.appendChild(n);
      continue;
    }
    // Whitespace between elements carries no state: when it is all that is
    // out of step, drop or add it rather than letting it mislead the
    // look-ahead below into rebuilding real elements.
    const blank = (x: Node) => x.nodeType === Node.TEXT_NODE && !(x as Text).data.trim();
    if (blank(o) && n.nodeType === Node.ELEMENT_NODE) {
      parent.removeChild(o);
      old.splice(i, 1);
      i--;
      continue;
    }
    if (blank(n) && o.nodeType === Node.ELEMENT_NODE) {
      parent.insertBefore(n, o);
      old.splice(i, 0, n);
      continue;
    }
    // Two nodes "match" when they are the same kind of node and, if either
    // carries an id, the same id: ids make the look-ahead below exact.
    const same = (a: Node | undefined, b: Node | undefined) => {
      if (!a || !b || a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
      const ia = (a as Element).id || '', ib = (b as Element).id || '';
      return ia === ib;
    };
    if (!same(o, n)) {
      // A conditional block appeared or went away (the first-visit intro,
      // say): line the lists up by looking ahead before replacing anything.
      // This matters after hydration too: without it, closing the intro
      // rebuilt the whole page (header, main, footer) from scratch, losing
      // live state such as the 3D stand's canvas.
      // Take whichever explanation is closer: "a new node was inserted here"
      // (the old node turns up a little later in the fresh list) or "this old
      // node went away" (the fresh node turns up a little later in the old list).
      const ahead = fresh.slice(i + 1, i + 12).findIndex((f) => same(f, o));
      const behind = old.slice(i + 1, i + 12).findIndex((x) => same(x, n));
      if (ahead >= 0 && (behind < 0 || ahead <= behind)) {
        parent.insertBefore(n, o);
        old.splice(i, 0, n);
        continue;
      }
      if (behind >= 0) {
        parent.removeChild(o);
        old.splice(i, 1);
        i--;
        continue;
      }
    }
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) {
      if (!stats.firstMismatch) stats.firstMismatch = `${parent.nodeName} > ${o.nodeName} → ${n.nodeName}`;
      if (stats.where.length < 10) {
        const p = parent as Element;
        stats.where.push(`${p.id ? '#' + p.id : p.nodeName}[${i}] ${o.nodeName}${(o as Element).id ? '#' + (o as Element).id : ''} → ${n.nodeName}`);
      }
      parent.replaceChild(n, o);
      stats.replaced++;
      continue;
    }
    if (!isManaged(o)) {
      o = adopt(o);
      stats.adopted++;
    }
    if (n.nodeType === Node.TEXT_NODE) {
      const ot = o as ManagedText;
      const nt = n as ManagedText;
      if (ot._t !== nt._t) {
        ot.data = nt.data;
        ot._t = nt._t;
      }
      continue;
    }
    const oe = o as ManagedElement;
    const ne = n as ManagedElement;
    for (const name in ne._a) {
      if (oe._a[name] !== ne._a[name]) {
        oe.setAttribute(name, ne._a[name]);
        // Only when the live value really differs: re-setting the same value
        // would move a text caret or interrupt a slider being dragged.
        if (name === 'value' && 'value' in oe && (oe as unknown as HTMLInputElement).value !== ne._a[name]) {
          (oe as unknown as HTMLInputElement).value = ne._a[name];
        }
      }
    }
    for (const name in oe._a) if (!(name in ne._a)) oe.removeAttribute(name);
    oe._a = ne._a;
    oe._h = ne._h;
    for (const ev in ne._h) if (!oe._l[ev]) listen(oe, ev);
    // A page script is animating this element's contents (split titles):
    // leave them; the next render after it lets go brings them in step.
    if (!oe.hasAttribute('data-dc-hold')) morph(oe, Array.from(ne.childNodes));
  }
  for (let i = fresh.length; i < old.length; i++) parent.removeChild(old[i]);
}

/**
 * Trusted Types (Baseline 2026): the page's CSP only lets HTML reach the DOM
 * through this one named policy. Templates are bundled with the site, never
 * built from visitor input, so the policy passes them through unchanged; any
 * other HTML sink on the page is blocked by the browser.
 */
interface TemplatePolicy {
  createHTML(input: string): unknown;
}
interface TrustedTypesFactory {
  createPolicy(name: string, rules: { createHTML: (input: string) => string }): TemplatePolicy;
}
const templatePolicy: TemplatePolicy | null = (() => {
  const factory = (window as unknown as { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  try {
    return factory ? factory.createPolicy('aurel-template', { createHTML: (input) => input }) : null;
  } catch {
    return null;
  }
})();

/** Parse a template string into an inert fragment ({{holes}} in SVG stay text). */
function parseTemplate(source: string): DocumentFragment {
  const t = document.createElement('template');
  t.innerHTML = (templatePolicy ? templatePolicy.createHTML(source) : source) as string;
  return t.content;
}

/** Start a page: create its logic, hydrate the snapshot, run componentDidMount. */
export function mount(Page: PageClass, templateSource: string, props: Props = {}): PageLogic | null {
  const root = document.querySelector('x-dc');
  if (!root) return null;
  const template = parseTemplate(templateSource);
  const page = new Page(props);
  if (!page.props) page.props = props;
  page.__render = () => {
    const out: Node[] = [];
    buildChildren(template, page.renderVals(), out);
    morph(root, out);
  };
  page.__render();
  root.setAttribute('data-ready', '');
  // Diagnostics: how much of the static snapshot hydration kept.
  (window as unknown as { __aurelHydration: typeof stats }).__aurelHydration = stats;
  page.componentDidMount?.();
  return page;
}
