# /check verify: check flow UI (spec web/0002) · 2026-12-05

**Verdict: PASS for the UI contract, run against a stand in `/api/analyze`. The real route is still owed (BLOCKED until PTC-T06 merges).**

## How it was run
Production build (`next build` then `next start`) driven with headless Chromium (Playwright). Pam's `/api/analyze` (PTC-T06) had not merged, so a scratch stub route returned fixed assessments (high, low, degraded, 400, 429, slow). The stub was never committed. Screenshots are on branch `screenshots/p2/b-check-flow-ui`.

## Per criterion
| AC | Verdict | Evidence |
|---|---|---|
| AC-1 | met | Idle page at 360/768/1440; five chips, one selectable at most (clicked Link then Job offer, only Job offer pressed); Check disabled when empty and at 10,001 chars; count "9,100 / 10,000 characters" past 9,000; Check container is `position: sticky` at 360. |
| AC-2 | met | Request bodies seen on the wire: `{"text":"hello","region":"global","category":"job"}`, `{"url":"https://paypa1-secure.com/login","region":"global"}`, and the same link in a sentence sent as `text`. Never both. Unit tests too. |
| AC-3 | met | Time zone Africa/Accra gave `gh`; Europe/London gave `global`; after choosing Global and reloading, the saved choice won. |
| AC-4 | met | Loading screenshots show the content, scan line and step labels; `role=status` live region; result navigates as soon as the response arrives. |
| AC-5 | met | Result reached `/result`; URL has no content; no request URL contained the typed text. |
| AC-6 | met | 400 shows the route message and keeps the input; 429 (`Retry-After: 8`) shows the message plus a countdown and disables Check, then re-enables; network failure copy covered by unit test only (not forced in the browser). |
| AC-7 | met | High, low and degraded result screenshots at 360/768/1440 show the sections in the specified order. |
| AC-8 | met | Highlights drawn only on matching offsets (unit tests for mismatch and overlap); tapping a highlight pulses its flag card (observed `pulse` class at 3 widths). |
| AC-9 | met | Degraded and low screenshots show the exact lines; rendered text scanned for banned words in tests. |
| AC-10 | met | Link card screenshot; `.gh` wording and neutral unknown age covered by tests. |
| AC-11 | met | Link hrefs asserted in tests (tel, tel with %23, sms, wa.me, mailto, https with rel); "Reported by" shown in the screenshot. |
| AC-12 | met | Clicked Yes: "Thanks, noted." and one `console.info('feedback', { assessmentId, helpful })` with no content. |
| AC-13 | met | Direct `/result` shows the empty state; "Check something else" clears the result and opens an empty `/check`; a schema invalid stored value shows the empty state. |
| AC-14 | met | Hero text typed, Check clicked, `/check` started the check, landed on `/result`; no URL contained the text; empty hero just opens `/check`; "Add screenshot" is gone. |
| AC-15 | partly met | Lighthouse mobile (default throttling) on the production build: /check LCP 1.0 s, CLS 0, 164 KB of JS transferred; /result LCP 1.0 s, CLS 0, 170 KB. Preview on Vercel and true Fast 3G not run. Reduced motion: scan line hidden, static "Checking…" shown. No GSAP, Lenis, Motion or Three in these routes. |
| AC-16 | partly met | Focus lands on the risk heading after navigation (observed at 3 widths); labels, `<mark>` with accessible names, risk word plus icon. Not run with a real screen reader. |
| AC-17 | met | `/check` title "Check a message or link · ScamShield", no robots meta; `/result` has `noindex, nofollow`. |

## Blocked or owed
- The 5 demo samples through the real `/api/analyze` on a preview (needs PTC-T06 merged and keys).
- Lighthouse on the Vercel preview with Fast 3G, and a screen reader pass.
- The real network failure and the real 429 header from Arcjet (stub values used).

## Worth a look in review
- Core's zod schema is about 46 KB gz. `/check` uses a light shape guard; `/result` validates with `AssessmentSchema` loaded on demand, and `/check` warms that chunk after 3 s.
- Heavy WebGL on the landing page makes the first soft navigation from `/` slow on this sandbox's software renderer; not a /check cost.
