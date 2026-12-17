import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, PlaneGeometry, ShaderMaterial, MathUtils,
} from 'three';
import { buildParticleData } from './particles/ParticleTargets.js';
import { ParticleSystem } from './particles/ParticleSystem.js';
import { InteractionSim } from './particles/InteractionSim.js';
import { NetworkSystem } from './network/NetworkSystem.js';
import { StateMachine, STATES } from './animation/StateMachine.js';
import { InputController } from './animation/InputController.js';
import { GhostChain } from './ghost/GhostChain.js';
import { SolarSystem } from './ghost/SolarSystem.js';
import bgVert from './shaders/background.vert?raw';
import bgFrag from './shaders/background.frag?raw';
import {
  PALETTE, LAYOUT, WORD_WIDTH, MOTION, SCATTER, INTERACTION, SIM, TIERS, TIER_ORDER, PERF, SOLAR,
} from './config.js';
import { hexToRgb, clamp } from './utils/math.js';

export function guessTier() {
  const w = window.innerWidth;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  if (w < 768) return 'low';
  if (coarse || cores < 8) return 'medium';
  return 'high';
}

export class Experience {
  constructor(container, { tierOverride = null, reducedMotion = false, onFirstInteraction, ghost = null, solar = null } = {}) {
    this.container = container;
    this.tierOverride = tierOverride;
    this.reducedMotion = reducedMotion;
    this.tierName = tierOverride || guessTier();
    this.downgraded = false;
    this.paused = false;
    this.simTime = 0;
    this.accumulator = 0;
    this.lastRippleTime = -100;
    this.fps = 0;
    this._perf = { frames: 0, time: 0, done: false };
    this._fpsWindow = { frames: 0, time: 0 };
    this.lastFrame = performance.now();
    this.running = false;
    this.inView = true; // hero visible in the scrolling page
    this.ghostOptions = ghost; // { sections: [{ section, heading, colour }] } → ghost-writing chain, or null
    this.ghost = null;
    this._fromOrigin = [0, 0];
    this._toOrigin = [0, 0];
    this._colourCache = new Map();
    this.solarOptions = solar; // { element, onNavigate } → particle solar system after the last heading
    this.solar = null;
    this._viewport = [1, 1];

    // Renderer
    const renderer = new WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    renderer.setClearColor(PALETTE.background, 1);
    renderer.debug.checkShaderErrors = true;
    renderer.debug.onShaderError = (gl, program, vs, fs) => {
      this.shaderErrors = (this.shaderErrors || 0) + 1;
      console.error('[CONNECT] Shader compile/link error', gl.getProgramInfoLog(program),
        gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs));
    };
    this.shaderErrors = 0;
    const canvas = renderer.domElement;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'CONNECT — interactive particle typography');
    container.appendChild(canvas);
    this.renderer = renderer;

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(LAYOUT.fov, 1, 0.1, 500);
    this.camDist = 30;

    // Background atmosphere (full-screen quad)
    this.bgUniforms = {
      uBase: { value: hexToRgb(PALETTE.background) },
      uGlow: { value: hexToRgb(PALETTE.backgroundGlow) },
      uResolution: { value: [1, 1] },
      uParallax: { value: [0, 0] },
      uGlowAmount: { value: 1 },
      uSpace: { value: 0 },
      uSpaceRect: { value: [0, 0, 1, 1] },
      uSunPx: { value: [0, 0] },
      uTime: { value: 0 },
      uSpaceDeep: { value: hexToRgb(SOLAR.space.deep) },
      uSpaceBlue: { value: hexToRgb(SOLAR.space.blue) },
      uSpaceNebula: { value: hexToRgb(SOLAR.space.nebula) },
      uSunHalo: { value: hexToRgb(SOLAR.space.sunHalo) },
      uMeteorOn: { value: 0 },
      uMeteorPath: { value: [0, 0, 0, 0] },
      uMeteorT: { value: 0 },
      uMeteorLen: { value: 180 },
      uBoltOn: { value: 0 },
      uBoltPath: { value: [0, 0, 0, 0] },
      uBoltT: { value: 0 },
      uBoltSeed: { value: 0 },
      uBoltVisible: { value: 0 },
    };
    this.bolt = null;
    this.nextBoltAt = Infinity;
    this.meteor = null; // { start, duration } while flying
    this.nextMeteorAt = Infinity;
    this.background = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({ uniforms: this.bgUniforms, vertexShader: bgVert, fragmentShader: bgFrag, depthWrite: false, depthTest: false }),
    );
    this.background.frustumCulled = false;
    this.background.renderOrder = 0;
    this.scene.add(this.background);

    // Uniform objects shared by reference across particle, network and sim materials
    this.shared = {
      uTime: { value: 0 },
      uFormation: { value: 0 },
      uStagger: { value: MOTION.stagger },
      uSpread: { value: 1 },
      uScatterDrift: { value: reducedMotion ? 0 : SCATTER.drift * WORD_WIDTH },
      uArc: { value: MOTION.arc },
      uBreath: { value: 0 },
    };
    this.bgUniforms.uTime = this.shared.uTime; // nebula drifts on the same clock

    this.state = new StateMachine({ reducedMotion });
    this.input = new InputController(canvas, this.camera, {
      onClick: () => { if (!this.paused) this.state.toggle(); },
      onTogglePause: () => this.togglePause(),
      onReset: () => this.reset(),
      keysEnabled: () => this.inView && (!this.ghost || this.ghost.inHero),
      onFirstInteraction,
    });

    this._build(this.tierName);
    this._resize();

    this._onResize = () => {
      this._resize();
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => this._maybeRetier(), 250);
    };
    this._onVisibility = () => this._updateRunning();
    this._onContextLost = (e) => {
      e.preventDefault();
      this.stop();
      this.contextLost = true;
    };
    this._onContextRestored = () => {
      this.contextLost = false;
      this._teardown();
      this._build(this.tierName);
      this._resize();
      this.start();
    };
    // Ghost writing is driven by scroll position: keep it in sync even while the loop is stopped
    this._onScroll = () => {
      if (!this.ghost) return;
      this.ghost.update();
      this._applyGhostVisibility();
      this.setInView(this.ghost.active);
    };
    if (this.ghost) {
      window.addEventListener('scroll', this._onScroll, { passive: true });
      this._onScroll();
    }
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibility);
    canvas.addEventListener('webglcontextlost', this._onContextLost);
    canvas.addEventListener('webglcontextrestored', this._onContextRestored);
  }

  // ---------- build / teardown ----------
  _build(tierName) {
    const tier = TIERS[tierName];
    this.tier = tier;
    const data = buildParticleData(tier.particles);
    this.data = data;
    this.wordHeight = data.wordHeight;
    this.shared.uBreath.value = this.reducedMotion ? 0 : MOTION.breath * data.spacing;

    this.sim = new InteractionSim(this.renderer, data, this.shared);
    if (!this.sim.supported && tierName !== 'low' && !this.tierOverride) {
      // No float render targets → simplest tier
      this.sim.dispose();
      data.dispose();
      return this._build('low');
    }
    this.tierName = tierName;

    this.particles = new ParticleSystem(data, this.shared);
    this.network = new NetworkSystem(data, this.shared, tier.links, tier.maxLines);
    this.scene.add(this.network.lines);
    this.scene.add(this.particles.points);

    if (this.ghostOptions) {
      this.ghost = new GhostChain({ ...this.ghostOptions, particleCount: data.count });
      this.ghostCounts = this.ghost.sample();
      if (this.solarOptions) {
        this.solar = new SolarSystem({ ...this.solarOptions, particleCount: data.count, planets: SOLAR.planets });
        this.solar.timeSource = () => this.shared.uTime.value;
        this.particles.setSolarAttributes(this.solar.attrA, this.solar.attrB);
        this.ghost.solarEnabled = true;
      }
    }
  }

  _teardown() {
    if (this.particles) {
      this.scene.remove(this.particles.points);
      this.particles.dispose();
    }
    if (this.network) {
      this.scene.remove(this.network.lines);
      this.network.dispose();
    }
    if (this.sim) this.sim.dispose();
    if (this.data) this.data.dispose();
    if (this.ghost) this.ghost.dispose();
    if (this.solar) this.solar.dispose();
    this.particles = this.network = this.sim = this.data = this.ghost = this.solar = null;
  }

  _rebuild(tierName) {
    this._teardown();
    this._build(tierName);
    this._resize();
  }

  _maybeRetier() {
    if (this.tierOverride || this.downgraded) return;
    const wanted = guessTier();
    if (wanted !== this.tierName) this._rebuild(wanted);
  }

  // ---------- layout ----------
  _resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);

    const aspect = w / h;
    this.camera.aspect = aspect;
    const tanHalf = Math.tan(MathUtils.degToRad(LAYOUT.fov / 2));
    const frac = aspect < LAYOUT.portraitAspect ? LAYOUT.widthFractionPortrait : LAYOUT.widthFractionDesktop;
    const dWidth = WORD_WIDTH / (frac * aspect * 2 * tanHalf);
    const dHeight = this.wordHeight / (LAYOUT.maxHeightFraction * 2 * tanHalf);
    this.camDist = Math.max(dWidth, dHeight);
    this.camera.near = this.camDist * 0.05;
    this.camera.far = this.camDist * 6;
    this.camera.updateProjectionMatrix();
    this._placeCamera();

    const pointScale = h / (2 * tanHalf);
    this.particles.setView({ pointScale, pixelRatio: dpr, camDist: this.camDist });
    this.network.setView({ camDist: this.camDist });
    this.bgUniforms.uResolution.value[0] = w;
    this.bgUniforms.uResolution.value[1] = h;
    this._viewport[0] = w;
    this._viewport[1] = h;
    this._pxToWorld = (2 * this.camDist * tanHalf) / h;

    // Heading layout changes with the viewport → resample its particle targets
    if (this.ghost) {
      this.ghostCounts = this.ghost.sample();
      this._syncGhost();
    }
  }

  _colour(hex) {
    let c = this._colourCache.get(hex);
    if (!c) this._colourCache.set(hex, (c = hexToRgb(hex)));
    return c;
  }

  // Push the chain's current segment state into the GPU uniforms
  _syncGhost() {
    const g = this.ghost.update();
    if (g.dirty) {
      this.particles.setTargets(g.from, g.to);
      g.dirty = false;
    }
    this.particles.setGhost({
      morph: g.progress,
      fromHero: g.fromHero,
      fromOrigin: g.origin(g.segment - 1, this._fromOrigin),
      toOrigin: g.origin(g.segment, this._toOrigin),
      viewport: this._viewport,
      pxToWorld: this._pxToWorld,
      fade: g.particleFade,
      fromColor: this._colour(g.fromColour),
      toColor: this._colour(g.toColour),
    });
    if (this.solar) {
      const s = this.solar.layout();
      const host = SOLAR.planets[SOLAR.planets.length - 1];
      this.particles.setSolar({ mix: g.solarMix, center: s.center, scale: s.scale, moonHost: [host.a, host.phase, host.ecc] });
      s.formed = g.solarMix > 0.95;
      // Deep-space backdrop: fades in with the system, spills softly past the area
      const r = s.rect;
      const bg = this.bgUniforms;
      bg.uSpace.value = this.reducedMotion ? 0 : g.solarMix;
      // Backdrop follows the sun (the system can be offset inside its area)
      bg.uSpaceRect.value[0] = s.center[0];
      bg.uSpaceRect.value[1] = s.center[1];
      bg.uSpaceRect.value[2] = r.width * 0.62;
      bg.uSpaceRect.value[3] = r.height * 0.8;
      bg.uSunPx.value[0] = s.center[0];
      bg.uSunPx.value[1] = s.center[1];
      this._updateMeteor(s.formed && !this.reducedMotion, r);
      this._updateLightning(s.formed && !this.reducedMotion, r);
      this.solar.element.classList.toggle('is-formed', s.formed);
    }
    // Network and glow belong to the hero only
    this.network.setFade(g.fromHero ? 1 - clamp(g.progress / 0.15, 0, 1) : 0);
    this.bgUniforms.uGlowAmount.value = g.fromHero ? 1 - clamp(g.progress * 1.2, 0, 1) : 0;
  }

  // Shooting stars: one at a time, at random intervals, only while the solar system is formed
  _updateMeteor(enabled, rect) {
    const bg = this.bgUniforms;
    const now = this.shared.uTime.value;
    const M = SOLAR.meteor;
    const rand = (a, b) => a + Math.random() * (b - a);
    if (!enabled) {
      this.meteor = null;
      this.nextMeteorAt = Infinity;
      bg.uMeteorOn.value = 0;
      return;
    }
    if (this.nextMeteorAt === Infinity) this.nextMeteorAt = now + M.firstAfter;
    if (!this.meteor && now >= this.nextMeteorAt) this.spawnMeteor(rect);
    if (this.meteor) {
      const t = (now - this.meteor.start) / this.meteor.duration;
      if (t >= 1) {
        this.meteor = null;
        bg.uMeteorOn.value = 0;
        this.nextMeteorAt = now + rand(M.gap[0], M.gap[1]);
      } else {
        bg.uMeteorOn.value = 1;
        bg.uMeteorT.value = Math.max(0, t);
      }
    }
  }

  // Cloud lightning: rare, soft, travelling through the nebula; sometimes with a visible bolt
  _updateLightning(enabled, rect) {
    const bg = this.bgUniforms;
    const now = this.shared.uTime.value;
    const Lc = SOLAR.lightning;
    if (!enabled) {
      this.bolt = null;
      this.nextBoltAt = Infinity;
      bg.uBoltOn.value = 0;
      return;
    }
    if (this.nextBoltAt === Infinity) this.nextBoltAt = now + Lc.firstAfter;
    if (!this.bolt && now >= this.nextBoltAt) this.spawnLightning(rect);
    if (this.bolt) {
      const t = (now - this.bolt.start) / Lc.duration;
      if (t >= 1) {
        this.bolt = null;
        bg.uBoltOn.value = 0;
        this.nextBoltAt = now + Lc.gap[0] + Math.random() * (Lc.gap[1] - Lc.gap[0]);
      } else {
        bg.uBoltOn.value = 1;
        bg.uBoltT.value = Math.max(0, t);
      }
    }
  }

  spawnLightning(rect, forceBolt = null) {
    const rand = (a, b) => a + Math.random() * (b - a);
    const hw = rect.width * 0.5;
    const hh = rect.height * 0.5;
    // Somewhere in the clouds, away from the sun at the centre
    const side = Math.random() < 0.5 ? -1 : 1;
    const sx = side * rand(0.35, 0.8) * hw;
    const sy = rand(-0.7, 0.2) * hh;
    const len = rand(0.25, 0.45) * hw;
    const angle = rand(0.6, 1.3); // mostly downward, like a real bolt
    const p = this.bgUniforms.uBoltPath.value;
    p[0] = sx;
    p[1] = sy;
    p[2] = sx + -side * Math.cos(angle) * len * 0.6;
    p[3] = sy + Math.sin(angle) * len;
    this.bgUniforms.uBoltSeed.value = rand(0, 100);
    const showBolt = forceBolt === null ? Math.random() < SOLAR.lightning.boltChance : forceBolt;
    this.bgUniforms.uBoltVisible.value = showBolt ? 1 : 0;
    this.bolt = { start: this.shared.uTime.value };
  }

  spawnMeteor(rect) {
    const M = SOLAR.meteor;
    const rand = (a, b) => a + Math.random() * (b - a);
    const hw = rect.width * 0.5;
    const hh = rect.height * 0.5;
    const side = Math.random() < 0.5 ? -1 : 1; // fly left→right or right→left
    const angle = rand(0.3, 0.65); // 17°–37° below horizontal
    const dist = rand(M.travel[0], M.travel[1]) * hw;
    const sx = side * -rand(0.15, 0.85) * hw;
    const sy = -rand(0.35, 0.9) * hh;
    const p = this.bgUniforms.uMeteorPath.value;
    p[0] = sx;
    p[1] = sy;
    p[2] = sx + side * Math.cos(angle) * dist;
    p[3] = sy + Math.sin(angle) * dist;
    this.bgUniforms.uMeteorLen.value = rand(M.length[0], M.length[1]);
    this.meteor = { start: this.shared.uTime.value, duration: rand(M.duration[0], M.duration[1]) };
  }

  // Canvas stays pinned behind the page during transitions; hidden between them
  _applyGhostVisibility() {
    const g = this.ghost;
    const canvas = this.renderer.domElement;
    this.container.style.visibility = g.active ? '' : 'hidden';
    // Only the hero area is interactive; below it the canvas lets clicks through to the page
    canvas.style.pointerEvents = g.inHero ? '' : 'none';
  }

  _placeCamera() {
    const n = this.input.smoothNdc;
    // Parallax fades out while writing so the title lines up exactly with the DOM heading
    const calm = this.ghost ? (this.ghost.fromHero ? 1 - this.ghost.progress : 0) : 1;
    const max = MathUtils.degToRad(LAYOUT.parallaxDegrees) * calm;
    const ax = n.x * max;
    const ay = n.y * max;
    const d = this.camDist;
    this.camera.position.set(Math.sin(ax) * d, Math.sin(ay) * d, Math.cos(ax) * Math.cos(ay) * d);
    this.camera.lookAt(0, 0, 0);
    this.bgUniforms.uParallax.value[0] = n.x;
    this.bgUniforms.uParallax.value[1] = n.y;
  }

  // ---------- controls ----------
  togglePause() {
    this.paused = !this.paused;
  }

  reset() {
    this.paused = false;
    this.simTime = 0;
    this.accumulator = 0;
    this.lastRippleTime = -100;
    this.state.reset();
    this.sim.reset();
  }

  // Called by an IntersectionObserver when the hero scrolls in/out of view
  setInView(visible) {
    this.inView = visible;
    this._updateRunning();
  }

  _updateRunning() {
    if (this.inView && !document.hidden) this.start();
    else this.stop();
  }

  start() {
    if (this.running || this.contextLost || !this.inView || document.hidden) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop(() => this._frame());
  }

  stop() {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  // ---------- loop ----------
  _frame() {
    const now = performance.now();
    const realDt = Math.min((now - this.lastFrame) / 1000, SIM.maxDelta);
    this.lastFrame = now;

    this.input.update(realDt);
    const H = this.wordHeight;
    this.sim.setRadius((this.input.isTouch ? INTERACTION.radiusTouch : INTERACTION.radius) * H);

    if (!this.paused) {
      this.simTime += realDt;
      this.state.update(realDt);

      this.shared.uTime.value = this.simTime;
      this.shared.uFormation.value = this.state.formation;
      this.shared.uSpread.value = this.state.spread;

      const inHero = !this.ghost || this.ghost.inHero;
      this.sim.setPointer(this.input.world, inHero ? this.input.active : 0, this.input.attract);

      const r = INTERACTION.ripple;
      if (!this.reducedMotion && this.input.active > 0.5 && this.input.speed > r.triggerSpeed * H &&
          this.simTime - this.lastRippleTime > r.cooldown) {
        this.lastRippleTime = this.simTime;
        this.sim.triggerRipple(this.input.world, this.simTime);
      }

      // Fixed timestep simulation
      this.accumulator += realDt;
      let steps = 0;
      while (this.accumulator >= SIM.step && steps < SIM.maxSubsteps) {
        this.sim.step(SIM.step);
        this.accumulator -= SIM.step;
        steps++;
      }
      if (steps === SIM.maxSubsteps) this.accumulator = 0;
    }

    const disp = this.sim.displacementTexture;
    this.particles.setDisplacement(disp);
    this.network.setDisplacement(disp);

    if (this.ghost) {
      this.ghost.step(realDt, SOLAR.fallSeconds, SOLAR.riseSeconds);
      this._syncGhost();
    }

    this._placeCamera();
    this.renderer.render(this.scene, this.camera);
    this._measure(realDt);
    // Solar system finished rising back etc. → stop rendering until something changes
    if (this.ghost && !this.ghost.active) {
      this._applyGhostVisibility();
      this.setInView(false);
    }
  }

  _measure(dt) {
    const w = this._fpsWindow;
    w.frames++;
    w.time += dt;
    if (w.time >= 0.5) {
      this.fps = w.frames / w.time;
      w.frames = 0;
      w.time = 0;
    }

    // One-time adaptive downgrade, measured during LIVING
    const p = this._perf;
    if (p.done || this.paused || this.state.state !== STATES.LIVING) return;
    p.frames++;
    p.time += dt;
    if (p.time < PERF.sampleSeconds) return;
    p.done = true;
    const avg = p.frames / p.time;
    if (avg < PERF.downgradeBelowFps && !this.tierOverride) {
      const next = TIER_ORDER[TIER_ORDER.indexOf(this.tierName) + 1];
      if (next) {
        console.info(`[CONNECT] ${avg.toFixed(1)} fps on ${this.tierName} tier → downgrading to ${next}`);
        this.downgraded = true;
        this._rebuild(next);
      }
    }
  }

  getStats() {
    return {
      fps: this.fps,
      tier: this.tierName,
      particles: this.data ? this.data.count : 0,
      lines: this.network ? this.network.lineCount : 0,
      state: this.state.state,
      formation: this.state.formation,
      paused: this.paused,
      simSupported: this.sim ? this.sim.supported : false,
      programs: this.renderer.info.programs ? this.renderer.info.programs.length : 0,
      shaderErrors: this.shaderErrors,
    };
  }

  dispose() {
    this.stop();
    clearTimeout(this._resizeTimer);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('scroll', this._onScroll);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this._onContextRestored);
    this.input.dispose();
    this._teardown();
    this.background.geometry.dispose();
    this.background.material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

