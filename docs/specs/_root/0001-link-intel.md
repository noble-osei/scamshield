# 0001. Link intel v1: lookalikes, shorteners, safe redirects and domain age

**Date**: 2026-12-05
**Status**: Accepted

## Summary

This spec decides how ScamShield checks the links inside a message in Phase 2. The pure checks (does the address imitate a known brand, is it a link shortener) move into `packages/core` and always run, even offline and even when the network part fails. The network checks (where a link really leads after redirects, and how old its domain is) live in `apps/web` behind core's injected `UrlIntelClient`. They follow strict safety rules: we never read a page's content, and we never let a submitted link make our server call its own private network (SSRF, server side request forgery). Domain age is best effort: when the registry can't tell us (all `.gh` addresses today), the field is simply missing, never a warning sign.

## Context

Scam messages rely on links that imitate real brands (`paypa1-account-restore.help`), hide behind shorteners, or point at domains registered last week. The catalog already has the indicators (`lookalike-domain`, `link-shortener`, and a new domain signal under 30 days) and the brand and shortener lists (`data/indicators/core.json`, `data/regions/gh.json`), and core's rule matcher already turns `LinkInfo` fields into evidence. What is missing is anything that fills those fields: today `analyze()` only marks shorteners, so demo sample 4 (the PayPal lookalike) scores below its expected `high`.

Two workspaces are involved and the rules are strict. `packages/core` must stay pure and testable offline (`AGENTS.md`: no network clients, everything injected). Server code that touches a user submitted URL must only resolve redirects: HEAD or a GET without reading the body, 3 s timeout, at most 5 hops, no cookies (`AGENTS.md`, Security). A server that follows arbitrary links can also be steered at internal addresses (cloud metadata at `169.254.169.254`, `localhost`), which is the classic SSRF hole.

Domain age comes from RDAP (the modern registry lookup protocol). Pam found on 2026-12-05 that the IANA RDAP bootstrap file (the list of which server answers for each top level domain) does not cover `.gh` or `.io`, so Ghana addresses will never have an age. The human chose the copy "Domain age: not available for .gh addresses" and asked that a missing age never count as a warning sign. Time is tight: link intel runs before the AI call (the AI prompt includes it), and the route aims for p95 under 8 s with a 6 s AI cap (spec [web/0001](../web/0001-analyze-api-route.md)).

## Requirements

**User stories**:
- As a visitor who received a link, I want to know if it imitates a brand, hides its destination, or was registered very recently, so that I don't log in or pay on a fake site.
- As the product owner, I want link checks that can never be used to attack our own servers or read the scam page, so that the checker is safe to run in public.

