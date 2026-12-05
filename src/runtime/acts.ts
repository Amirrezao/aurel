/**
 * The five acts of the night (creative direction §4), as one page timeline.
 *
 * Each act is a section of the home page. Which act is "on stage" is the one
 * whose span holds the middle of the viewport, measured on the site's single
 * scroll timeline (runtime/scroll.ts), so it changes in the same frame as
 * everything else that follows the scroll. The act is published as
 * <html data-act="1..5"> and as an event, for CSS and for anything else
 * (the 3D stand, the sound) to follow.
 *
 * Visible here: the reading hairline takes each act's single accent colour
 * (dusk gold, petrol, lume, sanguine, dawn).
 */

import { trigger } from './scroll';

export const ACT_EVENT = 'aurel:act';

/** Act → section, in page order. Act II, the stand, shares the hero. */
const ACTS: { act: number; id: string }[] = [
  { act: 1, id: 'hero' },
  { act: 2, id: 'spec' },
  { act: 3, id: 'inside' },
  { act: 4, id: 'collection' },
  { act: 5, id: 'house' },
];

export function initActs(): void {
  const root = document.documentElement;
  const found = ACTS.map((a) => ({ ...a, el: a.id === 'spec'
    ? document.querySelector<HTMLElement>('section[aria-label="Specification"]')
    : document.getElementById(a.id) })).filter((a) => a.el) as { act: number; id: string; el: HTMLElement }[];
  if (!found.length) return;

  let current = 0;
  const set = (act: number) => {
    if (act === current) return;
    current = act;
    root.dataset.act = String(act);
    root.dispatchEvent(new CustomEvent(ACT_EVENT, { detail: { act } }));
  };
  // One trigger per section: "active" while its span holds the viewport's middle.
  const active = new Map<number, boolean>();
  for (const a of found) {
    trigger({
      el: a.el,
      start: ['top', 'center'],
      end: ['bottom', 'center'],
      onToggle: (on) => {
        active.set(a.act, on);
        const on1 = [...active].filter(([, v]) => v).map(([k]) => k);
        if (on1.length) set(Math.max(...on1));
      },
    });
  }
  if (!current) set(1);
}
