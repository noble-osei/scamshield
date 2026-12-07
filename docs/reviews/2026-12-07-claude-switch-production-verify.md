# Production check: Claude as the main AI, Gemini as fallback (2026-12-07)

**What shipped:** #91 (screenshot read retries once after a 503, logs the provider status), #92 (Claude provider in core, pixel boxes, fallback across providers), #93 (manual live eval workflow on GitHub Actions), #94 (web wiring, `aiProvider` / `visionProvider` in the log). Production env set by the human: `AI_PROVIDER=anthropic`, `AI_MODEL=claude-haiku-5-5`, `AI_FALLBACK_PROVIDER=google`, `AI_FALLBACK_MODEL=gemini-3.5-flash-lite`, then a redeploy.

**Why:** Gemini returned 503 (overloaded) and slow answers on production, so image only checks failed with "We couldn't read the screenshot right now".

## Dev split eval (GitHub Actions, never the held out split)

| Run | Text (36) | Screenshots (7) |
|---|---|---|
| Gemini 3.5 Flash-Lite | 91.7%, FN 0, FP 0, p95 8814 ms, 3 retries on 503 | 85.7%, boxes 7/7, p95 8409 ms, 3 retries on 503 |
| Claude Haiku 5.5, low effort | 94.4%, FN 0, FP 0, p95 6092 ms | 85.7%, boxes 7/7, p95 9433 ms |
| **Claude Haiku 5.5, thinking off (chosen)** | **94.4%, FN 0, FP 0, p95 4611 ms, $0.00056 per check** | **85.7%, boxes 7/7, p95 4558 ms, $0.00093 per check** |

Run links are in PR #92. All three screenshot runs miss `shot-dev-001` the same way (high scored suspicious).

## Production (human ran the checks, logs read by the lead)

- 6 of 7 checks answered with `aiProvider: anthropic` (and `visionProvider: anthropic` on screenshots), `degraded: false`, confidence high: 1 pasted text check (3.5 s) and 5 screenshot checks (5.2 to 7.8 s), one with a link (link intel ran, Safe Browsing ok).
- 1 failure (21:25:27, a 738×1080 screenshot): the read was cut at the 4 s first attempt cap, `visionAttempts: 1`, no status, and too little of the 6 s budget was left for the fallback. It was the first request after the redeploy, and the same image worked 30 s later.

**Result:** passed. Follow up offered to the human (not started): a longer first read (6 s), an 8 s step and a 20 s route limit.
