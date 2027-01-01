'use strict';

// Decode JPEG / PNG / WebP, drop metadata, crop to a square, and write a small
// JPEG. Zero native deps: the Railway Node image has no sharp or ImageMagick.

const zlib = require('zlib');

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function detectKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(PNG_SIG)) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('png');
  let off = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let color = 0;
  let interlace = 0;
  const idat = [];
  let palette = null;
  let trns = null;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (off + 12 + len > buf.length) throw new Error('png-trunc');
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      color = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!width || !height || width > 4096 || height > 4096) throw new Error('png-size');
  if (depth !== 8 || interlace !== 0) throw new Error('png-format');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = color === 6 ? 4 : color === 2 ? 3 : color === 4 ? 2 : color === 3 ? 1 : color === 0 ? 1 : 0;
  if (!bpp) throw new Error('png-color');
  const stride = width * bpp;
  if (raw.length < (stride + 1) * height) throw new Error('png-data');
  const rgba = Buffer.alloc(width * height * 4);
  let src = 0;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const row = Buffer.from(raw.subarray(src, src + stride));
    src += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      if (filter === 1) row[i] = (row[i] + a) & 255;
      else if (filter === 2) row[i] = (row[i] + b) & 255;
      else if (filter === 3) row[i] = (row[i] + ((a + b) >> 1)) & 255;
      else if (filter === 4) row[i] = (row[i] + paeth(a, b, c)) & 255;
      else if (filter !== 0) throw new Error('png-filter');
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (color === 6) {
        rgba[o] = row[x * 4]; rgba[o + 1] = row[x * 4 + 1]; rgba[o + 2] = row[x * 4 + 2]; rgba[o + 3] = row[x * 4 + 3];
      } else if (color === 2) {
        rgba[o] = row[x * 3]; rgba[o + 1] = row[x * 3 + 1]; rgba[o + 2] = row[x * 3 + 2]; rgba[o + 3] = 255;
      } else if (color === 0) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = row[x]; rgba[o + 3] = 255;
      } else if (color === 4) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = row[x * 2]; rgba[o + 3] = row[x * 2 + 1];
      } else if (color === 3) {
        const idx = row[x];
        if (!palette || idx * 3 + 2 >= palette.length) throw new Error('png-plte');
        rgba[o] = palette[idx * 3]; rgba[o + 1] = palette[idx * 3 + 1]; rgba[o + 2] = palette[idx * 3 + 2];
        rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
    prev = row;
  }
  return { width, height, data: rgba };
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const chunks = [PNG_SIG, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))];
  return Buffer.concat(chunks);
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

// ---- JPEG -----------------------------------------------------------------

const ZZ = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

function jpegQuant(quality) {
  const q = Math.max(1, Math.min(100, quality | 0));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  const stdY = [
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
  ];
  const stdC = [
    17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99,
    24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  ];
  const scaleTable = (src) => src.map((v) => Math.max(1, Math.min(255, Math.floor((v * scale + 50) / 100))));
  return { y: scaleTable(stdY), c: scaleTable(stdC) };
}

class BitWriter {
  constructor() { this.bytes = []; this.acc = 0; this.n = 0; }
  write(val, bits) {
    for (let i = bits - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | ((val >> i) & 1);
      this.n++;
      if (this.n === 8) {
        this.bytes.push(this.acc);
        if (this.acc === 0xff) this.bytes.push(0);
        this.acc = 0; this.n = 0;
      }
    }
  }
  end() {
    if (this.n) {
      this.acc <<= (8 - this.n);
      this.acc |= (1 << (8 - this.n)) - 1;
      this.bytes.push(this.acc);
      if (this.acc === 0xff) this.bytes.push(0);
    }
    return Buffer.from(this.bytes);
  }
}

function huffTable(bits, vals) {
  const table = [];
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len - 1]; i++) {
      table[vals[k++]] = { code, len };
      code++;
    }
    code <<= 1;
  }
  return table;
}

// Standard JPEG Huffman tables (ITU T.81 Annex K).
const DC_L_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_L_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_C_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_C_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_L_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_L_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];
const AC_C_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_C_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const FDCT_SCALE = (() => {
  const m = [];
  for (let i = 0; i < 8; i++) {
    m[i] = [];
    for (let j = 0; j < 8; j++) {
      m[i][j] = (i === 0 ? 1 / Math.sqrt(2) : 1) * 0.5 * Math.cos(((2 * j + 1) * i * Math.PI) / 16);
    }
  }
  return m;
})();

