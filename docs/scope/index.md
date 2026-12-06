# Scope: ScamShield (monorepo map)

ScamShield helps people in Ghana and beyond check a suspicious message, link or offer and see the red flags with evidence. Phase order and lanes come from `docs/plan.md`; this scope tracks the current slice feature by feature.

**Build approach:** Tracer Bullet (each slice works end to end through every layer before the next one starts).
**Workflow:** Beta (after `/develop`: `/check verify`, then `/test`). Security sensitive features carry `· GA`.

| Workspace | Scope | Rollup |
|---|---|---|
| `apps/web` | [web/scope.md](web/scope.md) | 5 of 12 planned done · 2 existing |
| `packages/core` | [core/scope.md](core/scope.md) | 2 of 5 planned done · 3 existing |
| repo wide | [_root/scope.md](_root/scope.md) | 1 of 4 planned done · 2 existing |

Current slice: **Phase 3, links and screenshots** (`docs/plan.md` P3). Phase 2 is done (closed 2026-12-05). Phases 0 and 1 are enrolled as `existing`.
