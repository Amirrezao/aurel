/**
 * Light phase: the site lives in the visitor's own time ("Aurel at Midnight").
 * Sets <html data-phase="day|dusk|night|dawn"> from the local clock, with no
 * location or personal data. `?phase=night` overrides it for demos and tests.
 *
 * Midnight mode: the visitor can also choose. The choice has three
 * states, stored in localStorage, and the default is to follow their clock:
 *   auto      (nothing stored) the phase follows the local time
 *   midnight  always night: lume on, the page lit like a room after dark
 *   day       always day
 * <html data-mode> carries the choice. The inline script in <head> applies
 * the same rules before the first paint, so no page ever flashes the wrong
 * light; keep the two in step.
 */

export type Phase = 'day' | 'dusk' | 'night' | 'dawn';
export type Mode = 'auto' | 'midnight' | 'day';
const PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
const KEY = 'aurel-mode';
/** Fired on <html> whenever the phase or the mode changes. */
export const PHASE_EVENT = 'aurel:phase';

/** Browser chrome colour per phase (meta theme-color). */
const THEME: Record<Phase, string> = { day: '#0B1114', dusk: '#0B1114', dawn: '#0D1418', night: '#06090B' };

/** Hours match the dial's own night mode: lume on from 20:00 to 06:00. */
export function phaseForHour(hour: number): Phase {
  if (hour >= 20 || hour < 6) return 'night';
  if (hour < 8) return 'dawn';
  if (hour < 17) return 'day';
  return 'dusk';
}

function override(): Phase | null {
  try {
    const value = new URLSearchParams(window.location.search).get('phase');
    return PHASES.includes(value as Phase) ? (value as Phase) : null;
  } catch {
    return null;
  }
}

/** Used only where storage is blocked: the choice then lasts for this page. */
let unsaved: Mode | null = null;

export function readMode(): Mode {
  if (unsaved) return unsaved;
  try {
    const m = localStorage.getItem(KEY);
    return m === 'midnight' || m === 'day' ? m : 'auto';
  } catch {
    return 'auto';
  }
}

export function currentPhase(now: Date = new Date(), mode: Mode = readMode()): Phase {
  const forced = override();
  if (forced) return forced;
  if (mode === 'midnight') return 'night';
  if (mode === 'day') return 'day';
  return phaseForHour(now.getHours());
}

function apply(): Phase {
  const root = document.documentElement;
  const mode = readMode();
  const phase = currentPhase(new Date(), mode);
  let changed = false;
  if (root.dataset.phase !== phase) { root.dataset.phase = phase; changed = true; }
  if (root.dataset.mode !== mode) { root.dataset.mode = mode; changed = true; }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && meta.content !== THEME[phase]) meta.content = THEME[phase];
  if (changed) root.dispatchEvent(new CustomEvent(PHASE_EVENT, { detail: { phase, mode } }));
  return phase;
}

/**
 * Choose a mode. Choosing what the clock would give anyway stores nothing
 * (back to following the time), so the visitor never gets stuck in a mode
 * they only picked once to match the hour.
 */
export function setMode(mode: Mode): Phase {
  const clockNight = phaseForHour(new Date().getHours()) === 'night';
  const same = mode === 'auto' || (mode === 'midnight' && clockNight) || (mode === 'day' && !clockNight);
  try {
    if (same) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
    unsaved = null;
  } catch {
    unsaved = same ? 'auto' : mode;
  }
  return apply();
}

/** Apply the phase now, again whenever the hour turns, and when another tab changes the mode. */
export function initPhase(): Phase {
  const phase = apply();
  window.setInterval(apply, 60_000);
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) apply(); });
  // Coming back from the back/forward cache: the hour or the mode may have moved on.
  window.addEventListener('pageshow', (e) => { if (e.persisted) apply(); });
  return phase;
}
