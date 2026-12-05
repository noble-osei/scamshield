# /check verify: check flow UI, real route and catalog (spec web/0002) · 2026-12-05

**Verdict: PASS for the UI against the real `/api/analyze`, with three owed items (listed below). The AI backed risk levels could not be recorded today.**

Follows `2026-12-05-check-flow-ui-verify.md`, which ran against a stub route and listed items as owed. This run covers those items.

## How it was run
Production build (`next build`, `next start`) of this branch, driven with headless Chromium through the real `/check` form and the real `POST /api/analyze` (Pam's route, PTC-T06). Environment: the sandbox's dev `ARCJET_KEY` and AI variables. Screenshots are on `screenshots/p2/b-check-flow-wiring`.

Two environment limits, both outside the code:
- **The dev Gemini key is out of free tier quota** (HTTP 429 from Google, "limit: 20 per day", retry in about 15 hours). So every check ran the rules only path: the route returned 200 with `engine.degraded: true`, confidence low and the degraded notice. This is also real evidence for the degraded path.
- **Arcjet:** locally there is no client IP, so Arcjet logs a fingerprint error and the route carries on (`arcjet: "error"`); the bot and rate limit rules were not exercised. With `ARCJET_ENV=development` the rules do run and Arcjet denies headless Chromium (`deny:bot`, 403), as expected. A run in a real browser on the preview is still owed.

## The 5 demo samples through the real flow
Typed into `/check`, category chip and region set as in `data/eval/demo/demo.jsonl`, Check pressed, `/result` read.

| Sample | Expected | Shown | Confidence | Flags | Highlights |
|---|---|---|---|---|---|
| demo-1 bank code | high | High risk | Low (degraded) | 3 | 3 |
| demo-2 job offer (gh) | high | High risk | Low (degraded) | 7 | 6 |
| demo-3 order shipped | low | Low risk | Low (degraded) | 0 | 0 |
| demo-4 look-alike PayPal link | high | **Low risk** | Low (degraded) | 0 | 0 |
| demo-5 investment (gh) | high | High risk | Low (degraded) | 5 | 7 |

Finding for the engine owners, not a UI defect: **demo-4 shows "Low risk"** in rules only mode. The link card lists `paypa1-account-restore.help` but nothing says it looks like paypal.com, because link intel (web feature 4) and the AI are not in play. The page does show the degraded notice and "No strong warning signs found. That isn't a guarantee." A look-alike link that reads Low risk is worth fixing before launch (a rule for an account threat plus an unknown domain, or link intel).

## Other states
| State | Evidence |
|---|---|
| Degraded | Every run above: notice "Our AI review wasn't available, so only automatic checks ran. Treat this result with extra care." |
| 400 | Direct request `{"text":"hello","region":"zz"}` returned `400 {"error":{"code":"invalid_region","message":"That region isn't available yet."}}`. The form message path is covered by tests; the form cannot produce this input by itself. |
| 403 (Arcjet deny) | With `ARCJET_ENV=development`, `/check` showed "This request was blocked. If you're using the site normally, try again in a moment." inline and kept the input (`real-403-denied.png`). |
| Regions | `/check` lists `global:Global` and `gh:Ghana` from `lib/engine/catalog.ts`. `FALLBACK_REGIONS` is removed. |

## Performance (Lighthouse mobile, simulated Fast 3G: 562.5 ms RTT, 1.6 Mbps, 4x CPU)
Run on the **local production build**, not a Vercel preview.

| Route | LCP | FCP | CLS | TBT | JS transferred |
|---|---|---|---|---|---|
| /check | 3.4 s | 3.4 s | 0 | 460 ms | 165 KB |
| /result (empty state) | 3.4 s | 3.4 s | 0.054 | 290 ms | 171 KB |
| /styleguide (baseline, not mine) | 2.8 s | 2.8 s | | | |

JS is under 200 KB. **LCP is over the 2.5 s budget on true Fast 3G**, but FCP equals LCP and the page without any of this work (`/styleguide`) already takes 2.8 s: the floor is the shared shell (two Geist font files of about 70 KB each, plus CSS, behind a 562 ms round trip), which lives in `app/layout.tsx` and `fonts.ts`, outside this task. With Lighthouse's default mobile throttling the same pages measure LCP 1.0 s.

## Still owed
- Run the flow once in a real browser on the preview (Arcjet bot and rate limit rules, the real 429 and `Retry-After`).
- AI backed risk levels for the 5 samples, once the dev Gemini quota resets or the key is changed.
- A screen reader pass, and the shell font cost above (needs a decision on `layout.tsx`/`fonts.ts`).
