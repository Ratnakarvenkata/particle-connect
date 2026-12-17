// Every tunable value lives here. World-space values are expressed relative to the
// word (WORD_WIDTH, or the measured ink height H) so they scale consistently.

export const WORD = 'CONNECT';
export const FONT_FAMILY = 'Space Grotesk';
export const FONT_WEIGHT = 700;

export const RANDOM_SEED = 20261201;

// World units: the word is always this wide; the camera distance adapts to the viewport.
export const WORD_WIDTH = 10;

// Hero palette: "Aurora core" (chosen 2026-12-01). Blue stays dominant, with
// indigo and a little magenta leading into the section colour journey below.
export const PALETTE = {
  background: '#050914',
  backgroundGlow: '#151744',
  primary: '#EAF6FF', // white
  secondary: '#72CFFF', // sky
  accent: '#818CF8', // indigo
  accent2: '#E879F9', // magenta
  lineA: '#72CFFF', // network lines blend sky → indigo
  lineB: '#818CF8',
};

// Share of particles per colour: primary < 0.48 ≤ secondary < 0.72 ≤ accent < 0.90 ≤ accent2
// → 48% white, 24% sky, 18% indigo, 10% magenta.
export const PARTICLE_MIX = [0.48, 0.72, 0.9];

export const LAYOUT = {
  fov: 35,
  widthFractionDesktop: 0.7, // 65–75 % of viewport width
  widthFractionPortrait: 0.86, // narrow portrait screens
  portraitAspect: 0.8, // aspect below this counts as portrait
  maxHeightFraction: 0.5, // never let the word exceed half the viewport height
  parallaxDegrees: 1.5,
  parallaxSmoothing: 2.5, // 1/s
};

export const SAMPLING = {
  fontSizePx: 320,
  trackingEm: 0.035,
  alphaThreshold: 128,
  depthRange: 0.06, // ± fraction of word height
  edgeDepthScale: 0.3, // keep silhouettes crisp
};

export const SCATTER = {
  extent: [0.38, 0.24, 0.3], // gaussian sigma as fraction of WORD_WIDTH (x, y, z)
  dissolveSpread: 1.4,
  drift: 0.035, // fraction of WORD_WIDTH
};

export const MOTION = {
  stagger: 0.5, // portion of formation used for per-particle delay
  arc: 0.35, // curved travel paths
  breath: 0.22, // fraction of particle spacing
};

export const PARTICLE_LOOK = {
  sizeToSpacing: 0.62, // world size relative to mean spacing
  minPx: 1.3,
  maxPx: 4.5,
  opacity: 0.85,
};

export const NETWORK_LOOK = {
  maxOpacity: 0.35,
  maxLinkDistance: 2.3, // in particle spacings
  minLinkDistance: 0.35, // in particle spacings
  stretchFadeStart: 1.25, // current/rest length
  stretchFadeEnd: 1.6,
};

// Interaction values are fractions of measured word height H.
export const INTERACTION = {
  radius: 0.42,
  radiusTouch: 0.6,
  repel: 7.0,
  attract: 9.0,
  stiffness: 10.0,
  damping: 0.9, // per 1/60 s
  maxDisplacement: 0.3,
  pointerFade: 0.3, // seconds
  ripple: {
    speed: 1.6, // H per second
    width: 0.12,
    strength: 1.6,
    life: 1.2,
    triggerSpeed: 1.4, // pointer speed in H per second
    cooldown: 0.4,
  },
  clickMaxMs: 200,
  clickMaxMovePx: 8,
};

export const TIMELINE = {
  scatterHold: 1.2,
  discovery: 2.5,
  formation: 2.0,
  dissolve: 1.8,
  reassembly: 2.2,
};

export const SIM = {
  step: 1 / 60,
  maxSubsteps: 3,
  maxDelta: 0.05,
};

export const TIERS = {
  high: { name: 'high', particles: 18000, links: 3, maxLines: 30000, dprCap: 2 },
  medium: { name: 'medium', particles: 10000, links: 2, maxLines: 15000, dprCap: 1.5 },
  low: { name: 'low', particles: 5000, links: 1, maxLines: 5000, dprCap: 1 },
};
export const TIER_ORDER = ['high', 'medium', 'low'];

export const PERF = {
  sampleSeconds: 2,
  downgradeBelowFps: 45,
};