**Acceptance criteria**:
- **AC-1**: Core exports `checkDomain(host, brands, shorteners)` returning `{ registrableDomain, lookalikeOf?, shortener }`. It is pure, synchronous and needs no network.
- **AC-2**: Lookalike detection compares the host's registrable domain (the name a person can buy, such as `paypa1-account-restore.help` or `mtn.com.gh`, found with the public suffix list) against each brand's domains. It returns the brand `name` when, after normalising (lowercase, punycode decoded, homoglyphs folded: `0→o`, `1→l`, `3→e`, `5→s`, `rn→m`, `vv→w`, Cyrillic and Greek lookalike letters to Latin), any hyphen separated token of the domain's first label, or the whole label, equals a brand label or is one edit away from it (for brand labels of 5 or more letters). Brand labels of 3 or 4 letters match only an exact token, and only when the domain also contains a phishing token from a fixed list (login, signin, secure, verify, account, update, support, help, pay, payment, bonus, promo, reward, gift, refund, wallet, momo, bank, alert, claim). Shorter labels never match. The registrable domain is taken with private suffixes included (`s3.amazonaws.com`, `github.io`, `blogspot.com`, `web.app`), so a site on such a platform is judged on the tenant's own label. Ownership (AC-3) compares both domains in canonical form (lower case, punycode decoded), so a brand's own internationalised domain is never a lookalike.
- **AC-3**: A host whose registrable domain equals one of the brand's own domains, or is a subdomain of one, is never a lookalike (`www.paypal.com`, `momo.mtn.com.gh`).
- **AC-4**: These cases hold in tests: `paypa1-account-restore.help` → PayPal; `paypal-secure-login.xyz` → PayPal; `pаypal.com` with a Cyrillic `а`, given in its punycode (`xn--`) form as the browser sends it (compute it in the test with `domainToASCII`) → PayPal; `mtn-momo-bonus.com` → MTN Ghana; `paypal.com`, `www.paypal.com`, `example.com`, `natural.com`, `capital.com` → no lookalike.
- **AC-5**: `shortener` is true when the registrable domain is in the catalog `shorteners` list.
- **AC-6**: `UrlIntelClient.inspect(urls)` returns network facts only: `{ input, finalUrl?, hops, domainAgeDays?, safeBrowsing }` per URL (`safeBrowsing` stays `unavailable` until P3). `analyze()` merges them with `checkDomain` on the input host and on the final host. `lookalikeOf` is set if either matches, `shortener` from the input host. With no client, or when it throws, every link still gets `lookalikeOf` and `shortener`.
- **AC-7**: With no network client, demo sample 4 scores `high` offline, and `pnpm eval:dev` dev accuracy, false negatives and false positives are no worse than before.
- **AC-8**: The web client resolves redirects with `redirect: 'manual'`, HEAD first and a GET on a 405 or 501 (the body is cancelled unread), no cookies, a fixed user agent `ScamShieldLinkCheck/1.0`, at most 5 hops, and a 3 s budget for the whole chain. Each `Location` header received counts as a hop, and `finalUrl` is the last http or https URL learned from a `Location` header, whether or not that target answers (dead host, timeout, blocked, or refused under AC-9). A URL we were told about is a fact, but we never connect beyond what AC-9 allows: a refused target is recorded as `finalUrl` and nothing is fetched. A timeout or error keeps the hops and `finalUrl` learned so far. Core's `checkDomain` runs on the `finalUrl` host, and RDAP runs on its registrable domain only when it is a public, non IP hostname that we were allowed to reach. A target refused under AC-9 (a private literal, an odd port, credentials, or a name that resolves to a non public address) keeps `finalUrl` as evidence and gets no RDAP; a host that is merely dead or slow still does.
- **AC-9**: The client only connects to `http` or `https` URLs on ports 80 or 443, and only to public addresses. Every DNS answer is checked at connect time, so a hostname that resolves to a loopback, private, link local, CGNAT, multicast, reserved or IPv4 mapped private address (including `169.254.169.254`) is refused and the hop chain stops there. Literal IP hosts get the same check. URLs with a username or password are not fetched.
- **AC-10**: Domain age comes from RDAP for the final registrable domain (or the input one when there is no final URL): the RDAP server is chosen from the IANA bootstrap (a bundled snapshot, refreshed in memory at most daily), and the age is the days since the `registration` event. A TLD missing from the bootstrap (`.gh`, `.io`), an RDAP timeout (1.5 s), a non 200 or a missing event leaves `domainAgeDays` undefined. It is never an error and never a flag.
- **AC-11**: All URLs (at most 5, from core's `urlsToAnalyze`) are inspected in parallel, and `inspect` resolves within 3.5 s in total whatever the network does. Results are cached in memory per server instance: redirect chains for 10 minutes, domain ages for 24 hours. Concurrent lookups share one request: the same domain makes one RDAP request and the same URL one chain, even across `inspect` calls. At the deadline, work owned by the request is aborted, unless another `inspect` still waits on it, so nothing keeps running after the response.
- **AC-12**: `/api/analyze` injects the client. Link intel adds no new error responses: any failure falls back to AC-6's offline result. Log lines may add `linkCount` and `linkIntelMs`, never the URLs.
- **AC-13**: Tests for the web client use a fake fetch and a fake DNS lookup: no real network in CI.

## Options considered

### Option 1: Split: pure checks in core, network facts from an injected web client

Core computes lookalike and shortener for every link; the injected client only reports redirects and age; core merges.

**Pros**:
- The lookalike signal, the strongest link signal and the one demo 4 needs, works offline, in eval, and when the network fails.
- Each half is testable alone, and Dwight and Pam can build in parallel against a fixed contract.

**Cons**:
- Changes the existing `UrlIntelClient` return type (a small breaking change inside the monorepo).

### Option 2: Everything in the web client

The client computes lookalikes too and returns complete `LinkInfo`, as the current interface suggests.

**Pros**:
- No change to core's interface.

**Cons**:
- Eval and tests can't see lookalikes without faking them, so demo 4 stays a known miss offline.
- Brand matching logic would live in `apps/web`, away from the catalog and its tests.

### Option 3: A third party URL reputation API for everything

**Pros**:
- Less code to own.

**Cons**:
- Sends user links to another service, costs money or quota, and Safe Browsing already covers reputation in P3.

## Decision

**Chosen option**: Option 1: pure checks in core, network facts from an injected web client.

Core gains `checkDomain()` and merges it into every link; `UrlIntelClient.inspect` returns network facts only; `apps/web/lib/link-intel/` implements the client with an SSRF safe redirect resolver and best effort RDAP, injected into `/api/analyze`.

**Implementation skills**: none installed for this; follow the bundled Next.js docs for the route wiring. New dependencies (check current versions and docs first, `AGENTS.md`): `tldts` in core for the public suffix list (pure, no network); `undici` in web only if Node's built in `fetch` can't take a custom connect lookup (it can via an undici `Agent` passed as `dispatcher`).

## Rationale

Demo 4 and most real lookalike scams are caught by the domain name alone, so the check that matters most should not depend on the network. Putting it in core next to the catalog keeps brand data, matching rules and their tests together and makes eval measure it. The network half then shrinks to two facts that genuinely need the network, which is the smallest surface to harden.

The matching rule is deliberately conservative. Token level comparison with one edit only for longer brand names catches `paypa1` and `paypal-secure` without flagging ordinary words that merely contain a brand (`capital` is not `apple`). Short brand labels such as `mtn` match only as an exact token next to a phishing word (`mtn-momo-bonus`, not `mtn-news`), and two letter labels never match, because the false positive cost is a scary verdict on an innocent link.

SSRF protection has to be at connect time, not by checking the hostname first, because DNS can answer differently on the second lookup (DNS rebinding). Checking each resolved address inside the connection's lookup closes that gap. The 3 s chain budget comes from `AGENTS.md`; RDAP gets 1.5 s and runs on the input domain while redirects resolve, so the whole step fits in 3.5 s. Worst case the route then takes about 3.5 s plus the 6 s AI cap, inside the 15 s function limit; typical links resolve in well under a second, so p95 should hold, and the preview measurement in the build plan checks it.

## Feature design

**Data model sketch**: no persistence. Types:

| Type | Fields | Where |
|---|---|---|
| `DomainCheck` | `registrableDomain: string`, `lookalikeOf?: string` (brand name), `shortener: boolean` | core, returned by `checkDomain` |
| `LinkNetworkInfo` | `input: string`, `finalUrl?: string`, `hops: int ≥ 0`, `domainAgeDays?: int ≥ 0`, `safeBrowsing: 'flagged' \| 'not-flagged' \| 'unavailable'` | core type, returned by `UrlIntelClient.inspect` |
| `LinkInfo` | unchanged (`docs/project.md` §7.2); `domain` is the input host | core, built by merging the two |

**State transitions**: per URL in the client: `start → hop (0..5) → done | stopped (timeout, blocked address, error, hop limit)`. `stopped` still returns the facts gathered so far.

**API surface**: no new HTTP endpoints.
| Interface | Signature | Notes |
|---|---|---|
| core | `checkDomain(host: string, brands: Brand[], shorteners: string[]): DomainCheck` | pure |
| core | `UrlIntelClient.inspect(urls: string[]): Promise<LinkNetworkInfo[]>` | changed return type |
| web | `createLinkIntelClient(deps?: { fetch?, lookup?, now? }): UrlIntelClient` | in `apps/web/lib/link-intel/` |

**Value sourcing**:
| Action | Value | Source |
|---|---|---|
| checkDomain | registrable domain | `tldts` `getDomain(host)` (bundled public suffix list) |
| checkDomain | brand list | `catalog.brands` plus `region.brands` (already passed to `analyze`) |
| checkDomain | shortener list | `catalog.shorteners` |
| checkDomain | homoglyph map | a constant table in `packages/core/src/links/homoglyphs.ts` |
| inspect | `finalUrl`, `hops` | the `Location` headers followed, resolved against the current URL |
| inspect | `domainAgeDays` | RDAP `events[eventAction=registration].eventDate`, days until `now()` |
| inspect | RDAP server per TLD | the IANA bootstrap `dns.json`: a snapshot committed at `apps/web/lib/link-intel/rdap-bootstrap.json`, refreshed from `https://data.iana.org/rdap/dns.json` at most once per 24 h per instance, snapshot used on any refresh failure |
| inspect | public address check | Node `net.BlockList` (or equivalent) with the IPv4 and IPv6 special use ranges, applied in the connect `lookup` |
| link card | `.gh` wording | spec web/0002 AC-10 |

**Key invariants**:
- No response body from a submitted URL is ever read, parsed or stored.
- No connection is ever opened to a non public address.
- Link intel failure never changes the route's status code or removes the offline lookalike and shortener results.
- A missing domain age is never evidence.

**Security model**: server only. Requests carry no cookies, no auth headers and a fixed user agent. URLs are never logged. The RDAP query reveals the domain name to the registry (acceptable: domain names are public and RDAP is the official channel).

**Configuration required**: none. The RDAP and bootstrap hosts must be reachable from Vercel functions (they are public); dev sandboxes may block them, which is why tests use fakes (AC-13).

**Critical test scenarios**:
- Lookalike table of AC-4, plus brand own domains and subdomains, verifies **AC-2**, **AC-3**, **AC-4**.
- Shortener `bit.ly/x` flagged, `bitly.example.com` not, verifies **AC-5**.
- `analyze()` with no client and with a throwing client still sets `lookalikeOf` for demo 4; demo 4 scores `high` offline, verifies **AC-6**, **AC-7**.
- A fake chain of 7 redirects stops at 5 hops; a HEAD 405 falls back to GET with the body cancelled; a hanging server stops at 3 s with the partial chain, verifies **AC-8**, **AC-11**.
- A redirect to `http://169.254.169.254/`, to a host resolving to `10.0.0.5`, to `[::1]`, to port 8080 and to `file://` is refused, verifies **AC-9**.
- RDAP: a `.com` with a registration 10 days ago gives 10; a `.gh` domain gives undefined without any request; an RDAP 404 and a timeout give undefined, verifies **AC-10**.
- The route with the client injected logs no URLs, verifies **AC-12**.

## Build plan

Tracer Bullet, two lanes in parallel against the fixed contract above, joined in the route.

1. **Core (lane A)**: `packages/core/src/links/` with `checkDomain`, homoglyph folding and tests; add `tldts`. Satisfies **AC-1** to **AC-5**.
2. **Core (lane A)**: change `UrlIntelClient` to `LinkNetworkInfo`, merge in `analyze()`, update fixtures and `docs/specs/p1-engine.md`, run `pnpm eval:dev` (offline and `--demo`). Satisfies **AC-6**, **AC-7**.
3. **Web (lane C)**: `apps/web/lib/link-intel/` safe resolver (manual redirects, HEAD then GET, connect time address check, budgets) with fakes in tests. Satisfies **AC-8**, **AC-9**, **AC-13**.
4. **Web (lane C)**: RDAP with the bundled bootstrap, daily refresh, caches; inject into `/api/analyze`; log fields. Satisfies **AC-10**, **AC-11**, **AC-12**.
5. **Web (lane C)**: preview proof: demo 4 through the real route shows the lookalike flag; a shortened link to a known page shows its final URL and hops; record route latency for the 5 demo samples. Satisfies **AC-6**, **AC-8**, **AC-11**.

Lane C's task starts after the core contract change (task 2) merges, or codes against the types above and rebases.

## Consequences

**Positive**:
- Demo 4 and most brand imitation links are caught offline and in eval.
- The network half is small and hardened against SSRF from day one.

**Negative / tradeoffs**:
- No domain age for `.gh`, `.io` and other TLDs missing from RDAP; the strongest "new domain" signal is weaker for Ghana.
- Conservative matching misses some lookalikes (two edits, brand names hidden mid token such as `securepaypalhelp.com`). Tunable later with eval data.
- Link intel can add up to 3.5 s before the AI call in the worst case.
- Per instance memory caches reset on cold starts.

**Neutral**:
- A new dependency in core (`tldts`) and possibly `undici` in web.
- `UrlIntelClient`'s return type changes; only the route consumes it.

## Follow-up

- [ ] Update `docs/specs/p1-engine.md` for the new `UrlIntelClient` contract (task 2).
- [x] P3: Safe Browsing fills `safeBrowsing` through the same client (`lib/link-intel/safe-browsing.ts`, spec web/0004). Threat type and cache expiry travel on the link facts. The cache is per server instance (full cache: expired entries go first, then the oldest clean result, never an unexpired match) until a shared store arrives in P5.
- [ ] Revisit the matching rule after the P7 eval on real samples (mid token brands).
- [ ] Look for a `.gh` registry WHOIS or RDAP source later (none public today).
