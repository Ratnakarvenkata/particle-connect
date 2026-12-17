import { SAMPLING } from '../config.js';

/**
 * Renders the word into an offscreen canvas and returns jittered sample points
 * inside the glyph mask, already mapped to world units.
 *
 * @returns {{ points: Float32Array, edge: Uint8Array, count: number,
 *             wordHeight: number, spacing: number }}
 *   points: x,y per sample (world units, word centred on origin)
 *   edge: 1 when the sample lies near a glyph edge
 *   spacing: mean distance between neighbouring samples (world units)
 */
export function sampleTypography({ text, fontFamily, fontWeight, count, worldWidth, rng }) {
  const fontSize = SAMPLING.fontSizePx;
  const font = `${fontWeight} ${fontSize}px "${fontFamily}"`;
  const tracking = fontSize * SAMPLING.trackingEm;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = font;

  // Measure each glyph so we can add tracking (letter spacing) manually.
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const textWidth = widths.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);

  const pad = Math.ceil(fontSize * 0.2);
  canvas.width = Math.ceil(textWidth + pad * 2);
  canvas.height = Math.ceil(fontSize * 1.4);

  ctx.font = font; // resizing resets context state
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  let x = pad;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], x, canvas.height / 2);
    x += widths[i] + tracking;
  }

  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  const threshold = SAMPLING.alphaThreshold;
  const inside = (px, py) => {
    const ix = px | 0;
    const iy = py | 0;
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return false;
    return data[(iy * w + ix) * 4 + 3] > threshold;
  };

  // Ink area and bounding box (single pass)
  let area = 0;
  let minX = w, maxX = 0, minY = h, maxY = 0;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      if (data[(py * w + px) * 4 + 3] > threshold) {
        area++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  if (area === 0) throw new Error('Typography sampling failed: empty glyph mask (font not loaded?)');

  // Jittered grid: one random sample per cell → no visible rows/columns.
  const step = Math.sqrt(area / count) * 0.97;
  const edgeProbe = step * 0.9;
  const xs = [];
  const ys = [];
  const edges = [];
  for (let gy = minY; gy <= maxY; gy += step) {
    for (let gx = minX; gx <= maxX; gx += step) {
      const sx = gx + rng.next() * step;
      const sy = gy + rng.next() * step;
      if (!inside(sx, sy)) continue;
      const isEdge =
        !inside(sx + edgeProbe, sy) || !inside(sx - edgeProbe, sy) ||
        !inside(sx, sy + edgeProbe) || !inside(sx, sy - edgeProbe);
      xs.push(sx);
      ys.push(sy);
      edges.push(isEdge ? 1 : 0);
    }
  }

  // Shuffle (seeded) and cap to the requested count.
  const order = rng.shuffle(Array.from(xs.keys()));
  const n = Math.min(count, order.length);

  const inkW = maxX - minX + 1;
  const inkH = maxY - minY + 1;
  const scale = worldWidth / inkW;
  const cx = minX + inkW / 2;
  const cy = minY + inkH / 2;

  const points = new Float32Array(n * 2);
  const edge = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = order[i];
    points[i * 2] = (xs[k] - cx) * scale;
    points[i * 2 + 1] = -(ys[k] - cy) * scale; // canvas y down → world y up
    edge[i] = edges[k];
  }

  return {
    points,
    edge,
    count: n,
    wordHeight: inkH * scale,
    spacing: Math.sqrt((area * scale * scale) / n),
  };
}
