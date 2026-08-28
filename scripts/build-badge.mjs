/**
 * Renders the Android notification icon (`badge`) as a real alpha silhouette.
 *
 * This does not go through build-icons.sh, and cannot. That script rasterises with QuickLook,
 * which composites onto an opaque background — measured: a badge rendered that way came out
 * 100% opaque, every corner alpha 255. Android builds the status-bar icon from the alpha channel
 * alone, painting every opaque pixel white, so a flattened image is displayed as a solid white
 * square. That is the bug this file exists to prevent, and any renderer that loses transparency
 * silently reintroduces it.
 *
 * So the shape is rasterised here instead: no dependencies, no platform tooling, and the output
 * is byte-for-byte the same wherever it runs. 4x supersampling gives the edges enough smoothing
 * to survive being scaled down to 24dp.
 *
 *   node scripts/build-badge.mjs
 */

import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'icons');

/* The glyph, in the same 512-unit space as icon.svg so the two stay recognisably the same bus.
   Everything sits inside the middle of the canvas: Android crops and rescales notification
   icons, and artwork that runs to the edge loses its edges. */
const roundRect = (x, y, w, h, r) => (px, py) => {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
};
const circle = (x, y, r) => (px, py) => (px - x) ** 2 + (py - y) ** 2 <= r * r;

const KEEP = [
  roundRect(146, 110, 220, 258, 48),   // bus body
  roundRect(166, 366, 54, 32, 16),     // wheel
  roundRect(292, 366, 54, 32, 16),     // wheel
  circle(392, 126, 42),                // live dot, outer
];
const CUT = [
  roundRect(182, 140, 148, 26, 13),    // destination board
  roundRect(182, 184, 148, 80, 22),    // windscreen
  circle(200, 312, 15),                // headlight
  circle(312, 312, 15),                // headlight
  circle(392, 126, 20),                // live dot, hollowed to a ring
];

const inside = (x, y) => KEEP.some((f) => f(x, y)) && !CUT.some((f) => f(x, y));

/** One PNG chunk: length, type, payload, CRC. */
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

let TABLE = null;
function crc32(buf) {
  if (!TABLE) {
    TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      TABLE[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c ^ -1;
}

function render(size, samples = 4) {
  const scale = 512 / size;
  // White throughout: Android ignores the colour, but a white glyph is also correct for any
  // other consumer that shows the badge as-is.
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;                       // filter: none
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = (x + (sx + 0.5) / samples) * scale;
          const py = (y + (sy + 0.5) / samples) * scale;
          if (inside(px, py)) hits++;
        }
      }
      const alpha = Math.round((hits / (samples * samples)) * 255);
      const i = rowStart + 1 + x * 4;
      raw[i] = 255; raw[i + 1] = 255; raw[i + 2] = 255; raw[i + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 6;    // colour type: RGBA — the whole point
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [96, 72, 48]) {
  const file = path.join(OUT, `badge-${size}.png`);
  fs.writeFileSync(file, render(size));
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}
