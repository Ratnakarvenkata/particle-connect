import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/700.css';
import './styles/main.css';
import { Experience } from './Experience.js';
import { initSections, observeHero } from './sections.js';
import { FONT_FAMILY, FONT_WEIGHT, TIERS, GHOST, SOLAR } from './config.js';
import { renderStaticSolar } from './ghost/SolarSystem.js';
import { hideLoader } from './loader.js';

function hasWebGL2() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

function showFallback(message) {
  document.body.classList.add('is-fallback');
  const note = document.getElementById('fallback-note');
  if (note && message) note.textContent = message;
  hideLoader();
}

async function loadFont() {
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  try {
    await Promise.race([document.fonts.load(`${FONT_WEIGHT} 200px "${FONT_FAMILY}"`), timeout]);
  } catch {
    /* fall through: canvas uses the browser's fallback font */
  }
  if (!document.fonts.check(`${FONT_WEIGHT} 200px "${FONT_FAMILY}"`)) {
    console.warn(`[CONNECT] ${FONT_FAMILY} not available, using fallback font for sampling.`);
  }
}

async function boot() {
  initSections(); // content works even without WebGL

  if (!hasWebGL2()) {
    showFallback('This piece needs WebGL2, which is not available in this browser.');
    const el = SOLAR.enabled ? document.getElementById('solar') : null;
    if (el) renderStaticSolar(el, SOLAR.planets, null);
    return;
  }

  await loadFont();

  const params = new URLSearchParams(location.search);
  const tierParam = params.get('tier');
  const tierOverride = tierParam && TIERS[tierParam] ? tierParam : null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hint = document.getElementById('hint');

  // Ghost-writing transition (prototype on one section); off for reduced motion
  const ghostSections = GHOST.enabled && !reducedMotion
    ? GHOST.sections
        .map(({ id, colour }) => {
          const section = document.getElementById(id);
          const heading = section && section.querySelector('.split__title');
          return heading ? { section, heading, colour } : null;
        })
        .filter(Boolean)
    : [];
  const ghost = ghostSections.length ? { sections: ghostSections } : null;
  if (ghost) document.documentElement.classList.add('ghost-on');

  // Planets link back to their sections
  const navigate = (id) => {
    const behavior = reducedMotion ? 'auto' : 'smooth';
    if (id === 'top') window.scrollTo({ top: 0, behavior });
    else document.getElementById(id)?.scrollIntoView({ behavior });
  };
  const solarEl = SOLAR.enabled ? document.getElementById('solar') : null;
  const solar = ghost && solarEl ? { element: solarEl, onNavigate: navigate } : null;
  if (solarEl && !solar) renderStaticSolar(solarEl, SOLAR.planets, navigate); // reduced motion: still image

  let experience;
  try {
    experience = new Experience(document.getElementById('stage'), {
      tierOverride,
      reducedMotion,
      ghost,
      solar,
      onFirstInteraction: () => hint?.classList.add('is-hidden'),
    });
  } catch (err) {
    console.error('[CONNECT] Failed to start', err);
    showFallback('The interactive version could not start on this device.');
    return;
  }
  experience.start();
  // With ghost writing, the Experience follows scroll itself; otherwise pause when the hero leaves view
  if (!ghost) observeHero(document.querySelector('.hero'), experience);
  document.body.classList.add('is-ready');
  hideLoader();

  if (params.has('debug')) {
    const { DebugPanel } = await import('./debug/DebugPanel.js');
    new DebugPanel(experience);
  }

  if (import.meta.env.DEV) window.__connect = experience;
}

boot().catch((err) => {
  console.error('[CONNECT] Boot failed', err);
  hideLoader();
});
