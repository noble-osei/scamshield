# /check verify: analyze api route (spec web/0001)

**Verdict: BLOCKED on two items that need the Vercel preview. Everything else was exercised on a running server and met.**

Run by Pam on 2026-12-05. The production build (`next build`, then `next start`) was driven over HTTP. Source commit: branch `p2/c-analyze-route`.

## How it was run

- Server A: real `ARCJET_KEY` (dev site) with `ARCJET_ENV=development`. Used to check the live bot rule.
- Server B: `ARCJET_KEY` set to a deliberately invalid value, without `ARCJET_ENV=development`. Arcjet errored while building the client fingerprint (no client IP on localhost), so the route failed open and the rest of the pipeline could be exercised for real. The log line shows `"arcjet":"error"`. This run did not exercise key rejection; the probe below does.
- Key probe (script outside the repo, `ARCJET_ENV=development`, one sliding window rule): an invalid key gives an errored decision with reason `[unauthenticated] unauthorized` after about 1.3 s; the real dev key gives a normal `RATE_LIMIT` decision. That error code is what the guard uses to fail closed (503) on a rejected key and stay fail open on other errors. The mapping is covered by unit tests; the live route with a rejected key was not run.
- A real Arcjet decision on every request is the only way to reach the live rate limit. Plain `curl`, a curl with a browser User-Agent and headless Chromium were all denied by the bot rule (403, log `deny:bot`). That is the rule working as designed, and it means the rate limit can only be driven from a real browser on the preview.

## Per criterion

| AC | Result | Evidence |
|---|---|---|
| AC-1 | met (rules only path) | Server B: demo-1, 2, 3, 5 returned 200 with the expected level (high, high, low, high). Header `cache-control: no-store`. |
| AC-2 | met | `region: gh` returned for demo-2 and demo-5, `global` when absent, `{"zz"}` gives `400 invalid_region`. |
| AC-3 | met | Server B: bad JSON 400 `invalid_json`; `{}` 400 `invalid_input`; unknown field 400 `invalid_input` ("Unknown field."); text of 10,001 chars 400; 70 KB body 413 `payload_too_large`; `text/plain` 415; GET 405. |
| AC-4 | **blocked** | Needs the preview. The 11th quick request from a browser must return 429 with `Retry-After`. Covered by unit tests with a stubbed Arcjet decision only. |
| AC-5 | met | Server A: every request from curl, curl with a browser User-Agent and headless Chromium returned `403 forbidden`, log `arcjet: deny:bot`. Shield is configured LIVE (unit tested), not triggered live. |
| AC-6 | met on the degraded side, **AI success not exercised** | Every response was `degraded: true`, `confidence: low`, with the notice. The sandbox cannot reach Gemini (log `aiFailure: provider`), so a real successful AI answer is for the preview. |
| AC-7 | met by test | Fake timer test at the 6 s cap. `maxDuration = 15` exported (route test). |
| AC-8 | met | One log line per request on both servers. A search of the server log for the submitted text found 0 matches. |
| AC-9 | met by test | The unit test forces `analyze()` to throw and checks the body and log carry no content. |
| AC-10 | met by test | Route test with `ARCJET_KEY` empty gives 503 through the real guard. Not run on a live server. |
| AC-11 | met | Link and shortener inputs analysed as text only (url-only request returned a `link-shortener` flag, log `urlCount: 1`). Test asserts `fetch` is never called. |

## Not exercised, needs the preview (human, real browser)

1. The 5 demo samples with a real AI answer (AC-1, AC-6). demo-4 returned `low`, the known miss until link intel lands.
2. The 11th quick request refused with 429 and `Retry-After` (AC-4).

`Verify it` is left unticked in the scope until the preview proof is recorded.
