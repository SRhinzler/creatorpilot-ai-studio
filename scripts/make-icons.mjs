// Draws the CreatorPilot app mark with no native image tools.
// Outputs build/icon.png, build/icon.ico and Android launcher PNGs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function roundedRectMask(x, y, inset, radius) {
  const min = inset;
  const max = 1 - inset;
  const cx = clamp(x, min + radius, max - radius);
  const cy = clamp(y, min + radius, max - radius);
  const dx = x - cx;
  const dy = y - cy;
  return Math.hypot(dx, dy) <= radius;
}

function starMask(x, y, cx, cy, radius, power = 0.58) {
  const dx = Math.abs(x - cx) / radius;
  const dy = Math.abs(y - cy) / radius;
  if (dx > 1 || dy > 1) return false;
  return Math.pow(dx, power) + Math.pow(dy, power) <= 1;
}

function sampleMark(x, y, { adaptive = false } = {}) {
  const limeTop = [228, 255, 136];
  const limeBottom = [196, 245, 61];
  const ink = [21, 32, 0];

  if (adaptive) {
    // Android adaptive foreground: dark sparkle on transparent, inside the safe zone.
    const inside = starMask(x, y, 0.5, 0.5, 0.27) || starMask(x, y, 0.685, 0.3, 0.09, 0.62);
    return inside ? [...ink, 255] : [0, 0, 0, 0];
  }

  if (!roundedRectMask(x, y, 0.035, 0.225)) return [0, 0, 0, 0];

  const t = clamp((x + y) / 2, 0, 1);
  const base = [
    mix(limeTop[0], limeBottom[0], t),
    mix(limeTop[1], limeBottom[1], t),
    mix(limeTop[2], limeBottom[2], t),
  ];

  // Soft top-edge highlight and a lower shadow keep the mark close to the UI brand tile.
  const highlight = clamp(1 - y * 7, 0, 1) * 0.22;
  const shadow = clamp((y - 0.72) * 1.8, 0, 1) * 0.12;
  const color = base.map((channel) => clamp(channel + 255 * highlight - 60 * shadow, 0, 255));

  const inside = starMask(x, y, 0.48, 0.52, 0.245) || starMask(x, y, 0.69, 0.29, 0.085, 0.62);
  return inside ? [...ink, 255] : [...color, 255];
}

function render(size, options = {}, samples = 3) {
  const png = new PNG({ width: size, height: size });
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          const [cr, cg, cb, ca] = sampleMark(x, y, options);
          const alpha = ca / 255;
          r += cr * alpha;
          g += cg * alpha;
          b += cb * alpha;
          a += ca;
        }
      }
      const count = samples * samples;
      const alpha = a / count;
      const index = (py * size + px) * 4;
      const factor = alpha > 0 ? 255 / alpha : 0;
      png.data[index] = Math.round((r / count) * factor);
      png.data[index + 1] = Math.round((g / count) * factor);
      png.data[index + 2] = Math.round((b / count) * factor);
      png.data[index + 3] = Math.round(alpha);
    }
  }
  return PNG.sync.write(png);
}

function makeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(16 * entries.length);
  let offset = 6 + directory.length;
  entries.forEach(({ size, data }, i) => {
    const base = i * 16;
    directory[base] = size >= 256 ? 0 : size;
    directory[base + 1] = size >= 256 ? 0 : size;
    directory[base + 2] = 0;
    directory[base + 3] = 0;
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(data.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += data.length;
  });
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.data)]);
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log(`wrote ${path.relative(root, file)} (${data.length} bytes)`);
}

const iconDir = path.join(root, 'build');
write(path.join(iconDir, 'icon.png'), render(512));
write(
  path.join(iconDir, 'icon.ico'),
  makeIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: render(size, {}, 2) }))),
);

// Android legacy launcher icons and the adaptive-icon foreground.
const resDir = path.join(root, 'android/app/src/main/res');
const legacy = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const foreground = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
for (const [density, size] of Object.entries(legacy)) {
  const full = render(size, {}, 3);
  write(path.join(resDir, `mipmap-${density}`, 'ic_launcher.png'), full);
  write(path.join(resDir, `mipmap-${density}`, 'ic_launcher_round.png'), full);
}
for (const [density, size] of Object.entries(foreground)) {
  write(path.join(resDir, `mipmap-${density}`, 'ic_launcher_foreground.png'), render(size, { adaptive: true }, 3));
}

// Splash artwork: dark background with the mark centred.
function renderSplash(width, height) {
  const mark = PNG.sync.read(render(Math.round(Math.min(width, height) * 0.34)));
  const png = new PNG({ width, height });
  const offsetX = Math.round((width - mark.width) / 2);
  const offsetY = Math.round((height - mark.height) / 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      png.data[index] = 11;
      png.data[index + 1] = 13;
      png.data[index + 2] = 11;
      png.data[index + 3] = 255;
    }
  }
  for (let y = 0; y < mark.height; y += 1) {
    for (let x = 0; x < mark.width; x += 1) {
      const tx = offsetX + x;
      const ty = offsetY + y;
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      const source = (y * mark.width + x) * 4;
      const target = (ty * width + tx) * 4;
      const alpha = mark.data[source + 3] / 255;
      for (let channel = 0; channel < 3; channel += 1) {
        png.data[target + channel] = Math.round(
          mark.data[source + channel] * alpha + png.data[target + channel] * (1 - alpha),
        );
      }
      png.data[target + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

const splashSizes = {
  'drawable/splash.png': [480, 320],
  'drawable-land-mdpi/splash.png': [480, 320],
  'drawable-land-hdpi/splash.png': [800, 480],
  'drawable-land-xhdpi/splash.png': [1280, 720],
  'drawable-land-xxhdpi/splash.png': [1600, 960],
  'drawable-land-xxxhdpi/splash.png': [1920, 1280],
  'drawable-port-mdpi/splash.png': [320, 480],
  'drawable-port-hdpi/splash.png': [480, 800],
  'drawable-port-xhdpi/splash.png': [720, 1280],
  'drawable-port-xxhdpi/splash.png': [960, 1600],
  'drawable-port-xxxhdpi/splash.png': [1280, 1920],
};
for (const [file, [width, height]] of Object.entries(splashSizes)) {
  write(path.join(resDir, file), renderSplash(width, height));
}
