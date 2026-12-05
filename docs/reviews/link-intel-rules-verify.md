# /check verify: link intel rules (PTC-T08)

Date: 2026-12-05. Branch `p2/a-link-intel-rules`. Governing spec: `docs/specs/_root/0001-link-intel.md`, acceptance criteria AC-1 to AC-7 (the core half). AC-8 to AC-13 belong to the web task. The "app" is the engine, so the evidence is test and eval output run in a Linux copy of the repo.

## Spec conformance

| AC | What was exercised | Evidence | Verdict |
|---|---|---|---|
| AC-1 | `checkDomain(host, brands, shorteners)` returns `{ registrableDomain, lookalikeOf?, shortener }`, sync and pure | `links/check-domain.test.ts` (public suffix, IP fallback, purity) | met |
| AC-2 | Token match, one edit only for 5+ letter labels, exact token for 3 to 4, never for 2 or less | tests for `paypall.com`, `rnicrosoft.com`, `mtn-bonus.com` vs `mtm-bonus.com` vs `mtnbonus.com`, `at-home.com` | met |
| AC-3 | Brand own domains and subdomains are never lookalikes | `paypal.com`, `www.paypal.com`, `momo.mtn.com.gh`, `icloud.com`, uppercase with trailing dot | met |
| AC-4 | The full table, Cyrillic case computed with `domainToASCII` | `paypa1-account-restore.help`, `paypal-secure-login.xyz`, `mtn-momo-bonus.com`, the `xn--` form, and `example.com`, `natural.com`, `capital.com` | met |
| AC-5 | Shortener from the registrable domain | `bit.ly` true, `www.tinyurl.com` true, `bitly.example.com` false | met |
| AC-6 | Network facts merged with `checkDomain` on input and final host; no client, throwing client, unreported link | 6 tests in `analyze.test.ts` ("link facts merge...") | met |
| AC-7 | Demo 4 high offline; dev accuracy, FN, FP no worse | `pnpm eval:dev --demo` → `100.0% (5/5)`; `pnpm eval:dev` → `94.4% (34/36)` (was 91.7%), FN 0, FP 0 | met |

## Other gates
- `pnpm typecheck`, `pnpm lint`: no output. `pnpm test`: core `500 passed | 1 skipped`. `pnpm build`: succeeds.
- Negative phrase tests for the account threat keywords: "ABC Company Limited is hiring", "Limited offer: 20% off this weekend" and a restricted access sentence do not flag.

## Not exercised
- Web client, SSRF checks, RDAP and the route (AC-8 to AC-13, PTC-T09).
- Holdout, and any live AI run (not needed for this change).

## Overall: PASS
