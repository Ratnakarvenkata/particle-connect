import { sampleHeading } from './titleSampler.js';
import { createRandom } from '../utils/random.js';
import { RANDOM_SEED, GHOST } from '../config.js';
import { clamp } from '../utils/math.js';

/**
 * Ghost-writing chain: as the page scrolls, the particles write each section
 * heading in turn. Segment 0 flies from the CONNECT word to the first heading;
 * segment k (k ≥ 1) dissolves heading k-1 back into particles and writes
 * heading k. Between segments the real DOM heading is shown and the canvas can
 * stop rendering. Everything derives from scroll position, so it is reversible.
 */
export class GhostChain {
  constructor({ sections, particleCount }) {
    this.items = sections.map((s) => ({ ...s, samples: null, start: 0, end: 1 }));
    this.particleCount = particleCount;
    this.from = new Float32Array(particleCount * 4); // x, y, -, writer (heading k-1)
    this.to = new Float32Array(particleCount * 4); // x, y, order, writer (heading k)
    this.segment = -1;
    this.raw = 0; // unclamped progress within the current segment
    this.progress = 0; // 0..1 writing progress within the current segment
    this.dirty = true; // from/to arrays changed and must be uploaded
    this.solarEnabled = false; // set by Experience when a solar area exists
    this.solarTarget = 0; // 1 once "Let's connect." is written
    this.solarMix = 0; // eased 0..1, advanced in step()
    this._rng = createRandom(RANDOM_SEED + 11);
  }

  // Sample every heading from the live layout and compute scroll ranges.
  // Call on start, on resize and after fonts load.
  sample() {
    const maxTitle = Math.floor(this.particleCount * GHOST.maxShare);
    for (const item of this.items) {
      item.samples = sampleHeading(item.heading, maxTitle, createRandom(RANDOM_SEED + 7));
    }
    this.measure();
    this.segment = -1; // force a rebuild of the from/to arrays
    return this.items.map((i) => i.samples.count);
  }

