# ScamShield: starter context pack

These files are the plan the AI team builds from. Drop them into an **empty** repo before any code exists.

```
AGENTS.md                  rules every agent follows (single source of truth)
CLAUDE.md                  points Claude Code at AGENTS.md
docs/project.md            WHAT we're building (features, architecture, data model, API, security)
docs/plan.md               the ORDER (phases P0–P8, lanes, keys, "done when", demo script)
docs/design.md             the LOOK (references, tokens, type, motion, storyboard, anti-generic checklist)
docs/design/references/    put reference screenshots here (see list below)
docs/roles/*.md            paste into JSM HQ → Settings → Team → each agent's role
docs/specs/  docs/reports/ filled in later by /architect and the eval
data/indicators/core.json  global scam indicators, recommendations, brand domains, shorteners
data/regions/gh.json       Ghana region pack (indicators, official warning lists, reporting channels, sources)
data/eval/demo/demo.jsonl  the 5 samples for the live demo
```

## Setup on Windows 11 (one time)

1. **Install:** Node.js 20+ (LTS), Git, GitHub CLI (`winget install GitHub.cli`), pnpm (`npm i -g pnpm`).
2. **Docker Sandboxes:** in an *Administrator* PowerShell, run `Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All`, then **reboot**. Then, in a normal terminal: `winget install -h Docker.sbx`, `sbx login`, `sbx policy init balanced`, `gh auth login`, `sbx secret set github --command "gh auth token"`. (Virtualisation must be enabled in BIOS; most laptops have it on.)
3. **Accounts (free tiers):** GitHub, Vercel, Google AI Studio (Gemini key), CodeRabbit (connect to the repo), Arcjet. Later: Supabase (P5), Clerk (P5), Google Cloud for the Safe Browsing key (P3).
4. **Repo:** make an empty folder `scamshield`, copy these files in, then `git init -b main && git add . && git commit -m "docs: project context" && gh repo create scamshield --private --source . --push`.
5. **JSM HQ:** in the repo, run `npx @therealjsmastery/jsm-hq@latest` and open the onboarding link it prints.
   - Team: **Lead** + 3 developers named for their lanes (e.g. *Engine*, *Frontend*, *Integrations*), all on Claude Code. Lead effort **high**; developers on **Sonnet**, effort **medium** to save usage.
   - Stack: Next.js, Clerk, Supabase, Arcjet, PostHog; reviews: **CodeRabbit**.
   - Roles: paste each `docs/roles/*.md` into the matching agent.
   - Skills: install the JS Mastery skills (`npx skills@latest add JavaScript-Mastery-Pro/skills -a claude-code`), commit, then give the lead `/scope`, `/architect`, `/sync` and the developers `/develop`, `/test`, `/debug`, `/check`.
   - Sandboxes: with 16 GB RAM, give each agent 2–3 CPUs / 3 GB; with 8 GB, run Lead + 2 developers.
   - Commit the `.jsmhq` folder HQ creates, push, then **Start team** and `/login` each agent.
6. **Windows note:** HQ's background-session tool (tmux) is macOS/Linux only, so keep HQ and the laptop awake while agents work. Set Windows power settings to never sleep when plugged in.

## Kickoff messages to the lead

- `Read AGENTS.md and the docs. Plan phase P0. Ask me anything the docs don't answer, each question with your recommendation, then assign the tasks.`
- When a phase is merged and verified on production: `P<n> is merged and verified. Plan P<n+1>.`

## Reference screenshots to capture (save into docs/design/references/)

| File | What to capture |
|---|---|
| `linear-hero.png` + `linear-hero.mp4` | linear.app hero: the headline blur-in and the product UI below it (screen-record it with Win+Alt+R) |
| `resend-hero.png` | resend.com hero: serif headline on near-black |
| `raycast-accent.png` | raycast.com: a section where one accent colour glows on dark |
| `igloo-glass.png` | igloo.inc: a frame showing the icy glass material |
| `stripe-how.png` | any clear "how it works" section on stripe.com |

## Things that still need a human (small)
- Over time, add real samples from your own phone to `data/eval/real/` (see `data/eval/README.md`).
- Before the final presentation, re-check `data/regions/gh.json` entries marked `sourceType: "news"` or `"state-news"` (the 419 line for Telecel/AT users and the new government line 0800419419) in case official pages have appeared.

## Deploy

Hosted on Vercel (Git integration; no deploy workflow in GitHub Actions).

| Setting          | Value                                             |
| ---------------- | ------------------------------------------------- |
| Root Directory   | `apps/web`                                        |
| Framework        | Next.js (auto-detected)                           |
| Node.js version  | 24.x                                              |
| Install command  | default (runs from the repo root, honours `pnpm-lock.yaml`) |
| Production branch | `main`                                           |
| Previews         | every pull request branch                         |

Production URL: _to be added once the Vercel project exists._

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`. Check names (use these for branch protection): `Lint`, `Typecheck`, `Test`, `Build`, `Format check`.
