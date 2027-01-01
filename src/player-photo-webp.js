'use strict';

// WebP decode for Player of the Month photos. VP8L is decoded in JS.
// Lossy VP8 uses ffmpeg when that binary is on PATH (this VM has it); the
// stored file is always a re-encoded JPEG, so metadata never survives.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

class LsbBits {
  constructor(buf) { this.buf = buf; this.bit = 0; }
  read(n) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const b = this.buf[this.bit >> 3];
      if (b === undefined) throw new Error('webp-bits');
      v |= ((b >> (this.bit & 7)) & 1) << i;
      this.bit++;
    }
    return v;
  }
}

function buildCanon(lengths) {
  const max = Math.max(0, ...lengths);
  const blCount = new Array(max + 1).fill(0);
  for (const len of lengths) if (len) blCount[len]++;
  const next = new Array(max + 1).fill(0);
  let code = 0;
  for (let bits = 1; bits <= max; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    next[bits] = code;
  }
  const table = Array.from({ length: max + 1 }, () => new Map());
  for (let sym = 0; sym < lengths.length; sym++) {
    const len = lengths[sym];
    if (!len) continue;
    table[len].set(next[len], sym);
    next[len]++;
  }
  return { table, max };
}

function readCanon(br, huff) {
  if (!huff || !huff.max) return 0;
  let code = 0;
  for (let len = 1; len <= huff.max; len++) {
    code = (code << 1) | br.read(1);
    if (huff.table[len].has(code)) return huff.table[len].get(code);
  }
  throw new Error('webp-huff');
}

const CL_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function readHuffman(br, alphabet) {
  const lengths = new Array(alphabet).fill(0);
  if (br.read(1)) {
    const n = br.read(1) + 1;
    const first8 = br.read(1);
    lengths[br.read(first8 ? 8 : 1)] = 1;
    if (n === 2) lengths[br.read(8)] = 1;
    return buildCanon(lengths);
  }
  const nCodes = br.read(4) + 4;
  const cl = new Array(19).fill(0);
  for (let i = 0; i < nCodes; i++) cl[CL_ORDER[i]] = br.read(3);
  const clHuff = buildCanon(cl);
  let i = 0;
  let prev = 8;
  let maxSymbol = alphabet;
  if (br.read(1)) {
    const nbits = 2 + 2 * br.read(3);
    maxSymbol = 2 + br.read(nbits);
  }
  while (i < alphabet) {
    if (maxSymbol === 0) break;
    maxSymbol--;
    const sym = readCanon(br, clHuff);
    if (sym < 16) {
      lengths[i++] = sym;
      if (sym) prev = sym;
    } else {
      let repeat = 0;
      let fill = 0;
      if (sym === 16) { repeat = br.read(2) + 3; fill = prev; }
      else if (sym === 17) { repeat = br.read(3) + 3; }
      else { repeat = br.read(7) + 11; }
      while (repeat-- > 0 && i < alphabet) lengths[i++] = fill;
    }
  }
  return buildCanon(lengths);
}

function readHuffmanGroup(br, cacheBits) {
  const green = 256 + 24 + (cacheBits ? (1 << cacheBits) : 0);
  return [
    readHuffman(br, green),
    readHuffman(br, 256),
    readHuffman(br, 256),
    readHuffman(br, 256),
    readHuffman(br, 40),
  ];
}

function prefixEncode(br, prefix) {
  if (prefix < 4) return prefix + 1;
  const extra = (prefix - 2) >> 1;
  const offset = (2 + (prefix & 1)) << extra;
  return offset + br.read(extra) + 1;
}

