# 0001. The analyze API route (`POST /api/analyze`)

**Date**: 2026-12-05
**Status**: Accepted

## Summary

This spec defines `POST /api/analyze`, the public endpoint that takes a pasted message or link, runs the ScamShield engine and returns an `Assessment`. It is the first public route that calls the AI, so Arcjet (a hosted service that limits how often one visitor can call us and blocks bots and common attacks) is built in from the first commit. When the AI is busy, out of quota or slow, the route still answers with the rules only result and a low confidence notice. It never answers with a 500 that carries no result. In Phase 2 it accepts JSON only. Image upload (multipart) arrives in Phase 3.

## Context

Phase 2 makes the check flow work end to end on production. `packages/core` already has a complete `analyze()` with the AI assessor, but nothing on the web exposes it. The check page (web scope feature 2) and result view (feature 3) both need one stable HTTP contract to call. The 5 demo samples have to pass through it on production.

Four forces shape the route. **Cost and quota:** every check makes one Gemini call, and the free tier has a small per model daily cap (`docs/env.md` §2). A busy day exhausts it, so AI failure is a normal state, not an exception. **Abuse:** the route is public, works without sign in, and spends AI quota per request, so a single script could drain the day's quota in minutes. **Latency:** `docs/project.md` §11 sets p95 under 8 s for text, but the core AI timeout defaults to 10 s. **Privacy:** user content is untrusted and sensitive, so it must never reach logs (`AGENTS.md`, Security), and a submitted link must never be fetched for its body.

The docs already fix most values: the Assessment contract (`docs/project.md` §7.2), the input limits and Arcjet limits (§10), the error shape (`AGENTS.md`, Code conventions), and the degraded behaviour (§7.1 and `docs/env.md`). What this spec settles is how they fit together in one Next.js route handler and the few values the docs leave open: the AI time budget, the body size cap, bot rule mode, behaviour on missing keys and on Arcjet errors, the exact error codes, and the log line.

## Requirements

**User stories**:
- As a visitor on the check page, I want to submit a message or link and get a risk verdict with evidence, so that I can decide what to do before replying or paying.
- As the product owner, I want one visitor or script unable to drain the AI quota or overload the route, so that the service stays up for everyone.
- As a visitor on a day the AI is unavailable, I want a useful rules based answer that says it is limited, so that I am not left with an error.

