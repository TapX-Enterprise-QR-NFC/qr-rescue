// Copyright (c) 2026 TapX. MIT licensed. See ../LICENSE.
// This file solves missing BITS, rather than inventing payload characters.
import QRCode from 'qrcode';
import { BLOCKS, EC_WORDS } from './tables.mjs';

const levels = ['L', 'M', 'Q', 'H'];
const exp = new Uint8Array(512), log = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = x; log[x] = i;
  x <<= 1; if (x & 256) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
const mul = (a, b) => a && b ? exp[log[a] + log[b]] : 0;
const alpha = power => exp[((power % 255) + 255) % 255];
const templates = new Map();

function template(version, level, mask) {
  const key = `${version}-${level}-${mask}`;
  if (!templates.has(key)) {
    // A placeholder supplies only the standard's functional modules/reservations.
    // Its data is NEVER used as recovered data.
    const { modules } = QRCode.create('X', { version, errorCorrectionLevel: level, maskPattern: mask });
    templates.set(key, modules);
    if (templates.size > 160) templates.delete(templates.keys().next().value);
  }
  return templates.get(key);
}

export function dataCoordinates(version) {
  const { size, reservedBit } = template(version, 'L', 0), points = [];
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let t = 0; t < size; t++) {
      const row = upward ? size - 1 - t : t;
      for (let offset = 0; offset < 2; offset++) {
        const index = row * size + right - offset;
        if (!reservedBit[index]) points.push(index);
      }
    }
    upward = !upward;
  }
  return points;
}