function fdct(block) {
  const tmp = new Array(64);
  const out = new Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let i = 0; i < 8; i++) s += FDCT_SCALE[x][i] * block[y * 8 + i];
      tmp[y * 8 + x] = s;
    }
  }
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let i = 0; i < 8; i++) s += FDCT_SCALE[y][i] * tmp[i * 8 + x];
      out[y * 8 + x] = s;
    }
  }
  return out;
}

function idct(block) {
  const tmp = new Array(64);
  const out = new Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let i = 0; i < 8; i++) s += FDCT_SCALE[i][x] * block[y * 8 + i];
      tmp[y * 8 + x] = s;
    }
  }
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let i = 0; i < 8; i++) s += FDCT_SCALE[i][y] * tmp[i * 8 + x];
      out[y * 8 + x] = s;
    }
  }
  return out;
}

function category(v) {
  let a = Math.abs(v);
  let n = 0;
  while (a) { n++; a >>= 1; }
  return n;
}

function encodeJpeg(width, height, rgba, quality = 82) {
  const qt = jpegQuant(quality);
  const dcY = huffTable(DC_L_BITS, DC_L_VALS);
  const acY = huffTable(AC_L_BITS, AC_L_VALS);
  const dcC = huffTable(DC_C_BITS, DC_C_VALS);
  const acC = huffTable(AC_C_BITS, AC_C_VALS);
  const parts = [];
  const push = (...b) => parts.push(Buffer.from(b));
  const marker = (m, payload) => {
    const b = Buffer.alloc(4 + payload.length);
    b[0] = 0xff; b[1] = m;
    b.writeUInt16BE(payload.length + 2, 2);
    payload.copy(b, 4);
    parts.push(b);
  };
  push(0xff, 0xd8);
  const app0 = Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  marker(0xe0, app0);
  const dqt = Buffer.alloc(130);
  dqt[0] = 0; qt.y.forEach((v, i) => { dqt[1 + ZZ[i]] = v; });
  dqt[65] = 1; qt.c.forEach((v, i) => { dqt[66 + ZZ[i]] = v; });
  marker(0xdb, dqt);
  const sof = Buffer.alloc(15);
  sof[0] = 8; sof.writeUInt16BE(height, 1); sof.writeUInt16BE(width, 3); sof[5] = 3;
  sof[6] = 1; sof[7] = 0x11; sof[8] = 0;
  sof[9] = 2; sof[10] = 0x11; sof[11] = 1;
  sof[12] = 3; sof[13] = 0x11; sof[14] = 1;
  marker(0xc0, sof);
  const dhtPayload = (cls, id, bits, vals) => Buffer.concat([Buffer.from([(cls << 4) | id, ...bits]), Buffer.from(vals)]);
  marker(0xc4, dhtPayload(0, 0, DC_L_BITS, DC_L_VALS));
  marker(0xc4, dhtPayload(1, 0, AC_L_BITS, AC_L_VALS));
  marker(0xc4, dhtPayload(0, 1, DC_C_BITS, DC_C_VALS));
  marker(0xc4, dhtPayload(1, 1, AC_C_BITS, AC_C_VALS));
  marker(0xda, Buffer.from([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]));

  const bw = new BitWriter();
  let predY = 0; let predCb = 0; let predCr = 0;
  const writeBlock = (block, qtbl, dcTab, acTab, pred) => {
    const dct = fdct(block);
    const zz = new Array(64);
    for (let i = 0; i < 64; i++) zz[i] = Math.round(dct[ZZ[i]] / qtbl[i]);
    const diff = zz[0] - pred;
    const cat = category(diff);
    bw.write(dcTab[cat].code, dcTab[cat].len);
    if (cat) bw.write(diff < 0 ? diff - 1 + (1 << cat) : diff, cat);
    let zero = 0;
    for (let i = 1; i < 64; i++) {
      if (zz[i] === 0) { zero++; continue; }
      while (zero > 15) { bw.write(acTab[0xf0].code, acTab[0xf0].len); zero -= 16; }
      const c = category(zz[i]);
      const sym = (zero << 4) | c;
      bw.write(acTab[sym].code, acTab[sym].len);
      bw.write(zz[i] < 0 ? zz[i] - 1 + (1 << c) : zz[i], c);
      zero = 0;
    }
    if (zero) bw.write(acTab[0x00].code, acTab[0x00].len);
    return zz[0];
  };

  const sample = (x, y) => {
    const xx = Math.max(0, Math.min(width - 1, x));
    const yy = Math.max(0, Math.min(height - 1, y));
    const o = (yy * width + xx) * 4;
    const r = rgba[o]; const g = rgba[o + 1]; const b = rgba[o + 2];
    return {
      y: 0.299 * r + 0.587 * g + 0.114 * b - 128,
      cb: -0.168736 * r - 0.331264 * g + 0.5 * b,
      cr: 0.5 * r - 0.418688 * g - 0.081312 * b,
    };
  };

  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      const yb = new Array(64); const cbb = new Array(64); const crb = new Array(64);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const p = sample(bx + x, by + y);
          yb[y * 8 + x] = p.y; cbb[y * 8 + x] = p.cb; crb[y * 8 + x] = p.cr;
        }
      }
      predY = writeBlock(yb, qt.y, dcY, acY, predY);
      predCb = writeBlock(cbb, qt.c, dcC, acC, predCb);
      predCr = writeBlock(crb, qt.c, dcC, acC, predCr);
    }
  }
  parts.push(bw.end());
  push(0xff, 0xd9);
  return Buffer.concat(parts);
}

