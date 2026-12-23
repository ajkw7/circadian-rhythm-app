#!/usr/bin/env node

// Draws the app icon, adaptive icon layers and splash image in assets/. Run: npm run assets
// The mark is the "c" from the app's header: an open day ring, a sun in the gap and a moon at its centre.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 1024;
const NAVY = [0x15, 0x21, 0x3b];
const MINT = [0x82, 0xe0, 0xcb];
const TEAL = [0x36, 0xaf, 0xa2];
const GOLD = [0xd8, 0xa8, 0x4d];
const VIOLET = [0x8b, 0x7c, 0xf6];
const WHITE = [255, 255, 255];

const GAP = 0.72; // half of the ring's opening, in radians
const circle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;

// Signed distances (negative inside) for a mark whose outer radius is 1.
function ring(x, y) {
  const angle = Math.atan2(y, x);
  if (Math.abs(angle) >= GAP) return Math.abs(Math.hypot(x, y) - 0.85) - 0.15;
  const end = [0.85 * Math.cos(GAP), 0.85 * Math.sin(GAP)];
  return circle(x, Math.abs(y), end[0], end[1], 0.15); // round caps
}
const sun = (x, y) => circle(x, y, 0.85, 0, 0.15);
const moon = (x, y) => Math.max(circle(x, y, -0.04, 0, 0.36), -circle(x, y, 0.14, -0.1, 0.31));

function draw({ radius, background, colors }) {
  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  const shapes = [[ring, colors[0]], [sun, colors[1]], [moon, colors[2]]];
  for (let row = 0; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      const x = (column + 0.5 - SIZE / 2) / radius;
      const y = (row + 0.5 - SIZE / 2) / radius;
      let color = background ?? colors[0];
      let alpha = background ? 1 : 0;
      for (const [distance, fill] of shapes) {
        const coverage = Math.min(1, Math.max(0, 0.5 - distance(x, y) * radius));
        if (coverage === 0) continue;
        // The shapes do not overlap, so only the background can be behind one.
        color = background ? fill.map((value, i) => value * coverage + background[i] * (1 - coverage)) : fill;
        alpha = background ? 1 : coverage;
      }
      pixels.set([...color.map(Math.round), Math.round(alpha * 255)], (row * SIZE + column) * 4);
    }
  }
  return pixels;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return result;
}

// The App Store rejects icons with an alpha channel, so opaque images are written as RGB.
function encodePng(pixels, opaque) {
  const channels = opaque ? 3 : 4;
  const raw = Buffer.alloc(SIZE * (1 + SIZE * channels));
  for (let row = 0; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      const from = (row * SIZE + column) * 4;
      pixels.copy(raw, row * (1 + SIZE * channels) + 1 + column * channels, from, from + channels);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, opaque ? 2 : 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Android only guarantees the middle 66 of an adaptive icon's 108 units, a radius of 312 px here.
const images = {
  'icon.png': { radius: 330, background: NAVY, colors: [MINT, GOLD, VIOLET] },
  'adaptive-icon.png': { radius: 290, colors: [MINT, GOLD, VIOLET] },
  'adaptive-icon-monochrome.png': { radius: 290, colors: [WHITE, WHITE, WHITE] },
  'splash.png': { radius: 480, colors: [TEAL, GOLD, VIOLET] },
};

const directory = path.resolve(__dirname, '../assets');
fs.mkdirSync(directory, { recursive: true });
for (const [name, options] of Object.entries(images)) {
  fs.writeFileSync(path.join(directory, name), encodePng(draw(options), options.background !== undefined));
}
