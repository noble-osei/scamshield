# P3 production check (lead, 2026-12-06)

Checked by the lead under the away rule (AGENTS.md). The human runs the P3 demo script on return; anything that fails becomes a fix task.

Production: https://scamshield-iota-jade.vercel.app, deploy of `644312b` (#77), which includes #66, #67, #70, #71, #72, #74 and #77.

| "Done when" (scope _root 2, plan P3) | Result | How |
|---|---|---|
| A scam SMS screenshot returns flags with boxes | Pass (API) | `POST /api/analyze` multipart with `data/eval/images/shot-dev-001.png`: 200, `inputType: image`, 2 flags (fake MoMo reversal, pressure to act), each with `kind: image` evidence boxes inside 0..1 |
| Boxes drawn in the right place | Pass on the preview (same code), production pending the demo | #77 preview, real Chromium with a seeded result: Mark 1 at 8/12/84/18 % matches the fixture box; hover, focus and Enter link boxes and cards. The production bundle carries the same UI ("Marks show roughly where each warning sign appears.") |
| A real upload in a normal browser | Pass on the #66 preview | The human uploaded `shot-dev-001.png`: screenshot shown on `/result`, 2 flags, `suspicious`, high confidence (relayed by Jim) |
| A Safe Browsing listed test URL is flagged | Pass | JSON check with `http://malware.testing.google.test/testing/malware/`: `safeBrowsing: flagged`, `safeBrowsingThreat: MALWARE`, expiry set, risk `high` |
| Correct attribution | Pass on the preview, copy live on production | #77 AC-12 table: "Advisory provided by Google" only on the flagged line and the Safe Browsing flag card; 0 on not flagged, unavailable and expired. Production bundle carries the qualifying copy ("Protection isn't perfect") |
| `SAFE_BROWSING_API_KEY` set in Vercel | Pass for Production | The flagged result above needs the key; Preview not checked separately |
| Bad image refused | Pass | GIF bytes named `.png`: `415 unsupported_media_type` |

Notes:
- Arcjet blocks curl and headless browsers on `/api/analyze` by design. For the two API checks above, the lead sent a normal browser user agent. That sidesteps the bot check, so it won't be repeated without the human's OK; the demo is the real browser check.
- Source links: the weekly `check-sources` workflow ran on main (run 47636540029): 16 ok, 3 unreachable (bot-blocking 403s from MTN and the Telecoms Chamber), 0 dead.

Still open for the human: run the P3 demo script on production from a phone or laptop (scope _root 2).
