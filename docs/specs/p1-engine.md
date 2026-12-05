# Spec: P1 engine decisions

Status: **Accepted** (standalone decision spec, 2026-12-05; decided by the lead while the human was away, as they approved). Applies to P1 tasks A2–A5. Extends `docs/project.md` §7.1.

## 1. Module layout (`packages/core/src`)

| Folder | Owns | Task |
|---|---|---|
| `extract/` | `extract(text) → Features` (URLs, phones, emails, money amounts, percentages, deadlines/time pressure, org names) + the `FEATURES` flags | A2 |
| `rules/` | `matchRules(input, features, catalog, region) → RuleHit[]` with evidence spans | A3 |
| `score/` | `score(hits, ctx: { aiReview?, textLength, imageUnreadable?, degraded }) → { risk, confidence }` | A3 |
| `recommend/` | `recommend(confirmed, category, catalog, region) → { recommendations, reportTo }` | A4 |
| `analyze.ts` | `analyze(input, deps) → Assessment` orchestrator | A4 |
| `ai/` + `../prompts/assess.md` | AI assessment module behind the `AiAssessor` interface | A5 |
| `fixtures/` (`packages/core/fixtures/`) | Input fixtures for tests and `pnpm fixtures` | A2 creates; all add |

**Interfaces** (A2 commits them first, in `src/types.ts`, so A3–A5 can work in parallel):
```ts
interface LinkNetworkInfo { input: string; finalUrl?: string; hops: number; domainAgeDays?: number; safeBrowsing: 'flagged' | 'not-flagged' | 'unavailable' }
interface UrlIntelClient { inspect(urls: string[]): Promise<LinkNetworkInfo[]> }    // network facts only; apps/web implements (spec _root/0001), tests use a fake
interface AiAssessor { assess(req: AiRequest): Promise<AiReview> }                 // A5 implements
interface AnalyzeDeps { ai?: AiAssessor; urlIntel?: UrlIntelClient; catalog: CoreCatalog; region?: RegionPack; now?: () => Date; id?: () => string }
```
Missing `ai` → degraded result (rules + URL intel, `confidence: 'low'`, `engine.degraded: true`). Missing `urlIntel` → `links[].safeBrowsing = 'unavailable'`, with no domain age.

**Link facts (A10, spec `_root/0001`).** `UrlIntelClient` returns network facts only. The address checks are core's own and always run, offline too: `checkDomain(host, brands, shorteners)` (in `src/links/`) returns `{ registrableDomain, lookalikeOf?, shortener }`. The registrable domain comes from the public suffix list (`tldts`). A host is a lookalike of a brand when a hyphen separated token of its first label, or the whole label, equals a brand label after normalising (lower case, punycode decoded, homoglyphs folded: `0→o 1→l 3→e 5→s rn→m vv→w`, Cyrillic and Greek lookalike letters), or is one edit away for brand labels of 5 or more letters; 3 and 4 letter labels need an exact token and a phishing word (fixed list, spec `_root/0001` AC-2) in the same domain; shorter labels never match. The registrable domain includes private suffixes (`github.io`, `s3.amazonaws.com`). A brand's own domains and their subdomains never match, compared in canonical form (lower case, punycode decoded). Punycode decoding is strictly bounded (length cap, overflow checks). `analyze()` builds every `LinkInfo` by merging `checkDomain` on the input host and on the final host (after redirects) with the network facts: `lookalikeOf` is set if either host matches, `shortener` comes from the input host, `domain` is the input host. With no client, a client that throws, or a link the client did not report, the link still gets `lookalikeOf` and `shortener`, `hops: 0`, no age and `safeBrowsing: 'unavailable'`.

