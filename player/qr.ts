// A QR code for a short address: bytes, error correction M, versions 1 to 10 (ISO/IEC 18004).

/** For each version: correction bytes in a block, then the data bytes of each block. */
const blocksOf: readonly (readonly [number, readonly number[]])[] = [
  [10, [16]],
  [16, [28]],
  [26, [44]],
  [18, [32, 32]],
  [24, [43, 43]],
  [16, [27, 27, 27, 27]],
  [18, [31, 31, 31, 31]],
  [22, [38, 38, 39, 39]],
  [22, [36, 36, 36, 37, 37]],
  [26, [43, 43, 43, 43, 44]],
];
const alignment: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const exp: number[] = [];
const log: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = x;
  log[x] = i;
  x = x << 1 ^ (x & 128 ? 0x11d : 0);
}
const times = (a: number, b: number) => a && b ? exp[(log[a] + log[b]) % 255] : 0;

/** The Reed-Solomon bytes of a block. */
function correction(data: readonly number[], count: number) {
  let factor = [1];
  for (let i = 0; i < count; i++) {
    const next = [...factor, 0];
    factor.forEach((value, at) => next[at + 1] ^= times(value, exp[i]));
    factor = next;
  }
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    if (lead) factor.forEach((value, at) => rest[i + at] ^= times(value, lead));
  }
  return rest.slice(data.length);
}

function dataBytes(bytes: readonly number[], version: number, room: number) {
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push(value >> i & 1);
  };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((byte) => put(byte, 8));
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  }
  for (let i = 0; out.length < room; i++) out.push(i % 2 ? 0x11 : 0xec);
  return out;
}

const masks: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
];

/** The bits that say which mask is used, or which version it is, with their own correction. */
function guarded(value: number, length: number, factor: number) {
  let rest = value << length;
  for (let i = 31 - Math.clz32(rest); i >= length; i = 31 - Math.clz32(rest)) {
    rest ^= factor << (i - length);
    if (!rest) break;
  }
  return value << length | rest;
}

/** How hard a pattern is to read: long runs, full squares, false corners, too much of one color. */
function penalty(grid: readonly (readonly boolean[])[]) {
  const size = grid.length;
  let sum = 0;
  let dark = 0;
  for (const turned of [false, true]) {
    for (let a = 0; a < size; a++) {
      let run = 0;
      let line = "";
      for (let b = 0; b < size; b++) {
        const on = turned ? grid[b][a] : grid[a][b];
        line += on ? "1" : "0";
        run = b && line[b - 1] === line[b] ? run + 1 : 1;
        if (run === 5) sum += 3;
        else if (run > 5) sum++;
        if (!turned && on) dark++;
        if (!turned && a && b) {
          if (
            grid[a][b] === grid[a - 1][b] && grid[a][b] === grid[a][b - 1] &&
            grid[a][b] === grid[a - 1][b - 1]
          ) sum += 3;
        }
      }
      for (let b = 0; b + 11 <= size; b++) {
        const part = line.slice(b, b + 11);
        if (part === "10111010000" || part === "00001011101") sum += 40;
      }
    }
  }
  return sum + Math.floor(Math.abs(dark * 20 / (size * size) - 10)) * 10;
}

/** The dark squares, row by row. Nothing when the text is longer than 213 bytes. */
export function qrCode(text: string): boolean[][] | undefined {
  const bytes = [...new TextEncoder().encode(text)];
  const version =
    blocksOf.findIndex(([, sizes], i) =>
      sizes.reduce((a, b) => a + b) - (i < 9 ? 2 : 3) >= bytes.length
    ) + 1;
  if (!version) return;
  const [count, sizes] = blocksOf[version - 1];
  const data = dataBytes(bytes, version, sizes.reduce((a, b) => a + b));
  let from = 0;
  const blocks = sizes.map((length) => data.slice(from, from += length));
  const words: number[] = [];
  for (let i = 0; i < Math.max(...sizes); i++) {
    for (const block of blocks) if (i < block.length) words.push(block[i]);
  }
  const checks = blocks.map((block) => correction(block, count));
  for (let i = 0; i < count; i++) for (const check of checks) words.push(check[i]);

  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y][x] = on;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const spots = alignment[version - 1];
  const last = spots.length - 1;
  spots.forEach((cy, i) =>
    spots.forEach((cx, j) => {
      if (!i && !j || !i && j === last || i === last && !j) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    })
  );
  const format = (mask: number) => {
    // Correction M has the number 0, so only the mask counts.
    const bits = guarded(mask, 10, 0x537) ^ 0x5412;
    const on = (i: number) => (bits >> i & 1) === 1;
    for (let i = 0; i < 6; i++) set(8, i, on(i));
    set(8, 7, on(6));
    set(8, 8, on(7));
    set(7, 8, on(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, on(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, on(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, on(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version > 6) {
    const bits = guarded(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const on = (bits >> i & 1) === 1;
      const a = size - 11 + i % 3;
      const b = Math.floor(i / 3);
      set(a, b, on);
      set(b, a, on);
    }
  }
  let bit = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    const up = (right + 1 & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = up ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue;
        grid[y][x] = (words[bit >> 3] >> (7 - (bit & 7)) & 1) === 1;
        bit++;
      }
    }
  }
  const masked = masks.map((mask, number) => {
    format(number);
    return grid.map((line, y) => line.map((on, x) => fixed[y][x] ? on : on !== mask(x, y)));
  });
  return masked.reduce((best, next) => penalty(next) < penalty(best) ? next : best);
}
