// Renders the synthetic screenshots and writes their eval lines (spec _root/0002 step 3).
//   pnpm --filter @scamshield/core render:screenshots
// Needs a Chromium: set CHROMIUM_PATH, or install Playwright's browser. Fully offline: the page is
// built from the samples in screenshot-samples.ts, with no remote font, image or script. Output is
// data/eval/images/<id>.png (rendered to a staging folder and swapped in at the end) plus data/eval/synthetic-screenshots-{dev,holdout}.jsonl, where each
// expected region is the bounding box of the message bubble that carries the key quote, normalized to 0..1 of the image.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  SCREENSHOT_SAMPLES,
  sampleText,
  type Part,
  type ScreenshotSample,
} from './screenshot-samples.ts';

const root = join(fileURLToPath(new URL('..', import.meta.url)), '..', '..');
const evalDir = join(root, 'data/eval');
const imagesDir = join(evalDir, 'images');
// Everything is rendered here first and swapped in at the end, so an interrupted run leaves the
// previous PNGs and JSONL (a matched pair) untouched. Same filesystem as the targets, so renames are cheap.
const stageDir = join(evalDir, '.render-stage');
const oldDir = join(evalDir, '.render-old');

/** CSS pixels of the phone screen; the PNG is 2x this. */
const VIEWPORT = { width: 390, height: 480 } as const;
const SCALE = 2;

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const part = (p: Part): string =>
  typeof p === 'string'
    ? esc(p)
    : `<span class="mark" data-flag="${esc(p.flag)}">${esc(p.quote)}</span>`;

const STYLES = `
*{box-sizing:border-box;margin:0}
body{width:${VIEWPORT.width}px;height:${VIEWPORT.height}px;overflow:hidden;font-family:"Liberation Sans",Arial,Helvetica,sans-serif;font-size:15px;line-height:1.35;color:#111}
.status{display:flex;justify-content:space-between;padding:8px 16px;font-size:12px;font-weight:600}
.head{padding:10px 16px;font-weight:600;font-size:17px}
.day{align-self:center;font-size:12px;padding:3px 10px;border-radius:10px;margin:10px 0 6px}
.chat{display:flex;flex-direction:column;padding:0 12px;gap:6px}
.row{display:flex;flex-direction:column;max-width:82%}
.row.me{align-self:flex-end;align-items:flex-end}
.row.them{align-self:flex-start;align-items:flex-start}
.bubble{padding:9px 12px;border-radius:16px;overflow-wrap:anywhere}
.time{font-size:11px;margin:2px 6px 0;color:#6b7280}
.sms{background:#fff}.sms .head{text-align:center;border-bottom:1px solid #e5e7eb;background:#f9fafb}
.sms .day{background:#f3f4f6;color:#4b5563}
.sms .them .bubble{background:#e5e7eb}.sms .me .bubble{background:#2563eb;color:#fff}
.whatsapp{background:#e5ddd5}.whatsapp .status{background:#075e54;color:#fff}
.whatsapp .head{background:#075e54;color:#fff}
.whatsapp .day{background:#fff;color:#4b5563}
.whatsapp .bubble{border-radius:8px}
.whatsapp .them .bubble{background:#fff}.whatsapp .me .bubble{background:#dcf8c6}
`;

export function pageHtml(s: ScreenshotSample): string {
  const bubbles = s.bubbles
    .map(
      (b) =>
        `<div class="row ${b.from}"><div class="bubble">${b.parts.map(part).join('')}</div><div class="time">${esc(b.time)}</div></div>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STYLES}</style></head>
<body class="${s.style}"><div class="status"><span>9:41</span><span>5G 87%</span></div>
<div class="head">${esc(s.sender)}</div>
<div class="chat"><div class="day">Today</div>${bubbles}</div></body></html>`;
}

/** `[x, y, w, h]` rounded to 4 decimals, 0..1 of the screen. */
type Region = [number, number, number, number];
const round = (n: number): number => Math.round(n * 10_000) / 10_000;

async function main(): Promise<void> {
  // A run that stopped mid-swap can leave the previous PNGs only in oldDir: put them back first.
  if (!existsSync(imagesDir) && existsSync(oldDir)) renameSync(oldDir, imagesDir);
  rmSync(stageDir, { recursive: true, force: true });
  rmSync(oldDir, { recursive: true, force: true });
  mkdirSync(join(stageDir, 'images'), { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox'],
  });
  const lines: Record<'dev' | 'holdout', string[]> = { dev: [], holdout: [] };
  try {
    for (const s of SCREENSHOT_SAMPLES) {
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
      const page = await context.newPage();
      await page.setContent(pageHtml(s), { waitUntil: 'load' });
      const regions = await page.$$eval('[data-flag]', (els) =>
        els.map((el) => {
          // The bubble that carries the quote: the pipeline's boxes are segment (line or bubble) level, not word level.
          const r = (el.closest('.bubble') ?? el).getBoundingClientRect();
          return {
            flag: el.getAttribute('data-flag') ?? '',
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
          };
        }),
      );
      const png = await page.screenshot({ type: 'png' });
      writeFileSync(join(stageDir, 'images', `${s.id}.png`), png);
      await context.close();
      const expectedRegions = regions.map((r) => ({
        flag: r.flag,
        region: [
          round(r.x / VIEWPORT.width),
          round(r.y / VIEWPORT.height),
          round(r.w / VIEWPORT.width),
          round(r.h / VIEWPORT.height),
        ] satisfies Region,
      }));
      lines[s.split].push(
        JSON.stringify({
          id: s.id,
          category: s.category,
          region: 'gh',
          expected: s.expected,
          text: sampleText(s),
          image: `images/${s.id}.png`,
          imageSha256: createHash('sha256').update(png).digest('hex'),
          expectedFlags: s.expectedFlags,
          expectedRegions,
          source: 'synthetic',
          basis: s.basis,
          notes: s.notes,
        }),
      );
    }
  } catch (err) {
    rmSync(stageDir, { recursive: true, force: true });
    throw err;
  } finally {
    await browser.close();
  }
  for (const split of ['dev', 'holdout'] as const)
    writeFileSync(
      join(stageDir, `synthetic-screenshots-${split}.jsonl`),
      `${lines[split].join('\n')}\n`,
    );
  // Swap in: the PNG folder first, then the two JSONL files (each rename replaces its target in one step).
  if (existsSync(imagesDir)) renameSync(imagesDir, oldDir);
  renameSync(join(stageDir, 'images'), imagesDir);
  for (const split of ['dev', 'holdout'] as const)
    renameSync(
      join(stageDir, `synthetic-screenshots-${split}.jsonl`),
      join(evalDir, `synthetic-screenshots-${split}.jsonl`),
    );
  rmSync(oldDir, { recursive: true, force: true });
  rmSync(stageDir, { recursive: true, force: true });
  console.log(`Rendered ${SCREENSHOT_SAMPLES.length} screenshots to data/eval/images/`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