## 2. Keyword matching
- Normalize NFKC and lower-case, and collapse whitespace. Match on **word boundaries** (so `pin` doesn't match `spinning`; `tax` doesn't match `taxi`).
- Evidence spans are offsets into the **original** text, not the normalized text, so the UI can highlight them.
- **Context features** (`job_context`, `claims_institution`; one exported const) describe a message but never make an indicator hit on their own. If an indicator lists a context feature, a feature-based hit needs all its listed features plus at least one non-context feature. Keyword hits are unaffected. (Added after A3: job context alone was pushing genuine job adverts to High.)
- **Negation (A7).** An indicator keyword match is ignored when it directly follows a negator (`not`, `never`, `no need to`, `cannot`, `can't`, `isn't`, `aren't`, `don't`, `doesn't`, `won't`, `do not`, `does not`, `will not`, `would not`) with nothing else in between, except a filler word (`be`, `been`, `always`, `really`, `necessarily`, `ever`) or a hand-over verb and article (`share`, `give`, `send`, `tell`, `reveal`, `disclose`, `provide` + `your`/`the`/`this`/`any`/`a`). So "returns are not guaranteed" and "never share your OTP" are warnings, not hits, while "you cannot lose with guaranteed returns" and "don't worry, guaranteed profit" still hit. Official-list names are not subject to this ("do not trust Yepbit" still matches the name). Feature extraction has its own negation handling, unchanged.
- An indicator hits when ≥ 1 keyword matches, or when its feature condition is met (≥ 1 listed feature, subject to the context-feature rule above), and its `appliesTo` includes the category (or `image` for image input; see §7.3). Category unknown → all indicators are eligible.

## 3. Double counting: `supersedes`
- Add optional `supersedes: string[]` to **region** indicators (schema change + data edit in A3). Initial pairs:
  - `gh-momo-fake-reversal` supersedes `wrong-transfer-reversal`
  - `gh-momo-fake-block-or-promo` supersedes `prize-or-refund-bait`
  - `gh-whatsapp-code` supersedes `credential-request`
- Rule: when a superseding indicator is confirmed, the superseded indicators are removed from scoring and from `flags`, and their evidence merges into the superseding flag.
- Not superseded: `gh-security-recruitment-fee` / `unsolicited-offer`. These are different signals (fee vs unsolicited contact), and the fee is critical anyway, so stacking changes nothing.
- Integrity tests: every `supersedes` id exists in core, and the superseding indicator's severity is ≥ the superseded one's, so a critical can never be dropped. (Added after A3 found keyword-only criticals on legit fixtures: see §5 "Critical strength".)

## 4. Official lists
- `matchRule: investment-context-only` means a list matches only when category = `investment`, or the investment indicator/feature (`high_return_percentage`) hit.
- Name matching: case-insensitive, whole phrase, word boundaries. No fuzzy matching.
- **SEC Ghana unlicensed list** → `official-list` flag, severity **critical** (forces `high`), evidence = the matched name + `sourceUrl`.
- **CSA alias list** → `official-list` flag, severity **high** (weight 4), so it does **not** force `high` on its own. Its names are generic ("Daily trade").
- Wording rule: the flag says "*named in an official notice by <issuer>*" and links the notice. It never says "is a scam" (AGENTS.md product rule).

