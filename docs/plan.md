# ScamShield: Build Plan

> The phase ORDER was decided by humans. Don't reorder phases. The lead splits each phase into tasks.
> Every phase must end with something **deployed and demoable** on the Vercel production URL. We demo wherever we are.
> Lanes: **A = engine** (`packages/core`, data), **B = frontend/motion** (`apps/web` UI), **C = integrations** (APIs, infra, DB, auth, deploy, extension).
> One task = one branch = one PR. CodeRabbit reviews every PR; the lead merges after checking acceptance criteria; the human runs each phase demo on production.

---

## P0: Foundation
**Goal:** an empty but real, deployed monorepo every later phase builds on.

| Lane | Work |
|---|---|
| C | pnpm workspace monorepo: `apps/web` (Next.js latest stable, App Router, TS strict, Tailwind v4), `packages/core` (TS library, Vitest). Root scripts: `dev`, `build`, `lint`, `typecheck`, `test`. GitHub Actions CI running all four on every PR. ESLint + Prettier. `.env.example`. Vercel project with root `apps/web`; production promotion only from `main`. |
| B | Design tokens from `docs/design.md` into Tailwind theme/CSS variables; fonts (Instrument Serif, Geist, Geist Mono) via `next/font`; base layout, nav, footer; `/styleguide` page showing tokens, type scale, buttons, inputs, risk badges. |
| A | `packages/core` skeleton: the `Assessment` types and Zod schemas from project.md §7.2; loaders + Zod validation for `data/indicators/core.json` and `data/regions/*.json`; a test that the shipped data files validate. |

**Keys needed:** GitHub, Vercel.
**Done when:** CI is green, the production URL shows the styled shell and `/styleguide`, and the data files validate in CI.

---

## P1: Engine core + the face
**Goal:** the brain works offline-testable, and the landing page already looks like a real product.

| Lane | Work |
|---|---|
| A | `extract` (URLs, phones, emails, amounts, %, deadlines, org names); `rules` matcher over core + region pack with evidence spans; `score`; `recommend`; `analyze()` orchestrator with an injectable AI client and URL-intel client (so tests run without network). 30+ unit tests using fixtures in `packages/core/fixtures/`. |
| A | AI assessment module: AI SDK structured output (`generateText` + `Output.object`) + Zod schema; system prompt in `packages/core/prompts/assess.md`; evidence-quote verification; degraded mode on failure. One live smoke test behind an env flag. |
| B | **Landing page v1** per design.md: hero with blur-in heading, the checker box (visual only, posts nowhere yet), the 3D glass shield (desktop) + poster fallback (mobile), the "Anatomy of a scam" pinned scroll story, the "What you can check" bento, "How it works", privacy promise, footer. |

**Keys needed:** `GOOGLE_GENERATIVE_AI_API_KEY` (dev).
**Done when:** `pnpm test` passes with ≥ 30 engine tests; running the fixtures prints sensible assessments; the landing page is live and passes the motion/performance rules in design.md.

---

## P2: The check flow, end to end ★ first "it actually works" demo
**Goal:** a stranger can paste a message or link on their phone and get a real, explained verdict.