class BitReader {
  constructor(buf) { this.buf = buf; this.i = 0; this.acc = 0; this.n = 0; }
  read(bits) {
    let v = 0;
    for (let i = 0; i < bits; i++) {
      if (this.n === 0) {
        if (this.i >= this.buf.length) throw new Error('jpeg-bits');
        let b = this.buf[this.i++];
        if (b === 0xff) {
          const n = this.buf[this.i++];
          if (n === 0x00) b = 0xff;
          else { this.i -= 2; throw new Error('jpeg-marker'); }
        }
        this.acc = b; this.n = 8;
      }
      v = (v << 1) | ((this.acc >> 7) & 1);
      this.acc = (this.acc << 1) & 255;
      this.n--;
    }
    return v;
  }
}

function readHuff(br, table) {
  let code = 0;
  for (let len = 1; len <= 16; len++) {
    code = (code << 1) | br.read(1);
    const row = table[len];
    if (row && row.has(code)) return row.get(code);
  }
  throw new Error('jpeg-huff');
}

function buildDecodeHuff(bits, vals) {
  const table = Array.from({ length: 17 }, () => new Map());
  let code = 0; let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len - 1]; i++) {
      table[len].set(code, vals[k++]);
      code++;
    }
    code <<= 1;
  }
  return table;
}

function receive(br, n) {
  if (!n) return 0;
  const v = br.read(n);
  return v < (1 << (n - 1)) ? v - (1 << n) + 1 : v;
}

function decodeJpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('jpeg');
  let i = 2;
  const qt = [];
  const dc = [];
  const ac = [];
  let width = 0; let height = 0;
  let comps = [];
  let progressive = false;
  const frames = [];
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    while (buf[i] === 0xff) i++;
    const marker = buf[i++];
    if (marker === 0xd9) break;
    if (marker === 0xda) {
      const len = buf.readUInt16BE(i);
      const ns = buf[i + 2];
      const scan = [];
      for (let s = 0; s < ns; s++) {
        scan.push({ id: buf[i + 3 + s * 2], td: buf[i + 4 + s * 2] >> 4, ta: buf[i + 4 + s * 2] & 15 });
      }
      const ss = buf[i + 3 + ns * 2];
      const se = buf[i + 4 + ns * 2];
      const ahAl = buf[i + 5 + ns * 2];
      i += len;
      const start = i;
      while (i < buf.length - 1) {
        if (buf[i] === 0xff && buf[i + 1] !== 0x00 && !(buf[i + 1] >= 0xd0 && buf[i + 1] <= 0xd7)) break;
        i++;
      }
      frames.push({ scan, ss, se, ah: ahAl >> 4, al: ahAl & 15, data: buf.subarray(start, i) });
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    const len = buf.readUInt16BE(i);
    const data = buf.subarray(i + 2, i + len);
    if (marker === 0xdb) {
      let p = 0;
      while (p < data.length) {
        const pq = data[p] >> 4; const id = data[p] & 15; p++;
        const table = new Array(64);
        for (let k = 0; k < 64; k++) table[k] = pq ? data.readUInt16BE(p + k * 2) : data[p + k];
        p += pq ? 128 : 64;
        qt[id] = table;
      }
    } else if (marker === 0xc4) {
      let p = 0;
      while (p < data.length) {
        const cls = data[p] >> 4; const id = data[p] & 15; p++;
        const bits = [...data.subarray(p, p + 16)]; p += 16;
        const n = bits.reduce((a, b) => a + b, 0);
        const vals = [...data.subarray(p, p + n)]; p += n;
        (cls ? ac : dc)[id] = buildDecodeHuff(bits, vals);
      }
    } else if (marker === 0xc0 || marker === 0xc2) {
      progressive = marker === 0xc2;
      height = data.readUInt16BE(1);
      width = data.readUInt16BE(3);
      const n = data[5];
      comps = [];
      for (let c = 0; c < n; c++) {
        comps.push({
          id: data[6 + c * 3],
          h: data[7 + c * 3] >> 4,
          v: data[7 + c * 3] & 15,
          q: data[8 + c * 3],
        });
      }
    } else if (marker === 0xc1 || (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)) {
      throw new Error('jpeg-sof');
    }
    i += len;
  }
  if (!width || !height || width > 4096 || height > 4096 || !comps.length) throw new Error('jpeg-size');
  const maxH = Math.max(...comps.map((c) => c.h));
  const maxV = Math.max(...comps.map((c) => c.v));
  const mcuW = maxH * 8;
  const mcuH = maxV * 8;
  const cols = Math.ceil(width / mcuW);
  const rows = Math.ceil(height / mcuH);
  const planes = comps.map((c) => ({
    ...c,
    pred: 0,
    coeff: new Int32Array(cols * c.h * rows * c.v * 64),
    blocksX: cols * c.h,
    blocksY: rows * c.v,
  }));
  const byId = new Map(planes.map((p) => [p.id, p]));

  const decodeBlock = (br, plane, scan, ss, se, ah, al, writeDc) => {
    const block = new Int32Array(64);
    if (ss === 0) {
      if (ah === 0) {
        const t = readHuff(br, dc[scan.td]);
        plane.pred += receive(br, t);
        block[0] = plane.pred << al;
      } else if (br.read(1)) {
        block[0] |= 1 << al;
      }
    }
    if (se > 0) {
      let k = Math.max(1, ss);
      while (k <= se) {
        const rs = readHuff(br, ac[scan.ta]);
        const r = rs >> 4; const s = rs & 15;
        if (s === 0) {
          if (r < 15) break;
          k += 16;
          continue;
        }
        k += r;
        if (k > se) break;
        block[ZZ[k]] = receive(br, s) << al;
        k++;
      }
    }
    return block;
  };

  for (const frame of frames) {
    const br = new BitReader(frame.data);
    const scanPlanes = frame.scan.map((s) => ({ ...s, plane: byId.get(s.id) }));
    if (scanPlanes.some((s) => !s.plane)) throw new Error('jpeg-scan');
    if (!progressive || scanPlanes.length === 1) {
      const sp = scanPlanes[0];
      if (scanPlanes.length === 1) {
        for (let y = 0; y < sp.plane.blocksY; y++) {
          for (let x = 0; x < sp.plane.blocksX; x++) {
            const block = decodeBlock(br, sp.plane, sp, frame.ss, frame.se, frame.ah, frame.al);
            const dest = (y * sp.plane.blocksX + x) * 64;
            if (frame.ah === 0) sp.plane.coeff.set(block, dest);
            else for (let k = 0; k < 64; k++) if (block[k]) sp.plane.coeff[dest + k] |= block[k];
          }
        }
        continue;
      }
    }
    for (let my = 0; my < rows; my++) {
      for (let mx = 0; mx < cols; mx++) {
        for (const sp of scanPlanes) {
          for (let v = 0; v < sp.plane.v; v++) {
            for (let h = 0; h < sp.plane.h; h++) {
              const x = mx * sp.plane.h + h;
              const y = my * sp.plane.v + v;
              const block = decodeBlock(br, sp.plane, sp, frame.ss, frame.se, frame.ah, frame.al);
              const dest = (y * sp.plane.blocksX + x) * 64;
              if (frame.ah === 0 && frame.ss === 0) sp.plane.coeff.set(block, dest);
              else {
                if (frame.ss === 0 && frame.ah === 0) sp.plane.coeff.set(block, dest);
                else for (let k = 0; k < 64; k++) {
                  if (frame.ah === 0) sp.plane.coeff[dest + k] = block[k] || sp.plane.coeff[dest + k];
                  else if (block[k]) sp.plane.coeff[dest + k] |= block[k];
                }
              }
            }
          }
        }
      }
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  const samplePlane = (plane, x, y) => {
    const sx = Math.min(plane.blocksX * 8 - 1, Math.floor(x * plane.h / maxH));
    const sy = Math.min(plane.blocksY * 8 - 1, Math.floor(y * plane.v / maxV));
    const bx = Math.floor(sx / 8); const by = Math.floor(sy / 8);
    const key = `${plane.id}:${bx}:${by}`;
    if (!plane.cache) plane.cache = new Map();
    let spat = plane.cache.get(key);
    if (!spat) {
      const raw = new Array(64);
      const base = (by * plane.blocksX + bx) * 64;
      const q = qt[plane.q];
      for (let k = 0; k < 64; k++) raw[k] = plane.coeff[base + k] * q[k];
      spat = idct(raw);
      plane.cache.set(key, spat);
    }
    return spat[(sy % 8) * 8 + (sx % 8)];
  };
  const Y = planes[0];
  const Cb = planes[1] || null;
  const Cr = planes[2] || null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const yy = samplePlane(Y, x, y) + 128;
      const cb = Cb ? samplePlane(Cb, x, y) : 0;
      const cr = Cr ? samplePlane(Cr, x, y) : 0;
      const o = (y * width + x) * 4;
      rgba[o] = clamp(yy + 1.402 * cr);
      rgba[o + 1] = clamp(yy - 0.344136 * cb - 0.714136 * cr);
      rgba[o + 2] = clamp(yy + 1.772 * cb);
      rgba[o + 3] = 255;
    }
  }
  return { width, height, data: rgba };
}