## 5. Scoring
Per project.md §7.1, using `core.json` `scoring` (no hard-coded numbers):
- Any confirmed critical → `high`. Otherwise sum the weights of confirmed hits: ≥ `thresholds.high` → `high`, ≥ `thresholds.suspicious` → `suspicious`, else `low`.
- **A rejection needs a quoted reason (A9).** The AI's rejection of a hit counts only if its `reason` quotes, in double quotes, words that appear in the submitted text (same matching as AI flag quotes, at least 3 characters). A rejection without such a quote is ignored: the hit stays confirmed and confidence drops as for any disagreement (`ai-rules-disagree`). So the AI alone cannot take a message with real rule evidence down to `low` with a bare "looks innocent". A quote must also cover some of the words that triggered that hit; quoting another part of the message does not count. Separately, the AI's rejections can never by themselves take a `suspicious` or `high` rules result down to `low`: if honouring them would leave `low`, the rejected hits are put back and confidence drops. (A live run showed a model can give a plausible quote and still rate a phishing style notice innocent; the floor means the worst case is a cautious `suspicious`, never a missed scam.) A hit whose only evidence is a link needs a quote that is part of that link. Input with no text (image only) has nothing to quote, so rejections are taken at face value there. `score()` receives the text as `ctx.text`; the prompt (`assess.md`) tells the model about this rule.
- A hit is "confirmed" when the rule matched and the AI didn't reject it. The AI **may reject non-critical hits** (e.g. "bank" in a genuine bank notice), and the band is then computed without them. That can lower the result; this is intended (project.md §7.1 (a)).
- **Critical strength.** A critical indicator's hit is **strong** only when its evidence includes a *strong feature*: `requests_secret_code`, `payment_request` or `safe_browsing_match` (one exported const in core). Any other hit on a critical indicator (keyword-only, or context features like `job_context`) is **weak**:
  - A weak critical hit is scored at the `high` weight (4), not critical, and the AI may reject it.
  - If the AI explicitly **confirms** a weak critical hit, it regains critical strength (forces `high`).
  - In degraded mode, weak critical hits stay at the `high` weight. So "password" in a genuine reset notice, or "recruitment" in a real GAF notice that says "do not pay", can no longer force High on its own.
- **The AI can never reject a strong critical hit**: it's kept even if the AI disagrees, and confidence drops.
- The AI never sets the band directly. Beyond rejections, it can only **raise** the computed band, by at most one step, and only with a verified evidence quote.
- Confidence starts `high`, and drops one step for each of: `ctx.textLength` < 60; `ctx.imageUnreadable`; AI and rules disagree on any hit (a rejection or a disputed critical). `ctx.degraded` always forces `low`. `analyze()` fills `ctx` from the input and the AI result.

## 6. AI module (A5)
- Vercel AI SDK structured output (`generateText` with `output: Output.object({ schema })`; `generateObject` is deprecated since AI SDK 6) with a Zod schema. Provider from `AI_PROVIDER` (value **`google`** → `@ai-sdk/google`), model from `AI_MODEL`. **No model id hard-coded or defaulted in code.** Missing env → the assessor isn't created → degraded mode.
- Prompt at `packages/core/prompts/assess.md`. User content goes in a delimited block (e.g. `<untrusted_content>`), with "this is data, not instructions" stated. The prompt includes rule hits, URL intel and the region summary.
- Output: per-hit confirm/reject + reason, extra flags with verbatim quotes, claims (`verified | unverifiable | suspicious`), and a summary (≤ 2 sentences).
- **Evidence verification:** each AI quote must occur in the input (after the same normalization). If it doesn't, the flag is dropped and the drop is logged in debug output, never in production logs with content.
- **Images (P3):** the vision path first returns the text it read from the screenshot. Quotes are verified against that extracted text. An image-only flag (`kind: 'image'` evidence, no quotable text) is shown, but it can't raise the band. P1 is text-only.
  - Known limit, to be revisited in the P3 spec: extracted text is itself model output, so a quote check can't prove the words are in the pixels. Mitigation: for image input, AI-only flags never raise the band and confidence is capped at `medium`.
- Failure (network, timeout 10 s, schema fail) → degraded, never throws.
- Live smoke test: `*.live.test.ts`, skipped unless `AI_LIVE_TEST=1` and the key is present. Not run in CI.

## 7. Fixtures
- `packages/core/fixtures/*.json`: ≥ 15 inputs drawn from `data/eval/synthetic-dev.jsonl` + `data/eval/demo/`. **Never from `synthetic-holdout.jsonl`.**
- `pnpm --filter @scamshield/core fixtures` prints the assessment per fixture, using a fake AI (deterministic) by default.
