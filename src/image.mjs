// Copyright (c) 2026 TapX. MIT licensed.
export function luminance(pixels) {
  const gray = new Uint8Array(pixels.width * pixels.height), histogram = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4, a = pixels.data[p + 3] / 255;
    gray[i] = Math.round((.299 * pixels.data[p] + .587 * pixels.data[p + 1] + .114 * pixels.data[p + 2]) * a + 255 * (1 - a));
    histogram[gray[i]]++;
  }
  let sum = 0, background = 0, weight = 0, best = -1, threshold = 127, previous = 0;
  for (let t = 0; t < 256; t++) sum += t * histogram[t];
  for (let t = 0; t < 255; t++) {
    weight += histogram[t]; background += t * histogram[t];
    if (!weight || weight === gray.length) continue;
    const difference = background / weight - (sum - background) / (gray.length - weight);
    const variance = weight * (gray.length - weight) * difference * difference;
    if (variance > best) { best = variance; previous = threshold = t; }
    else if (variance === best) threshold = Math.round((previous + t) / 2);
  }
  return { gray, threshold };
}

export function transformed(pixels, mode, threshold) {
  const { gray } = luminance(pixels), data = new Uint8ClampedArray(pixels.data.length);
  const histogram = new Uint32Array(256); for (const v of gray) histogram[v]++;
  let low = 0, high = 255, count = 0;
  while (low < 254 && count + histogram[low] < gray.length * .02) count += histogram[low++];
  count = 0; while (high > low + 1 && count + histogram[high] < gray.length * .02) count += histogram[high--];
  for (let i = 0; i < gray.length; i++) {
    const value = mode === 'binary' ? (gray[i] <= threshold ? 0 : 255) : Math.max(0, Math.min(255, (gray[i] - low) * 255 / Math.max(1, high - low)));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value; data[i * 4 + 3] = 255;
  }
  return { ...pixels, data };
}

function homography(corners) {
  const input = [[0, 0], [1, 0], [1, 1], [0, 1]], rows = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = input[i], { x, y } = corners[i];
    rows.push([u, v, 1, 0, 0, 0, -x * u, -x * v, x]);
    rows.push([0, 0, 0, u, v, 1, -y * u, -y * v, y]);
  }
  for (let c = 0; c < 8; c++) {
    let pivot = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
    if (Math.abs(rows[pivot][c]) < 1e-9) throw new Error('Corners form a flat or crossed shape. Select the four outer corners in clockwise order.');
    [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
    const value = rows[c][c]; for (let j = c; j <= 8; j++) rows[c][j] /= value;
    for (let r = 0; r < 8; r++) if (r !== c) {
      const factor = rows[r][c]; for (let j = c; j <= 8; j++) rows[r][j] -= factor * rows[c][j];
    }
  }
  return rows.map(row => row[8]);
}

export function sampleGrid(pixels, corners, size, threshold, rectangles = [], inverted = false) {
  if (corners.length !== 4 || !corners.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) throw new Error('Select all four QR corners.');
  const crosses = corners.map((p, i) => {
    const q = corners[(i + 1) % 4], r = corners[(i + 2) % 4];
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
  });
  if (!crosses.every(v => v > 1)) throw new Error('Use top-left, top-right, bottom-right, bottom-left corners, with a visible area between them.');
  const h = homography(corners), { gray } = luminance(pixels), grid = [];
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    let sum = 0, unknown = false;
    // Nine centre samples avoid overreacting to one compressed or scratched pixel.
    for (const dy of [-.17, 0, .17]) for (const dx of [-.17, 0, .17]) {
      const u = (col + .5 + dx) / size, v = (row + .5 + dy) / size, denominator = h[6] * u + h[7] * v + 1;
      const x = (h[0] * u + h[1] * v + h[2]) / denominator, y = (h[3] * u + h[4] * v + h[5]) / denominator;
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= pixels.width || y >= pixels.height ||
          rectangles.some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) unknown = true;
      else sum += gray[Math.min(pixels.height - 1, Math.floor(y)) * pixels.width + Math.min(pixels.width - 1, Math.floor(x))];
    }
    grid.push(unknown ? null : Number(sum / 9 <= threshold) ^ Number(inverted));
  }
  return grid;
}