| Lane | Work |
|---|---|
| C | `POST /api/analyze` (JSON) calling `packages/core`; Zod validation and limits; **Arcjet** rate limit + shield (must merge before or with this route); structured error responses; region detection helper; `GET /api/regions`. |
| C | URL intel v1: redirect resolution (safe, no body), RDAP domain age, shortener list, look-alike vs brand list. (Safe Browsing arrives in P3.) |
| B | `/check` page: smart input (text/URL), category chips, region picker, loading state (scanning animation, under 1 s of motion before content). `/result` view: risk band, confidence, red flags with **highlighted evidence in the original text**, "couldn't verify", link report, "What to do now", report-to channels, "Was this right?" (posts in P5; for now it's stored in the console/log only). Hook the landing hero checker box to `/check`. |
| A | Tune prompt + weights on `data/eval/synthetic-dev.jsonl` (never the holdout). Add a quick `pnpm eval:dev` that prints accuracy and the misclassified items. |

**Keys needed:** `ARCJET_KEY`.
**Done when:** on the production URL, the 5 demo samples in `data/eval/demo/` produce the expected risk level with evidence; the checker meets the performance budget on throttled mobile; rate limiting is verified (the 11th request in a minute is refused politely).
**Demo script:** fake bank OTP message (high) → fake job with "registration fee" (high) → normal delivery notification from a real courier domain (low, "no strong warning signs, not a guarantee") → look-alike link (suspicious/high) → investment "40% monthly guaranteed" (high).

---

## P3: Links and screenshots
**Goal:** cover the two inputs people actually forward: links and screenshots.

| Lane | Work |
|---|---|
| C | Google Safe Browsing Lookup v4 client with caching (matches for Google's `cacheDuration`, clean results for 5 min), qualifying language + attribution in UI copy; `POST /api/analyze` multipart image support (≤ 5 MB; type sniffing; in-memory only; stripped of EXIF). |
| A | Vision path: the image goes to the model; the model returns the extracted text + image evidence boxes; then the normal rules pipeline runs on the extracted text. Fixtures with 10 screenshot samples. |
| B | Upload UX (drag/drop, paste from clipboard, camera on mobile); result view draws evidence boxes over the screenshot; dedicated link report card. |

**Keys needed:** `SAFE_BROWSING_API_KEY`.
**Done when:** a screenshot of a scam SMS returns flags with boxes drawn in the right place; a Safe-Browsing-listed test URL is flagged with correct attribution.

---

## P4: Jobs and investments (our differentiators)
**Goal:** assess *opportunities*, not just links: claims are sorted into verified / unverifiable / suspicious.

| Lane | Work |
|---|---|
| A | Guided-mode inputs → structured claims; region-pack official lists (e.g. SEC Ghana unlicensed-entity notices) matched as `official-list` evidence with source links; claim classification in the prompt; never certify an organisation. |
| B | Guided forms for Job offer and Investment (3–5 short questions, skippable); claims table in the result; "How to verify this yourself" panel with official links. |
| C | Script `pnpm data:check-sources` that HEAD-checks every `sourceUrl` in `data/` and fails CI on dead links (weekly scheduled workflow). |

**Done when:** the job and investment demo samples show claims with correct statuses and official sources; no result ever states an organisation is legitimate.

---

## P5: Data, accounts, privacy
**Goal:** persistence that respects privacy, plus history and sharing.

| Lane | Work |
|---|---|
| C | Supabase **dev** project via MCP: migrations for every table in project.md §8, RLS policies, generated types in `packages/db`; seed indicators/recommendations/region packs from `data/`. Clerk auth (sign in optional for users), Clerk→Supabase user sync webhook, `admin` role. Persist submissions (redacted) + assessments; `/api/feedback` stores to `feedback`. Retention: anonymous submissions deleted after 30 days (scheduled job). |
| A | Redaction function (phones, emails, account/card numbers, OTP-like codes) with tests; content hashing. |
| B | Sign-in, `/history` (list, open, delete), share link view (redacted), `/privacy` page in plain language (what we store, for how long, which external services see what). |

**Keys needed:** Supabase dev project, Clerk dev app.
**Done when:** a signed-in user sees and deletes their history; a share link never shows unredacted personal data; the RLS tests pass; the privacy page matches the actual behaviour.

---

## P6: Learn hub and admin
**Goal:** awareness content and the ability to keep the intelligence current without code.

| Lane | Work |
|---|---|
| B | `/learn` index + article pages (MDX or DB-rendered markdown), region filter, the "Spot the scam" quiz (optional). |
| C | `/admin` (admin role only): CRUD for indicators, recommendations, articles, region packs (JSON editor with schema validation); stats dashboard (counts by risk, type, region, feedback helpful-rate). Survey CSV import into `survey_responses` + a summary chart. |
| A | 8 starter articles drafted from region-pack sources (global: phishing, OTP theft, fake jobs, investment/Ponzi, impersonation, account takeover, delivery scams, romance/sextortion; each cites official sources). |

**Done when:** the admin edits an indicator's weight and the next analysis reflects it; the articles are live with sources.

---

## P7: Prove it and harden it
**Goal:** a measured accuracy number, and a product that holds up.

| Lane | Work |
|---|---|
| A | `pnpm eval` → `docs/reports/eval-<date>.md`, **reported separately per tier** (synthetic / public / real; see `data/eval/README.md`). Script `scripts/import-public-eval.ts` downloads the UCI SMS Spam Collection and the Mendeley SMS Phishing Dataset, maps the labels, samples 100 per label with a fixed seed into `data/eval/public/`, and records citations. Script `scripts/render-eval-screenshots.ts` renders text samples into realistic SMS/WhatsApp-style images (HTML + Playwright) to test the vision path. Tune weights/prompt **only** on dev splits; report on holdout. |
| B | `/accuracy` page rendering the latest report honestly (including failures). Accessibility pass (axe + keyboard), performance pass on throttled mobile, reduced-motion audit. |
| C | Security pass: Arcjet rules review, headers (CSP, HSTS, etc.), dependency audit, secrets scan, error monitoring; PostHog (optional) funnels: landing → check → result → feedback. |

**Done when:** the eval report exists and is linked from the site; Lighthouse mobile ≥ 90 on `/check`; there are no high-severity audit findings.

---

## P8: Reach
**Goal:** meet users where scams arrive.

| Lane | Work |
|---|---|
| B | PWA: manifest, icons, offline fallback page, **Web Share Target** (text, url, image) → opens `/check` prefilled. |
| C | `apps/extension` (Chrome MV3): context menu "Check with ScamShield" for links and selected text; popup showing the compact result + "Open full report"; CORS for the extension origin; Chrome Web Store listing assets. |
| A | A compact `Assessment` view model shared by the extension and PWA. |

**Done when:** sharing a WhatsApp message to ScamShield on Android opens a prefilled check; the extension loads unpacked in Chrome and analyses a right-clicked link.

---

## Later (not scheduled)
More region packs (NG, KE, UK, US) · WhatsApp bot · local-language analysis after validation · browser link-hover warnings.
