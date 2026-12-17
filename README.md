# Particle Intelligence — CONNECT

**[Live demo](https://ratnakarvenkata.github.io/particle-connect/)**

Experimental living typography. Thousands of particles drift in space, discover their places, assemble into the word **CONNECT**, react to touch, dissolve into a network and rebuild themselves.

*Individual particles → relationships → connections → collective intelligence.*

Built with Three.js, custom GLSL and a small GPGPU simulation. No animation libraries.

---

## Setup

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build → dist/
npm run preview  # serve dist/ locally
```

`vite.config.js` sets `base: './'`, so `dist/` works from any subfolder of a static site (e.g. `your-portfolio/connect/`) and on GitHub Pages.

### URL flags

| Flag | Effect |
|---|---|
| `?debug` | Shows FPS, tier, particle/line count, state, formation progress, pause state, shader status |
| `?tier=high\|medium\|low` | Forces a quality tier (disables auto-selection and auto-downgrade) |

### Controls

| Input | Action |
|---|---|
| Move pointer | Local repulsion + network tearing + ripple |
| Hold (≥ 200 ms) | Attraction toward the pointer (release does **not** toggle) |
| Click / tap (< 200 ms, < 8 px movement) | Dissolve ⇄ reassemble |
| Space | Pause / resume |
| R | Reset and replay the intro |

---

## Project structure

```
src/
  main.js                 bootstrap: WebGL2 check, font loading, flags, fallback
  Experience.js           renderer, camera, layout, loop, tiers, resize, visibility, context loss
  config.js               every tunable value
  particles/
    ParticleTargets.js    typography → per-particle attributes + data textures
    ParticleSystem.js     Points + ShaderMaterial
    InteractionSim.js     GPGPU displacement/velocity simulation
  network/
    NetworkSystem.js      spatial-grid neighbour graph + LineSegments
  animation/
    StateMachine.js       narrative states and transitions
    InputController.js    pointer/touch/keyboard → world-space interaction
  shaders/
    common.glsl           shared motion model (included by 4 programs)
    particles.vert/.frag
    network.vert/.frag
    simVelocity.frag / simDisplacement.frag
    background.vert/.frag
  utils/                  typography sampler, seeded PRNG, math helpers
  debug/DebugPanel.js     loaded only with ?debug (dynamic import)
  styles/main.css
```

---

## How it works

### 1. Particle generation (typography sampling)

1. Waits for Space Grotesk 700 (bundled via `@fontsource`, no network font request) with a 3 s timeout.
2. Draws CONNECT into an offscreen canvas at 320 px with slight tracking.
3. Counts ink pixels → computes a grid step so the jittered grid yields ≈ the requested particle count.
4. **Jittered grid sampling**: one random point per cell, kept if inside the glyph → no visible rows or columns.
5. Edge detection (4 probes) marks samples near glyph edges. These get **less depth** so letter silhouettes stay crisp while the interior has real 3D volume (± 6 % of word height).
6. Samples are shuffled with a seeded PRNG (mulberry32) and mapped to world units. The word is always 10 world units wide; **the camera distance adapts to the viewport** so the word fills 70 % of width on desktop and 86 % on portrait screens (capped at 50 % of height).

Everything uses the seed in `config.js`, so the layout is reproducible.

Per-particle data: scatter origin (`position`), `aTarget`, `aSeed`, `aSize`, `aBrightness`, `aPhase`, `aDepth`, `aResponse`, `aSimUv`. Targets, scatter positions and response are also packed into float textures for the simulation and network shaders.

### 2. Shader architecture: two motion layers

**Narrative layer: stateless, in `common.glsl`.**
```
local = clamp((uFormation - phase * stagger) / (1 - stagger), 0, 1)
e     = easeInOutCubic(local)
p     = mix(scatter * uSpread + drift, target, e)
      + swirl * sin(π e)            // curved, non-linear flight paths
      + breathing * e               // living typography once formed
```
`aPhase` mixes randomness with horizontal position, so the word is discovered roughly left → right without moving all particles at once.

**Interaction layer: stateful, GPGPU.**
Two float textures (√N × √N) hold per-particle displacement and velocity, advanced by `GPUComputationRenderer` (Three.js addon) with a **fixed 1/60 s timestep** (max 3 substeps, delta clamped to 50 ms).

The particle vertex shader computes `basePosition(...) + displacement × aResponse`. Because `common.glsl` is shared by the particle, network and simulation programs, **every system computes the identical position for a particle**.

Fragment shader: circular mask via `gl_PointCoord` with `discard` (no square edges), crisp core + faint halo, hot white centre, palette mix per particle, additive blending with depth writes off.

### 3. Interaction physics

The pointer is projected into world space by **raycasting onto the word plane (z = 0)**; screen pixels are never compared with world positions. Interaction values scale with the measured word height `H`, so they behave the same at every screen size.

| Force | Implementation |
|---|---|
| Repulsion | `(1 − smoothstep(0, R, d))²` falloff, pushes away from the pointer |
| Attraction | While held: pulls toward the pointer over 1.6 R (repulsion is suppressed) |
| Momentum | Velocity persists between frames; `vel *= damping` (frame-rate independent) |
| Recovery | Spring `−k · displacement`; near-critically damped, about 1 s to settle |
| Propagation | Fast pointer motion spawns an expanding ring that kicks particles as it passes |
| Stability | Displacement is clamped to `0.3 H`, so the word always remains readable |

Pointer strength and hold strength are eased (no snapping). On touch devices the radius is larger and interaction only happens while a finger is down.

### 4. Network connections

**Graph build (CPU, once per particle generation):** a uniform spatial grid (cell = max link distance) is filled with a counting sort. Each particle checks only its 27 neighbouring cells and keeps its *k* nearest within range (k = 1–3 by tier). Duplicate pairs are removed and degree is limited. Cost: O(N · neighbours) instead of O(N²).

**Rendering:** `LineSegments` with a ShaderMaterial. Each vertex stores the texture coordinate of *its own* particle and of *the other endpoint*. The vertex shader reconstructs both positions from the shared data textures and displacement texture, so lines follow the particles exactly, including interaction displacement.

The line shader fades:
- by **stretch** (current length / rest length): lines tear when the pointer pushes particles apart,
- by **arrival** (both endpoints' formation progress): the network grows in as particles settle and dissolves first when they leave,
- by depth, with a travelling brightness pulse. Max opacity 0.35.

**Trade-off:** the graph is precomputed from target positions. Per-frame cost is zero CPU work, and the network is stable (no flickering links). However, particles that drift close together in the *scattered* state cannot form new links; in that state the network simply fades out. Fully dynamic GPU neighbour search (e.g. sorting into a hash grid every frame) would allow this, at a large complexity and performance cost.

### 5. Narrative state machine (`StateMachine.js`)

| State | Behaviour |
|---|---|
| 01 SCATTER | quiet drifting cloud, 1.2 s |
| 02 DISCOVERY | formation 0 → 0.6, staggered (2.5 s) |
| 03 FORMATION | formation 0.6 → 1, network grows in (2.0 s) |
| 04 LIVING | breathing word, full interaction |
| 05 DISSOLVE / DISSOLVED | formation → 0, scatter volume × 1.4 (1.8 s) |
| 06 REASSEMBLY | formation → 1 (2.2 s) → LIVING |

Only one tween is active at a time. A click mid-transition starts a new tween **from the current value**, with duration proportional to the remaining distance, so it never jumps. R replays the full intro. All durations live in `config.js`.

---

## Ghost-writing section titles

Below the hero, scrolling makes the particles write each section heading in turn (About → Approach → Expertise → Selected Work → Contact). `GhostChain` samples every heading from its live layout (word positions via `Range` rects), splits the page into scroll segments, and feeds the particle shader a *from* set (the CONNECT word or the previous heading) and a *to* set (the next heading). Each particle flies in writing order, flares as it lands and takes the section colour; the DOM heading then fades in and the canvas stops rendering until the next transition. The real headings stay in the DOM for reading, accessibility and search. Disabled under `prefers-reduced-motion`; tune it in `config.js` → `GHOST`.

## Solar system finale

When "Let's connect." has been written, the same particles fall off it and form a solar system in the `.solar` area: an amber sun, five planets (one per section, in its colour), orbit paths, an asteroid belt, a moon and stars. Orbits are computed in the vertex shader from time (ω ∝ a^-1.5, elliptical, tilted view, day/night lighting); `SolarSystem.js` mirrors the planet formula in JS for hover labels and click-to-section navigation. A deep-space backdrop (space-blue gradient, drifting fbm nebula, warm sun halo) is drawn in the background shader so it sits behind the particles, fading in with the system, plus occasional shooting stars and soft cloud lightning (2 pulses per event, 8–15 s apart, sometimes with a jagged bolt). Reduced motion and no-WebGL get a static SVG with the same links and a CSS version of the backdrop. Settings: `config.js` → `SOLAR`.

## Quality tiers and performance

| Tier | Particles | Links/particle | Max lines | DPR cap |
|---|---|---|---|---|
| high | 18 000 | 3 | 30 000 | 2 |
| medium | 10 000 | 2 | 15 000 | 1.5 |
| low | 5 000 | 1 | 5 000 | 1 |

- **Initial guess:** viewport < 768 px → low; touch-primary or < 8 CPU cores → medium; otherwise high.
- **Auto-downgrade:** after the word forms, FPS is averaged over 2 s. Below 45 fps the experience drops one tier, **once**, and never oscillates.
- **Float render targets missing:** falls back to the low tier; if even half-float targets are unavailable, interaction physics is disabled (static zero displacement) and everything else still works.
- **Resize:** only the camera distance and point scale change. Particle targets are in world units, so **no geometry is regenerated on resize** unless the viewport crosses a tier boundary (debounced 250 ms). This differs slightly from the original brief, which asked for regeneration on large aspect changes; it is unnecessary because layout is handled by the camera.
- No per-frame allocations in the loop; no CPU per-particle work per frame.
- The loop stops when the tab is hidden (`visibilitychange`).
- WebGL context loss: the loop stops; on restore all GPU resources are rebuilt.
- All geometries, materials, data textures and GPGPU targets are disposed on rebuild/teardown.

## Accessibility and compatibility

- `prefers-reduced-motion: reduce` → no intro, word shown formed, drift/breathing/ripples off; gentle repulsion remains.
- The canvas has `role="img"` and an `aria-label`; a visually hidden `<h1>` contains the word.
- **Requires WebGL2** (Three.js r163+ dropped WebGL1). Without it, a styled static "CONNECT" is shown with a short note.
- Bundle size: about 574 kB minified / 146 kB gzip, mostly Three.js. Vite prints a chunk-size warning for this; it is expected.

## Known limitations

- Network links are fixed per generation (see trade-off above).
- `gl.LINES` width is always 1 device pixel in WebGL, so line thickness cannot be styled further.
- Pointer projection uses the z = 0 plane; particles at the front/back of the depth range respond with a slight parallax offset (by design, barely visible within ± 6 % depth).
