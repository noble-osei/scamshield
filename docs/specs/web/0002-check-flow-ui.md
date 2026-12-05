# 0002. The check flow UI (`/check` and `/result`)

**Date**: 2026-12-05
**Status**: In Progress

## Summary

This spec defines the two screens a visitor uses to check something: `/check`, where they paste a message or link, and `/result`, where they see the verdict with its evidence and what to do next. Nothing is stored on our servers until Phase 5, so the result travels from one screen to the next inside the visitor's own browser tab (session storage, a small store that is cleared when the tab closes). The landing page's checker box hands its text over the same way and starts the check at once. The look is already fixed by `docs/design.md` §7.4 and §9; this spec settles behaviour, data flow and states.

## Context

Phase 2 must let a stranger on a phone paste a message or link and get an explained verdict (`docs/plan.md` P2). The API contract is spec [0001](0001-analyze-api-route.md). `docs/design.md` §9 already describes both screens, and the P1 design system ships the tokens, `RiskBadge`, `ConfidencePill`, `EvidenceMark`, and the restyled `Textarea`, `Chip` and `Button`.

What the docs leave open is how the pieces connect. There is no database until P5, so `/result` cannot fetch a stored result by id. The evidence highlights need the exact text the engine analysed, because evidence offsets (`start`, `end`) index into that string. The landing checker box is visual only and must start passing its text without ever putting user content in a URL (`AGENTS.md`: content is private; URLs end up in history, logs and analytics). The page must hit the performance budget on a cheap phone over throttled 3G (`docs/project.md` §11: LCP under 2.5 s, JS under 200 KB gzipped), and people use it while anxious, so every state (loading, error, rate limited, degraded AI) needs calm, honest copy.

## Requirements

**User stories**:
- As a visitor with a suspicious message, I want to paste it and press Check, so that I quickly see whether it shows scam warning signs and why.
- As a visitor on the landing page, I want the hero box to start my check directly, so that I don't have to paste twice.
- As a visitor reading a result, I want to see exactly which words raised each flag and what to do next, so that I can trust the verdict and act on it.