// Ghost-writing chain: particles write each section heading as you scroll.
// Progress values are fractions of each segment's scroll range.
export const GHOST = {
  enabled: true,
  sections: [
    { id: 'about', colour: '#818CF8' },
    { id: 'approach', colour: '#A78BFA' },
    { id: 'expertise', colour: '#E879F9' },
    { id: 'work', colour: '#FB7185' },
    { id: 'contact', colour: '#FBBF24' },
  ],
  maxShare: 0.6, // at most this share of particles writes a heading
  inkPx: 2.4, // on-screen size of landed particles (CSS px)
  startAt: 0.08, // first segment starts after a little scroll
  span: 0.6, // later segments: writing happens over this many viewport heights of scroll
  minHold: 0.35, // keep each written heading readable at least this share of its segment
  window: 0.45, // each particle's own flight takes this share of the progress
  dissolve: 0.08, // previous heading dissolves into particles over this share
  domFadeStart: 0.94,
  domFadeEnd: 1.04,
  particleFadeStart: 1.0,
  particleFadeEnd: 1.18,
};

// Particle solar system under "Let's connect." (the end of the ghost-writing chain).
// Distances in AU-like units: the outermost planet orbits at a = 0.95.
export const SOLAR = {
  enabled: true,
  maxParticles: (n) => (n >= 9000 ? 4200 : Math.min(n, 2600)),
  showPlanets: false, // planets (and the moon that orbits one) removed at the user's request (2026-12-01)
  // Centre of the system: the word CONNECT instead of a sun (user request 2026-12-01).
  // One theme colour per letter, in the page's journey order. Width in AU (outer orbit = 0.95).
  word: {
    enabled: true,
    text: 'CONNECT',
    width: 0.6,
    colours: ['#49A8FF', '#818CF8', '#A78BFA', '#E879F9', '#FB7185', '#FB923C', '#FBBF24'],
    gradientSpeed: 0.06, // the colours travel across the word; one full cycle ≈ 17 s
  },
  share: { sun: 0.3, planets: 0.3, rings: 0.16, belt: 0.12, moon: 0.02 }, // rest = stars
  // Used when showPlanets is false: the planets' particles go to the orbit paths and the belt
  shareNoPlanets: { sun: 0.32, planets: 0, rings: 0.34, belt: 0.22, moon: 0 },
  speed: 0.12, // angular speed scale: ω = speed / a^1.5 (Kepler-like)
  tiltCos: 0.35, // view tilt: orbits appear squashed to 35% height
  // Position of the sun inside the area, as a fraction of its width / height from the centre
  // (positive x = right, positive y = down). Phones (< 860 px) stay centred.
  offset: { x: 0, y: 0 },
  sunRadius: 0.075,
  belt: [0.665, 0.705],
  moonOrbit: 0.075,
  moonRadius: 0.01,
  fallSeconds: 2.8, // particles fall from the heading and form the system
  riseSeconds: 1.2, // and rise back when scrolling up
  // Inner → outer; colours follow the page's section journey, CONNECT outermost with a moon
  planets: [
    { name: 'About', target: 'about', colour: '#818CF8', a: 0.27, ecc: 0.04, phase: 0.6, radius: 0.026 },
    { name: 'Approach', target: 'approach', colour: '#A78BFA', a: 0.41, ecc: 0.06, phase: 2.4, radius: 0.032 },
    { name: 'Expertise', target: 'expertise', colour: '#E879F9', a: 0.56, ecc: 0.03, phase: 4.1, radius: 0.036 },
    { name: 'Selected Work', target: 'work', colour: '#FB7185', a: 0.79, ecc: 0.05, phase: 5.3, radius: 0.034 },
    { name: 'CONNECT · top', target: 'top', colour: '#49A8FF', a: 0.95, ecc: 0.04, phase: 1.5, radius: 0.03 },
  ],
  colours: { sun: '#FBBF24', sunCore: '#FFF4D6', ring: '#8293AD', belt: '#B9A47E', moon: '#EAF6FF', star: '#EAF6FF' },
  // Deep-space backdrop behind the system (kept dark so nearby text stays readable)
  space: { deep: '#040A1C', blue: '#0E2552', nebula: '#2A1E66', sunHalo: '#F5A524' },
  // Shooting stars across the space backdrop (seconds / CSS px)
  meteor: { firstAfter: 2, gap: [5, 11], duration: [0.45, 0.75], length: [140, 240], travel: [0.5, 0.85] },
  // Cloud lightning: soft, rare (2 pulses per event, events 8–15 s apart; well under 3 flashes/s)
  lightning: { firstAfter: 4.5, gap: [8, 15], duration: 0.6, boltChance: 0.5 },
};
