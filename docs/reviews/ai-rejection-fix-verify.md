# /check verify: AI rejection fix (PTC-T05)

Date: 2026-12-05. Branch `p2/a-ai-rejection-fix`. No governing spec (the lead said none is needed); verified against the scope's "Done when" and the task's done when. The "app" here is the engine plus the eval runner, so the evidence is eval output and test runs.

## Behaviors and evidence

| # | Behavior | Evidence | Verdict |
|---|---|---|---|
| 1 | Offline dev unchanged or better (91.7%, FN 0, FP 0) | `pnpm eval:dev` → `Overall accuracy: 91.7% (33/36)`, FN 0, FP 0 | met |
| 2 | Offline demo is 4/5, demo-4 the known link intel exception | `pnpm eval:dev --demo` → `80.0% (4/5)`, only `demo-4` missed | met |
| 3 | Live dev: zero false negatives, no new false positives | `pnpm eval:dev --live` (model `gemini-3.5-flash-lite`, 8 RPM, 298 s, 4 retries, 0 degraded) → `97.2% (35/36)`, FN 0, FP 0 | met |
| 4 | syn-scam-030 and syn-scam-031 at least `suspicious` live | Same run: neither is in the misclassified list (only syn-scam-001 is, `got suspicious`) | met |
| 5 | Live demo not worse than #35 | `pnpm eval:dev --live --demo` → `80.0% (4/5)`, FN 0, FP 0, only demo-4 (`got suspicious`) | met |
| 6 | A rejection with no quote is ignored; a stub AI rejecting every hit cannot take 030/031 to low | `analyze.test.ts` "A9" tests; failing first confirmed: with the guard removed, both 030 and 031 tests failed (`Failed Tests 2`) | met |
| 7 | Rejecting every hit cannot reach `low` even with a good quote and `suggestedRisk: low` (a live model did exactly this for 031) | `score.test.ts` floor tests and `analyze.test.ts` "keeps the warning signs even when the AI quotes the hit words and rates the message low" | met |
| 8 | Lint, typecheck, tests, prettier | `pnpm lint`, `pnpm typecheck`: no output; `pnpm test`: core `459 passed | 1 skipped` | met |

## Not exercised
- Holdout: not run (the task forbids it here).
- A Flash class model: only `gemini-3.5-flash-lite` had free tier quota left today.
- syn-scam-001 (fake MoMo credit alert) stays `suspicious` live and offline; not part of this task.

## Overall: PASS