**Acceptance criteria**:
- **AC-1**: `/check` shows one large input, five optional category chips (Message, Link, Job offer, Investment, Other; none selected by default, one at most), a region picker, and a Check button that is sticky at the bottom on mobile. Check is disabled while the input is empty or over 10,000 characters, with a live character count once past 9,000.
- **AC-2**: Smart input: if the trimmed input is a single `http(s)://` URL (or a bare domain with a path like `example.com/x`) with no other words, it is sent as `url`; otherwise it is sent as `text`. Never both. The chip, when chosen, is sent as `category`.
- **AC-3**: The region picker lists `Global` plus every region pack (P2: Ghana). Its first value is a saved choice from local storage if present, else `gh` when the browser time zone is `Africa/Accra` or a browser language ends in `-GH`, else `global`. Changing it saves the choice.
- **AC-4**: While analysing, the submitted content stays visible with the scan line from design §7.4 (1.2 s loop, at most 3 loops) and timed step labels ("Reading message", "Checking links", "Weighing evidence"), announced through an `aria-live` region. The result appears as soon as the response arrives, never held back for the animation.
- **AC-5**: On success the page stores `{ content, assessment }` in session storage and navigates to `/result`. User content never appears in a URL, a query string, or a log.
- **AC-6**: Errors keep the input and show the route's `error.message` inline above the button. For `429` it also shows a countdown from `Retry-After` and disables Check until it ends. A network failure shows "We couldn't reach ScamShield. Check your connection and try again."
- **AC-7**: `/result` shows, in order: the risk band (tinted panel, icon plus the word "Low risk", "Suspicious" or "High risk", the confidence pill, the summary); the content in mono with evidence highlights; red flag cards by severity; link report cards when `links` is not empty; "Couldn't verify" when `unverified` is not empty; "What to do now" (numbered `recommendations`, then "Report it" with `reportTo` channels); "Was this right?" and "Check something else".
- **AC-8**: Every `text` evidence item is highlighted in the content only when `content.slice(start, end) === quote`; otherwise it is shown as a quoted chip on its flag card with no highlight. Tapping or hovering a highlight scrolls to and pulses its flag card. Every flag card shows at least one evidence chip (core guarantees each flag has evidence).
- **AC-9**: When `engine.degraded` is true, the risk band shows a notice: "Our AI review wasn't available, so only automatic checks ran. Treat this result with extra care." When `risk` is `low` it shows "No strong warning signs found. That isn't a guarantee." The UI never shows the words "safe", "legit", "verified company" or "guaranteed" about the content.
- **AC-10**: Link report cards show the domain and, when a redirect was observed, "Redirects to <host>" (host only, never the full URL, never "Ends up at") with a muted line "after N redirect(s). We don't open the page itself." (singular for 1; nothing if `finalUrl` does not parse), "Shortened link" when `shortener`, "Looks like <brand>" when `lookalikeOf`, and the domain age in days when known. When unknown it shows "Domain age: not available for .gh addresses" for `.gh` domains and "Domain age: not available" otherwise, never as a warning sign. Safe Browsing UI is P3 and not shown.
- **AC-11**: Report channels are tappable: phone and ussd as `tel:` (ussd `#` encoded as `%23`), sms as `sms:`, whatsapp as `https://wa.me/<digits>`, email as `mailto:`, web as an external link (`rel="noopener noreferrer"`). An entry with `sourceType` `news` or `state-news` shows "Reported by <host>", where host is the `sourceUrl` hostname without `www.`, and its `note` when present. Every entry links its `sourceUrl`.
- **AC-12**: "Was this right?" offers thumbs up and down. A choice shows "Thanks, noted." and calls `console.info('feedback', { assessmentId, helpful })` (no content). It does not post anywhere until P5.
- **AC-13**: `/result` with no stored result (opened directly, or a new tab) shows "There's no check to show here." with a button to `/check`. "Check something else" clears the stored result and goes to `/check` with an empty input.
- **AC-14**: The landing hero Check button stores the typed text in session storage as a hand off and opens `/check`, which fills the input and starts the check at once (region from AC-3, no category). An empty hero box just opens `/check`. The hero's "Add screenshot" button is hidden until P3.
- **AC-15**: Both pages meet the budget on a mid range Android profile with Fast 3G throttling: LCP under 2.5 s and route JS under 200 KB gzipped. They load no GSAP, Lenis, Three.js or Motion; animations are CSS only and are removed under `prefers-reduced-motion` (the scan line becomes a static "Checking…" label).
- **AC-16**: Accessibility (WCAG 2.2 AA): every control is labelled and keyboard reachable; on navigation to `/result` focus moves to the risk heading; risk is never shown by colour alone; highlights are `<mark>` elements with an accessible name of their flag title.
- **AC-17**: `/check` has page metadata (title "Check a message or link · ScamShield", description) and is indexable. `/result` is `noindex`.

## Options considered

### Option 1: Two routes, result handed over in session storage

`/check` calls the API from the client, stores `{ content, assessment }` in `sessionStorage`, and navigates to `/result`, a client page that reads it.

**Pros**:
- Matches design §9 and the future `/result/[id]` of P5 (only the data source changes).
- Back button and refresh behave as people expect within the tab, and content never leaves the device except to the API.

**Cons**:
- A copied `/result` link shows nothing in another tab until P5 (handled by AC-13).
- Session storage is per tab and can be full or blocked in some private modes; a fallback is needed.

### Option 2: One route, result rendered in place on `/check`

The verdict replaces the input on the same page; no `/result` route yet.

**Pros**:
- Simplest: no storage, no hand off between routes.

**Cons**:
- Refresh loses the result; the back button leaves the site instead of returning to the input.
- P5 has to split it into two routes anyway.

### Option 3: Result in the URL (encoded query or hash)

**Pros**:
- Shareable without a database.

**Cons**:
- Puts user content into URLs, history, referrers and analytics, breaking the privacy rule. Rejected.

## Decision

**Chosen option**: Option 1: two routes, result handed over in session storage.

