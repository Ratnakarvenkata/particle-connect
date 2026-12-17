import {
  BufferGeometry, BufferAttribute, ShaderMaterial, Points, AdditiveBlending,
} from 'three';
import commonGlsl from '../shaders/common.glsl?raw';
import vertexShader from '../shaders/particles.vert?raw';
import fragmentShader from '../shaders/particles.frag?raw';
import { PALETTE, PARTICLE_LOOK, PARTICLE_MIX, GHOST, SOLAR } from '../config.js';
import { hexToRgb } from '../utils/math.js';

/**
 * GPU particle renderer. Every attribute declared in particles.vert is created
 * here with the same name and item size.
 */
export class ParticleSystem {
  constructor(data, sharedUniforms) {
    const a = data.attributes;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(a.scatter, 3));
    geometry.setAttribute('aTarget', new BufferAttribute(a.target, 3));
    geometry.setAttribute('aSeed', new BufferAttribute(a.seed, 1));
    geometry.setAttribute('aSize', new BufferAttribute(a.size, 1));
    geometry.setAttribute('aBrightness', new BufferAttribute(a.brightness, 1));
    geometry.setAttribute('aPhase', new BufferAttribute(a.phase, 1));
    geometry.setAttribute('aDepth', new BufferAttribute(a.depth, 1));
    geometry.setAttribute('aResponse', new BufferAttribute(a.response, 1));
    geometry.setAttribute('aSimUv', new BufferAttribute(a.simUv, 2));
    // Ghost-writing targets (zeros = inactive until a GhostChain fills them)
    geometry.setAttribute('aFrom', new BufferAttribute(new Float32Array(data.count * 4), 4));
    geometry.setAttribute('aTo', new BufferAttribute(new Float32Array(data.count * 4), 4));
    // Solar-system parameters (type -1 = not a member until a SolarSystem fills them)
    const solarA = new Float32Array(data.count * 4);
    for (let i = 0; i < data.count; i++) solarA[i * 4] = -1;
    geometry.setAttribute('aSolarA', new BufferAttribute(solarA, 4));
    geometry.setAttribute('aSolarB', new BufferAttribute(new Float32Array(data.count * 4), 4));

    this.uniforms = Object.assign({}, sharedUniforms, {
      tDisp: { value: null },
      uBaseSize: { value: data.spacing * PARTICLE_LOOK.sizeToSpacing },
      uPointScale: { value: 1 },
      uPixelRatio: { value: 1 },
      uMinPx: { value: PARTICLE_LOOK.minPx },
      uMaxPx: { value: PARTICLE_LOOK.maxPx },
      uCamDist: { value: 30 },
      uPrimary: { value: hexToRgb(PALETTE.primary) },
      uSecondary: { value: hexToRgb(PALETTE.secondary) },
      uAccent: { value: hexToRgb(PALETTE.accent) },
      uAccent2: { value: hexToRgb(PALETTE.accent2) },
      uMix: { value: PARTICLE_MIX.slice() },
      uOpacity: { value: PARTICLE_LOOK.opacity },
      uMorph: { value: 0 },
      uWindow: { value: GHOST.window },
      uFromHero: { value: 1 },
      uFromOrigin: { value: [0, 0] },
      uToOrigin: { value: [0, 0] },
      uViewport: { value: [1, 1] },
      uPxToWorld: { value: 0.01 },
      uParticleFade: { value: 1 },
      uTitlePx: { value: GHOST.inkPx },
      uFromColor: { value: [1, 1, 1] },
      uToColor: { value: [1, 1, 1] },
      uSolar: { value: 0 },
      uSolarCenter: { value: [0, 0] },
      uSolarScale: { value: 100 },
      uSolarTilt: { value: SOLAR.tiltCos },
      uSolarSpeed: { value: SOLAR.speed },
      uMoonHost: { value: [0.95, 0, 0] },
      uMoonOrbit: { value: SOLAR.moonOrbit },
      uBodyColor: { value: [
        hexToRgb(SOLAR.colours.sun),
        ...SOLAR.planets.map((p) => hexToRgb(p.colour)),
        hexToRgb(SOLAR.colours.ring),
        hexToRgb(SOLAR.colours.belt),
      ].flat() },
      uSunCore: { value: hexToRgb(SOLAR.colours.sunCore) },
      uMoonColor: { value: hexToRgb(SOLAR.colours.moon) },
      uStarColor: { value: hexToRgb(SOLAR.colours.star) },
      uLetterColor: { value: SOLAR.word.colours.map(hexToRgb).flat() },
      uWordWidth: { value: SOLAR.word.width },
      uGradientSpeed: { value: SOLAR.word.gradientSpeed },
    });

    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: commonGlsl + '\n' + vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    });

    this.geometry = geometry;
    this.material = material;
    this.points = new Points(geometry, material);
    this.points.frustumCulled = false; // positions are computed in the shader
    this.points.renderOrder = 2;
  }

  setView({ pointScale, pixelRatio, camDist }) {
    this.uniforms.uPointScale.value = pointScale;
    this.uniforms.uPixelRatio.value = pixelRatio;
    this.uniforms.uCamDist.value = camDist;
  }

  // Upload ghost-writing targets (x, y, order, writer per particle)
  setTargets(from, to) {
    for (const [name, src] of [['aFrom', from], ['aTo', to]]) {
      const attr = this.geometry.getAttribute(name);
      attr.array.set(src.subarray(0, attr.array.length));
      attr.needsUpdate = true;
    }
  }

  setSolarAttributes(a, b) {
    for (const [name, src] of [['aSolarA', a], ['aSolarB', b]]) {
      const attr = this.geometry.getAttribute(name);
      attr.array.set(src.subarray(0, attr.array.length));
      attr.needsUpdate = true;
    }
  }

  setSolar({ mix, center, scale, moonHost }) {
    const u = this.uniforms;
    u.uSolar.value = mix;
    u.uSolarCenter.value[0] = center[0];
    u.uSolarCenter.value[1] = center[1];
    u.uSolarScale.value = scale;
    if (moonHost) u.uMoonHost.value = moonHost;
  }

  setGhost({ morph, fromHero, fromOrigin, toOrigin, viewport, pxToWorld, fade, fromColor, toColor }) {
    const u = this.uniforms;
    u.uMorph.value = morph;
    u.uFromHero.value = fromHero ? 1 : 0;
    u.uFromOrigin.value[0] = fromOrigin[0];
    u.uFromOrigin.value[1] = fromOrigin[1];
    u.uToOrigin.value[0] = toOrigin[0];
    u.uToOrigin.value[1] = toOrigin[1];
    u.uViewport.value[0] = viewport[0];
    u.uViewport.value[1] = viewport[1];
    u.uPxToWorld.value = pxToWorld;
    u.uParticleFade.value = fade;
    u.uFromColor.value = fromColor;
    u.uToColor.value = toColor;
  }

  setDisplacement(texture) {
    this.uniforms.tDisp.value = texture;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
