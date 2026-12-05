# /check verify: WHATWG host parsing for checkDomain (PTC-T13)

Date: 2026-12-05. Branch `p2/a-url-host-parsing`. No governing spec (CodeRabbit follow-up to #48); verified against the task's done when. Evidence is test and eval output from a Linux copy of the repo.

| Behavior | Evidence | Verdict |
|---|---|---|
| `checkDomain` and `LinkInfo.domain` use the WHATWG host for submitted links | `analyze.test.ts` "the link host is the one a browser would open (A11)" (6 tests) | met |
| Backslash authority (`https://paypa1-secure.help\@evil.example/x` → `paypa1-secure.help`) | `host.test.ts`, `analyze.test.ts` | met |
| Userinfo `@` (both directions) | `host.test.ts`, `analyze.test.ts` (real brand host with a lookalike as userinfo is not flagged) | met |
| Mixed case, trailing dot, scheme-less, IDN (`xn--pypal-4ve.com`) | `host.test.ts`, `analyze.test.ts` | met |
| Unparsable input falls back to the extractor host | `host.test.ts` `hostForCheck` | met |
| Evidence offsets stay on the original text | `analyze.test.ts` offsets test | met |
| Offline eval no worse | `pnpm eval:dev` 94.4% (34/36) FN 0 FP 0; `--demo` 100% (5/5) FN 0 FP 0 | met |
| lint, typecheck, test, build | no output from lint/typecheck; core 530 passed; build succeeds | met |

Not exercised: web client, live AI, holdout (not part of this change).

## Overall: PASS
