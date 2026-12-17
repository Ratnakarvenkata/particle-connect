/**
 * Samples a rendered DOM heading into particle targets.
 *
 * Word positions come from the live layout (Range client rects), so the samples
 * line up with the real text at any screen size, including line wrapping and
 * the gradient-highlighted <em>. Coordinates are CSS pixels relative to the
 * heading's top-left corner.
 *
 * @returns {{ x: Float32Array, y: Float32Array, order: Float32Array, count: number }}
 *   order: 0..1 writing order (line by line, left to right)
 */
export function sampleHeading(heading, maxCount, rng) {
  const box = heading.getBoundingClientRect();
  const W = Math.ceil(box.width);
  const H = Math.ceil(box.height);
  if (W < 4 || H < 4) return { x: new Float32Array(0), y: new Float32Array(0), order: new Float32Array(0), count: 0 };

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';

  // Draw every word where the browser actually placed it
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lineTops = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const style = getComputedStyle(node.parentElement);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const metrics = ctx.measureText('Hg');
    const text = node.textContent;
    const re = /\S+/g;
    let m;
    while ((m = re.exec(text))) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const r = range.getClientRects()[0];
      if (!r) continue;
      const top = r.top - box.top;
      ctx.fillText(m[0], r.left - box.left, top + metrics.fontBoundingBoxAscent);
      if (!lineTops.some((t) => Math.abs(t - top) < r.height * 0.5)) lineTops.push(top);
    }
  }
  lineTops.sort((a, b) => a - b);

  const data = ctx.getImageData(0, 0, W, H).data;
  let area = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 128) area++;
  if (area === 0) return { x: new Float32Array(0), y: new Float32Array(0), order: new Float32Array(0), count: 0 };

  // Jittered grid, spacing chosen so letters stay readable but not over-dense
  const step = Math.max(2.4, Math.sqrt(area / maxCount));
  const xs = [];
  const ys = [];
  for (let gy = 0; gy < H; gy += step) {
    for (let gx = 0; gx < W; gx += step) {
      const sx = gx + rng.next() * step;
      const sy = gy + rng.next() * step;
      if (data[((sy | 0) * W + (sx | 0)) * 4 + 3] > 128) {
        xs.push(sx);
        ys.push(sy);
      }
    }
  }

  const n = Math.min(maxCount, xs.length);
  const idx = rng.shuffle(Array.from(xs.keys())).slice(0, n);
  const lines = Math.max(1, lineTops.length);
  const out = { x: new Float32Array(n), y: new Float32Array(n), order: new Float32Array(n), count: n };
  for (let i = 0; i < n; i++) {
    const k = idx[i];
    out.x[i] = xs[k];
    out.y[i] = ys[k];
    // Which line is this sample on? (nearest line top above it)
    let line = 0;
    for (let l = 0; l < lineTops.length; l++) if (ys[k] >= lineTops[l] - 2) line = l;
    // Line by line, left to right, with a little jitter so the "pen" isn't a hard edge
    out.order[i] = Math.min(1, (line + xs[k] / W) / lines + (rng.next() - 0.5) * 0.02);
  }
  return out;
}