function clamp(v) { return Math.max(0, Math.min(255, Math.round(v))); }

const { decodeWebp } = require('./player-photo-webp');

function decodeImage(buf) {
  const kind = detectKind(buf);
  if (kind === 'png') return { kind, ...decodePng(buf) };
  if (kind === 'jpeg') return { kind, ...decodeJpeg(buf) };
  if (kind === 'webp') return { kind, ...decodeWebp(buf) };
  throw new Error('type');
}

function cropSquareResize(img, size) {
  const side = Math.min(img.width, img.height);
  const sx = Math.floor((img.width - side) / 2);
  const sy = Math.floor((img.height - side) / 2);
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = sx + (x + 0.5) * side / size - 0.5;
      const fy = sy + (y + 0.5) * side / size - 0.5;
      const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(fy)));
      const x1 = Math.max(0, Math.min(img.width - 1, x0 + 1));
      const y1 = Math.max(0, Math.min(img.height - 1, y0 + 1));
      const tx = Math.max(0, Math.min(1, fx - x0));
      const ty = Math.max(0, Math.min(1, fy - y0));
      const sample = (xx, yy, c) => img.data[(yy * img.width + xx) * 4 + c];
      const o = (y * size + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v = sample(x0, y0, c) * (1 - tx) * (1 - ty)
          + sample(x1, y0, c) * tx * (1 - ty)
          + sample(x0, y1, c) * (1 - tx) * ty
          + sample(x1, y1, c) * tx * ty;
        out[o + c] = Math.round(v);
      }
      // Flatten transparency onto the gold fallback so EXIF-free JPEGs stay opaque.
      const a = out[o + 3] / 255;
      out[o] = Math.round(out[o] * a + 244 * (1 - a));
      out[o + 1] = Math.round(out[o + 1] * a + 190 * (1 - a));
      out[o + 2] = Math.round(out[o + 2] * a + 55 * (1 - a));
      out[o + 3] = 255;
    }
  }
  return { width: size, height: size, data: out };
}

function processPhoto(buf, { size = 256, quality = 82, maxBytes = 2 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(buf) || !buf.length) return { error: 'empty' };
  if (buf.length > maxBytes) return { error: 'too-large' };
  const kind = detectKind(buf);
  if (!kind) return { error: 'bad-type' };
  let img;
  try { img = decodeImage(buf); } catch { return { error: 'bad-image' }; }
  if (!img.width || !img.height) return { error: 'bad-image' };
  const square = cropSquareResize(img, size);
  const jpeg = encodeJpeg(square.width, square.height, square.data, quality);
  return { ok: true, kind, jpeg, width: size, height: size };
}

module.exports = {
  detectKind, decodePng, encodePng, decodeJpeg, encodeJpeg, decodeWebp,
  decodeImage, cropSquareResize, processPhoto,
};
