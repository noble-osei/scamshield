# P4 production check (lead, 2026-12-06)

Production: https://scamshield-iota-jade.vercel.app, deploy of `30d584b` (#89), which includes every P4 merge: #78, #79, #83, #84, #75, #86, #82, #87, #88, #89.

| "Done when" (plan P4, scope _root 4) | Result | How |
|---|---|---|
| Job and investment demo samples show claims with correct statuses and official sources | Pass | The human ran the P4 demo on production: demo-2 (job, "Armed Forces") and demo-5 (investment, "Ghstore") were high, with the claims table and the "How to verify this yourself" panel. No status or source problem was reported |
| No result states an organisation is legitimate | Pass | Demo step 3 by the human; claim status copy is "Suspicious", "Couldn't confirm", "Confirmed by an official source" (#86 tests ban safe/legit/verified company/guaranteed) |
| Human ran the P4 demo script | Done | 2026-12-06 |

Demo feedback, fixed and live on this deploy (checked in the served HTML and JS):
- The verify panel repeated the report channels: replaced with a pointer to "Report it" (#87, spec _root/0003 AC-11 amended).
- Dead nav and footer links: Check now → `/check`, How it works and Accuracy → `/#…`; Learn, Privacy, Sources, "See how we test it" and "Read the full privacy page" hidden until their pages exist (#88).
- Laggy scroll past the 3D shield: one clock for Lenis, the shield and the pointer tilt; the exit blur no longer animates `filter`; Lenis no longer drops the wheel over the hero text box (#89). The human compared the preview with production on a laptop: "same but a bit better".

Known follow-ups (not blocking, team paused after P4 by the human's decision):
- #89 CodeRabbit: the zero-dt frame at the Lenis clock handoff can count toward the 3D ready gate, so the crossfade may start slightly early.
- Glass (MeshTransmissionMaterial) cost while scrolling was not profiled: no GPU in the agent sandboxes.
- Source checker: MTN and Telecoms Chamber pages answer bots with 403 (shown as unreachable, not dead).
