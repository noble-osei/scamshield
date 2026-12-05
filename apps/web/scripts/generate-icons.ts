/**
 * Builds the site icons from the shield logo path (components/brand/logo-path.ts):
 *   app/icon.svg        vector icon for modern browsers
 *   app/apple-icon.png  180x180 for iOS home screens
 *   app/favicon.ico     16/32/48 px PNG frames for old browsers
 *
 * Run from apps/web:  pnpm icons
 * Static files cannot read CSS variables, so the two colours are copied from
 * app/globals.css (tokens are the source of truth; update here if they change):
 *   BG     = --bg      (#08090b)
 *   ACCENT = --accent  (#7ce7f2)
 */
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
// @ts-expect-error TS5097: Node's type stripping needs the .ts extension; tsc rejects it without allowImportingTsExtensions.
import { LOGO_PATH } from '../components/brand/logo-path.ts';

const BG = '#08090b';
const ACCENT = '#7ce7f2';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '../app');

// The glyph spans x 4..20, y 2..22 of its 24x24 box. Scale 1.1 and centre it on a 32x32 tile.
const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">` +
  `<rect width="32" height="32" rx="7" fill="${BG}"/>` +
  `<path transform="translate(2.8 2.8) scale(1.1)" fill="${ACCENT}" d="${LOGO_PATH}"/>` +
  `</svg>\n`;

const png = (size: number) =>
  sharp(Buffer.from(svg), { density: (72 * size) / 32 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();

/** An .ico whose frames are PNG images (supported by every browser that reads .ico). */
function ico(frames: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + frames.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach((f, i) => {
    const at = 6 + i * 16;
    head.writeUInt8(f.size, at);
    head.writeUInt8(f.size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(f.data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += f.data.length;
  });
  return Buffer.concat([head, ...frames.map((f) => f.data)]);
}

await writeFile(resolve(app, 'icon.svg'), svg);
await writeFile(resolve(app, 'apple-icon.png'), await png(180));
const frames = await Promise.all(
  [16, 32, 48].map(async (size) => ({ size, data: await png(size) })),
);
await writeFile(resolve(app, 'favicon.ico'), ico(frames));
console.log('Wrote icon.svg, apple-icon.png, favicon.ico');
