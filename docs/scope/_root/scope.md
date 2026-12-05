# Scope: ScamShield repo wide

Work that spans workspaces: monorepo tooling, CI and deploy, and each phase's production demo.

**Build approach:** Tracer Bullet (each slice works end to end through every layer before the next one starts).
**Workflow:** Beta (`/check verify`, then `/test`).

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| A | Monorepo, CI and Vercel deploy | Foundation | existing |
| B | Data catalog and region pack | Foundation | existing |
| 1 | Phase 2 production demo | P2 | planned |

## Existing

### A. Monorepo, CI and Vercel deploy · existing
pnpm workspaces, CI (lint, typecheck, test, build, format), Vercel with screenshot branches disabled and docs only builds skipped. code in `./`, `.github/`, `apps/web/vercel.json`

### B. Data catalog and region pack · existing
`data/indicators/core.json`, `data/regions/gh.json` and the evaluation set, validated by schema tests. code in `data/`

## Phase 2: the check flow, end to end

### 1. Phase 2 production demo · needs a decision
Prove the slice on production: the five demo samples, the performance budget and the rate limit, with an AI quota that can carry a demo.
**Done when:** on the production URL the 5 samples in `data/eval/demo/` give their expected risk level with evidence; the checker meets the performance budget on throttled mobile; the 11th request in a minute is refused politely; the human has run the P2 demo script (`docs/plan.md`).
- [ ] Decide the AI quota for production (spec): `/architect phase 2 production demo`
