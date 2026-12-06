# Scope: ScamShield web (`apps/web`)

The Next.js app: the landing page, the check flow and its API routes.

**Build approach:** Tracer Bullet (each slice works end to end through every layer before the next one starts).
**Workflow:** Beta (`/check verify`, then `/test`). Features tagged `· GA` also get a fresh model `/check review` and `/document`.

_These are recommendations to keep the build orderly, not requirements. You decide when a feature is `done`._

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| A | Design system and styleguide | Foundation | existing |
| B | Landing page | P1 | existing |
| 1 | Analyze API route | P2 | done |
| 2 | Check page | P2 | done |
| 3 | Result view | P2 | done |
| 4 | Link intel client | P2 | done |
| 5 | Regions API | P2 | done |
| 6 | Safe Browsing client | P3 | in-progress |
| 7 | Image upload on the analyze route | P3 | in-progress |
| 8 | Screenshot upload on the check page | P3 | in-progress |
| 9 | Screenshot evidence boxes and link report card | P3 | in-progress |
| 10 | Guided input on the analyze route | P4 | in-progress |
| 11 | Guided forms for job and investment offers | P4 | in-progress |
| 12 | Claims table and "How to verify this yourself" | P4 | in-progress |

## Existing

### A. Design system and styleguide · existing
Tokens, fonts, base layout, nav and footer, restyled primitives and the risk badge (P0). code in `apps/web/app/`, `apps/web/components/`, `/styleguide`

