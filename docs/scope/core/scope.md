# Scope: ScamShield engine (`packages/core`)

The analysis engine: pure TypeScript, no network clients of its own, fully unit tested. Network work is injected.

**Build approach:** Tracer Bullet (each slice works end to end through every layer before the next one starts).
**Workflow:** Beta (`/check verify`, then `/test`).

_These are recommendations to keep the build orderly, not requirements. You decide when a feature is `done`._

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| A | Engine pipeline | P1 | existing |
| B | AI assessment module | P1 | existing |
| C | Evaluation runner and tuning | P2 | existing |
| 1 | Link intel rules | P2 | done |
| 2 | AI rejection fix | P2 | done |
| 3 | Vision path | P3 | in-progress |
| 4 | Screenshot fixtures | P3 | in-progress |
| 5 | Guided claims | P4 | in-progress |

## Existing

### A. Engine pipeline · existing
`extract`, the rules matcher with `supersedes` and keyword negation, `score`, `recommend` and the `analyze()` orchestrator, with fixtures. Spec: `docs/specs/p1-engine.md`. code in `packages/core/src/`

### B. AI assessment module · existing
Structured output through the AI SDK, evidence quote verification, degraded mode, retry and throttle for the free tier. code in `packages/core/src/ai/`

### C. Evaluation runner and tuning · existing
`pnpm eval:dev` with the holdout guard, offline and live modes; keyword tuning on the dev split (91.7% offline). code in `packages/core/src/eval/`, `packages/core/scripts/eval.ts`

## Phase 2: the check flow, end to end

### 1. Link intel rules
The pure side of link checks: known shorteners and lookalike detection (edit distance plus homoglyphs) against the brand list in core and the region pack, turned into flags with evidence.
**Done when:** `paypa1`-style domains flag as lookalikes of a listed brand with the matched brand as evidence; real brand domains and unrelated domains do not flag; known shorteners are labelled; demo-4 reaches its expected level offline.
- [x] Design it (spec): [_root/0001](../../specs/_root/0001-link-intel.md) (shared with web feature 4)
- [x] Build it: `/develop link intel rules` (code in `packages/core/src/links/`, `packages/core/src/analyze.ts`)
  - [x] `checkDomain` with homoglyph folding and the public suffix list
  - [x] `UrlIntelClient` returns network facts; `analyze()` merges; eval rerun
- [x] Verify it: `/check verify link intel rules`
- [x] Test it: `/test link intel rules`
spec [_root/0001](../../specs/_root/0001-link-intel.md)

### 2. AI rejection fix
With AI on, two dev scams (syn-scam-030, syn-scam-031) dropped to low because the AI rejected weak but real rule hits. Adjust the prompt or the rejection rule so a rejection needs a stated reason and cannot erase every warning sign.
**Done when:** live `pnpm eval:dev --live` has zero false negatives on dev and no new false positives; the change has tests; the holdout is not used.
- [x] Build it: `/develop ai rejection fix` (code in `packages/core/src/score/`, `packages/core/prompts/assess.md`)

## Phase 3: links and screenshots

### 4. Screenshot fixtures · in-progress
Ten screenshot samples with their expected risk level, flags and evidence boxes, so the vision path can be measured the way text is. They are synthetic (decided by the human, 2026-12-05): realistic SMS and WhatsApp screenshots rendered from made up messages, so they hold no real personal data.
**Done when:** ten samples (scams and normal messages, Ghana relevant) sit beside the existing eval data with expected results; they pass the data schema tests; the holdout rule applies to them too.
- [x] Design it (spec): [_root/0002](../../specs/_root/0002-screenshot-pipeline.md) (shared with web feature 7 and core feature 3)
- [x] Build it: `/develop screenshot fixtures` (spec build plan steps 3 and 4)
  - [x] Render script and 10 synthetic screenshots (7 dev, 3 holdout) with expected regions
  - [x] `pnpm eval:dev --images --live` with box hits
- [ ] Verify it: `/check verify screenshot fixtures`
- [x] Test it: `/test screenshot fixtures`
spec [_root/0002](../../specs/_root/0002-screenshot-pipeline.md) · code in `packages/core/scripts/`, `data/eval/`

### 3. Vision path · GA · in-progress
For an image, the model reads the screenshot directly, returns the text it sees plus evidence boxes, and then the normal rules pipeline runs on that text. No separate OCR service.
**Done when:** a scam SMS screenshot returns flags whose image evidence boxes point at the right words; extracted text quotes are verified against the extracted text, and boxes are checked to be inside the image; an unreadable image gives low confidence and says so; an AI failure on an image degrades honestly; the screenshot fixtures reach their expected levels.
- [x] Design it (spec): [_root/0002](../../specs/_root/0002-screenshot-pipeline.md) (shared with web feature 7 and core feature 4)
- [x] Build it: `/develop vision path` (spec build plan step 1)
  - [x] `ImageTranscriber` contract and Google transcriber with box conversion
  - [x] `analyze()` transcribe step, combined rules text, typed errors, quote to box mapping
- [ ] Verify it: `/check verify vision path`
- [ ] Review it: `/check review vision path`
- [x] Test it: `/test vision path`
spec [_root/0002](../../specs/_root/0002-screenshot-pipeline.md) · code in `packages/core/src/ai/`, `packages/core/src/analyze.ts`

## Phase 4: jobs and investments

### 5. Guided claims · GA · needs a decision
Turn guided answers and the message into structured claims (pay to work, promised returns, the organisation named, how they reached you), sort each into verified, unverifiable or suspicious, and match organisation names against the region pack's official lists as `official-list` evidence with the source link.
**Done when:** the job and investment demo samples produce claims with the expected statuses and official sources; a claim is `verified` only with an official source from the region pack; no output ever certifies an organisation; official list matches keep the issuer's wording rule (`gh-sec-unlicensed` note).
- [x] Design it (spec): [_root/0003](../../specs/_root/0003-guided-mode-claims.md) (In Progress)
- [x] Build core: `GuidedSchema`, `AnalyzeInput.guided`, the answers prompt block, deterministic claims, merge and enforcement, `howToVerify` (Ghana: job and investment), `expectedClaims` in the demo eval (PJA-T01)

## Legend
- **Next step** is the first unticked box. **needs a decision** means run `/architect` first.
- **Status:** `planned` → `in-progress` → `done`, plus `existing` (built before this scope existed) and `dropped`.
- Atomic build tasks live in each spec's `## Build plan`, not here.
