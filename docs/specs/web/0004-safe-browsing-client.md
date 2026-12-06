# 0004. Safe Browsing client: Lookup v4 inside link intel, with Google's warning rules

**Date**: 2026-12-06
**Status**: In Progress

## Summary

This spec decides how ScamShield asks Google Safe Browsing about each link in Phase 3. The web link intel client (`apps/web/lib/link-intel/`) calls the **Lookup API v4** (`threatMatches:find`) for each submitted URL and its observed final destination, inside the existing 3.5 s link deadline. It caches results in memory: a match for exactly its `cacheDuration` (Google's minimum wait before asking again), a clean result for 5 minutes. Core already turns `safeBrowsing: 'flagged'` into the critical `safe_browsing_match` signal. This spec adds the threat type and the expiry time to the link facts, because Google's terms require warning wording per threat type and forbid showing a warning after its cached response has expired. The `/result` card (spec web/0003 AC-12) uses those two fields.

Scope feature: web 6 (Safe Browsing client).

## Context

`docs/project.md` §6 step 4 and the plan put Safe Browsing Lookup v4 in P3, with caching of at most 30 minutes. The link facts contract (`LinkNetworkInfo.safeBrowsing: 'flagged' | 'not-flagged' | 'unavailable'`) and the core rule (`safe_browsing_match`, critical, in `data/indicators/core.json`) exist. Today the client always answers `unavailable`.

Google's current docs (read on 2026-12-06):
- The Lookup API v4 takes up to 500 URLs per POST to `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=…`. It returns `{}` for no match, or `matches[]` with `threatType`, `threat.url` and `cacheDuration`.
- v5 is also published, both as `v5alpha1` and as a stable `v5/urls:search` (GET, up to 50 URLs, one `cacheDuration` for every URL in the request, clean results included). No page we read marks v4 as deprecated.
- Clients must cache each match for its `cacheDuration`. A warning may only be shown while the cached response is still valid.
- Warnings must use qualifying words (suspected, potentially, may be), carry "Advisory provided by Google" linking to `https://developers.google.com/safe-browsing/v4/advisory`, and link per threat type: antiphishing.org for social engineering, Google Search Central for malware, the Unwanted Software Policy for unwanted software. Non Google warnings must not carry the attribution.
- Users must be told protection isn't perfect.
- Non-commercial use only. There's a default free quota.

`SAFE_BROWSING_API_KEY` is set in HQ for Pam and Jim and in Vercel (human, 2026-12-06).

## Requirements

**User stories**:
- As someone who received a link, I want to know if Google lists it as a suspected unsafe site, so that I don't open it.
- As the product owner, I want our use of Safe Browsing to follow Google's terms exactly, so that we keep access.

**Acceptance criteria**:
- **AC-1**: For each link, the client looks up the submitted URL and, when redirects were observed, the final URL, in one `threatMatches:find` batch per request where possible. The batch uses threat types `MALWARE`, `SOCIAL_ENGINEERING`, `UNWANTED_SOFTWARE` and `POTENTIALLY_HARMFUL_APPLICATION`, platform `ANY_PLATFORM` and entry type `URL`.
- **AC-2**: A link is `flagged` when any of its looked up URLs matches. It's `not-flagged` only when every URL that should be looked up was looked up and none matched. Otherwise it's `unavailable`.
- **AC-3**: A flagged link carries `safeBrowsingThreat` (the most severe matched type, in this order: `SOCIAL_ENGINEERING`, `MALWARE`, `POTENTIALLY_HARMFUL_APPLICATION`, `UNWANTED_SOFTWARE`) and `safeBrowsingExpiresAt`: the earliest absolute expiry among the matches behind this link, where each match's absolute expiry is the time its response arrived + its `cacheDuration`. Example: an input match at t=0 with 300 s and a final URL match at t=240 with 300 s gives t=300, not t=540.
- **AC-4**: Matches are cached per URL until their absolute expiry, with no shorter cap, so the client never asks Google about a listed URL before its `cacheDuration` ends. Clean results are cached for 5 minutes. (The plan's "at most 30 minutes" applies to our own clean cache. Matches follow Google's duration, which is usually 300 s.) A cached entry is never used past its expiry. The cache holds at most 2000 entries. When it's full, it drops expired entries first, then the oldest clean results. An unexpired match is never dropped. If the cache is full of unexpired matches, new clean results simply aren't cached. The cache lives in one server instance's memory, so another instance (or a restart) can ask Google about a listed URL again before its duration ends. That's a known limitation until P5 brings shared storage, and it's recorded in Follow-up. Concurrent lookups of the same URL share one request.
- **AC-5**: Lookups run inside the link intel deadline (3.5 s, spec _root/0001). Submitted URLs are looked up at once, in parallel with redirect resolution. A final URL is looked up as soon as it's known, with whatever time remains. The Safe Browsing request has a 2 s timeout, and the deadline aborts it.
- **AC-6**: A missing key, a non 200 response, a timeout or a malformed body gives `unavailable` for the affected links. The client never throws and never slows the response past the deadline.
- **AC-7**: Core scores a flagged link as the critical `safe_browsing_match` (risk `high`), with the link as evidence (existing behaviour, now tested end to end with a fake Safe Browsing response).
- **AC-8**: The key stays server side. Logs contain only the outcome (`safeBrowsing: 'ok' | 'error' | 'skipped'`, an HTTP status, a match count), never URLs.
- **AC-9**: `/result` shows a Google sourced warning only while `safeBrowsingExpiresAt` is in the future. That covers **both** surfaces: the link card's Safe Browsing line and the `safe_browsing_match` flag card (whose text carries "Advisory provided by Google", `data/indicators/core.json`). After expiry, `/result` hides both. In their place it shows a banner, "Part of this result has expired. Check again to see the current Google Safe Browsing status.", with a "Check again" button that resubmits the stored content. The banner carries no attribution. Because a flagged link sets the risk band (critical `safe_browsing_match` → `high`) and shapes the summary, `/result` doesn't keep the old verdict either: when any link's Safe Browsing match has expired, it shows only the banner, the "Check again" button and the content that was checked, with no risk band, summary or flags. Results without an expired match are unaffected (implemented in web 9, spec web/0003).
- **AC-10**: Before anyone submits a check, `/check` shows a short notice near the submit button: "Link checks use Google Safe Browsing. Google works to keep its lists accurate but can't guarantee them: some risky sites may not be listed, and some safe sites may be listed in error." It's always visible, not behind a tooltip, and in muted text (implemented in web 9, spec web/0003).

## Options considered

### Option 1: Lookup API v4 inside the web link intel client (chosen)
**Pros**: stable, documented and named in the plan. One HTTP call, no local lists. It fits the existing injected `UrlIntelClient` and its deadline and caching patterns.
**Cons**: sends the URLs to Google (accepted in `docs/project.md`). Responses carry only a positive cache duration.

### Option 2: Safe Browsing v5 `urls:search`
**Pros**: newer, real time, with a global cache design.
**Cons**: our client, tests and live proof are already built and passing on v4 (PTC-T24). The plan and our terms review are written for v4. The v4 usage rules (warning wording, attribution, cache validity) are the ones we checked. Moving later is a contained change inside `safe-browsing.ts`.

### Option 3: Update API v4 (local hash lists)
**Pros**: URLs never leave the server unless a prefix matches.
**Cons**: needs persistent list storage and periodic sync. Serverless instances are short lived and have no shared disk. Far more code for a course project.

## Decision

**Chosen option**: Option 1: Lookup API v4 inside the web link intel client.

**Implementation skills**: none installed for Safe Browsing. Use the pages cited above.

## Rationale

v4 Lookup is documented, not marked deprecated in the pages we read, already built and proven live, and named in the plan. It drops into the place where link facts already come from, with the same deadline, cache and abort patterns as RDAP (spec _root/0001). The threat type and expiry fields exist only because Google's terms need them: wording and learn more links differ per type, and a warning can't outlive its cache. Picking the most severe type keeps one clear message per link. The 5 minute clean cache saves quota without hiding a newly listed site for long.

## Feature design

**Data model sketch** (contract changes, no persistence):

| Where | Change |
|---|---|
| `packages/core/src/types.ts` `LinkNetworkInfo` | add `safeBrowsingThreat?: SafeBrowsingThreat`, `safeBrowsingExpiresAt?: string` |
| `packages/core/src/schemas/assessment.ts` `LinkInfoSchema` | the same two optional fields (`z.enum([...])`, `z.iso.datetime()`). `analyze()` copies them from the network facts |
| `apps/web/lib/link-intel/safe-browsing.ts` | new `createSafeBrowsingClient({ apiKey, fetch, now, timeoutMs })` with `lookup(urls, signal)` returning `Map<url, { threat?: SafeBrowsingThreat; expiresAt?: string } \| 'unavailable'>` |

**API surface**: outbound only: `POST https://safebrowsing.googleapis.com/v4/threatMatches:find?key=$SAFE_BROWSING_API_KEY`, JSON body `{ client: { clientId: "scamshield", clientVersion: <apps/web package version> }, threatInfo: { threatTypes, platformTypes: ["ANY_PLATFORM"], threatEntryTypes: ["URL"], threatEntries: [{ url }] } }`. No new public routes.

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Look up | URLs | `LinkNetworkInfo.input` and `finalUrl`, as the resolver normalized them (WHATWG `href`) |
| Look up | key | `process.env.SAFE_BROWSING_API_KEY`, read in `apps/web/lib/link-intel/index.ts` and injected |
| Look up | client version | `apps/web/package.json` `version` |
| Status per link | flagged, not-flagged or unavailable | AC-2 over the looked up URLs |
| Threat | type | `matches[].threatType`, severity order in AC-3 |
| Expiry | ISO time | per match: `now()` when its response arrived + `cacheDuration` (parsed from `"300s"` style strings, fractions allowed). Per link: the earliest of its matches |
| Clean cache | 5 min | this spec |
| Advisory link | URL | `https://developers.google.com/safe-browsing/v4/advisory` |
| Learn more links | per threat | social engineering → `https://www.antiphishing.org`, malware → `https://developers.google.com/search/docs/monitor-debug/security/malware`, unwanted software and harmful app → `https://www.google.com/about/unwanted-software-policy.html` |
| Warning title per threat (web 9) | text | social engineering: "Suspected deceptive site". Malware: "This site may harm your device". Unwanted software and harmful app: "This site may contain harmful programs". Body under each: "Google Safe Browsing lists this link as potentially unsafe. Protection isn't perfect: some risky sites aren't listed, and some safe sites are listed in error." |

**Key invariants**: no warning without a valid (unexpired) match. No Google attribution on non Google warnings. URLs never appear in logs. The key never reaches the browser bundle.

**Security model**: outbound HTTPS to a fixed Google host only (not through `safe-fetch`, which exists for untrusted hosts). The response is validated with Zod before use.

**Configuration required**: `SAFE_BROWSING_API_KEY` (already in `docs/env.md` and set). Add it to `.env.example` if missing.

**Critical test scenarios** (fake `fetch` only):
- A match for the input → flagged, with the threat and an expiry of now + cacheDuration (AC-1, AC-3).
- A match only on the final URL → flagged (AC-2).
- `{}` → not-flagged, and a second call within 5 minutes uses the cache. After 5 minutes it fetches again (AC-4).
- Match `cacheDuration` 3600 s → cached for the full 3600 s, with no re-query before then (AC-4). Input match at t=0 (300 s) plus final URL match at t=240 (300 s) → the link expires at t=300 (AC-3).
- 429, 500, a timeout and a malformed body → unavailable, nothing thrown, deadline kept (AC-5, AC-6).
- No key → no fetch, unavailable (AC-6).
- Two concurrent requests for one URL → one fetch (AC-4).
- `analyze()` with a flagged link → `high`, with the link evidence carrying the threat (AC-7).

## Build plan

Tracer Bullet, one PR (lane C, with the small core contract change approved by the lead):

1. Core contract: the two optional fields in `LinkNetworkInfo` and `LinkInfoSchema`, copied by `analyze()`, plus tests. (AC-3, AC-7)
2. `safe-browsing.ts` client with the cache and shared in-flight lookups, plus tests. (AC-1, AC-4, AC-6, AC-8)
3. Wire into `createLinkIntelClient`: parallel with redirects, final URL lookups, the deadline. Update spec _root/0001's Follow-up line about Safe Browsing. (AC-2, AC-5)
4. Proof: a live lookup in the PR body against Google's test URL `https://testsafebrowsing.appspot.com/s/phishing.html` (or the current equivalent), run once from the sandbox with the dev key.

The `/result` card (AC-9 and the wording above) is web 9 (spec web/0003 step 4).

## Consequences

**Positive**: a listed link is caught with Google's data, under its terms, with no extra latency beyond the existing deadline.

**Negative / tradeoffs**: URLs are shared with Google. A slow redirect chain can leave a final URL unchecked, which shows as `unavailable`. Results are only as fresh as 5 minutes for clean links.

**Neutral**: if ScamShield is ever monetised, switch to Web Risk (`docs/project.md` §10).

## Follow-up

- `docs/project.md` §6 step 4: mention the threat type, the expiry and the 5 minute clean cache (in the build PR).
- Spec web/0003 AC-12 uses the wording table above. AC-9 (both surfaces hidden after expiry, plus the banner) and AC-10 (the notice before submitting) are built in web 9.
- Re-query deadlines are per server instance (AC-4). Enforcing them across instances needs shared storage (Supabase arrives in P5). Revisit then, or move to v5, whose clean result caching makes repeat lookups rarer.
- Consider moving to v5 `urls:search` once P3 ships: it checks host and path variants of each URL and caches clean results by Google's own duration. Not needed for the demo.