const DIST = [
  [0, 1], [1, 1], [1, 0], [1, -1], [0, 2], [2, 1], [2, 0], [2, -1], [2, -2], [1, 2], [0, 3], [3, 1], [3, 0], [3, -1], [3, -2], [3, -3],
  [2, 2], [1, 3], [0, 4], [4, 1], [4, 0], [4, -1], [4, -2], [4, -3], [4, -4], [3, 3], [2, 3], [1, 4], [0, 5], [5, 1], [5, 0], [5, -1],
  [5, -2], [5, -3], [5, -4], [5, -5], [4, 4], [3, 4], [2, 4], [1, 5], [0, 6], [6, 1], [6, 0], [6, -1], [6, -2], [6, -3], [6, -4], [6, -5],
  [6, -6], [5, 5], [4, 5], [3, 5], [2, 5], [1, 6], [0, 7], [7, 1], [7, 0], [7, -1], [7, -2], [7, -3], [7, -4], [7, -5], [7, -6], [7, -7],
  [6, 6], [5, 6], [4, 6], [3, 6], [2, 6], [1, 7], [0, 8], [8, 1], [8, 0], [8, -1], [8, -2], [8, -3], [8, -4], [8, -5], [8, -6], [8, -7],
  [8, -8], [7, 7], [6, 7], [5, 7], [4, 7], [3, 7], [2, 7], [1, 8], [0, 9], [9, 1], [9, 0], [9, -1], [9, -2], [9, -3], [9, -4], [9, -5],
  [9, -6], [9, -7], [9, -8], [9, -9], [8, 8], [7, 8], [6, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 9], [0, 10], [10, 1], [10, 0], [10, -1],
  [10, -2], [10, -3], [10, -4], [10, -5], [10, -6], [10, -7], [10, -8], [10, -9], [10, -10], [9, 9], [8, 9], [7, 9], [6, 9], [5, 9], [4, 9], [3, 9],
];

function distMap(code, width) {
  if (code > 120) return code - 120;
  const [dx, dy] = DIST[code - 1] || [0, 1];
  const dist = dy * width + dx;
  return dist < 1 ? 1 : dist;
}

