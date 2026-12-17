import { DataTexture, RGBAFormat, FloatType, NearestFilter } from 'three';
import { sampleTypography } from '../utils/typographySampler.js';
import { createRandom } from '../utils/random.js';
import {
  WORD, FONT_FAMILY, FONT_WEIGHT, RANDOM_SEED, WORD_WIDTH, SAMPLING, SCATTER,
} from '../config.js';

/**
 * Builds every per-particle value once (CPU) and packs it into
 * BufferAttribute-ready arrays plus data textures shared with the GPGPU
 * simulation and the network shader.
 */
export function buildParticleData(requestedCount) {
  const rng = createRandom(RANDOM_SEED);
  const sample = sampleTypography({
    text: WORD,
    fontFamily: FONT_FAMILY,
    fontWeight: FONT_WEIGHT,
    count: requestedCount,
    worldWidth: WORD_WIDTH,
    rng,
  });

  const n = sample.count;
  const H = sample.wordHeight;
  const texSize = Math.ceil(Math.sqrt(n));

  const scatter = new Float32Array(n * 3);
  const target = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const size = new Float32Array(n);
  const brightness = new Float32Array(n);
  const phase = new Float32Array(n);
  const depth = new Float32Array(n);
  const response = new Float32Array(n);
  const simUv = new Float32Array(n * 2);

  const texLen = texSize * texSize * 4;
  const targetTex = new Float32Array(texLen);
  const scatterTex = new Float32Array(texLen);
  const attribTex = new Float32Array(texLen);

  const [sx, sy, sz] = SCATTER.extent;
  const depthAmp = SAMPLING.depthRange * H;

  for (let i = 0; i < n; i++) {
    const tx = sample.points[i * 2];
    const ty = sample.points[i * 2 + 1];
    const isEdge = sample.edge[i] === 1;

    // Controlled 3D volume: shallower depth at glyph edges keeps silhouettes crisp
    const d = rng.range(-1, 1) * (isEdge ? SAMPLING.edgeDepthScale : 1);
    const tz = d * depthAmp;

    // Scattered origin: soft gaussian cloud, clamped
    const gx = Math.max(-2.5, Math.min(2.5, rng.gaussian())) * sx * WORD_WIDTH;
    const gy = Math.max(-2.5, Math.min(2.5, rng.gaussian())) * sy * WORD_WIDTH;
    const gz = Math.max(-2.5, Math.min(2.5, rng.gaussian())) * sz * WORD_WIDTH;

    const s = rng.next();
    // Discovery wave: mostly left→right with strong randomness
    const ph = Math.min(1, 0.55 * rng.next() + 0.45 * (tx / WORD_WIDTH + 0.5));

    scatter.set([gx, gy, gz], i * 3);
    target.set([tx, ty, tz], i * 3);
    seed[i] = s;
    size[i] = 0.7 + 0.9 * Math.pow(rng.next(), 3); // mostly small, a few larger
    brightness[i] = 0.6 + 0.4 * rng.next();
    phase[i] = ph;
    depth[i] = d;
    response[i] = 0.7 + 0.6 * rng.next();

    const col = i % texSize;
    const row = Math.floor(i / texSize);
    simUv[i * 2] = (col + 0.5) / texSize;
    simUv[i * 2 + 1] = (row + 0.5) / texSize;

    const o = i * 4;
    targetTex[o] = tx; targetTex[o + 1] = ty; targetTex[o + 2] = tz; targetTex[o + 3] = ph;
    scatterTex[o] = gx; scatterTex[o + 1] = gy; scatterTex[o + 2] = gz; scatterTex[o + 3] = s;
    attribTex[o] = response[i];
  }

  const makeTex = (arr) => {
    const t = new DataTexture(arr, texSize, texSize, RGBAFormat, FloatType);
    t.minFilter = NearestFilter;
    t.magFilter = NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };

  return {
    count: n,
    texSize,
    wordHeight: H,
    spacing: sample.spacing,
    attributes: { scatter, target, seed, size, brightness, phase, depth, response, simUv },
    textures: {
      target: makeTex(targetTex),
      scatter: makeTex(scatterTex),
      attrib: makeTex(attribTex),
    },
    dispose() {
      this.textures.target.dispose();
      this.textures.scatter.dispose();
      this.textures.attrib.dispose();
    },
  };
}
