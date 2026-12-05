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
| 1 | Analyze API route | P2 | planned |
| 2 | Check page | P2 | planned |
| 3 | Result view | P2 | planned |
| 4 | Link intel client | P2 | planned |
| 5 | Regions API and region detection | P2 | planned |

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
  - [ ] Engine wiring in web (catalog, region map, assessor from env)
  - [ ] Thin route with Arcjet, validation and errors
  - [ ] Degraded path, 6 s AI cap, structured log line
  - [ ] Preview proof (demo samples, 11th request refused)
- [ ] Verify it: `/check verify analyze api route`
- [ ] Review it: `/check review analyze api route`
- [ ] Test it: `/test analyze api route`
spec [0001](../../specs/web/0001-analyze-api-route.md)

### 2. Check page · needs a decision
`/check`: one input for a message or link, category chips, a region picker, and an honest loading state. The landing hero's checker box leads here.
**Done when:** a visitor on a phone can paste text or a link, pick a category and region, and submit; the scan animation shows under 1 s of motion before content; the hero checker box opens `/check` with its text carried over.
- [ ] Design it (spec): `/architect check page`

### 3. Result view · needs a decision
The verdict screen: risk band, confidence, red flags with the evidence highlighted in the original text, "couldn't verify", the link report, what to do now, where to report, and "Was this right?".
**Done when:** every flag shows at least one piece of evidence highlighted in the original text; the copy never says "safe"; a rules only result shows its notice; "Was this right?" logs to the console only (persistence is P5); it passes the performance budget on throttled mobile.
- [ ] Design it (spec): `/architect result view`

### 4. Link intel client · needs a decision · GA
The network side of link checks, injected into the engine: safe redirect resolution and domain age lookup.
**Done when:** redirects resolve with HEAD or GET without reading the body, a 3 s timeout, at most 5 hops and no cookies; domain age comes from RDAP when the TLD is covered and is simply missing otherwise (never an error); a user submitted URL is never fetched for its body, rendered or executed.
- [ ] Design it (spec): `/architect link intel client`

### 5. Regions API and region detection · needs a decision
`GET /api/regions` lists the region packs, and a helper picks a sensible default region for the check page.
**Done when:** the endpoint returns code and name for each region pack; the check page preselects a region from the helper and the user can change it.
- [ ] Design it (spec): `/architect regions api and region detection`

## Legend
- **Next step** is the first unticked box. **needs a decision** means run `/architect` first.
- **Status:** `planned` → `in-progress` → `done`, plus `existing` (built before this scope existed) and `dropped`.
- **Workflow tier tag** (`· GA`) adds a fresh model `/check review` and `/document` for that feature.
- Atomic build tasks live in each spec's `## Build plan`, not here.
