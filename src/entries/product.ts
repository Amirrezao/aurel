/* Entry for the product page. Vite bundles everything imported here. */
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/transitions.css';
import '../styles/header.css';
import '../styles/concierge.css';
import '../styles/product.css';
import '../runtime/bag';
import template from '../templates/product.html?raw';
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
import { Component } from '../pages/product';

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
sound.watch(document.getElementById('pd-stage'));

// The 3D watch loads when its stage is near the viewport (it is at
// the top, so in practice right after the first paint). ?gl=off keeps the
// drawn watch.
const pdStage = document.getElementById('pd-stage');
const glOff = new URLSearchParams(location.search).get('gl') === 'off';
// No poster when the 3D will not come on its own: it would hide the drawn watch.
if (glOff || savingData()) document.documentElement.classList.add('gl-noposter');
if (pdStage && !glOff) {
  // Fetch and compile the engine early, so it is ready the moment its stage
  // is near; it only starts drawing then.
  const load = () => import('../gl/product-boot');
  // Not during the first paint, and not in the middle of a gesture: three.js
  // is parsed in one piece, so it waits for a moment when nobody is scrolling.
  if (!savingData()) void calm().then(() => load());
  loadWhenUseful(pdStage, () => { void load().then((m) => m.bootProduct()); });
}

// Try it on: the camera code loads only when a visitor asks for it.
document.addEventListener('click', (e) => {
  const b = (e.target as Element | null)?.closest?.('[data-try-on]') as HTMLElement | null;
  if (!b) return;
  e.preventDefault();
  void import('../ar/try-on').then((m) => m.openTryOn(b));
});
