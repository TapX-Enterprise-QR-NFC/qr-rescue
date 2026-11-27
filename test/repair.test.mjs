import { test } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { repairGrid, dataCoordinates, renderPixels } from '../src/repair.mjs';
import { sampleGrid, luminance, transformed } from '../src/image.mjs';

for (const version of [1, 2, 4, 7, 10, 20, 32, 40]) for (const level of ['L', 'M', 'Q', 'H']) {
  test(`exact matrix and erased data: version ${version}, ${level}`, () => {
    const qr = QRCode.create('TAPX', { version, errorCorrectionLevel: level, maskPattern: version % 8 });
    const { data, size } = qr.modules, grid = Array.from(data), coords = dataCoordinates(version);
    // Reproducible sparse loss across codeword/block positions.
    for (let i = 3; i < coords.length; i += 13) grid[coords[i]] = null;
    const result = repairGrid(grid, size);
    assert.equal(result.kind, 'recovered');
    assert.deepEqual(result.matrix, data);
    assert.equal(result.level, level);
    assert.ok(result.proofs.every(p => p.parityPassed && p.rank === p.missingBits));
  });
}

test('a missing finder is restored structurally; payload stays exact', () => {
  const qr = QRCode.create('https://tapx.pk/', { errorCorrectionLevel: 'H', version: 4 });
  const { data, size } = qr.modules, grid = Array.from(data);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) grid[y * size + x] = null;
  const result = repairGrid(grid, size);
  assert.equal(result.kind, 'recovered'); assert.deepEqual(result.matrix, data);
  const image = renderPixels(result.matrix, size);
  assert.equal(jsQR(image.data, image.width, image.height)?.data, 'https://tapx.pk/');
});

test('half the data missing may recover at H when the exact erasure positions are known', () => {
  const qr = QRCode.create('TAPX', { version: 1, errorCorrectionLevel: 'H' });
  const { data, size } = qr.modules, grid = Array.from(data), coords = dataCoordinates(1);
  for (let i = 0; i < 104; i++) grid[coords[i]] = null;
  const result = repairGrid(grid, size);
  assert.equal(result.kind, 'recovered'); assert.deepEqual(result.matrix, data);
});

test('all data erased is refused; never fills with the template payload', () => {
  const qr = QRCode.create('SECRET', { errorCorrectionLevel: 'H' });
  const { data, size } = qr.modules, grid = Array.from(data);
  for (const p of dataCoordinates((size - 17) / 4)) grid[p] = null;
  assert.equal(repairGrid(grid, size).kind, 'insufficient');
});

test('unknown data beyond capacity is refused', () => {
  const qr = QRCode.create('TAPX', { version: 1, errorCorrectionLevel: 'L' });
  const { data, size } = qr.modules, grid = Array.from(data), coords = dataCoordinates(1);
  for (let i = 0; i < 100; i++) grid[coords[i]] = null;
  assert.equal(repairGrid(grid, size).kind, 'insufficient');
});

test('an incorrect unmarked data bit causes a parity failure', () => {
  const qr = QRCode.create('TAPX', { version: 2, errorCorrectionLevel: 'H' });
  const { data, size } = qr.modules, grid = Array.from(data), coords = dataCoordinates(2);
  grid[coords[10]] ^= 1;
  assert.equal(repairGrid(grid, size).kind, 'insufficient');
});

test('completely missing format metadata is refused', () => {
  const qr = QRCode.create('TAPX'), { data, size } = qr.modules, grid = Array.from(data);
  for (let i = 0; i < size; i++) { grid[8 * size + i] = null; grid[i * size + 8] = null; }
  assert.equal(repairGrid(grid, size).kind, 'insufficient');
});

test('no-input and invalid grids are rejected', () => {
  assert.throws(() => repairGrid([], 0));
  assert.throws(() => repairGrid(new Array(21 * 21).fill(2), 21));
});

for (const version of [1, 5, 7, 11]) for (let mask = 0; mask < 8; mask++) test(`mask ${mask}, version ${version}, mixed-block parity`, () => {
  const qr = QRCode.create('TAPX', { version, errorCorrectionLevel: 'H', maskPattern: mask });
  const { data, size } = qr.modules, grid = Array.from(data), coords = dataCoordinates(version);
  for (let i = 8; i < coords.length; i += 19) grid[coords[i]] = null;
  const result = repairGrid(grid, size);
  assert.equal(result.kind, 'recovered'); assert.deepEqual(result.matrix, data);
});

test('photo sampling plus marked finder damage reconstructs the complete symbol', () => {
  const qr = QRCode.create('https://tapx.pk/', { version: 4, errorCorrectionLevel: 'H' });
  const { data, size } = qr.modules, image = renderPixels(data, size, 12), cut = { x: 48, y: 48, w: 108, h: 108 };
  for (let y = 48; y < 156; y++) for (let x = 48; x < 156; x++) {
    const p = (y * image.width + x) * 4; image.data[p] = image.data[p + 1] = image.data[p + 2] = 255;
  }
  assert.equal(jsQR(image.data, image.width, image.height), null);
  const corners = [{ x: 48, y: 48 }, { x: 444, y: 48 }, { x: 444, y: 444 }, { x: 48, y: 444 }];
  const grid = sampleGrid(image, corners, size, 127, [cut]), result = repairGrid(grid, size);
  assert.equal(result.kind, 'recovered'); assert.deepEqual(result.matrix, data);
  assert.ok(luminance(image).threshold > 0);
});

test('crossed and degenerate image corners are refused', () => {
  const image = renderPixels(new Uint8Array(441), 21);
  assert.throws(() => sampleGrid(image, Array(4).fill({ x: 1, y: 1 }), 21, 127));
});

test('projective photo sampling preserves a skewed QR without affine shortcuts', () => {
  const qr = QRCode.create('PHOTO', { version: 3, errorCorrectionLevel: 'H' }), { data, size } = qr.modules;
  const width = 360, height = 340, pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const project = (u, v) => ({ x: (320 * u + 30 * v + 24) / (1 + .2 * u + .1 * v), y: (15 * u + 300 * v + 20) / (1 + .2 * u + .1 * v) });
  // An independently written inverse camera projection paints the photograph.
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const a = 320 - .2 * x, b = 30 - .1 * x, c = 15 - .2 * y, d = 300 - .1 * y, determinant = a * d - b * c;
    const u = ((x - 24) * d - b * (y - 20)) / determinant, v = (a * (y - 20) - (x - 24) * c) / determinant;
    if (u >= 0 && u < 1 && v >= 0 && v < 1 && data[Math.floor(v * size) * size + Math.floor(u * size)]) {
      const p = (y * width + x) * 4; pixels[p] = pixels[p + 1] = pixels[p + 2] = 0;
    }
  }
  const grid = sampleGrid({ data: pixels, width, height }, [project(0, 0), project(1, 0), project(1, 1), project(0, 1)], size, 127);
  assert.deepEqual(grid, Array.from(data));
  assert.equal(repairGrid(grid, size).kind, 'recovered');
});

test('deterministic contrast stretch recovers a faded synthetic QR', () => {
  const qr = QRCode.create('FADED'), { data, size } = qr.modules, image = renderPixels(data, size);
  for (let i = 0; i < image.data.length; i += 4) for (let c = 0; c < 3; c++) image.data[i + c] = 180 + image.data[i + c] * .08;
  assert.equal(jsQR(image.data, image.width, image.height), null);
  const enhanced = transformed(image, 'stretch', luminance(image).threshold);
  assert.equal(jsQR(enhanced.data, enhanced.width, enhanced.height)?.data, 'FADED');
});
