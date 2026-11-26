import zlib from 'node:zlib';

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function parseHexColor(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

/**
 * Generates a spec-valid RGBA PNG launcher icon with a crisp squircle frame
 * and geometric Android emblem, using pure Node zlib + CRC32.
 */
export function generateLauncherIconPng(
  size: number,
  themeHex = '#0F172A',
  accentHex = '#2563EB',
): Buffer {
  const [bgR, bgG, bgB] = parseHexColor(themeHex, [15, 23, 42]);
  const [acR, acG, acB] = parseHexColor(accentHex, [37, 99, 235]);

  const rawRows = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const half = size * 0.44;
  const cornerR = size * 0.12;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    rawRows[rowOffset] = 0; // Filter type 0 (None)

    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const dx = Math.abs(x + 0.5 - cx);
      const dy = Math.abs(y + 0.5 - cy);

      // Signed distance to rounded square
      const qx = Math.max(dx - (half - cornerR), 0);
      const qy = Math.max(dy - (half - cornerR), 0);
      const dist = Math.hypot(qx, qy) - cornerR;

      if (dist > 0.75) {
        // Transparent outside squircle
        rawRows[px] = 0;
        rawRows[px + 1] = 0;
        rawRows[px + 2] = 0;
        rawRows[px + 3] = 0;
        continue;
      }

      const alpha = dist > -0.75 ? Math.round(Math.max(0, Math.min(1, 0.5 - dist)) * 255) : 255;

      // Geometric inner diamond / shield emblem
      const nx = (x + 0.5 - cx) / (size * 0.28);
      const ny = (y + 0.5 - cy) / (size * 0.28);
      const diamond = Math.abs(nx) + Math.abs(ny);
      const innerCut = Math.hypot(nx, ny);

      let r = bgR;
      let g = bgG;
      let b = bgB;

      if (diamond <= 1.0 && innerCut >= 0.36) {
        r = acR;
        g = acG;
        b = acB;
      } else if (innerCut < 0.22) {
        r = 248;
        g = 250;
        b = 252;
      } else if (dist > -size * 0.03) {
        // Subtle crisp rim highlight
        r = Math.min(255, bgR + 28);
        g = Math.min(255, bgG + 34);
        b = Math.min(255, bgB + 42);
      }

      rawRows[px] = r;
      rawRows[px + 1] = g;
      rawRows[px + 2] = b;
      rawRows[px + 3] = alpha;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = zlib.deflateSync(rawRows, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}
