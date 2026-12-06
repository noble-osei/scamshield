# ScamShield: Project Spec

> What we are building. Every agent reads this at the start of every session.
> Build ORDER lives in `docs/plan.md`. Visual rules live in `docs/design.md`. Working rules live in `AGENTS.md`.

## 1. One-line summary

ScamShield lets anyone paste a suspicious message, link, screenshot, job offer or investment offer and get back a **risk level, the specific red flags with evidence, and what to do next**. It never just gives a bare score.

## 2. Who it is for

- **Primary:** everyday internet users who are not security experts, mostly on phones. The first research group was 46 survey respondents (80.4% students aged 18–24, 82.6% online "almost constantly").
- **Global by default, local by region pack.** The core engine detects universal scam patterns. *Region packs* add local scam patterns, local regulators and local reporting channels. **Ghana is the first region pack** (from the Stage 2 report). More packs (e.g. Nigeria, UK) can be added later as data, with no new code.
- **Admin / researcher:** maintains indicators, recommendations, articles and region packs, and views aggregate trends.

## 3. Why it exists (evidence from our survey, Google Forms, 46 responses, Nov 2026)

- 47.8% lost money or personal information; 75% of victims lost money; 39.3% lost GH₵500 or more.
- 46.4% of victims were scammed more than once.
- 57% realised within minutes, yet still lost money. Only 1 of 28 reported to police.
- 45.7% rate their confidence 4–5/5, but only 39.1% always or often check a link first.
- 84.8% would probably or definitely use a tool that checks links, messages and screenshots.

## 4. Product principles (these are requirements)

1. **Evidence over verdicts.** Every red flag cites the exact text, URL part or visual element that triggered it, and explains why it matters in plain language.
2. **Honest uncertainty.** We never say "safe". The lowest level is **Low risk**, with the line "No strong warning signs found. That isn't a guarantee." We show confidence and what we couldn't verify.
3. **Verified / unverifiable / suspicious.** For job and investment claims, sort each claim into one of the three. Never certify an organisation as legitimate. Never call a named organisation fraudulent unless an official source (in the region pack) says so.
4. **Action, not just alarm.** Every result ends with concrete next steps and the right reporting channel for the user's region.
5. **Privacy first.** Process screenshots in memory and don't store them. Store as little as possible. Redact phone numbers, account numbers and emails before anything is persisted. Users can delete their history.
6. **Fast on cheap phones.** The checker works on a low-end Android on 3G. Heavy visuals live only on the landing page and never block the checker.

## 5. Features (full build, delivered progressively; see plan.md)

