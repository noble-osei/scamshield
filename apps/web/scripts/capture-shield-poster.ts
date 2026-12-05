/**
 * Captures public/hero/shield-poster.avif from the real R3F scene.
 *
 * Prerequisites: a Chromium for Playwright. Either `npx playwright-core install chromium`,
 * or point CHROME_PATH at an existing Chrome/Chromium binary.
 *
 * Steps (run each in the foreground; the server must be ready before step 3):
 *   1. pnpm build                       # in apps/web
 *   2. pnpm start                       # separate terminal; wait for "Ready"
 *   3. pnpm poster                      # POSTER_URL / CHROME_PATH are optional
 *
 * Opens the landing page with ?shield=capture (fixed pose, no animation, no poster
 * layer), screenshots only the shield element with a transparent background at 2x,
 * and encodes AVIF, lowering quality until the file is <= 80 KB.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const MAX_BYTES = 80 * 1024;
const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../public/hero/shield-poster.avif');
const url = process.env.POSTER_URL ?? 'http://localhost:3000/?shield=capture';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: [
    '--no-sandbox',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
});

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.addStyleTag({
    content: `
      html, body { background: transparent !important; }
      body::before, header, footer, [data-shield-poster] { display: none !important; }
      .hero-glow { background-image: none !important; }
      [data-shield-canvas] ~ *, [data-shield-ready] > div:first-child { display: none !important; }
    `,
  });
  const shield = page.locator('[data-shield-ready]');
  await page.waitForSelector('[data-shield-ready="true"]', { timeout: 60_000 });
  await page.waitForTimeout(1500); // let the transmission buffer settle
  const png = await shield.screenshot({ omitBackground: true });

  let quality = 60;
  let avif = await sharp(png).avif({ quality, effort: 9 }).toBuffer();
  while (avif.length > MAX_BYTES && quality > 10) {
    quality -= 5;
    avif = await sharp(png).avif({ quality, effort: 9 }).toBuffer();
  }
  if (avif.length > MAX_BYTES)
    throw new Error(`Poster is ${avif.length} B even at quality ${quality}`);

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, avif);
  console.log(`wrote ${out}: ${(avif.length / 1024).toFixed(1)} KB (avif quality ${quality})`);
} finally {
  await browser.close();
}
