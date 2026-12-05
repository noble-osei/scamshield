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
| 1 | Analyze API route | P2 | in-progress |
| 2 | Check page | P2 | in-progress |
| 3 | Result view | P2 | in-progress |
| 4 | Link intel client | P2 | in-progress |
| 5 | Regions API | P2 | planned |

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
- [ ] Build it: `/develop analyze api route`
  - [x] Engine wiring in web (catalog, region map, assessor from env)
  - [x] Thin route with Arcjet, validation and errors
  - [x] Degraded path, 6 s AI cap, structured log line
  - [ ] Preview proof (demo samples, 11th request refused)
- [ ] Verify it: `/check verify analyze api route`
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
- [ ] Build it: `/develop link intel client`
  - [x] Safe redirect resolver with the connect time address check
  - [x] RDAP domain age with the bundled bootstrap and caches
  - [ ] Injected into `/api/analyze`, preview proof
- [ ] Verify it: `/check verify link intel client`
- [ ] Review it: `/check review link intel client`
- [ ] Test it: `/test link intel client`
spec [_root/0001](../../specs/_root/0001-link-intel.md) · code in `apps/web/lib/link-intel/`

### 5. Regions API
`GET /api/regions` lists the region packs (code and name) for other clients (the extension in P8). Region detection moved into the check page (spec 0002, AC-3).
**Done when:** the endpoint returns `global` plus code and name for each region pack, reusing `lib/engine/catalog.ts` (spec 0001), with Arcjet shield and a generous rate limit.
- [ ] Build it: `/develop regions api`

## Legend
- **Next step** is the first unticked box. **needs a decision** means run `/architect` first.
- **Status:** `planned` → `in-progress` → `done`, plus `existing` (built before this scope existed) and `dropped`.
- **Workflow tier tag** (`· GA`) adds a fresh model `/check review` and `/document` for that feature.
- Atomic build tasks live in each spec's `## Build plan`, not here.
