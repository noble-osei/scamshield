# Evaluation set

- `demo/demo.jsonl`: the 5 live-demo samples (fictional brands except where the sample tests a look-alike of a real brand domain).
- `seed.jsonl` (P2): first 20 labelled items for tuning.
- `dev.jsonl` / `holdout.jsonl` (P7): 60+ items split ~60/40. **Tune only on dev. Report on holdout.**

Line format:
```json
{"id":"gh-job-007","category":"job","region":"gh","expected":"high","text":"...","image":"images/gh-job-007.png","source":"friend screenshot, anonymised","notes":"..."}
```
Rules: anonymise names, numbers and account details; include legit look-alikes (real bank OTP messages that *deliver* a code, genuine job adverts, licensed investment products) so we measure false positives, not just catches.