### B. Landing page · existing
Hero with the checker box, 3D glass shield with a live poster, the "Anatomy of a scam" story, bento, How it works, privacy and final CTA (P1 and fixes through #38). code in `apps/web/components/landing/`

## Phase 2: the check flow, end to end

### 1. Analyze API route · GA
`POST /api/analyze` takes text or a URL, runs the engine from `packages/core` and returns an `Assessment`. It is the first public route that calls the AI, so rate limiting ships with it.
**Done when:** valid input returns an `Assessment`; bad input returns `{ error: { code, message } }` with the right status; the 11th request in a minute from one IP is refused politely; an AI rate limit or outage returns a rules only result with low confidence and a notice (a 200, never a 500).
- [x] Design it (spec): [0001](../../specs/web/0001-analyze-api-route.md)
- [x] Build it: `/develop analyze api route`
  - [x] Engine wiring in web (catalog, region map, assessor from env)
  - [x] Thin route with Arcjet, validation and errors
  - [x] Degraded path, 6 s AI cap, structured log line
  - [x] Preview proof (demo samples, 11th request refused)
- [x] Verify it: `/check verify analyze api route`
- [x] Review it: `/check review analyze api route`
- [x] Test it: `/test analyze api route`
spec [0001](../../specs/web/0001-analyze-api-route.md) · code in `apps/web/app/api/analyze/`, `apps/web/lib/engine/`

### 2. Check page
`/check`: one input for a message or link, category chips, a region picker, and an honest loading state. The landing hero's checker box leads here.
**Done when:** a visitor on a phone can paste text or a link, pick a category and region, and submit; the scan animation shows under 1 s of motion before content; the hero checker box opens `/check` with its text carried over.
- [x] Design it (spec): [0002](../../specs/web/0002-check-flow-ui.md) (shared with feature 3)
- [x] Build it: `/develop check flow ui` (one build with feature 3)
  - [x] Thin thread: input, smart input, submit, errors, hand off to /result
  - [x] Category chips and region picker with detection
  - [x] Scan line, timed steps, 429 cooldown, reduced motion
  - [x] Landing hero hand off (auto start), screenshot button hidden until P3
- [x] Verify it: `/check verify check flow ui`
- [x] Test it: `/test check flow ui`
spec [0002](../../specs/web/0002-check-flow-ui.md)
code in `apps/web/app/check/`, `apps/web/app/result/`, `apps/web/components/check/`, `apps/web/components/result/`, `apps/web/lib/check/`

### 3. Result view
The verdict screen: risk band, confidence, red flags with the evidence highlighted in the original text, "couldn't verify", the link report, what to do now, where to report, and "Was this right?".
**Done when:** every flag shows at least one piece of evidence highlighted in the original text; the copy never says "safe"; a rules only result shows its notice; "Was this right?" logs to the console only (persistence is P5); it passes the performance budget on throttled mobile.
- [x] Design it (spec): [0002](../../specs/web/0002-check-flow-ui.md) (shared with feature 2)
- [x] Build it: `/develop check flow ui` (one build with feature 2)
  - [x] Risk band, summary, flag cards, empty state
  - [x] Evidence highlights with the offset check
  - [x] Link report, couldn't verify, what to do now, report channels, feedback
  - [x] Metadata, accessibility pass, Lighthouse proof (numbers in the PR)
- [x] Verify it: `/check verify check flow ui`
- [x] Test it: `/test check flow ui`
spec [0002](../../specs/web/0002-check-flow-ui.md)
code in `apps/web/app/check/`, `apps/web/app/result/`, `apps/web/components/check/`, `apps/web/components/result/`, `apps/web/lib/check/`

### 4. Link intel client · GA
The network side of link checks, injected into the engine: safe redirect resolution and domain age lookup.
**Done when:** redirects resolve with HEAD or GET without reading the body, a 3 s timeout, at most 5 hops and no cookies; domain age comes from RDAP when the TLD is covered and is simply missing otherwise (never an error); a user submitted URL is never fetched for its body, rendered or executed.
- [x] Design it (spec): [_root/0001](../../specs/_root/0001-link-intel.md) (shared with core feature 1)
- [x] Build it: `/develop link intel client`
  - [x] Safe redirect resolver with the connect time address check
  - [x] RDAP domain age with the bundled bootstrap and caches
  - [x] Injected into `/api/analyze`, preview proof
- [x] Verify it: `/check verify link intel client`
- [x] Review it: `/check review link intel client`
- [x] Test it: `/test link intel client`
spec [_root/0001](../../specs/_root/0001-link-intel.md) · code in `apps/web/lib/link-intel/`

### 5. Regions API
`GET /api/regions` lists the region packs (code and name) for other clients (the extension in P8). Region detection moved into the check page (spec 0002, AC-3).
**Done when:** the endpoint returns `global` plus code and name for each region pack, reusing `lib/engine/catalog.ts` (spec 0001), with Arcjet shield and a generous rate limit.
- [x] Build it: `/develop regions api`

## Phase 3: links and screenshots

### 6. Safe Browsing client · GA
Look up each link in Google Safe Browsing (Lookup API v4) and hand the result to the engine as the `safeBrowsing` fact it already understands. A match is cached for Google's `cacheDuration` and a clean result for 5 minutes.
**Done when:** a Safe Browsing listed test URL comes back `flagged` and the result is `high` with that link as evidence; a clean URL is `not-flagged`; a missing key, quota error or timeout gives `unavailable` (never an error and never a slower check than the link deadline); repeated lookups inside a match's `cacheDuration` (or 5 minutes for a clean result) reuse the cache, except when all 2000 cache entries are unexpired matches (then a new answer is not cached); the key never reaches the browser.
- [x] Design it (spec): [web/0004](../../specs/web/0004-safe-browsing-client.md)
- [x] Build it: `/develop safe browsing client`
  - [x] Core contract: threat type and expiry on link facts
  - [x] Lookup v4 client with caches, wired into link intel inside the deadline, live proof
- [ ] Verify it: `/check verify safe browsing client`
- [ ] Review it: `/check review safe browsing client`
- [x] Test it: `/test safe browsing client`
spec [web/0004](../../specs/web/0004-safe-browsing-client.md) · code in `apps/web/lib/link-intel/`, `packages/core/src/types.ts`, `packages/core/src/schemas/assessment.ts`

### 7. Image upload on the analyze route · GA
`POST /api/analyze` also accepts a multipart body with one `image`, so a screenshot can be checked. The image lives in memory only.
**Done when:** PNG, JPG and WebP files up to 5 MB can be checked from the browser, which shrinks them before upload; the route itself accepts files up to 4 MB (bodies up to 4.2 MB, under Vercel's 4.5 MB limit) and refuses larger ones with `413`. Types are decided by the file's real bytes and not its name or declared type; anything else gets a `{ error }` with the right status; metadata (EXIF and the like) is stripped before the image goes anywhere; nothing is written to disk, storage or logs; the route keeps its Arcjet protection, and image checks meet p95 under 12 s or degrade honestly.
- [x] Design it (spec): [_root/0002](../../specs/_root/0002-screenshot-pipeline.md) (shared with core features 3 and 4)
- [x] Build it: `/develop image upload route` (spec build plan step 2)
  - [x] Multipart parse with size caps, byte sniffing
  - [x] `sharp` sanitize (orientation, 2048 px, WebP, no metadata), vision injected, new error codes
- [ ] Verify it: `/check verify image upload route`
- [ ] Review it: `/check review image upload route`
- [x] Test it: `/test image upload route`
spec [_root/0002](../../specs/_root/0002-screenshot-pipeline.md) · code in `apps/web/app/api/analyze/`, `apps/web/lib/engine/`

### 8. Screenshot upload on the check page · in-progress
Let people add a screenshot on `/check` the way they actually have one: drag and drop, paste from the clipboard, or the camera and photo picker on a phone. The screenshot button hidden in P2 comes back.
**Done when:** on a phone and a laptop a visitor can add an image by each of the three ways, see a preview, remove it and submit; files over 5 MB or of the wrong type are refused before upload with a plain message; the scan state and errors work as for text; it meets the performance budget on throttled mobile.
- [x] Design it (spec): [web/0003](../../specs/web/0003-screenshot-upload-evidence-ui.md) (shared with feature 9)
- [x] Build it: `/develop screenshot upload` (spec build plan steps 1 and 2)
  - [x] Button, picker, sniff and shrink, multipart submit, image handed to /result
  - [x] Drop and paste
- [ ] Verify it: `/check verify screenshot upload`
- [x] Test it: `/test screenshot upload`
spec [web/0003](../../specs/web/0003-screenshot-upload-evidence-ui.md) · code in `apps/web/components/check/`, `apps/web/lib/check/`

### 9. Screenshot evidence boxes and link report card
On `/result`, draw each image flag's evidence box over the screenshot, and give each link its own report card: final destination as observed, domain age, look alike match, shortener and the Safe Browsing status with Google's attribution.
**Done when:** boxes sit on the right part of the screenshot at every width, each one tied to its flag; the copy shown on `/result` is held in the browser only (not saved by the server, which processes the upload in memory per feature 7) and is gone when the tab closes; a Google sourced warning uses qualifying language ("suspected", "may be"), says protection isn't perfect and shows "Advisory provided by Google" with the advisory link, and no other warning shows that attribution.
- [x] Design it (spec): [web/0003](../../specs/web/0003-screenshot-upload-evidence-ui.md) (shared with feature 8)
- [ ] Build it: `/develop screenshot evidence` (spec build plan steps 3 and 4)
  - [x] Evidence boxes over the screenshot, numbered and linked to flag cards
  - [x] Link report card with the Safe Browsing line (needs spec web/0004)
- [ ] Verify it: `/check verify screenshot evidence`
- [ ] Test it: `/test screenshot evidence`
spec [web/0003](../../specs/web/0003-screenshot-upload-evidence-ui.md) · code in `apps/web/components/result/`, `apps/web/lib/check/`

## Phase 4: jobs and investments

### 10. Guided input on the analyze route · GA · needs a decision
`POST /api/analyze` accepts the optional `guided` answers for a job or investment check (JSON and multipart), validates them and passes them to the engine.
**Done when:** valid guided answers reach `analyze()`; unknown fields, wrong types or answers for the wrong category get `400 invalid_input`; requests without `guided` behave exactly as before; nothing from `guided` is logged.
- [x] Design it (spec): [_root/0003](../../specs/_root/0003-guided-mode-claims.md) (Proposed)
- [x] Build it: route validation for `guided` in JSON and multipart (AC-1, AC-2); `apps/web/app/api/analyze/schema.ts`. Passed to `analyze()` now that core accepts `AnalyzeInput.guided` (PJA-T01).

### 11. Guided forms for job and investment offers · needs a decision
When someone picks "Job offer" or "Investment" on `/check`, offer 3 to 5 short, skippable questions (who contacted you, what they ask you to pay, what they promise, the organisation's name) next to the message box.
**Done when:** each form works on a phone, every question is skippable, answers go with the check, and switching category keeps or clears answers predictably; `/check` keeps its performance budget.
- [x] Design it (spec): [_root/0003](../../specs/_root/0003-guided-mode-claims.md) (Proposed)
- [x] Build it: the two forms on `/check` and the submit wiring (spec step 3, PJA-T03); answers kept per category until submit, only the selected category's are sent

### 12. Claims table and "How to verify this yourself"
On `/result`, show each claim with its status (verified, unverifiable or suspicious), a short note and its official source, plus a panel of official places to check the offer yourself.
**Done when:** every claim shows its status in words, not colour alone; a suspicious claim from an official list links its source and uses the issuer's wording; nothing ever says an organisation is legitimate or safe; the verify panel lists only official links from the region pack.
- [x] Design it (spec): [_root/0003](../../specs/_root/0003-guided-mode-claims.md) (Proposed)
- [x] Build it: claims table and verify panel on `/result` (PJA-T04)
- [ ] Verify it: `/check verify claims table`

## Legend
- **Next step** is the first unticked box. **needs a decision** means run `/architect` first.
- **Status:** `planned` → `in-progress` → `done`, plus `existing` (built before this scope existed) and `dropped`.
- **Workflow tier tag** (`· GA`) adds a fresh model `/check review` and `/document` for that feature.
- Atomic build tasks live in each spec's `## Build plan`, not here.