`/check` is a server page (region list read at build from `lib/engine/catalog.ts`) with a client form that posts to `/api/analyze`; `/result` is a client page that renders the stored `{ content, assessment }`. When session storage is unavailable, the pair is kept in a module level variable for the same navigation (refresh then shows AC-13's empty state).

**Implementation skills**: the bundled Next.js docs in `node_modules/next/dist/docs/` (`apps/web/AGENTS.md`), and `docs/design.md` §7.4, §9, §11.

## Rationale

The privacy rule rules out Option 3 and the planned P5 route shape favours Option 1 over Option 2: building `/result` now means P5 swaps session storage for a fetch by id without touching the layout. Storing the exact `content` string next to the assessment is what makes the highlights trustworthy, because the evidence offsets index the submitted string and the client must not rebuild it from parts (AC-2 sends one field, so `content` is that field verbatim).

Starting the check straight from the hero (AC-14) removes a second click at the moment the visitor is most motivated, and the category is optional, so nothing is lost by skipping the chips. Hiding the screenshot button until P3 avoids a control that does nothing. The region guess uses only the time zone and language the browser already exposes, with no IP lookup and no network call, so `/check` stays fast and private; Ghana is the only pack, so the rule is deliberately narrow.

CSS only motion keeps the two pages inside the 200 KB budget; Motion and GSAP are already reserved for the landing page.

## Feature design

**Data model sketch**: no server persistence. Client storage only:

| Key | Storage | Shape | Written by | Cleared by |
|---|---|---|---|---|
| `scamshield:handoff` | session | `{ text: string }` | hero Check | `/check` on read |
| `scamshield:result` | session | `{ content: string, assessment: Assessment, createdAt: string }` | `/check` on success | "Check something else", tab close |
| `scamshield:region` | local | `"global"` or a pack code | region picker | never (user changes it) |

`/result` validates the stored value with core's `AssessmentSchema` before rendering; anything invalid is treated as missing (AC-13).

**State transitions** (`/check` form): `idle → submitting → (success → navigate to /result) | (error → idle with message) | (rate_limited → cooldown → idle)`. Hand off: `/check` mount with a hand off value goes straight to `submitting`.

**API surface**: consumes `POST /api/analyze` (spec 0001). No new endpoints. The region list comes from the server component, not from `GET /api/regions`.

**Value sourcing**:
| Action | Value produced or displayed | Source |
|---|---|---|
| submit | `text` or `url` | the input, classified by AC-2 |
| submit | `region` | the picker (AC-3) |
| region picker | list of regions | `lib/engine/catalog.ts` region map (spec 0001), passed as props by the `/check` server page: `[{ code: 'global', name: 'Global' }, ...packs.map(({ code, name }))]` |
| region picker | first value | local storage `scamshield:region`, else `Intl.DateTimeFormat().resolvedOptions().timeZone` and `navigator.languages`, else `global` |
| loading | step labels | fixed list, advanced every 1.2 s (no streaming in P2) |
| error | message | response `error.message` (spec 0001 table); network failure copy in AC-6 |
| cooldown | seconds | `Retry-After` response header |
| result | content shown and highlighted | stored `content` (the exact string submitted) |
| result | risk word, icon, colour | `assessment.risk` mapped by the existing `RiskBadge` |
| result | confidence | `assessment.confidence` via `ConfidencePill` |
| result | degraded notice | `assessment.engine.degraded` plus the fixed copy in AC-9 |
| result | flags, evidence, links, unverified, recommendations, reportTo | the matching `assessment` fields |
| link card | `.gh` wording | the link's `domain` ends with `.gh` |
| report card | "Reported by" host | `new URL(sourceUrl).hostname` without `www.` |
| feedback | `assessmentId` | `assessment.id` |

**Key invariants**:
- User content exists only in the input, the request body and session storage. Never in a URL, a log line or analytics.
- A highlight is drawn only when the quote matches the content at its offsets.
- No banned words (AC-9) appear in any string the pages render outside the user's own content.

**Security model**: public pages, no sign in. React escapes all rendered content; never use `dangerouslySetInnerHTML` for content or evidence. External links from report entries open with `rel="noopener noreferrer"`. Submitted URLs are shown as text, never as clickable links.

**Configuration required**: none new.

**Critical test scenarios**:
- Happy path: paste the bank OTP demo sample, submit with a mocked API, land on `/result` with "High risk", highlights and report channels, verifies **AC-1**, **AC-5**, **AC-7**, **AC-11**.
- Smart input: `https://paypa1-secure.com/login` alone is sent as `url`; the same link inside a sentence is sent as `text`, verifies **AC-2**.
- Region guess: time zone `Africa/Accra` gives `gh`; `Europe/London` gives `global`; a saved choice wins, verifies **AC-3**.
- Offsets: an evidence item whose offsets don't match the content renders as a chip without a highlight, verifies **AC-8**.
- Degraded and low: `degraded: true` shows the notice; `risk: low` shows the not a guarantee line; a scan of rendered text finds no banned words, verifies **AC-9**.
- Errors: a 400 shows its message and keeps the input; a 429 with `Retry-After: 30` disables Check for 30 s; a network failure shows the connection copy, verifies **AC-6**.
- Empty result: opening `/result` directly shows the empty state, verifies **AC-13**.
- Hand off: text typed in the hero starts a check on `/check` and never appears in the URL, verifies **AC-14**, **AC-5**.
- Link card: a `.gh` link without age shows the `.gh` wording, verifies **AC-10**.
- Budget: Lighthouse mobile run on the preview with Fast 3G shows LCP and JS within budget, verifies **AC-15**.
- Keyboard and screen reader pass on both pages; focus lands on the risk heading, verifies **AC-16**.

## Build plan

Tracer Bullet: first a plain but real path from the input to a rendered verdict against the real route, then thicken each part.

1. **Thin thread**: `/check` with input, smart input, Check, a plain loading label, inline errors, session storage hand off; `/result` with risk band, summary and flag cards; the empty state. Works against the real `/api/analyze` (or a mock until spec 0001's route merges). Satisfies **AC-1**, **AC-2**, **AC-5**, **AC-6**, **AC-7**, **AC-13**.
2. **Region and category**: chips, region picker with the detection rule and saved choice, regions from the server page. Satisfies **AC-1**, **AC-3**.
3. **Evidence highlights**: content in mono with `EvidenceMark` highlights, offset check, tap to scroll and pulse. Satisfies **AC-8**, **AC-16**.
4. **The rest of the result**: link report cards, "Couldn't verify", "What to do now", "Report it" channels, degraded and low notices, feedback. Satisfies **AC-9**, **AC-10**, **AC-11**, **AC-12**.
5. **Motion and states**: scan line, timed steps, reveal staggers (CSS only), reduced motion, `aria-live`, 429 cooldown. Satisfies **AC-4**, **AC-6**, **AC-15**.
6. **Landing hand off**: hero Check stores the text and opens `/check`, which auto submits; hide "Add screenshot". Satisfies **AC-14**.
7. **Polish and proof**: metadata and `noindex`, accessibility pass, Lighthouse on the preview, screenshots at 360, 768 and 1440 px, anti generic checklist (design §11). Satisfies **AC-15**, **AC-16**, **AC-17**.

## Consequences

**Positive**:
- The P2 demo runs end to end on a phone, and the result view is ready for P3 (screenshot boxes) and P5 (stored results) without a redesign.
- Content stays on the visitor's device apart from the analysis request.

**Negative / tradeoffs**:
- A `/result` link can't be shared or reopened in another tab until P5.
- The region guess only knows Ghana; visitors elsewhere start on Global and must pick by hand (fine while Ghana is the only pack).
- Auto submitting from the hero skips the category chips, so those checks run without a category hint.
- Timed (not real) progress steps until streaming exists.

**Neutral**:
- `/check` depends on `lib/engine/catalog.ts` from spec 0001 for the region list. If Jim starts first, he builds against a mocked list and switches when Pam's PR merges.
- Web scope feature 5 shrinks to `GET /api/regions` only, because detection lives here.

## Follow-up

- [ ] Web scope feature 5: only `GET /api/regions` remains (for the extension in P8); detection is covered here.
- [ ] P3: the screenshot upload UX, evidence boxes on images, the Safe Browsing link UI with Google attribution, and showing "Add screenshot" again.
- [ ] P5: `/result/[id]` from the database and "Was this right?" posting to `/api/feedback`.
