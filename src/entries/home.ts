/* Entry for the home page. Vite bundles everything imported here. */
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/transitions.css';
import '../styles/header.css';
import '../styles/concierge.css';
import '../styles/home.css';
import '../runtime/bag';
import template from '../templates/home.html?raw';
import { mount } from '../runtime/dc';
import { initTransitions } from '../runtime/transitions';
import { initPhase } from '../runtime/phase';
import { initMidnight } from '../runtime/midnight';
import { start as startScroll } from '../runtime/scroll';
import { initHeader } from '../runtime/header';
import { initSplitTitles } from '../runtime/split';
import { initSound } from '../runtime/sound';
import { initConcierge } from '../runtime/concierge';
import { initDirection } from '../runtime/i18n';
import { initMetrics } from '../runtime/metrics';
import { registerOffline } from '../runtime/offline';
import { loadWhenUseful, savingData, calm } from '../runtime/data-saver';
import { initActs } from '../runtime/acts';
import { Component } from '../pages/home';

initMetrics();
initDirection();
initPhase();
initMidnight();
startScroll();
mount(Component, template, { accent: '#C9A77A' });
initTransitions();
initHeader();
initSplitTitles();
registerOffline();
const sound = initSound();
initConcierge();
// The watches whose tick is heard: the stand (louder zoomed in) and the
// exploded view (act III, midnight, the tick is clearest).
const zoom = document.getElementById('aw-zoom') as HTMLInputElement | null;
sound.watch(document.getElementById('viewer'), () => 1 + ((Number(zoom?.value) || 1) - 1) * 0.35);
sound.watch(document.getElementById('st-box'), () => 1.25);
initActs();

// The 3D stand: its code is fetched straight away, and it starts drawing when
// the stand comes near the viewport. Until its first frame, a poster rendered
// from the 3D watch holds the place (see #aw-poster in home.css).
// ?gl=off keeps the drawn watch (support, comparisons).
const viewer = document.getElementById('aw-viewer');
const glOff = new URLSearchParams(location.search).get('gl') === 'off';
// No poster when the 3D will not come on its own: it would hide the drawn watch.
if (glOff || savingData()) document.documentElement.classList.add('gl-noposter');
if (viewer && !glOff) {
  // Fetch and compile the engine early, so it is ready the moment its stage
  // is near; it only starts drawing then.
  const load = () => import('../gl/stand-boot');
  // Not during the first paint, and not in the middle of a gesture: three.js
  // is parsed in one piece, so it waits for a moment when nobody is scrolling.
  if (!savingData()) void calm().then(() => load());
  // Either 3D place counts: a reload halfway down lands on "Inside the case",
  // far from the stand, and must not wait for the stand to come back.
  const inside = document.getElementById('st-box');
  loadWhenUseful(inside ? [viewer, inside] : viewer, () => { void load().then((m) => m.bootStand()); });
}
