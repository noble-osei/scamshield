# Review, p2/c-analyze-route, 2026-12-05

**Reviewed by**: claude-opus-5-5 (author on a different model)
**Scope**: 15 files (plus pnpm-lock.yaml), branch vs main (merge base 92ae1ed)
**Verdict**: Approve with nits

## Summary
Adds `POST /api/analyze` (spec web/0001): an injected Arcjet guard (shield, bot deny all, 10/60 s and 60/24 h sliding windows), JSON content type check, streamed 64 KB body cap, strict Zod schema, region lookup, core `analyze()` with a 6 s, zero retry Google assessor, and one metadata only log line per request. The pipeline order matches the spec exactly, every error path returns the `{ error: { code, message } }` shape with the right status and `no-store`, and no user content reaches error bodies or logs. I found no blockers or majors. The main points are operational: an invalid (not missing) `ARCJET_KEY` silently fails open with no reason logged, and the `maxRetries: 0` wiring that justifies the custom assessor has no test.

## Minor

### 🟡 An invalid or revoked ARCJET_KEY fails open silently, with no reason in the log, `apps/web/app/api/analyze/guard.ts:43`
**Problem**: `decision.isErrored()` and the `catch` both return `{ kind: 'error' }` and drop the cause. Arcjet returns an ERROR decision for a bad key, as the verify file shows (Server B: invalid key, full pipeline served, log `arcjet: "error"`). So a mistyped key, or a dev key pasted into Vercel Production, leaves the route running with no rate limit, bot or shield protection. The only signal is `arcjet: "error"` on every line, which looks the same as a short Arcjet outage.
**Why it matters**: Failing open on an Arcjet outage is a spec decision and fine. But a config error that persists is a different failure. AC-10's intent ("the route never serves AI calls unprotected") and the AGENTS.md rule that rate limiting ships with any AI route are only enforced for a *missing* key. Without a reason in the log, nobody can tell the two cases apart.
**Suggested fix**: At minimum, carry a safe diagnostic out of the guard (for example `decision.reason.message` for an errored decision, or the error `name` for a thrown one; these are Arcjet's own messages, not user content) and add it to the log line as something like `arcjetError`. Ask the lead whether an auth or config error should fail closed (503) the way a missing key does. That needs a spec decision, so record it as an assumption or a follow-up rather than deciding it in code.

### 🟡 The zero retry and 6 s wiring of the real assessor is untested, `apps/web/lib/engine/assessor.ts:33-37`
**Problem**: The custom `createAiAssessor` + `createGoogleGenerate({ maxRetries: 0 })` wiring exists only to meet AC-6 ("never retries"). But `assessor.test.ts` only checks that some assessor with an `assess` function comes back, and that the constant `AI_TIMEOUT_MS` is 6000. Nothing checks that `maxRetries: 0` and `timeoutMs: AI_TIMEOUT_MS` actually reach core. The handler's "exactly one AI call" tests use a stubbed assessor, so they cannot catch an SDK level retry.
**Why it matters**: A well meant refactor back to `createGoogleAssessor` (which the spec's value sourcing table still names) would pass every test while bringing back the SDK's 2 retries. That would triple quota spend on 429/503, the exact failure mode the spec is designed around.
**Suggested fix**: Mock `@scamshield/core`'s `createGoogleGenerate` and `createAiAssessor` (or spy on them) in `assessor.test.ts`, and assert they receive `{ apiKey, model, maxRetries: 0 }` and `timeoutMs: 6000`. Also update the spec's value sourcing row, which still says `createGoogleAssessor(...)`. AGENTS.md says to keep docs truthful in the same PR.

### 🟡 A client that aborts mid upload gets a 500, logged as an internal error, `apps/web/app/api/analyze/handler.ts:67`
**Problem**: If the client disconnects, `reader.read()` rejects inside `readCappedBody`. The outer catch then maps that to `500 internal` with `errorName` set.
**Why it matters**: Nobody receives the response, but the log line reports a server error, which skews 5xx alerting and error rate tracking for a client side event.
**Suggested fix**: Catch read errors inside `readCappedBody` and return a distinct result (for example treat it as `invalid_json`/400, or log a dedicated `errorName: 'body_read'`). Add a test with a `ReadableStream` that errors.

## Nits
- ⚪ `apps/web/app/api/analyze/handler.ts:102`: a missing key is logged as `arcjet: "error"`, the same value as a fail open Arcjet error. The two mean opposite things (503 versus served unprotected), and only `status` tells them apart. Consider `arcjet: "unconfigured"` (and add it to the spec's log enum).
- ⚪ `apps/web/app/api/analyze/guard.ts:51`: `Math.max(1, Math.ceil(reason.reset))` produces the header `"NaN"` if `reset` is ever missing or non numeric. A `Number.isFinite` guard with a fallback (60 s or 86,400 s by window) costs nothing.
- ⚪ `apps/web/app/api/analyze/guard.ts:50`: the minute/day mapping relies on `reason.window` being the configured interval. That is right for sliding windows in 1.17, but the protocol typedoc describes `window` as "time in seconds until the window resets". A comment, or a cross check on `reason.max`, would make the intent robust to that ambiguity.
- ⚪ `apps/web/lib/engine/catalog.ts:15`: `result.data as T` is an unchecked generic cast. Two small typed wrappers (or overloads) would keep the catalog and pack types honest without `as`.
- ⚪ `apps/web/app/api/analyze/handler.test.ts:204`: the `''` content type case does not test a missing header. `new Request` with a string body defaults to `text/plain;charset=UTF-8`, so this repeats the `text/plain` row. Pass a `Blob` or stream body to really test a request with no content type.
- ⚪ `apps/web/app/api/analyze/handler.ts:7-8`: the two imports from `assessor` can be merged.

## Strengths
- The order of concerns is exactly the spec's and easy to audit. The guard runs first and once (tested), `unconfigured` short circuits before any body work, and no path reaches `analyze()` without a decision.
- The body cap is done properly: a declared `Content-Length` check plus a streamed reader that cancels as soon as the cap is passed, so chunked uploads with no length cannot force buffering. Both paths are tested.
- Privacy is handled with care: `unrecognized_keys` messages are rewritten so submitted key names are never echoed, the 500 path logs only `err.name`, and tests use a `SECRET-PAYLOAD` canary in error bodies and log lines across every outcome.
- `trackAssessor` records the AI failure code without changing core's degrade behaviour, and the fake timer test proves the 6 s cap end to end through the real `createAiAssessor`.

## Test coverage
Strong for a first route. Covered: every AC-3 row, both 413 paths, content type variants, invalid region including prototype names, all Arcjet outcomes (allow, error fail open, unconfigured, rate minute/day with Retry-After, bot, shield) at both the guard and handler level, the minute/day mapping and reset rounding, degraded paths (429, 503, schema, plain error, timeout, no AI) with a single call, the log line keys and no content invariant, latency, no `fetch` on submitted links, segment config, POST only, and AC-10 through the real guard. Gaps: the `maxRetries: 0` / `timeoutMs` wiring in `getAssessor` (Minor above), client abort during body read, and a real request with no content type header. The live rate limit and a successful real AI answer remain for the preview proof, as recorded in the verify file.