function decodeImageStream(br, width, height, allowMeta) {
  let cacheBits = 0;
  if (br.read(1)) {
    cacheBits = br.read(4);
    if (cacheBits < 1 || cacheBits > 11) throw new Error('webp-cache');
  }
  let huffmanBits = 0;
  let meta = null;
  let metaW = 0;
  if (allowMeta && br.read(1)) {
    huffmanBits = br.read(3) + 2;
    metaW = Math.ceil(width / (1 << huffmanBits));
    const metaH = Math.ceil(height / (1 << huffmanBits));
    meta = decodeImageStream(br, metaW, metaH, false).pixels;
  }
  const nGroups = meta ? (Math.max(...meta.map((p) => (p >> 8) & 0xffff)) + 1) : 1;
  const groups = [];
  for (let i = 0; i < nGroups; i++) groups.push(readHuffmanGroup(br, cacheBits));
  const pixels = new Uint32Array(width * height);
  const cache = cacheBits ? new Uint32Array(1 << cacheBits) : null;
  const cacheShift = cacheBits ? 32 - cacheBits : 0;
  let i = 0;
  while (i < pixels.length) {
    const x = i % width;
    const y = (i / width) | 0;
    let g = 0;
    if (meta) g = (meta[((y >> huffmanBits) * metaW) + (x >> huffmanBits)] >> 8) & 0xffff;
    const hg = groups[g] || groups[0];
    const green = readCanon(br, hg[0]);
    if (green < 256) {
      const red = readCanon(br, hg[1]);
      const blue = readCanon(br, hg[2]);
      const alpha = readCanon(br, hg[3]);
      const pix = ((alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0;
      pixels[i++] = pix;
      if (cache) cache[(0x1e35a7bd * pix >>> cacheShift)] = pix;
    } else if (green < 256 + 24) {
      const len = prefixEncode(br, green - 256);
      const distPrefix = readCanon(br, hg[4]);
      const dist = distMap(prefixEncode(br, distPrefix), width);
      for (let k = 0; k < len; k++) {
        const src = i - dist;
        if (src < 0) throw new Error('webp-lz77');
        const pix = pixels[src];
        pixels[i++] = pix;
        if (cache) cache[(0x1e35a7bd * pix >>> cacheShift)] = pix;
      }
    } else {
      if (!cache) throw new Error('webp-cache-miss');
      const pix = cache[green - 280];
      pixels[i++] = pix;
      cache[(0x1e35a7bd * pix >>> cacheShift)] = pix;
    }
  }
  return { pixels, width, height };
}

function decodeVp8lImage(br, width, height, allowTransforms) {
  const transforms = [];
  if (allowTransforms) {
    while (br.read(1)) {
      const type = br.read(2);
      if (type === 0) {
        const bits = br.read(3) + 2;
        const tw = Math.ceil(width / (1 << bits));
        const th = Math.ceil(height / (1 << bits));
        transforms.push({ type, bits, tw, data: decodeVp8lImage(br, tw, th, false) });
      } else if (type === 1) {
        const bits = br.read(3) + 2;
        const tw = Math.ceil(width / (1 << bits));
        const th = Math.ceil(height / (1 << bits));
        transforms.push({ type, bits, tw, data: decodeVp8lImage(br, tw, th, false) });
      } else if (type === 2) {
        transforms.push({ type });
      } else {
        const n = br.read(8) + 1;
        let bits = 0;
        if (n <= 2) bits = 3;
        else if (n <= 4) bits = 2;
        else if (n <= 16) bits = 1;
        const packed = bits ? Math.ceil(width / (1 << bits)) : width;
        transforms.push({ type, bits, packed, table: decodeVp8lImage(br, n, 1, false) });
        width = packed;
      }
    }
  }
  const decoded = decodeImageStream(br, width, height, true);
  let pixels = decoded.pixels;
  let w = width;
  for (let t = transforms.length - 1; t >= 0; t--) {
    const tr = transforms[t];
    if (tr.type === 3) {
      const outW = tr.bits ? Math.min(tr.packed * (1 << tr.bits), tr.packed << tr.bits) : tr.packed;
      // packed width is current w; original width recovered from packed size.
      const fullW = tr.bits ? (() => {
        // reconstruct original width from packed width and bits, capped later
        return tr.packed * (1 << tr.bits);
      })() : tr.packed;
      const out = new Uint32Array(fullW * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < fullW; x++) {
          const packedPix = pixels[y * w + (tr.bits ? (x >> tr.bits) : x)];
          const green = (packedPix >> 8) & 255;
          const idx = tr.bits ? ((green >> (8 - tr.bits * ((x & ((1 << tr.bits) - 1)) + 1) + tr.bits)) ) : green;
          const shift = tr.bits ? (x & ((1 << tr.bits) - 1)) * (8 >> tr.bits) : 0;
          const index = tr.bits ? ((green >> shift) & ((1 << (8 >> tr.bits)) - 1)) : green;
          out[y * fullW + x] = tr.table[index] || 0;
        }
      }
      pixels = out;
      w = fullW;
    } else if (tr.type === 2) {
      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i];
        const g = (p >> 8) & 255;
        const r = ((p >> 16) + g) & 255;
        const b = ((p & 255) + g) & 255;
        pixels[i] = ((p & 0xff00ff00) | (r << 16) | b) >>> 0;
      }
    } else if (tr.type === 1) {
      const size = 1 << tr.bits;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const p = pixels[i];
          const tile = tr.data[(Math.floor(y / size) * tr.tw) + Math.floor(x / size)] || 0;
          const g2r = (tile >> 0) & 255; // stored as color pixel
          const g = (p >> 8) & 255;
          let r = (p >> 16) & 255;
          let b = p & 255;
          const cR = (tile >> 16) & 255;
          const cB = tile & 255;
          const cG = (tile >> 8) & 255;
          r = (r + (((cR * g) << 0) >> 5)) & 255; // placeholder replaced below
          pixels[i] = p;
          const red = (p >> 16) & 255;
          const blue = p & 255;
          const newRed = (red + colorDelta((tile >> 16) & 255, g)) & 255;
          const tmpBlue = (blue + colorDelta(tile & 255, g)) & 255;
          const newBlue = (tmpBlue + colorDelta((tile >> 8) & 255, newRed)) & 255;
          pixels[i] = ((p & 0xff00ff00) | (newRed << 16) | newBlue) >>> 0;
        }
      }
    } else if (tr.type === 0) {
      const size = 1 << tr.bits;
      const src = pixels;
      const out = new Uint32Array(src.length);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const mode = x === 0 && y === 0 ? 0 : ((tr.data[(Math.floor(y / size) * tr.tw) + Math.floor(x / size)] >> 8) & 255);
          const pred = predict(src, out, w, x, y, mode);
          out[i] = addPixels(src[i], pred);
        }
      }
      pixels = out;
    }
  }
  return pixels;
}

function colorDelta(t, c) {
  return ((t << 24) >> 24) * ((c << 24) >> 24) >> 5;
}

function addPixels(a, b) {
  const aa = (a >>> 24) + (b >>> 24);
  const rr = ((a >> 16) & 255) + ((b >> 16) & 255);
  const gg = ((a >> 8) & 255) + ((b >> 8) & 255);
  const bb = (a & 255) + (b & 255);
  return (((aa & 255) << 24) | ((rr & 255) << 16) | ((gg & 255) << 8) | (bb & 255)) >>> 0;
}

