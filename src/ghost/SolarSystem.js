import { createRandom } from '../utils/random.js';
import { RANDOM_SEED, SOLAR, FONT_FAMILY, FONT_WEIGHT } from '../config.js';

/**
 * Particle solar system at the bottom of the page. The same particles that
 * write "Let's connect." fall off it and become a sun, five planets (one per
 * section, in its colour), orbit paths, an asteroid belt, a moon and stars.
 *
 * All motion is computed in the vertex shader from time. The orbit formula
 * below (planetCenter) mirrors the GLSL one so JS can hit-test planets for
 * hover labels and clicks.
 */

// Body types (aSolarA.x)
export const BODY = { SUN: 0, PLANET0: 1, RING: 6, BELT: 7, MOON: 8, STAR: 9, WORD: 10, NONE: -1 };

/**
 * Sample the centre word into flat screen-plane points (AU), each tagged with its
 * letter index so the shader can colour letters individually.
 */
function sampleWord(text, widthAU, count, rng) {
  const size = 200;
  const tracking = size * 0.035;
  const c = document.createElement('canvas');
  const g = c.getContext('2d', { willReadFrequently: true });
  const font = `${FONT_WEIGHT} ${size}px "${FONT_FAMILY}"`;
  g.font = font;
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);
  c.width = Math.ceil(total + 40);
  c.height = Math.ceil(size * 1.3);
  g.font = font;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  const starts = [];
  let x = 20;
  chars.forEach((ch, i) => { starts.push(x); g.fillText(ch, x, c.height / 2); x += widths[i] + tracking; });
  const data = g.getImageData(0, 0, c.width, c.height).data;
  let area = 0;
  let minY = c.height, maxY = 0;
  for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) {
    if (data[(y * c.width + xx) * 4 + 3] > 128) { area++; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  const step = Math.sqrt(area / Math.max(1, count)) * 0.97;
  const pts = [];
  for (let gy = 0; gy < c.height; gy += step) for (let gx = 0; gx < c.width; gx += step) {
    const sx = gx + rng.next() * step;
    const sy = gy + rng.next() * step;
    if (data[((sy | 0) * c.width + (sx | 0)) * 4 + 3] > 128) {
      let letter = 0;
      for (let i = 0; i < starts.length; i++) if (sx >= starts[i] - tracking / 2) letter = i;
      pts.push([sx, sy, letter]);
    }
  }
  rng.shuffle(pts);
  const scale = widthAU / total;
  const cx = 20 + total / 2;
  const cy = (minY + maxY) / 2;
  return pts.slice(0, count).map(([px, py, l]) => [(px - cx) * scale, (py - cy) * scale, l]);
}

// Sun position offset; phones keep the system centred
export function solarOffset(width) {
  return window.innerWidth < 860 ? { x: 0, y: 0 } : SOLAR.offset;
}

export function orbitAngle(a, phase, time) {
  return phase + time * SOLAR.speed / Math.pow(a, 1.5);
}

// Planet centre in orbit space (AU): x right, z towards the viewer, y up
export function planetCenter(p, time) {
  const ang = orbitAngle(p.a, p.phase, time);
  const r = (p.a * (1 - p.ecc * p.ecc)) / (1 + p.ecc * Math.cos(ang));
  return [r * Math.cos(ang), 0, r * Math.sin(ang)];
}

export class SolarSystem {
  constructor({ element, particleCount, planets, onNavigate }) {
    this.element = element;
    this.planets = planets; // [{ name, colour, target, a, ecc, phase, radius }]
    this.onNavigate = onNavigate;
    this.count = Math.min(particleCount, SOLAR.maxParticles(particleCount));
    this.attrA = new Float32Array(particleCount * 4); // type, a, phase, ecc
    this.attrB = new Float32Array(particleCount * 4); // offset xyz (AU), fall delay
    this.center = [0, 0];
    this.scale = 100; // px per AU
    this._build(particleCount);
    this._bindPointer();
  }

  _build(n) {
    const rng = createRandom(RANDOM_SEED + 23);
    const A = this.attrA;
    const B = this.attrB;
    for (let j = 0; j < n; j++) A[j * 4] = BODY.NONE;

    const share = SOLAR.showPlanets ? SOLAR.share : SOLAR.shareNoPlanets;
    let j = 0;
    const put = (type, a, phase, ecc, ox, oy, oz) => {
      if (j >= this.count) return;
      const o = j * 4;
      A[o] = type; A[o + 1] = a; A[o + 2] = phase; A[o + 3] = ecc;
      B[o] = ox; B[o + 1] = oy; B[o + 2] = oz;
      // Fall delay: particles drop at staggered moments, the sun core first
      B[o + 3] = type === BODY.SUN ? rng.next() * 0.35 : 0.2 + rng.next() * 0.8;
      j++;
    };
    const sphere = (radius, bias) => {
      // Random point in a sphere, denser towards the centre when bias > 1
      const u = rng.next() * 2 - 1;
      const t = rng.next() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = radius * Math.pow(rng.next(), bias);
      return [s * Math.cos(t) * r, u * r, s * Math.sin(t) * r];
    };

    const nSun = Math.floor(this.count * share.sun);
    if (SOLAR.word.enabled) {
      // The centre word replaces the sun: flat, readable, one theme colour per letter
      for (const [x, y, letter] of sampleWord(SOLAR.word.text, SOLAR.word.width, nSun, rng)) {
        put(BODY.WORD, letter, rng.next() * 6.283, 0, x, y, 0);
      }
    }
    for (let i = 0; i < (SOLAR.word.enabled ? 0 : nSun); i++) {
      const corona = i > nSun * 0.7; // outer 30% forms a soft corona
      const [x, y, z] = sphere(corona ? SOLAR.sunRadius * 1.9 : SOLAR.sunRadius, corona ? 0.6 : 1.6);
      put(BODY.SUN, corona ? 1 : 0, rng.next() * 6.283, 0, x, y, z);
    }

    const perPlanet = SOLAR.showPlanets ? Math.floor((this.count * share.planets) / this.planets.length) : 0;
    this.planets.forEach((p, k) => {
      for (let i = 0; i < perPlanet; i++) {
        const [x, y, z] = sphere(p.radius, 0.7);
        put(BODY.PLANET0 + k, p.a, p.phase, p.ecc, x, y, z);
      }
    });

    const nRing = Math.floor(this.count * share.rings);
    for (let i = 0; i < nRing; i++) {
      const p = this.planets[i % this.planets.length];
      put(BODY.RING, p.a, rng.next() * 6.283, p.ecc, 0, 0, 0);
    }

    const nBelt = Math.floor(this.count * share.belt);
    for (let i = 0; i < nBelt; i++) {
      const a = SOLAR.belt[0] + rng.next() * (SOLAR.belt[1] - SOLAR.belt[0]);
      put(BODY.BELT, a, rng.next() * 6.283, 0.02, 0, (rng.next() - 0.5) * 0.012, 0);
    }

    const nMoon = Math.floor(this.count * share.moon);
    for (let i = 0; i < nMoon; i++) {
      const [x, y, z] = sphere(SOLAR.moonRadius, 0.7);
      put(BODY.MOON, SOLAR.moonOrbit, rng.next() * 0.2, 0, x, y, z);
    }

    while (j < this.count) {
      // Distant stars spread over the area (offset = screen-plane position in AU)
      put(BODY.STAR, 0, rng.next() * 6.283, 0, (rng.next() * 2 - 1) * 1.15, (rng.next() * 2 - 1) * 0.62, 0);
    }
  }

  // Size the system to its area; returns centre (viewport px) and px-per-AU
  layout() {
    const r = this.element.getBoundingClientRect();
    const o = solarOffset(r.width);
    this.center[0] = r.left + r.width * (0.5 + o.x);
    this.center[1] = r.top + r.height * (0.5 + o.y);
    // Keep the outer orbit inside the area (with a little spill) after the shift
    const fitW = ((0.54 - Math.abs(o.x)) * r.width) / 0.95;
    this.scale = Math.max(40, Math.min(r.width * 0.46, fitW, (r.height * 0.42) / SOLAR.tiltCos));
    this.rect = r;
    return this;
  }

  // Planet position on screen (viewport px) — must match solarProject() in the shader
  planetScreen(k, time, out) {
    const c = planetCenter(this.planets[k], time);
    out[0] = this.center[0] + c[0] * this.scale;
    out[1] = this.center[1] + c[2] * SOLAR.tiltCos * this.scale;
    return out;
  }

  _hit(clientX, clientY) {
    if (!this.formed || !SOLAR.showPlanets) return -1;
    const time = this.timeSource ? this.timeSource() : 0;
    const pt = [0, 0];
    let best = -1;
    let bestD = Infinity;
    this.planets.forEach((p, k) => {
      this.planetScreen(k, time, pt);
      const d = Math.hypot(pt[0] - clientX, pt[1] - clientY);
      const reach = Math.max(18, p.radius * this.scale * 1.8);
      if (d < reach && d < bestD) { best = k; bestD = d; }
    });
    return best;
  }

  _bindPointer() {
    const el = this.element;
    const label = el.querySelector('.solar__label');
    const show = (k, x, y) => {
      if (!label) return;
      if (k < 0) { label.hidden = true; el.style.cursor = ''; return; }
      const r = el.getBoundingClientRect();
      label.textContent = this.planets[k].name;
      label.style.setProperty('--x', `${x - r.left}px`);
      label.style.setProperty('--y', `${y - r.top}px`);
      label.style.setProperty('--c', this.planets[k].colour);
      label.hidden = false;
      el.style.cursor = 'pointer';
    };
    this._onMove = (e) => {
      if (e.pointerType === 'touch') return; // no hover on touch screens
      const k = this._hit(e.clientX, e.clientY);
      show(k, e.clientX, e.clientY);
    };
    this._onLeave = () => show(-1);
    this._onClick = (e) => {
      const k = this._hit(e.clientX, e.clientY);
      if (k >= 0 && this.onNavigate) this.onNavigate(this.planets[k].target);
    };
    el.addEventListener('pointermove', this._onMove);
    el.addEventListener('pointerleave', this._onLeave);
    el.addEventListener('click', this._onClick);
  }

  dispose() {
    this.element.removeEventListener('pointermove', this._onMove);
    this.element.removeEventListener('pointerleave', this._onLeave);
    this.element.removeEventListener('click', this._onClick);
    this.element.style.cursor = '';
  }
}

/** Static SVG version for reduced motion (or when the particle chain is off). */
export function renderStaticSolar(element, planets, onNavigate) {
  const W = 1000;
  const H = 440;
  const o = solarOffset(element.clientWidth);
  const cx = W * (0.5 + o.x);
  const cy = H * (0.5 + o.y);
  const scale = Math.min(W * 0.46, (H * 0.42) / SOLAR.tiltCos);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'solar__static');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', SOLAR.showPlanets
    ? 'Solar system: a sun with five planets, one for each section of the page'
    : SOLAR.word.enabled
      ? 'The word CONNECT in a theme-colour gradient, at the centre of orbit paths in deep space'
      : 'Solar system: a glowing sun with orbit paths in deep space');
  let markup = '<defs><radialGradient id="solar-sun"><stop offset="0" stop-color="#fff7e0"/><stop offset=".45" stop-color="#fbbf24"/><stop offset="1" stop-color="#fbbf24" stop-opacity="0"/></radialGradient></defs>';
  planets.forEach((p) => {
    markup += `<ellipse cx="${cx}" cy="${cy}" rx="${p.a * scale}" ry="${p.a * scale * SOLAR.tiltCos}" fill="none" stroke="rgba(130,147,173,.35)" stroke-dasharray="2 5"/>`;
  });
  if (SOLAR.word.enabled) {
    const fs = (SOLAR.word.width * scale) / 4.6;
    markup += `<ellipse cx="${cx}" cy="${cy}" rx="${SOLAR.word.width * scale * 0.6}" ry="${fs * 0.9}" fill="url(#solar-sun)" opacity=".35"/>`;
    // Same theme gradient as the animated word (still, for reduced motion)
    const stops = SOLAR.word.colours.map((c, i, a) => `<stop offset="${(i / (a.length - 1)).toFixed(3)}" stop-color="${c}"/>`).join('');
    markup += `<defs><linearGradient id="solar-word" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient></defs>`;
    markup += `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" fill="url(#solar-word)" font-family="'${FONT_FAMILY}', system-ui, sans-serif" font-weight="${FONT_WEIGHT}" font-size="${fs}" letter-spacing="${fs * 0.035}">${SOLAR.word.text}</text>`;
  } else {
    markup += `<circle cx="${cx}" cy="${cy}" r="${SOLAR.sunRadius * scale * 2.4}" fill="url(#solar-sun)"/>`;
  }
  (SOLAR.showPlanets ? planets : []).forEach((p) => {
    const c = planetCenter(p, 0);
    const x = cx + c[0] * scale;
    const y = cy + c[2] * SOLAR.tiltCos * scale;
    markup += `<a href="#${p.target}" aria-label="${p.name}"><circle cx="${x}" cy="${y}" r="${Math.max(5, p.radius * scale)}" fill="${p.colour}"/></a>`;
  });
  svg.innerHTML = markup;
  svg.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && onNavigate) { e.preventDefault(); onNavigate(a.getAttribute('href').slice(1)); }
  });
  element.prepend(svg); // before the nav, so the nav can be shown with it
  element.classList.add('solar--static'); // CSS draws the space backdrop for the still version
}