### 5.1 Check (the core)
- One input that accepts **pasted text**, a **URL**, or a **screenshot/image upload** (PNG/JPG/WebP, up to 5 MB from your phone; the page shrinks it to a 2048 px WebP before upload, and the server accepts at most 4 MB). It auto-detects which.
- Optional **"What is this?" chips**: Message/Email · Link · Job offer · Investment · Other. These tune the analysis.
- **Guided modes** for *Job offer* and *Investment* ask a few structured questions (who contacted you, what they're asking you to pay, what returns are promised, the company name). This helps the engine assess claims.
- **Region:** auto-suggested from the browser locale/timezone, changeable, default "Global". It controls which region pack is used.

### 5.2 Result
- **Risk band:** `low` · `suspicious` · `high`, plus **confidence** `low | medium | high`.
- **Red flags:** a list of matched indicators, each with: title, plain-language why, severity, and the **evidence** (a quoted span highlighted in the original text, or a box on the screenshot, or the URL part).
- **What we couldn't verify:** e.g. "Company registration could not be checked."
- **Link report** (when there are URLs): final destination after redirects, domain age, look-alike match (e.g. `paypa1-secure.com` vs `paypal.com`), Safe Browsing status (with the required Google attribution and qualifying language), shortener detection.
- **Claims** (when the offer makes claims about a job, an investment or an organisation): a table of each claim with a status in words (`verified`, `unverifiable` or `suspicious`), a short note and, when there is one, the official source link. See "Guided answers and claims" below.
- **How to verify this yourself** (job and investment checks): the region pack's `howToVerify` pages for that category (official sources only, each linked), then the relevant reporting channels.
- **What to do now:** ordered next steps plus region-specific reporting channels (from the region pack).
- **Share result** (P5+): a shareable link with the original content redacted.
- **"Was this right?"** feedback (👍/👎 + optional note). This feeds evaluation.

### Guided answers and claims
- **Guided answers** (`guided`): for a job offer or an investment the person can answer a few optional questions (how they were contacted, whether they are asked to pay and how much, the promised return, the organisation's name, any bonus for recruiting). The answers travel as their own typed object, are limited in length, and never mix into the message: no highlights, no quote checks, never logged. The AI sees them only in a separate block marked as the person's own account.
- **Claims** are built in two steps. Core's own rules always run, even when the AI is down: a name on an official list (said in the issuer's words, with its link), an organisation we can't confirm, being asked to pay for a job, and fixed or very high returns (10% a month or more, or "guaranteed"). The AI then adds any other claims it finds, under rules core enforces in code: an AI claim is never `verified`, it can't certify an organisation (no "licensed", "registered", "safe" and the like) or accuse one, it can't say a name is on an official list, and only official region pack links survive as sources. At most 6 claims are shown.
- **`howToVerify`** entries in a region pack (`id`, `for` job and/or investment, `title`, `body`, `sourceUrl`, `sourceType: 'official'`) are official pages that say how to check an offer. Each was opened and read when it was added, and none is added where no official page exists.
- Details and acceptance criteria: `docs/specs/_root/0003-guided-mode-claims.md`.

### 5.3 Learn
- Articles on common scam types (global + region pack), each linking to official sources.
- "Spot the scam" mini-quiz (P6, optional).

### 5.4 Accounts (optional for users, required for admin)
- Anonymous checks always work.
- Signed-in users get a history of their assessments and can delete them.
- Admin role: CRUD for indicators, recommendations, articles, region packs; aggregate dashboard (counts by scam type, risk level, region; no personal content).

### 5.5 Reach (P8)
- **Installable PWA** with **Web Share Target** (Android): share text, a link or an image from WhatsApp/SMS straight into ScamShield.
- **Chrome extension** (Manifest V3): right-click a link or selected text → "Check with ScamShield"; the popup shows the result. It calls the same public API.

### 5.6 Evaluation (P7; a deliverable for the course)
- A labelled test set (target 60+ items: scam / legit, by type and region) in `data/eval/`.
- `pnpm eval` runs the engine on the set and writes accuracy, precision/recall for `high`, false-positive rate on legit items, and confusion by type, to `docs/reports/eval-<date>.md`.
- A public **"How accurate is ScamShield?"** page showing the latest numbers honestly.

## 6. Out of scope (for now)
- Payments or subscriptions. Native mobile apps. Phone-call scanning. Local-language (e.g. Twi) analysis until accuracy is validated. Automatically reporting to authorities on the user's behalf. Fetching and rendering a suspicious page's content (we never render untrusted pages).

## 7. Architecture

```
apps/web            Next.js (App Router, TypeScript): landing, check, result, learn, account, admin, API routes
apps/extension      Chrome MV3 extension (P8), thin client of /api/analyze
packages/core       The analysis engine. Pure TypeScript, no Next.js imports, fully unit-tested
packages/db         Supabase client, generated types, queries (P5)
data/indicators     core.json: global indicator + recommendation catalog (source of truth until P5 seeds DB)
data/regions        <iso2>.json region packs (gh.json first)
data/eval           Labelled evaluation set
docs/               project.md, plan.md, design.md, design/ references, specs/, reports/
```

### 7.1 Analysis pipeline (`packages/core`)

```
input → normalize → extract → [rules] + [url intel] + [ai assessment] → score → recommend → Assessment
```

1. **normalize:** detect input type; for images, the AI model reads the image directly (vision). There's no separate OCR service.
2. **extract:** URLs, phone numbers, email addresses, money amounts, percentages/returns, organisation names, deadlines/time pressure. All deterministic code.
3. **rules:** match the extracted features and keyword signals against the indicator catalog (core + active region pack). Deterministic, testable, explainable. Each hit carries its evidence span.
4. **url intel** (for each URL, max 5): resolve redirects with a HEAD/GET-without-body and a strict timeout (3 s, max 5 hops, never execute or render); check Google Safe Browsing Lookup API v4 for the submitted address and the one it lands on (at most two requests per check: all submitted addresses at the start, all final addresses once the redirects end; 4 threat types, any platform, 2 s timeout, in parallel with the redirects; a match is cached for its full `cacheDuration`, each match for its own window (a link's warning ends at the earliest of its matches), a clean answer for 5 min; the cache holds 2000 entries per server instance and, if every entry is an unexpired match, a new answer is returned but not cached, so a repeat may ask Google again; a missing key, error or timeout is `unavailable`, never clean); domain age via **RDAP**; look-alike detection (edit distance + homoglyphs vs the brand list in core + region pack); known shorteners.
5. **ai assessment:** one call to the vision-capable model through the **Vercel AI SDK** using structured output (`generateText` with `output: Output.object({ schema })`; `generateObject` is deprecated since AI SDK 6) with a Zod schema. The prompt includes the content, the rule hits, the URL intel and the region pack summary. The model must (a) confirm or reject each rule hit with a reason, (b) add flags it sees with **verbatim evidence quotes** (rejected if the quote isn't in the input), (c) sort job/investment claims into verified / unverifiable / suspicious, and (d) never invent facts about organisations.
6. **score:** deterministic combination.
   - Any `critical` indicator confirmed (e.g. asks for PIN/OTP/password, Safe Browsing hit, matches an official regulator warning list) → `high`.
   - Otherwise a weighted sum of confirmed indicators: ≥ 7 → `high`, 3–6 → `suspicious`, < 3 → `low`.
   - Confidence drops when the input is short, the image is unreadable, or the AI and rules disagree.
   - The AI can raise the level by at most one band, with evidence. It can never lower a critical hit.
7. **recommend:** pick recommendations linked to the confirmed indicators + region reporting channels, ordered by urgency ("Don't send money" before "Report to…").

**Provider:** default `gemini` Flash-class model (free tier) through the AI SDK provider interface; switchable by env var `AI_PROVIDER` / `AI_MODEL`. **Copy exact model IDs from the provider console.** Model names change and old ones get shut down. If the AI call fails, return the rules + URL intel result with `confidence: low` and a notice. Never return a 500 with no result.

### 7.2 Assessment object (the contract between core, API, UI and DB)

```ts
type RiskLevel = 'low' | 'suspicious' | 'high';
type Confidence = 'low' | 'medium' | 'high';

interface Assessment {
  id: string;                      // uuid
  createdAt: string;               // ISO
  inputType: 'text' | 'url' | 'image' | 'mixed';
  category?: 'message' | 'link' | 'job' | 'investment' | 'other';
  region: string;                  // 'global' | ISO-3166 alpha-2 lowercase, e.g. 'gh'
  risk: RiskLevel;
  confidence: Confidence;
  summary: string;                 // ≤ 2 plain sentences
  flags: Array<{
    indicatorId: string;           // from catalog, or 'ai:<slug>' for AI-only flags
    title: string;
    why: string;                   // plain language, ≤ 2 sentences
    severity: 'critical' | 'high' | 'medium' | 'low';
    source: 'rule' | 'ai' | 'url-intel' | 'official-list';
    evidence: Array<
      | { kind: 'text'; quote: string; start: number; end: number }
      | { kind: 'image'; description: string; box?: [number, number, number, number] } // [x, y, width, height], normalized 0..1, origin top-left
      | { kind: 'url'; url: string; part: 'domain' | 'path' | 'redirect' | 'reputation'; detail: string }
    >;
  }>;
  claims?: Array<{ text: string; status: 'verified' | 'unverifiable' | 'suspicious'; note: string; sourceUrl?: string }>;
  unverified: string[];            // what we couldn't check
  links: Array<{
    input: string; finalUrl?: string; hops: number; domain: string;
    domainAgeDays?: number; lookalikeOf?: string; shortener: boolean;
    safeBrowsing: 'flagged' | 'not-flagged' | 'unavailable';
  }>;
  recommendations: Array<{ id: string; title: string; body: string; urgency: 'now' | 'soon' | 'info' }>;
  reportTo: Array<{
    id: string;                    // region pack reportTo id, e.g. 'gh-csa-report'
    name: string;
    channels: Array<{ type: 'phone' | 'sms' | 'whatsapp' | 'email' | 'web' | 'ussd'; value: string }>;
    sourceUrl: string;
    sourceType: 'official' | 'news' | 'state-news'; // non-official → UI shows "Reported by <source>", never as an official instruction
    tip?: string;
    note?: string;
  }>;
  engine: { version: string; model?: string; rulesVersion: string; latencyMs: number; degraded: boolean };
}
```

### 7.3 Catalog conventions (data/ files)

- An indicator's `recommendations` may list **core recommendation ids or region `reportTo` ids**. Both id spaces are valid, and ids are unique across them.
- `appliesTo` uses its own enum: `message | link | image | job | investment | other`. It matches when it contains the assessment `category`, or `image` for image input.
- A region `reportTo.for` is `all`, or any indicator category, or an assessment category (`job`, `investment`). An entry is selected when `for` includes `all`, the category of any confirmed indicator, or the assessment category.
- `signals.features` is a closed list, defined once in `packages/core` and shared by the schema and the extractors. Adding a feature means adding it there.
- `for` and `extraSources` are catalog-only. They don't appear in the `Assessment`.
- `howToVerify` (region pack) lists official how-to-check pages per category (`job`, `investment`). It is optional and defaults to none, `sourceType` can only be `official`, and every URL must have been checked live when it was added.

## 8. Data model (Supabase Postgres; follows the ERD from our report)

| Table | Key columns | Notes |
|---|---|---|
| `users` | id (Clerk user id), role (`user`/`admin`), created_at | Mirrored from Clerk via webhook |
| `submissions` | id, user_id (nullable), input_type, category, region, content_redacted, content_hash, created_at | **No raw images stored.** Text is stored redacted only. |
| `assessments` | id, submission_id (1:1), risk, confidence, summary, engine jsonb, created_at | |
| `scam_indicators` | id (slug), name, category, severity, weight, why, region (null = global), active | Seeded from `data/` |
| `assessment_indicators` | assessment_id, indicator_id, evidence jsonb, source | M:N junction |
| `safety_recommendations` | id, title, body, urgency, region | |
| `assessment_recommendations` | assessment_id, recommendation_id, position | M:N junction |
| `awareness_articles` | id, slug, title, body_md, region, sources jsonb, published | |
| `survey_responses` | id, imported_at, payload jsonb | Imported from Google Forms CSV (admin only) |
| `feedback` | id, assessment_id, helpful bool, note, created_at | Feeds evaluation |
| `region_packs` | code, name, version, payload jsonb, updated_at | Seeded from `data/regions` |

Row Level Security on every table. Users read and delete only their own submissions/assessments. Admin-only writes on catalog tables. Anonymous assessments are written with `user_id = null` and are only readable through an unguessable share id (P5).

## 9. API routes (`apps/web/app/api`)

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/api/analyze` | public, rate-limited | Body: JSON `{ text?, url?, category?, region?, guided? }`, or `multipart/form-data` with one `image` file (PNG, JPEG or WebP by its real bytes, up to 4 MB; the whole body up to 4.2 MB) plus optional `text`, `url`, `category`, `region`. `guided` (job or investment checks only) is an object of optional answers, or in multipart one JSON string field; `guided.kind` must equal `category`, unknown fields, wrong types and over-long answers get `400 invalid_input`, an empty `{}` counts as no `guided`, and guided answers in a JSON body with no message or link get `400 invalid_input` ("Paste the message or add a screenshot too."; a multipart body always has an image, so one without it gets the usual "Add an image."). Guided answers are never logged. Returns `Assessment`. The server re-encodes the image as WebP with no metadata and keeps it in memory only. Errors: `400 invalid_input`, `413 payload_too_large`, `415 unsupported_media_type`, `422 image_unreadable` (the text could not be made out), `429 rate_limited`, `503 ai_unavailable` (image only and the screenshot could not be read, or at most 2 images per server instance are re-encoded at once and this request waited 2 s for a slot), `503 unavailable`. With pasted text too, core answers on the text and says the screenshot was not read, so `image_unreadable` and the read-failure `ai_unavailable` are for an image alone (no text and no link). The busy `ai_unavailable` is different: it applies to every multipart image request, with or without text or a link, because it is returned before core runs. |
| GET | `/api/assessments/:id` | owner or share id | Fetch a stored assessment (P5) |
| DELETE | `/api/assessments/:id` | owner | Delete (P5) |
| POST | `/api/feedback` | public, rate-limited | `{ assessmentId, helpful, note? }` |
| GET | `/api/regions` | public | List region packs (code, name) |
| GET | `/api/articles` | public | Awareness articles (P6) |
| * | `/api/admin/*` | admin | CRUD catalog, articles, region packs; stats (P6) |
| POST | `/api/webhooks/clerk` | signed | User sync (P5) |

`guided` (spec `_root/0003`) is an object whose `kind` is `job` or `investment` and must equal `category`; every other field is optional and length-capped, and unknown fields are refused. An empty `{}` counts as no `guided`. Guided answers alone in a JSON body, with no message or link, get `400 invalid_input`; multipart always carries an image. Multipart sends `guided` as one JSON string field.

CORS on `/api/analyze`: our own origin + the extension origin only (P8).

## 10. Security rules
- **Arcjet** on every public route: rate limit `/api/analyze` (start: 10 requests/min and 60/day per IP; tune later), bot protection, shield. Rate limiting goes live **before** the first public deploy of `/api/analyze`.
- Validate every input with Zod. Max text length 10,000 chars, max 5 URLs analysed, max image 4 MB on the server (the page shrinks phone screenshots first), PNG, JPEG and WebP only, decided from the file's bytes.
- **Never** fetch a suspicious URL's body or render it. Redirect resolution only, with timeout, no cookies, and a fixed user agent.
- Secrets only in env vars (Vercel + local `.env.local`, never committed). Agents never see production keys.
- **Prompt-injection defence:** user content goes to the model inside clearly delimited data blocks, the system prompt says content is untrusted data, the output is schema-validated, and AI evidence quotes are checked against the input.
- Google Safe Browsing terms: the API is **non-commercial only** (if ScamShield is ever monetised, switch to Google Web Risk). Warnings must use qualifying language ("suspected", "may be"), say protection isn't perfect, and show "Advisory provided by Google" linking to the Safe Browsing advisory, **only** on Google-sourced warnings.

## 11. Non-functional requirements
- Checker page: LCP < 2.5 s and JS < 200 KB gzipped on a mid-range Android over "Fast 3G" throttling. The landing page may load 3D *after* LCP, never on the checker.
- `/api/analyze` p95 < 8 s (text), < 12 s (image).
- WCAG 2.2 AA: contrast, keyboard, focus, screen-reader labels; risk is never shown by colour alone (icon + word).
- `prefers-reduced-motion` honoured everywhere.
- Works without sign-in. Works in the latest Chrome, Safari, Firefox and Samsung Internet.

## 12. Environment variables (names only)
`AI_PROVIDER`, `AI_MODEL`, `GOOGLE_GENERATIVE_AI_API_KEY`, `SAFE_BROWSING_API_KEY`, `ARCJET_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET`, `NEXT_PUBLIC_POSTHOG_KEY` (optional).

## 13. Sources the region pack and catalog rely on
See `data/regions/gh.json` → `sources`. Every region-specific indicator and reporting channel must carry a `sourceUrl` to an official page.
