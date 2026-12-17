import {
  BufferGeometry, BufferAttribute, ShaderMaterial, LineSegments, AdditiveBlending,
} from 'three';
import commonGlsl from '../shaders/common.glsl?raw';
import vertexShader from '../shaders/network.vert?raw';
import fragmentShader from '../shaders/network.frag?raw';
import { NETWORK_LOOK, PALETTE } from '../config.js';
import { hexToRgb } from '../utils/math.js';
import { createRandom } from '../utils/random.js';

/**
 * Builds a sparse neighbour graph over the target positions with a uniform
 * spatial grid (O(N · k), no all-pairs loop), then renders it as LineSegments
 * whose vertices are positioned by the same shader motion model as the particles.
 */
export function buildLinks(data, linksPerParticle, maxLines) {
  const n = data.count;
  const t = data.attributes.target;
  const maxDist = data.spacing * NETWORK_LOOK.maxLinkDistance;
  const minDist = data.spacing * NETWORK_LOOK.minLinkDistance;
  const maxDist2 = maxDist * maxDist;
  const minDist2 = minDist * minDist;
  const cell = maxDist;

  // Grid hashing (counting sort into cells)
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = t[i * 3], y = t[i * 3 + 1], z = t[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const gx = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
  const gy = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const gz = Math.max(1, Math.ceil((maxZ - minZ) / cell) + 1);
  const cellOf = new Int32Array(n);
  const cellStart = new Int32Array(gx * gy * gz + 1);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor((t[i * 3] - minX) / cell);
    const cy = Math.floor((t[i * 3 + 1] - minY) / cell);
    const cz = Math.floor((t[i * 3 + 2] - minZ) / cell);
    const c = (cz * gy + cy) * gx + cx;
    cellOf[i] = c;
    cellStart[c + 1]++;
  }
  for (let c = 0; c < gx * gy * gz; c++) cellStart[c + 1] += cellStart[c];
  const fill = cellStart.slice(0, -1);
  const sorted = new Int32Array(n);
  for (let i = 0; i < n; i++) sorted[fill[cellOf[i]]++] = i;

  const degree = new Uint8Array(n);
  const seen = new Set();
  const pairs = [];
  const k = linksPerParticle;
  const bestIdx = new Int32Array(k);
  const bestD = new Float64Array(k);

  for (let i = 0; i < n && pairs.length / 2 < maxLines; i++) {
    if (degree[i] >= k) continue;
    const xi = t[i * 3], yi = t[i * 3 + 1], zi = t[i * 3 + 2];
    const c = cellOf[i];
    const cx = c % gx;
    const cy = Math.floor(c / gx) % gy;
    const cz = Math.floor(c / (gx * gy));
    let found = 0;
    bestD.fill(Infinity);

    for (let dz = -1; dz <= 1; dz++) {
      const zz = cz + dz; if (zz < 0 || zz >= gz) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = cy + dy; if (yy < 0 || yy >= gy) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = cx + dx; if (xx < 0 || xx >= gx) continue;
          const cc = (zz * gy + yy) * gx + xx;
          for (let s = cellStart[cc]; s < cellStart[cc + 1]; s++) {
            const j = sorted[s];
            if (j === i || degree[j] >= k + 1) continue;
            const ex = t[j * 3] - xi, ey = t[j * 3 + 1] - yi, ez = t[j * 3 + 2] - zi;
            const d2 = ex * ex + ey * ey + ez * ez;
            if (d2 > maxDist2 || d2 < minDist2) continue;
            // Insert into small sorted list of the k nearest
            if (d2 < bestD[k - 1]) {
              let p = k - 1;
              while (p > 0 && bestD[p - 1] > d2) {
                bestD[p] = bestD[p - 1]; bestIdx[p] = bestIdx[p - 1]; p--;
              }
              bestD[p] = d2; bestIdx[p] = j;
              if (found < k) found++;
            }
          }
        }
      }
    }

    for (let m = 0; m < found && degree[i] < k; m++) {
      const j = bestIdx[m];
      const a = Math.min(i, j), b = Math.max(i, j);
      const key = a * n + b;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push(a, b);
      degree[i]++;
      degree[j]++;
      if (pairs.length / 2 >= maxLines) break;
    }
  }
  return new Uint32Array(pairs);
}

export class NetworkSystem {
  constructor(data, sharedUniforms, linksPerParticle, maxLines) {
    const pairs = buildLinks(data, linksPerParticle, maxLines);
    const lines = pairs.length / 2;
    const uv = data.attributes.simUv;
    const tg = data.attributes.target;
    const rng = createRandom(lines + 7);

    const position = new Float32Array(lines * 2 * 3);
    const aSimUv = new Float32Array(lines * 2 * 2);
    const aOtherUv = new Float32Array(lines * 2 * 2);
    const aLinkSeed = new Float32Array(lines * 2);

    for (let l = 0; l < lines; l++) {
      const a = pairs[l * 2];
      const b = pairs[l * 2 + 1];
      const seed = rng.next();
      for (let e = 0; e < 2; e++) {
        const own = e === 0 ? a : b;
        const other = e === 0 ? b : a;
        const v = l * 2 + e;
        position[v * 3] = tg[own * 3];
        position[v * 3 + 1] = tg[own * 3 + 1];
        position[v * 3 + 2] = tg[own * 3 + 2];
        aSimUv[v * 2] = uv[own * 2];
        aSimUv[v * 2 + 1] = uv[own * 2 + 1];
        aOtherUv[v * 2] = uv[other * 2];
        aOtherUv[v * 2 + 1] = uv[other * 2 + 1];
        aLinkSeed[v] = seed;
      }
    }

    const geometry = new BufferGeometry();
    // position is only used for bounds; real positions come from the shader
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('aSimUv', new BufferAttribute(aSimUv, 2));
    geometry.setAttribute('aOtherUv', new BufferAttribute(aOtherUv, 2));
    geometry.setAttribute('aLinkSeed', new BufferAttribute(aLinkSeed, 1));

    this.uniforms = Object.assign({}, sharedUniforms, {
      tTarget: { value: data.textures.target },
      tScatter: { value: data.textures.scatter },
      tAttrib: { value: data.textures.attrib },
      tDisp: { value: null },
      uStretchStart: { value: NETWORK_LOOK.stretchFadeStart },
      uStretchEnd: { value: NETWORK_LOOK.stretchFadeEnd },
      uCamDist: { value: 30 },
      uColorA: { value: hexToRgb(PALETTE.lineA) },
      uColorB: { value: hexToRgb(PALETTE.lineB) },
      uMaxOpacity: { value: NETWORK_LOOK.maxOpacity },
      uNetFade: { value: 1 },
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

    this.lineCount = lines;
    this.geometry = geometry;
    this.material = material;
    this.lines = new LineSegments(geometry, material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 1;
  }

  setView({ camDist }) {
    this.uniforms.uCamDist.value = camDist;
  }

  setFade(value) {
    this.uniforms.uNetFade.value = value;
  }

  setDisplacement(texture) {
    this.uniforms.tDisp.value = texture;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