  measure() {
    const vh = window.innerHeight;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh - 4);
    let prevEnd = 0;
    let prevLen = 0;
    this.items.forEach((item, k) => {
      // Heading's reading position: section top + padding − sticky offset (sticky state can't skew this)
      const left = item.heading.closest('.split__left') || item.heading;
      const style = getComputedStyle(left);
      const stickyTop = style.position === 'sticky' ? parseFloat(style.top) || 0 : vh * 0.22;
      const sectionTop = item.section.getBoundingClientRect().top + window.scrollY;
      const naturalTop = sectionTop + parseFloat(getComputedStyle(item.section).paddingTop);
      const end = Math.min(maxScroll, Math.max(1, naturalTop - stickyTop));
      let start;
      if (k === 0) {
        start = end * GHOST.startAt;
      } else {
        // Leave the previous heading readable for a while, then write the next one
        start = Math.max(prevEnd + prevLen * GHOST.minHold, end - vh * GHOST.span);
        if (start >= end - 8) start = Math.max(prevEnd + 1, end - vh * 0.3);
      }
      // The segment must be able to finish (DOM heading in, particles out) before the page ends
      const tail = GHOST.particleFadeEnd + 0.06;
      const latestEnd = start + (maxScroll - start) / tail;
      item.start = start;
      item.end = Math.max(start + 8, Math.min(end, latestEnd));
      prevEnd = item.end;
      prevLen = item.end - item.start;
    });
  }

  _rawFor(k, y) {
    const it = this.items[k];
    return (y - it.start) / (it.end - it.start);
  }

  // Fill from/to particle targets for segment k
  _build(k) {
    const n = this.particleCount;
    const to = this.items[k].samples;
    const fromS = k > 0 ? this.items[k - 1].samples : null;
    const rng = this._rng;
    for (let j = 0; j < n; j++) {
      const o = j * 4;
      if (j < to.count) {
        this.to[o] = to.x[j];
        this.to[o + 1] = to.y[j];
        this.to[o + 2] = to.order[j];
        this.to[o + 3] = 1;
      } else {
        this.to[o] = 0;
        this.to[o + 1] = 0;
        this.to[o + 2] = rng.next(); // staggered fade-out of particles that don't write
        this.to[o + 3] = 0;
      }
      if (fromS && fromS.count > 0) {
        const m = j < fromS.count ? j : j % fromS.count; // extra writers spawn on the previous heading
        this.from[o] = fromS.x[m];
        this.from[o + 1] = fromS.y[m];
        this.from[o + 2] = 0;
        this.from[o + 3] = j < fromS.count ? 1 : 0;
      } else {
        this.from[o] = this.from[o + 1] = this.from[o + 2] = this.from[o + 3] = 0;
      }
    }
    this.dirty = true;
  }

  update() {
    const y = window.scrollY;
    // Current segment: the last one that has started (segment 0 also covers the hero itself)
    let k = 0;
    for (let i = 1; i < this.items.length; i++) if (y >= this.items[i].start) k = i;
    if (k !== this.segment) {
      this.segment = k;
      this._build(k);
    }
    this.raw = this._rawFor(k, y);
    this.progress = clamp(this.raw, 0, 1);

    // After the last heading is written, its particles fall into the solar system
    const last = k === this.items.length - 1;
    this.solarTarget = this.solarEnabled && last && this.raw >= GHOST.domFadeEnd ? 1 : 0;
    if (!last) this.solarMix = 0; // jumped away: reset instantly

    // DOM headings: shown once written, dissolved when the next segment starts
    this.items.forEach((item, i) => {
      const written = clamp((this._rawFor(i, y) - GHOST.domFadeStart) / (GHOST.domFadeEnd - GHOST.domFadeStart), 0, 1);
      const next = this.items[i + 1];
      const dissolve = next ? clamp(this._rawFor(i + 1, y) / GHOST.dissolve, 0, 1) : 0;
      item.heading.style.opacity = String(written * (1 - dissolve));
    });
    return this;
  }

  // Advance the time-based solar transition (fall: slow, rise: quicker)
  step(dt, fallSeconds, riseSeconds) {
    const t = this.solarTarget;
    if (this.solarMix < t) this.solarMix = Math.min(t, this.solarMix + dt / fallSeconds);
    else if (this.solarMix > t) this.solarMix = Math.max(t, this.solarMix - dt / riseSeconds);
  }

  get isLast() {
    return this.segment === this.items.length - 1;
  }

  get fromHero() {
    return this.segment === 0;
  }

  get inHero() {
    return this.segment === 0 && this.raw < 0.1;
  }

  // Particles appear as the previous heading dissolves, and fade once the DOM heading takes over
  get particleFade() {
    const fadeIn = this.segment === 0 ? 1 : clamp(this.raw / GHOST.dissolve, 0, 1);
    // With a solar system, the last heading's particles stay to fall into it instead of fading
    const fadeOut = this.solarEnabled && this.isLast
      ? 1
      : 1 - clamp((this.raw - GHOST.particleFadeStart) / (GHOST.particleFadeEnd - GHOST.particleFadeStart), 0, 1);
    return fadeIn * fadeOut;
  }

  // Canvas needed? (hero, or a segment that is writing / fading)
  get active() {
    if (this.segment === 0 && this.raw < 0) return true; // the hero itself, before writing starts
    if (this.solarTarget > 0 || this.solarMix > 0.001) return true; // solar system forming / orbiting
    if (this.solarEnabled && this.isLast && this.raw >= 0) return true; // particles waiting on the last heading
    return this.raw >= 0 && this.raw <= GHOST.particleFadeEnd + 0.05;
  }

  origin(k, out) {
    const item = this.items[Math.max(0, k)];
    const r = item.heading.getBoundingClientRect();
    out[0] = r.left;
    out[1] = r.top;
    return out;
  }

  get toColour() {
    return this.items[this.segment].colour;
  }

  get fromColour() {
    return this.segment > 0 ? this.items[this.segment - 1].colour : this.items[0].colour;
  }

  dispose() {
    for (const item of this.items) item.heading.style.opacity = '';
  }
}
