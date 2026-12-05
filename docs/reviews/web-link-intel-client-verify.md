# /check verify: link intel client (web scope #4, spec _root/0001 AC-8 to AC-13)

**Verdict: BLOCKED on the live network items. Everything that can run in this sandbox was exercised and met.**

Run by Pam on 2026-12-05 on branch `p2/c-link-intel-client`, with core PR #48 (the `LinkNetworkInfo` contract) applied locally in a scratch copy, because #48 is not on main yet.

## What the sandbox can and cannot do

The sandbox firewall blocks direct outbound connections from Node (the real `undici` client does not use the sandbox proxy), so a real redirect chain and a real RDAP answer cannot be fetched here. Arcjet also denies curl and headless browsers by design, so the real route cannot be driven from here either.

## Per criterion

| AC | Result | Evidence |
|---|---|---|
| AC-8 | met by test, live part blocked | Tests with a fake fetch: HEAD with `redirect: manual`, user agent `ScamShieldLinkCheck/1.0`, no cookie header, GET after 405 and 501 with the body cancelled unread, 7 redirects stop at 5 hops, a hanging server keeps the partial chain at the 3 s budget. A real redirect chain was not fetched (network blocked). |
| AC-9 | met, with live evidence | Live script (throwaway, not committed): real DNS and real sockets, a real local HTTP server on 127.0.0.1. Five URLs (`http://127.0.0.1:PORT`, `http://localhost:PORT`, `http://localhost/`, `https://localhost/`, `http://metadata.google.internal/`) gave `hops: 0`, no `finalUrl`, and the local server received **0 requests**. The odd port URLs never reached DNS; `localhost` on ports 80 and 443 reached the guarded lookup and was refused. Plus: address table tests (169.254.169.254, 10/8, 172.16/12, 192.168/16, 100.64/10, loopback, `::1`, IPv4 mapped, NAT64, 6to4, Teredo, multicast, reserved), a real `undici` fetch refused at connect time with our own `BlockedAddressError` for hosts resolving to private addresses, a literal private IP and an odd port refused by the dispatcher itself against a real loopback server (0 hits, with a positive control showing an unguarded client does reach it; the test was mutation checked), literal IP and `2130706433` / `0x7f.1` forms, credentials, `file://`, ports other than 80 and 443. RDAP and the bootstrap refresh use manual redirects (a 3xx gives no age), accept only https non IP bootstrap bases, and skip bodies over 256 KB / 1 MB. |
| AC-10 | met by test, live part blocked | A `.com` registered 10 days ago gives 10, using the server from the committed IANA snapshot; `.gh` and `.io` give undefined with zero requests; 404, 429, 500, timeout (1.5 s), bad JSON, missing event give undefined; daily bootstrap refresh at most once, with fallback to the snapshot. A real RDAP answer was not fetched (network blocked). |
| AC-11 | met by test | 5 links start in parallel; `inspect` resolves at 3.5 s with a fetch that never settles; chains cached 10 minutes, ages 24 hours. |
| AC-12 | met by test | Handler tests: the injected client receives the links; the log line adds `linkCount` and `linkIntelMs` and contains no URL; a client that throws still gives a 200 with the offline link facts. |
| AC-13 | met | Every link intel test uses a fake fetch and a fake lookup, except the two real undici tests: one uses a fake DNS answer that is never public (refused before any socket), the other talks only to a throwaway server on 127.0.0.1. No outbound network. |

## Arcjet allowlist (carried over from #49)

Live, `next start` with an invalid key and no `ARCJET_ENV`: `503 unavailable`, log `arcjetError: "config"` (no client IP gives a fingerprint error with no known transient code). Per code unit tests cover the transient codes (allow) and every other code (503). Key rejection through a non bot request was not run live (curl is bot denied before the key check); it is covered by the unit tests and the earlier probe that showed `[unauthenticated] unauthorized`.

## Owed on preview or production (human, real browser)

1. demo-4 through the real route shows the lookalike flag (needs core #48 deployed).
2. A shortened link to a known page shows its final URL and hops, and a domain age for a `.com` or `.org` final page.
3. Route latency for the 5 demo samples (p50 and max).

`Verify it` is left unticked in the scope until these are recorded.