**Acceptance criteria**:
- **AC-1**: A valid JSON body `{ text?, url?, category?, region? }` with at least one non empty `text` or `url` returns `200` with a body that parses with core's `AssessmentSchema`, and `Cache-Control: no-store`.
- **AC-2**: `region` is `global` or the code of a loaded region pack (Phase 2: `gh`). When absent it is `global`. The response `region` equals the region used. An unknown region returns `400` `invalid_region`.
- **AC-3**: Bad input returns `{ error: { code, message } }` with the right status: unparsable JSON → `400 invalid_json`; schema failure (no text or url, text over 10,000 characters, url over 2,048 characters, unknown field, bad category) → `400 invalid_input`; body over 64 KB → `413 payload_too_large`; a content type other than `application/json` → `415 unsupported_media_type`. Methods other than POST get `405` from Next.js.
- **AC-4**: Per client IP, the 11th request inside one minute, or the 61st inside one day, returns `429 rate_limited` with a polite message and a `Retry-After` header in seconds. The AI is not called for a refused request.
- **AC-5**: Arcjet Shield (blocks common attack patterns such as SQL injection probes) and bot detection run on every request. A denied request returns `403 forbidden` without calling the AI.
- **AC-6**: When the AI fails (HTTP 429 quota, 503 overloaded, timeout, schema failure, any provider error) or is not configured, the route returns `200` with the rules (and link intel) result: `confidence: "low"`, `engine.degraded: true`, and the "AI review was not available" line in `unverified`. The route never retries the AI in a loop: the assessor makes one call, plus at most one call on the configured fallback model (`AI_FALLBACK_MODEL`, possibly on another provider) after a provider error while at least 2 s of the cap remain. With no fallback configured it is exactly one call. (The screenshot read has its own single retry or fallback call: see spec `_root/0002` AC-11.)
- **AC-7**: The AI step (the main call and its fallback share the cap) is capped at 6 s, so a degraded answer arrives well inside the 8 s p95 budget. The route sets a 20 s function limit as a hard backstop (image checks: worst case 8.5 s screenshot read + 3.5 s link intel + 4.5 s assessment = 16.5 s; Vercel's Hobby maximum is 300 s on Fluid compute, so 20 s is within it).
- **AC-8**: Every request writes exactly one structured log line with metadata only (see Feature design, Observability). It never contains the text, the url, AI output, or evidence quotes.
- **AC-9**: Any unexpected error returns `500 internal` with a generic message, no stack trace and no user content in the body.
- **AC-10**: Missing `ARCJET_KEY` returns `503 unavailable` for every request, and the AI is not called. The route never serves AI calls unprotected.
- **AC-11**: The route never fetches, renders or executes a submitted URL. The route only reads the link as text; redirect resolution (no body, ever) is done by the injected `urlIntel` client from web feature 4 (`apps/web/lib/link-intel/`, spec _root/0001).

## Options considered

### Option 1: Route handler with Arcjet inside the handler (`@arcjet/next` `protect()` per request)

A single `app/api/analyze/route.ts` that calls `aj.protect(request)` first, then validates, then calls `analyze()` with injected dependencies built in `apps/web/lib/engine/`.

**Pros**:
- Everything for the route is visible in one place, in the order it runs: protect, validate, analyze, log.
- Arcjet's documented pattern for Next.js route handlers, and decisions carry the reason (rate limit versus bot versus shield) so the response can be precise.
- Easy to test: the handler takes injected dependencies.

**Cons**:
- Each future public route must remember to call `protect()` (P2 also adds `/api/regions`).

### Option 2: Arcjet in Next.js middleware (proxy) for all `/api/*`

Protection runs in middleware before any route; the handler only validates and analyses.

**Pros**:
- One place protects every API route, so a new route cannot forget it.

**Cons**:
- Middleware runs on every matched request with less context, and rate limit rules differ per route (`/api/regions` must not count against the analyze limit), so the config grows conditionals.
- Harder to test with the handler, and the 429 response is built far from the route's error contract.

### Option 3: Server Action instead of an API route

The check page calls a server action that runs `analyze()`.

**Pros**:
- No JSON contract to maintain for the first client.

**Cons**:
- `docs/project.md` §9 fixes a public HTTP route that the browser extension (P8) and PWA share target (P8) will call. A server action would have to be replaced.
- Status codes and `Retry-After` are awkward to express.

## Decision

**Chosen option**: Option 1: route handler with Arcjet `protect()` inside the handler.

`POST /api/analyze` is a Node.js runtime route handler that runs Arcjet first, then validates the JSON with Zod, then calls core's `analyze()` with a catalog, a region pack, and an AI assessor built from env, and always returns either an `Assessment` or the standard error shape.

**Implementation skills**: Arcjet's official skill or MCP, if installed (`AGENTS.md`: use the official skills for each tool), and the bundled Next.js docs in `node_modules/next/dist/docs/` for route handlers (`apps/web/AGENTS.md`).

## Rationale

The route has one public job and a strict order of concerns: refuse abuse before spending quota, refuse bad input before running the engine, then never fail the visitor because of the AI. Keeping that order in one handler makes the safety argument easy to read in review, which matters for a `GA` tagged feature. Per route rules also matter now: `/api/regions` is public but cheap and must not use the analyze budget, which rules out a single middleware rule set without conditionals.

A 6 s AI cap is chosen from the latency budget, not the AI's needs. Rules and extraction take milliseconds, so 6 s for the AI leaves about 2 s for cold start, Arcjet and network inside the 8 s p95. The free tier's 429 answers come back fast, so a degraded answer usually arrives in well under a second. Retrying inside the request would only trade a fast degraded answer for a slow one (`docs/env.md` already says the route must not retry in a loop).

Failing closed on a missing `ARCJET_KEY` follows the rule that rate limiting ships with any route that calls the AI. The route fails open only on Arcjet errors known to be transient (codes `unavailable`, `deadline_exceeded`, `internal`, or an exception thrown by `protect()`); every other Arcjet error fails closed with `503 unavailable`, because a persistent setup fault (a rejected key, a missing client IP) would otherwise let requests reach the AI unprotected. It logs `arcjetError: "key_rejected"` for the key codes (`unauthenticated`, `permission_denied`) and `"config"` for the rest, and `"transient"` when it fails open. On Vercel the client IP is always present; local runs need `ARCJET_ENV=development` (`docs/env.md`). A short Arcjet outage is less harmful than taking the checker down, and the AI quota itself is a final cap on damage.

## Feature design

**Data model sketch**: no persistence in Phase 2 (submissions are stored from P5). The only shapes are the request and the existing `Assessment`.

| Shape | Field | Type | Rule |
|---|---|---|---|
| `AnalyzeRequest` (Zod, strict) | `text` | string, optional | at most 10,000 characters |
| | `url` | string, optional | at most 2,048 characters, analysed as text only |
| | `category` | `message \| link \| job \| investment \| other`, optional | core's `AssessmentCategorySchema` |
| | `region` | string, optional | `global` or a loaded pack code; default `global` |
| | (refinement) | | at least one of `text`, `url` is non empty after trimming |
| Response | `Assessment` | core `AssessmentSchema` | unchanged contract (`docs/project.md` §7.2) |
| Error | `{ error: { code, message } }` | | `code` from the table below |

`guided` (P3) and multipart `image` (P3) are not accepted yet. The strict schema rejects them with `400 invalid_input`, and P3 extends the schema.

**State transitions**: none.

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/analyze` | POST | JSON `text?`, `url?`, `category?`, `region?` | `200` `Assessment` | public, Arcjet protected | `400 invalid_json`, `400 invalid_input`, `400 invalid_region`, `403 forbidden`, `413 payload_too_large`, `415 unsupported_media_type`, `429 rate_limited`, `500 internal`, `503 unavailable` |

Error messages (plain, shown to visitors by the check page):

| Code | Status | Message |
|---|---|---|
| `invalid_json` | 400 | "We couldn't read that request." |
| `invalid_input` | 400 | "Paste a message or a link (up to 10,000 characters)." |
| `invalid_region` | 400 | "That region isn't available yet." |
| `forbidden` | 403 | "This request was blocked. If you're using the site normally, try again in a moment." |
| `payload_too_large` | 413 | "That's too long to check. Paste up to 10,000 characters." |
| `unsupported_media_type` | 415 | "Send the check as JSON." |
| `rate_limited` | 429 | Minute limit: "You've run a lot of checks in a short time. Please wait a minute and try again." Day limit: "You've reached today's limit of checks. Please try again tomorrow." |
| `internal` | 500 | "Something went wrong on our side. Please try again." |
| `unavailable` | 503 | "Checking is temporarily unavailable. Please try again later." |

`invalid_input` may add `issues: [{ path, message }]` (field paths and Zod messages only, never the submitted values).

**Request pipeline** (in this order):
1. Arcjet `protect()`: shield (LIVE), bot detection (LIVE, deny all automated clients), rate limits (LIVE): sliding window 10 per 60 s and 60 per 24 h, both keyed by client IP. A deny maps to 403 or 429. A known transient Arcjet error is logged and the request continues (fail open); every other Arcjet error is a 503. Missing key → 503 before anything else.
2. Content type and size: reject non JSON (415), read the body with a 64 KB cap (413), parse (400 `invalid_json`).
3. Zod validation (400 `invalid_input`), region lookup (400 `invalid_region`).
4. `analyze(input, { catalog, region, ai, urlIntel })`, with `ai` from `getAssessor()` (may be undefined) and `urlIntel` from `createLinkIntelClient()` in `apps/web/lib/link-intel/` (one per server instance, so its caches live as long as the instance). A link intel failure never adds an error response: core falls back to the offline link checks.
5. Respond `200` with the Assessment and `Cache-Control: no-store`. Write the log line.

**Value sourcing**:
| Action | Value produced or displayed | Source |
|---|---|---|
| analyze | client IP for rate limits | Arcjet reads it from the request (Vercel forwarded headers) |
| analyze | which limit was hit (minute or day) | the denying rule in the Arcjet decision (`reason.max` / rule window) |
| analyze | `Retry-After` seconds | Arcjet rate limit decision `reason.reset` (seconds until the window resets) |
| analyze | catalog | `data/indicators/core.json` imported statically into `apps/web/lib/engine/catalog.ts`, validated once with `loadCoreCatalog` at module load |
| analyze | region pack | `data/regions/*.json` imported statically (P2: `gh.json`), validated once with `loadRegionPack`, kept in a map by `code` |
| analyze | AI assessor | `getAssessor()` in `apps/web/lib/engine/assessor.ts` reads the env through `resolveAiConfig()`, shared with the screenshot reader (`vision.ts`): the main model is `AI_PROVIDER` (`anthropic` | `google`) + `AI_MODEL` + that provider's key (`ANTHROPIC_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY`); the fallback is `AI_FALLBACK_MODEL` on `AI_FALLBACK_PROVIDER` (unset: the main provider) with its key. A model missing its key or id is not configured, and a configured fallback answers alone when the main one is not. It builds `createAssessor({ primary, fallback, hints: buildLlmHints(catalog), timeoutMs: 6000 })` with `maxRetries: 0` on both models, so the SDK adds no retries of its own (AC-6). Otherwise `undefined` plus one warning log per cold start |
| analyze | `id`, `createdAt` | core defaults (`crypto.randomUUID`, current time) |
| analyze | `engine.degraded`, `confidence`, the `unverified` notice | core `analyze()` (already sets them when the AI is missing or fails) |
| analyze | `engine.model` | core, from the assessor's model |
| log line | `latencyMs` | route timer around steps 1 to 5 (the Assessment's own `engine.latencyMs` covers the engine only) |
| log line | `aiFailure` code | a per request wrapper in `apps/web/lib/engine/assessor.ts` around the assessor's `assess`: it catches core's `AiAssessError`, records its `code` (`timeout`, `schema`, `provider`) and rethrows so `analyze()` still degrades. `none` when the AI answered, `off` when no assessor is configured |

**Key invariants**:
- No request reaches `analyze()` without an Arcjet decision (allowed, or an Arcjet error that failed open).
- AI failure never changes the status code: it is always `200` with `engine.degraded: true`.
- User content never appears in a log line, an error body, or a thrown error message.
- The route never makes a network request to a submitted URL.

**Security model**: public, no sign in. Abuse control is Arcjet (rate limits per IP, bot deny, shield). The model sees user content only inside core's delimited data blocks (already built). Same origin only: no CORS headers in Phase 2 (the extension origin is added in P8). Keys are read on the server only, never sent to the client.

**Observability**: one JSON log line per request via `console.log` (Vercel captures it):
`{ "route": "analyze", "status", "latencyMs", "arcjet": "allow|deny:rate|deny:bot|deny:shield|error", "inputType", "category", "region", "textLength", "urlCount", "risk", "confidence", "degraded", "aiFailure", "aiStatus", "aiProvider" }`, plus on image requests `visionAttempts`, `visionStatus` and `visionProvider`. `aiStatus` and `visionStatus` are the provider HTTP status (e.g. 503) and appear only when a call failed with one. `aiProvider` and `visionProvider` (`anthropic` | `google`) name the provider that answered, so a fallback shows as the fallback's name, and are absent when none answered. Provider names only, never content. Errors log `errorName` only, never the message when it could contain content.

**Configuration required**:
- `ARCJET_KEY`: Arcjet site key (dev site for HQ and Vercel Preview, prod site for Vercel Production). New for P2, already listed in `docs/env.md`. Already in `.env.example`.
- `AI_PROVIDER`, `AI_MODEL`, `GOOGLE_GENERATIVE_AI_API_KEY`: existing (P1). `ANTHROPIC_API_KEY` and `AI_FALLBACK_PROVIDER` (P4) pick Claude as the main AI. `AI_FALLBACK_MODEL` is the fallback model. See `docs/env.md`. Must be set in Vercel Preview and Production.
- Route segment config: `export const runtime = 'nodejs'`, `export const maxDuration = 20`, `export const dynamic = 'force-dynamic'`.

**Critical test scenarios**:
- Happy path: a demo scam sample returns 200 with a valid Assessment at its expected level (AI stubbed), verifies **AC-1**, **AC-2**.
- AI quota: an assessor stub that throws a 429 style provider error gives 200, `degraded: true`, `confidence: "low"`, and the stub is called exactly once, verifies **AC-6**.
- AI timeout: a stub that never resolves gives a degraded 200 within the cap (fake timers), verifies **AC-6**, **AC-7**.
- No AI env: `getAssessor()` returns undefined and the route still answers 200 degraded, verifies **AC-6**.
- Input errors: each row of AC-3 returns its status and code, and no error body echoes the input, verifies **AC-3**, **AC-9**.
- Unknown region `zz` gives 400 `invalid_region`, missing region gives `global`, verifies **AC-2**.
- Rate limit: an Arcjet stub decision denying by rate limit gives 429, `Retry-After`, and `analyze` is never called. A real check on the preview: 11 quick submits from the check page, the 11th refused, verifies **AC-4**.
- Bot or shield deny gives 403 with no analyze call, verifies **AC-5**.
- Missing `ARCJET_KEY` gives 503 with no analyze call, verifies **AC-10**.
- Log line: a spy on the logger shows one line per request containing none of the submitted text or url, verifies **AC-8**.

## Build plan

Tracer Bullet: the first slice is the thinnest real path from HTTP to the engine and back, protected from its first deploy. Later slices thicken it.

1. **Engine wiring in web**: `apps/web/lib/engine/catalog.ts` (static JSON imports, validated once, region map) and `assessor.ts` (`getAssessor()` from env, 6 s timeout), with tests. Satisfies **AC-1**, **AC-2**, **AC-6**, **AC-7**.
2. **Thin route with protection**: `app/api/analyze/route.ts` with Arcjet (shield, bot, both rate limits), Zod validation, `analyze()` call, error responses and the segment config. Missing key → 503. Satisfies **AC-1**, **AC-3**, **AC-4**, **AC-5**, **AC-9**, **AC-10**, **AC-11**.
3. **Degraded path and budget**: prove AI 429, 503, timeout and missing env all give a degraded 200 with one AI call, and the route never retries. Satisfies **AC-6**, **AC-7**.
4. **Logging**: the structured line, plus the test that it carries no content. Satisfies **AC-8**.
5. **Preview proof**: set `ARCJET_KEY` and AI vars in Vercel Preview, run the 5 demo samples and the 11 request check against the preview from the browser (the bot rule denies `curl` and scripts), record results in the PR. Satisfies **AC-1**, **AC-4**, **AC-6**.

## Consequences

**Positive**:
- The check page has a stable contract on day one, and P3, P5 and P8 extend it rather than replace it.
- AI outages and quota caps become a visible, honest product state instead of errors.
- Quota abuse is capped per IP before any AI spend.

**Negative / tradeoffs**:
- Bot detection in LIVE mode denies `curl` and scripts, so manual testing must go through the browser (or a test that stubs Arcjet). The eval runner is unaffected because it calls core directly.
- Visitors behind one shared IP (a campus or mobile carrier NAT) share the 10 per minute and 60 per day budget, so a busy hall could hit the limit. The limits are a starting point to tune (`docs/project.md` §10).
- A 6 s AI cap means a slow but valid AI answer is dropped in favour of a degraded one.
- Fail open on Arcjet errors means a short window without rate limits during an Arcjet outage.

**Neutral**:
- New dependency: `@arcjet/next` (check the current version and docs before adding, `AGENTS.md`).
- `apps/web` gains a server only `lib/engine/` module that the regions route (web feature 5) reuses.

## Follow-up

- [ ] Web feature 5 (`/api/regions`) reuses `lib/engine/catalog.ts` and gets its own Arcjet rule set (shield and bot, a generous rate limit).
- [x] Web feature 4 (link intel client) injects `urlIntel` into this route (PTC-T09).
- [ ] P3 extends the request schema with `guided` and multipart `image` (5 MB, type sniffing, in memory, EXIF stripped).
- [ ] Revisit the per IP limits after the P2 demo, and the shared NAT concern before real users.
- [x] Done in P4: web now uses core's `createAssessor({ primary, fallback })`, which forwards `maxRetries: 0`.
- [ ] Gemini billing decision before the P2 production demo (asked in HQ, action item aimxakb6jk16).
