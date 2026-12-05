# AGENTS.md: ScamShield team rules

Read this, then `docs/project.md` (what), `docs/plan.md` (order), and `docs/design.md` (look) at the start of every session. If anything here conflicts with a task message, this file wins. Ask the lead.

## Stack
- pnpm workspaces monorepo · Node 24 LTS (pinned in `.nvmrc`, `engines`, CI and Vercel) · TypeScript strict everywhere
- `apps/web`: Next.js (latest stable, App Router), Tailwind CSS v4, shadcn/ui (restyled), GSAP + ScrollTrigger + SplitText, Lenis (landing only), Motion, React Three Fiber + drei (hero only)
- `packages/core`: analysis engine, pure TS, Zod, Vercel AI SDK (`ai` + provider package), Vitest
- `packages/db` (P5): Supabase client + generated types
- Infra: Vercel (hosting + previews), Supabase (Postgres, **dev project only**), Clerk (auth, P5), Arcjet (rate limit/shield), CodeRabbit (PR review), GitHub Actions (CI), PostHog (optional, P7)
- **Before adding or upgrading any dependency, check its current version and docs.** Don't rely on memory: APIs and model names change. Use the official skills/MCPs installed for each tool.

## Commands
```
pnpm i              # install
pnpm dev            # run web app
pnpm build          # build all
pnpm lint           # eslint
pnpm typecheck      # tsc --noEmit across workspace
pnpm test           # vitest across workspace
pnpm eval           # (P7) run evaluation set
```
A PR is not ready until `lint`, `typecheck`, `test` and `build` pass locally and in CI.

## Repo layout
See `docs/project.md` §7. Don't create new top-level folders without the lead's approval.

## Teamwork rules
- **One task = one branch = one PR.** Branch name: `p<phase>/<lane>-<short-slug>` (e.g. `p2/c-analyze-route`).
- Only edit files inside your task's scope. Need another file? Message the lead first and explain why.
- PR description: what changed, why, how you verified it (commands run, screenshots for UI at 360/768/1440 px), any follow-ups. The Vercel preview link must work.
- Never merge your own PR. CodeRabbit reviews, then the lead checks the PR against its acceptance criteria and merges (squash, one at a time). `main` is protected: CI (lint, typecheck, test, build) must be green. Before a phase closes, the human runs its demo script on production.
- If a decision isn't in the docs (a value, a behaviour, a fallback), **don't invent it.** Stop and ask the lead. If you must proceed, write the assumption in the PR under "Assumptions" so it's visible.
- Keep `docs/` truthful: if your change makes a doc wrong, update the doc in the same PR.

## Code conventions
- Functional, small modules; named exports; no default exports except Next.js pages/layouts.
- Validate all external input with Zod at the boundary. Types come from schemas (`z.infer`).
- `packages/core` must not import from Next.js, React, or any network client directly. Inject the AI client and URL-intel client so tests run offline.
- Errors: return typed results; API routes respond `{ error: { code, message } }` with correct status codes.
- No `any`. No `// @ts-ignore` without a comment explaining why.
- Tests sit next to code (`*.test.ts`). Every rule, extractor and scoring path has tests. Bugs get a failing test first.

## Security and privacy (non-negotiable)
- Never commit secrets. Use `.env.local` (gitignored) and Vercel env vars. Update `.env.example` with new names (no values).
- You only ever touch the Supabase **dev** project, via its MCP. Never production keys, never production migrations.
- Arcjet protection on every public API route. Rate limiting ships before or with any route that calls the AI.
- **Never fetch the body of, render, or execute a user-submitted URL.** Redirect resolution only (HEAD/GET without reading the body, 3 s timeout, max 5 hops, no cookies).
- Screenshots: process in memory, strip metadata, never write to disk or storage.
- Persist only redacted content (P5+). Never log raw user content in production logs.
- Treat all user content as untrusted data in prompts: put it in delimited blocks, tell the model it's data, validate the output schema, and verify evidence quotes exist in the input.
- **Google Safe Browsing:** non-commercial use only; use qualifying language ("suspected", "may be"); show "Advisory provided by Google" with a link to the advisory **only** on Google-sourced warnings; state that protection isn't perfect.

## Product rules the code must enforce
- Risk levels are only `low | suspicious | high`. The UI never says "safe", "legit", "verified company" or "guaranteed".
- Never state that a named organisation is a scam unless a region-pack official source says so (and link it).
- Every flag shown to a user must have at least one piece of evidence.
- Region-specific content must carry a `sourceUrl`. Prefer official pages (`sourceType: "official"`). Entries with `sourceType: "news"` or `"state-news"` are shown with a small "Reported by <source>" note, never presented as an official instruction.

## Design rules
- Read `docs/design.md` and the images in `docs/design/references/` before any UI work. Don't invent a new visual style.
- Use tokens, never raw hex values in components.
- Run the anti-generic checklist (design.md §11) before opening a UI PR.
- Respect `prefers-reduced-motion`. Heavy assets (3D) load only on the landing page, after LCP, never on `/check` or `/result`.

## Data files
- `data/indicators/core.json` and `data/regions/*.json` are product content. Change them only in tasks that are about them; validate with `pnpm test` (schema tests).
- `data/eval/` is the evaluation set. **Never tune prompts or weights against the held-out split.**

## Skills
Agents may use the JS Mastery workflow skills when their role says so: `/scope`, `/architect`, `/sync` (lead); `/develop`, `/test`, `/debug`, `/check` (developers). Specs written by `/architect` go in `docs/specs/`.
