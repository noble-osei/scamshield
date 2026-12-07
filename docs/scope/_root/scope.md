# Scope: ScamShield repo wide

Work that spans workspaces: monorepo tooling, CI and deploy, and each phase's production demo.

**Build approach:** Tracer Bullet (each slice works end to end through every layer before the next one starts).
**Workflow:** Beta (`/check verify`, then `/test`).

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| A | Monorepo, CI and Vercel deploy | Foundation | existing |
| B | Data catalog and region pack | Foundation | existing |
| 1 | Phase 2 production demo | P2 | done |
| 2 | Phase 3 production demo | P3 | in-progress |
| 3 | Source link checker | P4 | done |
| 4 | Phase 4 production demo | P4 | done |

## Existing

### A. Monorepo, CI and Vercel deploy · existing
pnpm workspaces, CI (lint, typecheck, test, build, format), Vercel with screenshot branches disabled and docs only builds skipped. code in `./`, `.github/`, `apps/web/vercel.json`

### B. Data catalog and region pack · existing
`data/indicators/core.json`, `data/regions/gh.json` and the evaluation set, validated by schema tests. code in `data/`

## Phase 2: the check flow, end to end

### 1. Phase 2 production demo · done
Prove the slice on production: the five demo samples, the performance budget and the rate limit, with an AI quota that can carry a demo.
**Done when:** on the production URL the 5 samples in `data/eval/demo/` give their expected risk level with evidence; the checker meets the performance budget on throttled mobile; the 11th request in a minute is refused politely; the human has run the P2 demo script (`docs/plan.md`).
- [x] Decide the AI quota for production: decided by the human in HQ on 2026-12-05 (stay on the Gemini free tier, `AI_MODEL` set to Flash-Lite in Vercel, prod key in its own Google Cloud project)
- [x] Human ran the P2 demo script on production (HQ action item, 2026-12-05)

## Phase 3: links and screenshots

### 2. Phase 3 production demo · in-progress
Prove the slice on production: a scam SMS screenshot and a Safe Browsing listed link.
**Done when:** on the production URL a screenshot of a scam SMS returns flags with boxes drawn in the right place; a Safe Browsing listed test URL is flagged with the correct attribution; `SAFE_BROWSING_API_KEY` is set in Vercel (dev key for Preview, prod key for Production); the human has run the P3 demo script (`docs/plan.md`).
- [x] Lead production check (away rule): [P3 production check](../../reviews/2026-12-06-p3-production-verify.md). Passed on production: screenshot flags with image boxes from the API, Safe Browsing test URL flagged, key set for Production. Still open: box placement seen on production (checked on the preview with the same code) and the Preview key
- [ ] Human ran the P3 demo script on production

## Phase 4: jobs and investments

### 3. Source link checker · done
`pnpm data:check-sources` checks every `sourceUrl` in `data/` and reports dead links, run weekly by a scheduled workflow, so official links shown to people stay alive.
**Done when:** the script lists every dead link with its file and entry; the weekly workflow fails (and is visible) on a dead link; temporary network errors don't make it flaky; it never reads page bodies beyond what a link check needs.
- [x] Design it (spec): [_root/0004](../../specs/_root/0004-source-link-checker.md) (Proposed)
- [x] Build it: `pnpm data:check-sources` + weekly workflow (#78)
- [x] Verify it: the weekly workflow ran on main (run 47636540029): 16 ok, 3 unreachable (bot-blocking 403s), 0 dead
- [x] Test it: unit tests shipped with the build (#78): `packages/core/src/data-check/check.test.ts`, `collect.test.ts`, `report.test.ts`

### 4. Phase 4 production demo · done
**Done when:** on the production URL the job and investment demo samples show claims with correct statuses and official sources; no result states an organisation is legitimate; the human has run the P4 demo script (`docs/plan.md`).
- [x] Human ran the P4 demo script on production (2026-12-06). Feedback fixed and live: duplicate report list removed (#87), nav links (#88), smoother scroll past the shield (#89). [P4 production check](../../reviews/2026-12-06-p4-production-verify.md)
