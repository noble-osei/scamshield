# 0004. Source link checker

**Date**: 2026-12-06
**Status**: Proposed

## Summary

This spec decides how we keep the official links in `data/` alive. A script, `pnpm data:check-sources`, collects every `sourceUrl` and `url` in `data/indicators/` and `data/regions/`, checks each one with a HEAD request (falling back to a GET whose body is never read), and prints a report with the file and the entry for each problem. Links come out in three groups: `ok`, `dead` (the page is gone for sure) and `unreachable` (we couldn't tell, for example a timeout or a site that blocks bots). Only `dead` fails the run. A weekly GitHub Actions workflow runs it and shows the report in the job summary, so a dead official link is visible within a week.

Scope feature: _root 3 (source link checker).

## Context

People see `sourceUrl` links on flags, claims, `reportTo` channels and (from spec _root/0003) the "How to verify this yourself" panel. Today `data/regions/gh.json` has 46 `sourceUrl` and 21 `url` values, and nothing checks that they still work. Government sites move pages and sometimes block automated requests or time out from overseas runners, so a naive checker would fail often for no real reason.

These URLs are our own curated content, not user submitted URLs, so the AGENTS.md rule against fetching user URLs doesn't apply. Even so, the checker never reads page bodies: it needs only the status code.

## Requirements

**Acceptance criteria**:
- **AC-1**: `pnpm data:check-sources` (root script) runs `packages/core/scripts/check-sources.ts`. It walks every `*.json` file under `data/indicators/` and `data/regions/` and collects each string value under a key named `sourceUrl` or `url` that starts with `http://` or `https://`. Each record keeps the file path, the JSON path (for example `reportTo[3].url`) and the nearest `id` above it, if any. The same URL found twice is checked once and reported against every place it appears.
- **AC-2**: Each URL gets a HEAD request with redirects followed by hand, at most 5 hops, a 10 s timeout per request and no cookies. If HEAD returns 405, 403 or 501, the checker tries one GET and cancels the response body as soon as the status arrives (it never reads it).
- **AC-3**: Classification of the final response:
  - `ok`: any 2xx, or a 3xx chain that ends in 2xx.
  - `dead`: 404 or 410, or more than 5 redirects. A failed lookup alone isn't proof (Node reports `ENOTFOUND` for other lookup failures too), so the host counts as missing only when `dns.promises.resolveAny` (or both `resolve4` and `resolve6`) for the hostname rejects with `ENOTFOUND` (NXDOMAIN; `ENODATA` doesn't count, since the host may have only other record types) and a resolve of a known good control host (`example.com`) in the same attempt succeeds.
  - `unreachable`: anything else (an unconfirmed lookup failure, timeouts, connection resets, TLS errors, 401, 403, 429, 5xx, other 4xx).
- **AC-4**: Flakiness guard. A URL first classified `dead` or `unreachable` is retried twice more, 5 s and then 15 s later. A URL is `dead` only if every attempt said `dead`. Otherwise its best result wins (`ok` over `unreachable` over `dead`).
- **AC-5**: Politeness. At most 4 requests at once overall and 1 at a time per host. The `User-Agent` is `ScamShield-link-check/1.0`.
- **AC-6**: Output. A plain table on stdout: status, URL, final status code or error code, and every `file › path (id)` place. With `--json` it prints the same as JSON. When `GITHUB_STEP_SUMMARY` is set, it also appends a Markdown table of the `dead` and `unreachable` links there. A one line total ends the report (`N ok, N unreachable, N dead`).
- **AC-7**: Exit code `1` if any link is `dead`, `0` otherwise (`unreachable` alone never fails the run). Exit code `2` on a usage or data read error.
- **AC-8**: `.github/workflows/check-sources.yml` runs the script every Monday at 06:00 UTC (`schedule`) and on `workflow_dispatch`. It uses the same Node and pnpm setup as `ci.yml`, needs no secrets, has `permissions: contents: read`, and isn't part of PR CI (network results mustn't block merges).
- **AC-9**: Tests run offline. The collector, classifier, retry logic and report formatting are pure functions in `packages/core/src/data-check/` with Vitest tests; the script injects `fetch` and a clock. No test touches the network.

## Options considered

### Option 1: Own small script in `packages/core/scripts/` with three status groups (chosen)
**Pros**: knows our JSON paths and entry ids, so the report says exactly which entry to fix. Separates "gone" from "couldn't tell", which is what keeps it from being flaky. No new dependency.
**Cons**: about 150 lines to maintain.

### Option 2: A generic link checker (lychee or markdown link check) in the workflow
**Pros**: no code.
**Cons**: reports URLs, not our entries. Treats 403 and timeouts from government sites as failures, so the weekly run would be red for no reason. Adds a third party action.

### Option 3: Check links inside `pnpm test`
**Pros**: runs on every PR.
**Cons**: makes PR CI depend on outside sites, which breaks the rule that tests run offline.

## Decision

**Chosen option**: Option 1.

## Rationale

The point is a red run you can trust. Only a 404, 410, a confirmed missing host or a redirect loop (more than 5 hops), seen three times, counts as dead; everything else is shown but doesn't fail. Keeping it out of PR CI keeps merges independent of government servers. Pure functions with an injected `fetch` keep tests offline, like the rest of core.

## Feature design

**Files**: `packages/core/src/data-check/{collect,check,report,index}.ts` plus tests, `packages/core/scripts/check-sources.ts`, the `check-sources` script in `packages/core/package.json`, `data:check-sources` in the root `package.json`, `.github/workflows/check-sources.yml`. No env vars. The lead adds the command to `AGENTS.md` Commands through /sync.

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| URLs to check | strings | keys `sourceUrl` and `url` in `data/indicators/*.json`, `data/regions/*.json` |
| Timeout, hops, retries, delays, concurrency | 10 s, 5, 2 retries at 5 s and 15 s, 4 overall and 1 per host | this spec |
| Schedule | `0 6 * * 1` | this spec |

**Key invariants**: never reads a response body. Never checks URLs from anywhere but `data/`. Never fails on `unreachable`.

**Critical test scenarios**: nested `reportTo[i].url` collected with its id; duplicate URL checked once, reported twice; HEAD 405 then GET 200 is `ok` with the body cancelled; 404 three times is `dead`; 404 then 200 is `ok`; timeout three times is `unreachable` and exit 0; 6 redirects is `dead`; `ENOTFOUND` while the control host also fails is `unreachable`; summary written only when `GITHUB_STEP_SUMMARY` is set.

## Build plan

1. **One task, lane A**: collector, checker, report, script, workflow, tests. (AC-1 to AC-9)

Verification: unit tests in CI. Agent sandboxes block most sites, so the real run happens after merge: the lead triggers `workflow_dispatch` on main and reads the summary. Dead links it finds become data fix tasks.

## Consequences

**Positive**: a dead official link shows up within a week, with the entry to fix. No flaky reds.

**Negative / tradeoffs**: a site that blocks bots for months shows only as `unreachable` and never fails the run; someone has to read the summary.

## Follow-up

- If `unreachable` links pile up, consider failing on a link that's been `unreachable` for 4 weeks in a row (needs stored history, not in P4).