function avg2(a, b) {
  return (((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0);
}

function predict(src, out, w, x, y, mode) {
  const i = y * w + x;
  const L = x ? out[i - 1] : (y ? out[i - w] : 0xff000000);
  const T = y ? out[i - w] : 0xff000000;
  const TL = x && y ? out[i - w - 1] : (y ? 0xff000000 : L);
  const TR = y && x + 1 < w ? out[i - w + 1] : T;
  switch (mode) {
    case 0: return 0xff000000;
    case 1: return L;
    case 2: return T;
    case 3: return TR;
    case 4: return TL;
    case 5: return avg2(avg2(L, TR), T);
    case 6: return avg2(L, TL);
    case 7: return avg2(L, T);
    case 8: return avg2(TL, T);
    case 9: return avg2(T, TR);
    case 10: return avg2(avg2(L, TL), avg2(T, TR));
    case 11: return select(L, T, TL);
    case 12: return clampAdd(L, T, TL);
    case 13: return clampAdd(avg2(L, T), TL, avg2(L, T));
    default: return 0xff000000;
  }
}

function select(L, T, TL) {
  const pL = dist(L, TL);
  const pT = dist(T, TL);
  return pL < pT ? L : T;
}
function dist(a, b) {
  return Math.abs(((a >> 16) & 255) - ((b >> 16) & 255))
    + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255))
    + Math.abs((a & 255) - (b & 255))
    + Math.abs((a >>> 24) - (b >>> 24));
}
function clampAdd(a, b, c) {
  const ch = (shift) => {
    const v = ((a >> shift) & 255) + ((b >> shift) & 255) - ((c >> shift) & 255);
    return Math.max(0, Math.min(255, v));
  };
  return ((ch(24) << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
}

function decodeVp8l(buf) {
  if (buf[0] !== 0x2f) throw new Error('vp8l');
  const br = new LsbBits(buf.subarray(1));
  const width = br.read(14) + 1;
  const height = br.read(14) + 1;
  br.read(1);
  br.read(3);
  if (!width || !height || width > 4096 || height > 4096) throw new Error('vp8l-size');
  const pixels = decodeVp8lImage(br, width, height, true);
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = pixels[i] >>> 0;
    rgba[i * 4] = (p >> 16) & 255;
    rgba[i * 4 + 1] = (p >> 8) & 255;
    rgba[i * 4 + 2] = p & 255;
    rgba[i * 4 + 3] = (p >>> 24) & 255;
  }
  return { width, height, data: rgba };
}

function decodeWithFfmpeg(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'potm-webp-'));
  const input = path.join(dir, 'in.webp');
  const output = path.join(dir, 'out.pam');
  try {
    fs.writeFileSync(input, buf);
    const r = spawnSync('ffmpeg', ['-y', '-i', input, '-frames:v', '1', '-f', 'image2', '-c:v', 'pam', output], { encoding: 'utf8' });
    if (r.status !== 0 || !fs.existsSync(output)) throw new Error('ffmpeg-webp');
    return decodePam(fs.readFileSync(output));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function decodePam(buf) {
  const text = buf.toString('latin1');
  const end = text.indexOf('ENDHDR\n');
  if (end < 0) throw new Error('pam');
  const header = text.slice(0, end);
  const width = Number(/WIDTH (\d+)/.exec(header)[1]);
  const height = Number(/HEIGHT (\d+)/.exec(header)[1]);
  const depth = Number(/DEPTH (\d+)/.exec(header)[1]);
  const raw = buf.subarray(end + 7);
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (depth === 4) raw.copy(rgba, i * 4, i * 4, i * 4 + 4);
    else if (depth === 3) { rgba[i * 4] = raw[i * 3]; rgba[i * 4 + 1] = raw[i * 3 + 1]; rgba[i * 4 + 2] = raw[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
    else throw new Error('pam-depth');
  }
  return { width, height, data: rgba };
}

function decodeWebp(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') throw new Error('webp');
  let off = 12;
  let vp8 = null;
  let vp8l = null;
  while (off + 8 <= buf.length) {
    const tag = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + size);
    if (tag === 'VP8 ') vp8 = data;
    else if (tag === 'VP8L') vp8l = data;
    off += 8 + size + (size & 1);
  }
  if (vp8l) {
    try { return decodeVp8l(vp8l); } catch (e) {
      try { return decodeWithFfmpeg(buf); } catch { throw e; }
    }
  }
  if (vp8) return decodeWithFfmpeg(buf);
  throw new Error('webp-chunk');
}

module.exports = { decodeWebp, decodeVp8l };
