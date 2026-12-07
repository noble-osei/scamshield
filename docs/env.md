# Environment variables: where to get them, where to put them

> Names come from `docs/project.md` §12 and `.env.example`. **Never paste a value into chat, a PR, an issue or a committed file.**
> Two destinations:
> - **HQ:** Settings → Sandbox → App variables, per agent, then restart that agent. **Dev/test keys only.**
> - **Vercel:** scamshield → Settings → Environment Variables. Tick **Preview** for dev keys and **Production** for prod keys. Redeploy after changing.
>
> Rule (AGENTS.md): agents never see production keys. Where a service allows it, create **two** keys: *dev* (HQ + Vercel Preview) and *prod* (Vercel Production only).

## 1. Summary

| Variable | Phase | Get it from | HQ (dev value) | Vercel Preview | Vercel Production |
|---|---|---|---|---|---|
| `AI_PROVIDER` | P1 (P4: `anthropic`) | the main AI: `anthropic` or `google` | Dwight, Pam, Jim | `anthropic` | `anthropic` |
| `AI_MODEL` | P1 | the main model id. Production: `claude-haiku-5-5` (copy the exact current id from Anthropic's model list). With `google`: the current **Flash-Lite** id from Google AI Studio (daily cap, see Gemini step 2) | Dwight, Pam, Jim | same | same |
| `AI_FALLBACK_PROVIDER` | P4 | optional: `anthropic` or `google`, the provider of the fallback model. Unset: the same provider as `AI_PROVIDER` (so a Google-only setup behaves as in T11). Production: `google` | optional | `google` | `google` |
| `AI_FALLBACK_MODEL` | P4 | optional: the fallback model id, on `AI_FALLBACK_PROVIDER`. One extra call after the main one fails with a provider error (429, 5xx, auth, no credit, network; never after a schema error, and for the text assessment never after a timeout), for the text assessment and the screenshot read. Production: the current Gemini **Flash-Lite** id from AI Studio. Unset: no fallback model; the screenshot read still retries once on the main model after a 503 or short 429 | optional | same | same |
| `ANTHROPIC_API_KEY` | P4 | platform.claude.com (Claude Console) → Settings → API keys. Needed when `anthropic` is the main or the fallback provider. Also a GitHub Actions repository secret `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions) for `live-eval.yml`; when you rotate the dev key, update it there too | Dwight (dev key, evals run on GitHub Actions) | dev key | **prod key** |
| `GOOGLE_GENERATIVE_AI_API_KEY` | P1 | aistudio.google.com → Get API key. Needed when `google` is the main or the fallback provider | Dwight, Pam, Jim (dev key) | dev key | **prod key** |
| `ARCJET_KEY` | P2 | app.arcjet.com → site → SDK key | Pam, Jim (dev site) | dev site key | **prod site key** |
| `SAFE_BROWSING_API_KEY` | P3 | Google Cloud console → Safe Browsing API key | Pam, Jim (dev key) | dev key | **prod key** |
| `NEXT_PUBLIC_SUPABASE_URL` | P5 | Supabase project → Settings → API / Data API | Pam, Jim | ✓ | ✓ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | P5 | Supabase → Settings → API Keys → **publishable** key (or legacy `anon`) | Pam, Jim | ✓ | ✓ |
| `SUPABASE_SERVICE_ROLE_KEY` | P5 | Supabase → API Keys → **secret** key (or legacy `service_role`). Server only | Pam | ✓ | ✓ |
| `SUPABASE_ACCESS_TOKEN` | P5 | supabase.com/dashboard/account/tokens (personal access token, used by the Supabase MCP) | Pam only | no | no |
| `SUPABASE_PROJECT_REF` | P5 | Supabase project → Settings → General → Project ID | Pam only | no | no |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | P5 | dashboard.clerk.com → app → API Keys | Pam, Jim | ✓ | ✓ |
| `CLERK_SECRET_KEY` | P5 | same page | Pam, Jim | ✓ | ✓ |
| `CLERK_WEBHOOK_SECRET` | P5 | Clerk → Webhooks → endpoint → Signing secret | Pam | ✓ | ✓ |
| `NEXT_PUBLIC_POSTHOG_KEY` | P7 (optional) | posthog.com → Project settings → Project API key | Pam | ✓ | ✓ |
| `NEXT_PUBLIC_POSTHOG_HOST` | P7 (optional) | `https://us.i.posthog.com` or `https://eu.i.posthog.com` (your region) | Pam | ✓ | ✓ |

The lead (Michael) needs none.

## 2. Step by step

### Which AI answers (P4)
- The web app reads `AI_PROVIDER`, `AI_MODEL` and that provider's key for the main model, and `AI_FALLBACK_PROVIDER` (unset: same provider) plus `AI_FALLBACK_MODEL` for the fallback. The same settings drive the text assessment and the screenshot read.
- A model whose key, provider or model id is missing is **not configured** (nothing is defaulted). If only the main one is missing, the fallback answers alone; if neither is configured the route answers in degraded mode (rules only).
- Production values: `AI_PROVIDER=anthropic`, `AI_MODEL=claude-haiku-5-5`, `AI_FALLBACK_PROVIDER=google`, `AI_FALLBACK_MODEL=<current Gemini Flash-Lite id>`, with both keys set. The request log line carries `aiProvider` and `visionProvider` (which provider answered), so production should show `anthropic`.
- Anthropic bills per token, so there is no free daily cap to plan around; Gemini below is now mostly the fallback.

### Gemini (P1)
1. aistudio.google.com → **Get API key** → Create API key. Make two, **each in its own Google Cloud project**: the dev key in project `scamshield`, the prod key in project `scamshield-prod` (done 2026-12-05). Free-tier limits are counted per project, not per key, so this keeps agents' eval runs from using up production's daily quota. On a demo day, don't run live evals.
2. In AI Studio's model list, copy the exact id of the current **Flash-Lite** model into `AI_FALLBACK_MODEL` (with `AI_FALLBACK_PROVIDER=google`) when Claude is the main AI, or into `AI_MODEL` when Gemini is the main one (currently `gemini-3.5-flash-lite`). Don't guess it: model ids change and old ones are shut down. Use Flash-Lite because of the free tier daily cap: 3.5 Flash-Lite allows 500 requests a day, while 3.8 Flash allows only 20. Vercel Preview and Production use this id, and HQ agents use the same id.
3. Free tier: requests can be used to improve Google's products. That's acceptable for synthetic/dev data; recheck before real users.
4. **The free tier is rate-limited per model, and the limits are small:** requests per minute (RPM) and requests per **day** (RPD), counted per project and per model. Exceeding either returns HTTP 429 with the message "You exceeded your current quota", which reads like "out of money" but usually means "slow down" (RPM, the response carries a short `retryDelay`) or "used today's allowance" (RPD, `retryDelay` of hours). A wrong model id returns 404. A 503 means the model is overloaded; retry.
   - `pnpm eval:dev --live` therefore paces itself (default 8 requests/minute, change with `--rpm`), retries 429/503 up to 3 times honouring the server's `retryDelay`, gives up on delays over 2 minutes (a daily cap), and fails fast on 404 naming the `AI_MODEL` value. Items it could not review are reported as degraded with the reason.
   - The daily cap can be too small for a full dev + demo run (41 requests) on one model. Use a paid key, or a model that still has quota today.
   - **The P2 `/api/analyze` route must handle 429/503 gracefully:** `analyze()` already turns any AI failure into a degraded result (rules only, `confidence: low`, `engine.degraded: true`), so the route should return that with HTTP 200, never a 500, and must not retry in a loop inside the 10 s request budget. Rate limiting (Arcjet) stays in front of it.

### Arcjet (P2)
1. app.arcjet.com → create two sites: `scamshield-dev` and `scamshield-prod`. Each site has its own key (`ajkey_…`).
2. **Local runs (`pnpm dev`, `next start` on localhost) need `ARCJET_ENV=development`** in `.env.local`. Without it Arcjet finds no client IP on localhost and errors; `/api/analyze` then fails closed with `503 unavailable` (it fails open only on known transient Arcjet errors). On Vercel the IP is always present, so set nothing there. With the variable, Arcjet uses 127.0.0.1.
3. Arcjet denies automated clients by design (`curl`, scripts, headless browsers get `403`), so test the route from a normal browser.

### Google Safe Browsing (P3)
1. console.cloud.google.com → create a project `scamshield` → APIs & Services → Library → enable **Safe Browsing API**.
2. Credentials → Create credentials → API key. Restrict it: API restrictions → Safe Browsing API only. Make two keys (dev, prod).
3. Terms: non-commercial use only (see AGENTS.md).

### Supabase (P5)
1. supabase.com → New project `scamshield-dev` (pick the region closest to Ghana, e.g. eu-west or eu-central). **This is the only project** (AGENTS.md: dev project only), so Vercel Preview and Production both use it for now. Revisit before real users.
2. Copy the URL, publishable key and secret key (Settings → API Keys).
3. Account → Access Tokens → generate `scamshield-mcp` for Pam's MCP. It can reach every project in your account, so keep only this project in that account/org if you can.

### Clerk (P5)
1. dashboard.clerk.com → Create application `ScamShield` (sign-in options: email + Google).
2. Use the **Development** instance keys everywhere. A Clerk *production* instance requires a domain you own, and `*.vercel.app` can't be used. Our production URL will show Clerk's small "development mode" badge. That's fine for the course project; buy a domain later if needed.
3. Webhook: Clerk → Webhooks → Add endpoint `https://scamshield-iota-jade.vercel.app/api/webhooks/clerk`, events `user.created`, `user.updated`, `user.deleted` → copy the **Signing secret** into `CLERK_WEBHOOK_SECRET`. The route lands in P5. Until then, deliveries fail harmlessly.

### PostHog (P7, optional)
1. posthog.com → New project `scamshield` → copy the Project API key and note your region's host.

## 3. After you add them
- Restart each agent you added variables for (HQ restart button).
- Vercel: Deployments → latest Production → Redeploy, so the new values apply.

## 4. Which commits Vercel builds

`apps/web/vercel.json` sets `ignoreCommand: "sh scripts/vercel-ignore.sh"` (Vercel's Ignored Build Step: exit 0 aborts the build and marks the deployment `CANCELED`, exit 1 builds; it runs from the Root Directory `apps/web`). The script diffs `VERCEL_GIT_PREVIOUS_SHA` (falling back to `HEAD^` only when the variable is absent) against `HEAD` from the repo root, with renames split into delete + add, and skips only when every changed file is under `docs/`, `data/eval/`, `.github/` or `.claude/`, or is a `*.md` file. Any other change (`apps/web`, `packages`, `data/indicators`, `data/regions`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`) builds, and so does anything uncertain (an unresolvable previous SHA, no base commit, empty diff). `git.deploymentEnabled` stops the deployment from being created at all (so it doesn't count toward the quota) for `screenshots/**` branches and, since 2026-12-06, for engine, integration and lead branches (`p*/a-*`, `p*/c-*`, `p*/lead-*`). Of the branch names AGENTS.md allows, only UI branches (`p*/b-*`) and `main` deploy. Any branch outside the `p<phase>/<lane>-…` scheme (for example `fix/header`) matches no rule and still deploys, which is one more reason to stick to the naming rule. A change under `apps/web` on an `a`, `c` or `lead` branch is checked by CI and reaches Vercel only when it merges to `main`. **Limit:** Vercel still creates the deployment before the ignore step runs, and canceled builds count toward deployment quotas ([Vercel: Ignored Build Step](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step)). So this saves build minutes and concurrent build slots and keeps previews of docs-only pushes from building, but it does not reduce the deployment count against the rate limit. Covered by `apps/web/scripts/vercel-ignore.test.ts`.
