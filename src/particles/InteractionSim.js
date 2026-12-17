import { HalfFloatType, FloatType, DataTexture, RGBAFormat } from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import commonGlsl from '../shaders/common.glsl?raw';
import velocityFrag from '../shaders/simVelocity.frag?raw';
import displacementFrag from '../shaders/simDisplacement.frag?raw';
import { INTERACTION } from '../config.js';

/**
 * Stateful interaction layer: per-particle displacement + velocity stored in
 * float textures and advanced on the GPU with a fixed timestep.
 * If float render targets are unavailable, `supported` is false and a static
 * zero texture is exposed so the rest of the pipeline still works.
 */
export class InteractionSim {
  constructor(renderer, data, sharedUniforms) {
    this.renderer = renderer;
    this.supported = false;
    this.zeroTexture = null;

    const canFloat = renderer.extensions.has('EXT_color_buffer_float');
    const canHalf = canFloat || renderer.extensions.has('EXT_color_buffer_half_float');
    if (!canHalf || renderer.capabilities.maxVertexTextures === 0) {
      this._initFallback();
      return;
    }

    const size = data.texSize;
    const gpu = new GPUComputationRenderer(size, size, renderer);
    gpu.setDataType(canFloat ? FloatType : HalfFloatType);

    const vel0 = gpu.createTexture();
    const disp0 = gpu.createTexture();
    const velVar = gpu.addVariable('texVel', commonGlsl + '\n' + velocityFrag, vel0);
    const dispVar = gpu.addVariable('texDisp', displacementFrag, disp0);
    gpu.setVariableDependencies(velVar, [velVar, dispVar]);
    gpu.setVariableDependencies(dispVar, [velVar, dispVar]);

    const H = data.wordHeight;
    const r = INTERACTION.ripple;
    this.velUniforms = Object.assign(velVar.material.uniforms, sharedUniforms, {
      tTarget: { value: data.textures.target },
      tScatter: { value: data.textures.scatter },
      tAttrib: { value: data.textures.attrib },
      uPointer: { value: [0, 0, 0] },
      uPointerActive: { value: 0 },
      uAttract: { value: 0 },
      uRadius: { value: INTERACTION.radius * H },
      uRepel: { value: INTERACTION.repel * H },
      uAttractStrength: { value: INTERACTION.attract },
      uStiffness: { value: INTERACTION.stiffness },
      uDamping: { value: INTERACTION.damping },
      uDt: { value: 1 / 60 },
      uRipple: { value: [0, 0, 0, -100] },
      uRippleParams: { value: [r.speed * H, r.width * H, r.strength * H, r.life] },
    });
    this.dispUniforms = Object.assign(dispVar.material.uniforms, {
      uDt: { value: 1 / 60 },
      uMaxDisp: { value: INTERACTION.maxDisplacement * H },
    });

    const error = gpu.init();
    if (error !== null) {
      console.warn('[CONNECT] GPGPU init failed, interaction physics disabled:', error);
      gpu.dispose();
      this._initFallback();
      return;
    }

    this.gpu = gpu;
    this.velVar = velVar;
    this.dispVar = dispVar;
    this.initialTextures = [vel0, disp0];
    this.supported = true;
  }

  _initFallback() {
    this.zeroTexture = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType);
    this.zeroTexture.needsUpdate = true;
  }

  get displacementTexture() {
    if (!this.supported) return this.zeroTexture;
    return this.gpu.getCurrentRenderTarget(this.dispVar).texture;
  }

  setRadius(worldRadius) {
    if (this.supported) this.velUniforms.uRadius.value = worldRadius;
  }

  setPointer(pos, active, attract) {
    if (!this.supported) return;
    const u = this.velUniforms;
    u.uPointer.value[0] = pos.x;
    u.uPointer.value[1] = pos.y;
    u.uPointer.value[2] = pos.z;
    u.uPointerActive.value = active;
    u.uAttract.value = attract;
  }

  triggerRipple(pos, time) {
    if (!this.supported) return;
    const v = this.velUniforms.uRipple.value;
    v[0] = pos.x; v[1] = pos.y; v[2] = pos.z; v[3] = time;
  }

  step(dt) {
    if (!this.supported) return;
    this.velUniforms.uDt.value = dt;
    this.dispUniforms.uDt.value = dt;
    this.gpu.compute();
  }

  // Zero all displacement and velocity (used by reset)
  reset() {
    if (!this.supported) return;
    for (const v of [this.velVar, this.dispVar]) {
      this.gpu.renderTexture(v.initialValueTexture, v.renderTargets[0]);
      this.gpu.renderTexture(v.initialValueTexture, v.renderTargets[1]);
    }
    this.velUniforms.uRipple.value[3] = -100;
  }

  dispose() {
    if (this.gpu) this.gpu.dispose();
    if (this.zeroTexture) this.zeroTexture.dispose();
  }
}