function maskAt(mask, row, col) {
  const p = row * col;
  return [() => (row + col) % 2 === 0, () => row % 2 === 0, () => col % 3 === 0,
    () => (row + col) % 3 === 0, () => (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0,
    () => p % 2 + p % 3 === 0, () => (p % 2 + p % 3) % 2 === 0,
    () => ((row + col) % 2 + p % 3) % 2 === 0][mask]();
}

function formatCoordinates(size) {
  const a = [], b = [];
  for (let i = 0; i < 15; i++) {
    a.push((i < 6 ? i : i < 8 ? i + 1 : size - 15 + i) * size + 8);
    b.push(8 * size + (i < 8 ? size - i - 1 : i === 8 ? 7 : 14 - i));
  }
  return [a, b];
}

function formatCompatible(grid, target) {
  // QR format BCH distance is 7: 2*errors + erasures < 7 is a bounded decode.
  // Require at least one copy to meet that bound; do not brute-force missing metadata.
  const copies = formatCoordinates(target.size);
  if (copies.some(copy => {
    let errors = 0, missing = 0;
    for (const p of copy) grid[p] === null ? missing++ : errors += Number(grid[p] !== target.data[p]);
    return 2 * errors + missing < 7;
  })) return true;
  // Combine the redundant copies when a tear crosses their shared corner.
  // Conflicting observed copies count as an error, never a majority guess.
  let errors = 0, missing = 0;
  for (let i = 0; i < 15; i++) {
    const observed = copies.map(copy => grid[copy[i]]).filter(v => v !== null);
    if (!observed.length) missing++;
    else if (observed.some(v => v !== target.data[copies[0][i]])) errors++;
  }
  return 2 * errors + missing < 7;
}

function blockIndices(total, count, ec) {
  const short = Math.floor(total / count), shortCount = count - total % count;
  const blocks = Array.from({ length: count }, (_, b) => new Array(short + Number(b >= shortCount)));
  let k = 0;
  for (let p = 0; p < short - ec + 1; p++) for (const block of blocks) {
    if (p < block.length - ec) block[p] = k++;
  }
  for (let p = 0; p < ec; p++) for (const block of blocks) block[block.length - ec + p] = k++;
  if (k !== total) throw new Error('Invalid block layout');
  return blocks;
}

/** Solve A*x=b over GF(2). Full column rank and consistency are mandatory. */
function solveBinary(equations, variables) {
  const stride = Math.ceil((variables + 1) / 32), rows = equations;
  let rank = 0;
  const pivots = [];
  for (let col = 0; col < variables; col++) {
    const word = col >>> 5, bit = 1 << (col & 31);
    let pivot = rank;
    while (pivot < rows.length && !(rows[pivot][word] & bit)) pivot++;
    if (pivot === rows.length) continue;
    [rows[rank], rows[pivot]] = [rows[pivot], rows[rank]];
    for (let r = 0; r < rows.length; r++) if (r !== rank && (rows[r][word] & bit)) {
      for (let w = word; w < stride; w++) rows[r][w] ^= rows[rank][w];
    }
    pivots.push(col); rank++;
  }
  const rhsWord = variables >>> 5, rhsBit = 1 << (variables & 31);
  for (let r = rank; r < rows.length; r++) if (rows[r][rhsWord] & rhsBit) return { kind: 'inconsistent', rank };
  if (rank !== variables) return { kind: 'underdetermined', rank };
  const values = new Uint8Array(variables);
  for (let r = 0; r < rank; r++) values[pivots[r]] = Number(Boolean(rows[r][rhsWord] & rhsBit));
  return { kind: 'unique', rank, values };
}

function solveBlock(bytes, unknownBits, ec) {
  const variables = unknownBits.length;
  if (variables > ec * 8) return { kind: 'underdetermined', rank: null };
  const stride = Math.ceil((variables + 1) / 32), rows = [];
  for (let j = 0; j < ec; j++) {
    let syndrome = 0;
    for (let p = 0; p < bytes.length; p++) syndrome ^= mul(bytes[p], alpha(j * (bytes.length - 1 - p)));
    const coefficients = unknownBits.map(({ p, bit }) => mul(1 << bit, alpha(j * (bytes.length - 1 - p))));
    for (let out = 0; out < 8; out++) {
      const row = new Uint32Array(stride);
      for (let col = 0; col < variables; col++) if ((coefficients[col] >>> out) & 1) row[col >>> 5] |= 1 << (col & 31);
      if ((syndrome >>> out) & 1) row[variables >>> 5] |= 1 << (variables & 31);
      rows.push(row);
    }
  }
  const result = solveBinary(rows, variables);
  if (result.kind !== 'unique') return result;
  const repaired = Uint8Array.from(bytes);
  unknownBits.forEach(({ p, bit }, i) => { if (result.values[i]) repaired[p] |= 1 << bit; });
  // Recompute every syndrome independently of the row-reduced equations.
  for (let j = 0; j < ec; j++) {
    let s = 0;
    for (let p = 0; p < repaired.length; p++) s ^= mul(repaired[p], alpha(j * (repaired.length - 1 - p)));
    if (s !== 0) return { kind: 'inconsistent', rank: result.rank };
  }
  return { kind: 'unique', rank: result.rank, bytes: repaired };
}

/**
 * Model 2 versions 1–40. Each cell is 0 (light), 1 (dark), or null (missing).
 * A unique result is conditional on correct geometry and trustworthy unmarked bits.
 * It is NOT proof of authenticity or integrity against deliberate substitution.
 */
export function repairGrid(grid, size) {
  const version = (size - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 40 || grid.length !== size * size ||
      grid.some(x => x !== null && x !== 0 && x !== 1)) throw new Error('Provide a valid Model 2 grid of 0, 1 and null cells.');
  const coordinates = dataCoordinates(version), total = Math.floor(coordinates.length / 8);
  const solutions = [], rejected = { metadata: 0, capacity: 0, inconsistent: 0 };
  for (let li = 0; li < 4; li++) for (let mask = 0; mask < 8; mask++) {
    const level = levels[li], target = template(version, level, mask);
    if (!formatCompatible(grid, target)) { rejected.metadata++; continue; }
    const count = BLOCKS[(version - 1) * 4 + li], ec = EC_WORDS[(version - 1) * 4 + li] / count;
    const bytes = new Uint8Array(total), unknownByByte = Array.from({ length: total }, () => []);
    for (let i = 0; i < total * 8; i++) {
      const index = coordinates[i], bit = 7 - (i % 8), byte = i >>> 3;
      if (grid[index] === null) unknownByByte[byte].push(bit);
      else bytes[byte] |= (grid[index] ^ Number(maskAt(mask, Math.floor(index / size), index % size))) << bit;
    }
    const blocks = blockIndices(total, count, ec), proofs = [];
    let failed = false;
    for (let b = 0; b < blocks.length; b++) {
      const indices = blocks[b], local = Uint8Array.from(indices.map(i => bytes[i])), unknown = [];
      indices.forEach((global, p) => unknownByByte[global].forEach(bit => unknown.push({ p, bit })));
      const result = solveBlock(local, unknown, ec);
      if (result.kind !== 'unique') {
        rejected[result.kind === 'underdetermined' ? 'capacity' : 'inconsistent']++; failed = true; break;
      }
      indices.forEach((global, p) => { bytes[global] = result.bytes[p]; });
      proofs.push({ block: b + 1, missingBits: unknown.length, rank: result.rank, parityEquations: ec * 8, parityPassed: true });
    }
    if (failed) continue;
    const matrix = Uint8Array.from(target.data);
    // Replace EVERY placeholder data/remainder module with observed/recovered data.
    for (let i = 0; i < coordinates.length; i++) {
      const index = coordinates[i], unmasked = i < total * 8 ? (bytes[i >>> 3] >>> (7 - i % 8)) & 1 : 0;
      matrix[index] = unmasked ^ Number(maskAt(mask, Math.floor(index / size), index % size));
    }
    let knownDataBits = 0, missingDataBits = 0, restoredStructure = 0;
    for (let i = 0; i < size * size; i++) if (target.reservedBit[i] && grid[i] !== matrix[i]) restoredStructure++;
    for (let i = 0; i < total * 8; i++) {
      const index = coordinates[i];
      if (grid[index] === null) missingDataBits++;
      else {
        knownDataBits++;
        if (matrix[index] !== grid[index]) throw new Error('Evidence preservation failure');
      }
    }
    solutions.push({ kind: 'recovered', version, level, mask, size, matrix, proofs, knownDataBits, missingDataBits, restoredStructure });
    if (solutions.length > 1) return { kind: 'ambiguous', reason: 'More than one valid metadata/codeword solution. No repair exported.', rejected };
  }
  if (!solutions.length) return { kind: 'insufficient', reason: rejected.metadata === 32 ?
    'Neither format-information copy has enough reliable bits. Mark damage accurately or supply a clearer photo.' :
    'No unique parity-consistent solution. Check the grid alignment, version and damage mask; a clearer image may be necessary.', rejected };
  return solutions[0];
}

export function renderPixels(matrix, size, scale = 8, margin = 4) {
  const width = (size + margin * 2) * scale, data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (matrix[row * size + col]) {
    for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
      const p = (((row + margin) * scale + y) * width + (col + margin) * scale + x) * 4;
      data[p] = data[p + 1] = data[p + 2] = 0;
    }
  }
  return { data, width, height: width };
}

export function svgFromMatrix(matrix, size) {
  const cells = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (matrix[y * size + x]) cells.push(`M${x + 4} ${y + 4}h1v1h-1z`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 8} ${size + 8}" width="1024" height="1024" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="black" d="${cells.join('')}"/></svg>`;
}
