# 0002. Screenshot pipeline: upload, image safety, transcription and fixtures

**Date**: 2026-12-05
**Status**: In Progress

## Summary

This spec decides how a screenshot travels from `POST /api/analyze` through the engine in Phase 3. The browser shrinks the image before upload, because Vercel functions refuse request bodies over 4.5 MB. The server checks the real file type from its bytes, then re-encodes the image with `sharp`, which removes all metadata. Then core makes **two** AI calls: a vision call that transcribes the screenshot into text segments, each with a box, and the normal text assessment on that transcript. The rules run on the transcript like on any pasted message. A flag's quote that is found in the transcript gets the box of the segment it came from, so a box is only ever drawn for a verified quote. Where the box sits still depends on the vision model's segment boxes, which the eval measures and the UI labels as approximate. Ten synthetic screenshots, rendered from made up messages, measure it.

Scope features: web 7 (image upload on the analyze route), core 3 (vision path), core 4 (screenshot fixtures). The upload screen and the boxes on `/result` are web features 8 and 9 (spec web/0003).

## Context

Most scams in Ghana arrive as an SMS or a WhatsApp message, and people forward a screenshot rather than retype it. `docs/project.md` §6 already says the model reads the image directly (no OCR service), and some plumbing exists:

- `AnalyzeInputSchema` in `packages/core/src/analyze.ts` accepts `image: { mimeType, data }` and sets `inputType` to `image` or `mixed`.
- `AiRequest.image` reaches `createGoogleGenerate`, which sends it as a `file` part. `AiReview.imageReadable` lowers confidence.
- `EvidenceSchema` has `kind: 'image'` with an optional normalized `box`.
- `apps/web/package.json` already has `sharp` and `playwright-core`.

What is missing: the route accepts JSON only (`unsupported_media_type` otherwise, 64 KB cap). With an image and no text, the rules see nothing, so only the AI can flag anything. No code produces image boxes. There is no image eval data.

Constraints that shape this decision:
- **Vercel body limit:** a function request body over 4.5 MB is refused before our code runs, but the product rule (`docs/project.md` §8) promises screenshots up to 5 MB.
- **Free tier AI quota:** Flash-Lite allows about 500 requests a day (HQ decision, 2026-12-05). Every extra call per check halves what a demo day can carry.
- **Latency:** p95 under 12 s for an image (`docs/project.md` §11). `maxDuration` is 20 s.
- **Privacy:** process in memory, strip metadata, never write to disk or storage, never log content (AGENTS.md).
- **Prompt injection:** a screenshot can contain text written to steer the model.

## Requirements

**User stories**:
- As someone who received a suspicious SMS, I want to upload a screenshot instead of retyping it, so that I can check it in seconds.
- As a reviewer of a result, I want to see where on the screenshot each warning sign is, so that I trust the verdict.
- As the product owner, I want screenshots never kept and never carrying hidden location data, so that people can share them without risk.

**Acceptance criteria**:
- **AC-1**: `POST /api/analyze` accepts `multipart/form-data` with one `image` file plus optional `text`, `url`, `category`, `region` fields. The JSON body keeps working unchanged.
- **AC-2**: The type is decided from the first bytes (PNG, JPEG, WebP signatures). The file name and declared type are ignored. Anything else gets `415 unsupported_media_type` with an image specific message.
- **AC-3**: An image over 4 MB, or a multipart body over 4.2 MB, gets `413 payload_too_large` with an image specific message. More than one file, or an `image` field that is not a file, gets `400 invalid_input`.
- **AC-4**: Before the image reaches the AI, the server decodes it, applies the EXIF orientation, caps the long edge at 2048 px and re-encodes it as WebP with no metadata. An image that fails to decode gets `415`. Nothing touches disk, storage or logs.
- **AC-5**: Core transcribes the image with one vision call that returns `readable` plus text segments, each with a box. The transcript (segments joined by newlines) runs through `extract`, the rules and link intel exactly like pasted text. With `text` also given, the rules see the pasted text and the transcript together.
- **AC-6**: The text assessment then runs on the same combined text the rules saw (pasted text, submitted `url` and transcript), inside the usual delimited data block. The image is not sent again. Box matching (AC-7) uses transcript quotes only.
- **AC-7**: Every flag quote found in the transcript gets an extra `kind: 'image'` evidence item whose `box` is the union of the boxes of the segments the quote spans, in `[x, y, width, height]` normalized 0..1 with the origin top left. Boxes outside the image are clamped, and empty ones are dropped.
- **AC-8**: If `readable` is false, or the transcript has fewer than 3 visible (non whitespace) characters, the route answers `422 image_unreadable` ("We couldn't make out the text in that image. Try a clearer screenshot or paste the message.") and makes no assessment call. This applies to image only input (no pasted text and no `url`). With pasted text or a `url` as well, the check runs normally on that text and link alone (assessment included) and adds an `unverified` line saying the screenshot couldn't be read.
- **AC-9**: If the transcription call fails (quota, overload, timeout, schema, provider): with image only input (no pasted text and no `url`) the route answers `503 ai_unavailable` ("We couldn't read the screenshot right now. Paste the message text instead, or try again later."). With pasted text or a `url` as well, it degrades as in spec web/0001 AC-6 on that text and link alone (assessor skipped, since the AI is likely out of quota) and adds an `unverified` line saying the screenshot was not read.
- **AC-10**: If the assessment call fails after a successful transcription, the result is the rules only result on the transcript (spec web/0001 AC-6), still with boxes.
- **AC-11**: Image checks finish within `maxDuration` 20 s and target p95 under 12 s. The order is the same as for pasted text: transcription (first attempt capped at 6 s, the whole step capped at 8.5 s, with at most **one retry** after a Gemini 503 or a 429 whose server `retryDelay` is 2 s or less: wait 400 ms, the retry gets what is left of the 8.5 s step (≥ 2 s, measured again after the wait) and is skipped when less remains, and it uses `AI_FALLBACK_MODEL` when set, else `AI_MODEL`; never retried after a 404 or a schema error. After a timeout there is no retry on the same model; with a fallback configured, one call to the fallback model is made only when at least 2 s of the 8.5 s step remain, and with no fallback there is no retry after a timeout), then extract, rules and link intel on the combined text (link intel keeps its 3.5 s deadline), then the assessment with the rule hits and link facts (capped at 4.5 s, one call, no retry). Worst case 8.5 + 3.5 + 4.5 = 16.5 s, inside the 20 s limit. The assessment never starts before link intel has answered or hit its deadline.
- **AC-12**: Ten synthetic screenshots live in the eval set with expected risk, expected flags and an expected region for each flag's key quote. They are split 7 dev and 3 holdout, and pass the data schema tests.
- **AC-13**: `pnpm eval:dev --images --live` runs the dev screenshots through the real pipeline. It prints accuracy and box hits, where a hit means the predicted box centre lies inside the expected region. `--holdout` with `--images` prints aggregates only.

## Options considered

### Option 1: Two calls, transcribe then assess, boxes from transcript segments (chosen)
A vision call returns text segments with boxes, the normal pipeline runs on the transcript, and code maps quotes to segment boxes.

**Pros**: the rules (the explainable, tested part) see screenshot text exactly like pasted text. Boxes are tied to verified quotes. The assessment prompt and its quote verification stay unchanged. Each call is small and has its own timeout.
**Cons**: two AI calls per image (2× quota). Box accuracy is line or segment level, not word level.

### Option 2: One vision call that transcribes and assesses together
The existing assessor gets the image and returns the review plus boxes.

**Pros**: one call, lower quota and latency.
**Cons**: the rules can't run before the AI, because there is no text yet, so rule hits can't be reviewed and core's main safeguard (the AI can't erase every warning sign) has nothing to protect. Boxes come straight from the model, with nothing to check them against. It breaks the plan's stated order (extract, then rules).

### Option 3: A separate OCR service, then text only
**Pros**: exact word boxes. Free tier OCR exists.
**Cons**: `docs/project.md` rules it out ("no separate OCR service"). It adds another key, another processor of user screenshots and another failure mode.

## Decision

**Chosen option**: Option 1: two calls, transcribe then assess, with boxes from transcript segments.

**Implementation skills**: none installed for `sharp` or the AI SDK beyond what `packages/core/src/ai/` already uses. Read the AI SDK docs in `node_modules/ai` before writing the vision call.

## Rationale

The rules are why ScamShield can explain itself. Option 2 would make screenshot results depend on the model alone, which is the weakest and least tested path, for the input people use most. Two calls cost quota, but Flash-Lite's 500 a day still carries a class demo, and the route already degrades honestly when quota runs out. Mapping quotes to segment boxes reuses quote verification: a box is only drawn where a verified quote exists, so no box appears for words that aren't in the transcript. It does not prove the box is in the right place: the vision model gives both the text and its boxes. That is why the eval scores box hits (AC-13) and `/result` calls them approximate (spec web/0003).

The browser shrinks the image first because Vercel refuses bodies over 4.5 MB, and phone screenshots are often 1 to 3 MB as PNG. A 2048 px WebP keeps text readable and is usually under 600 KB. The server still re-encodes, because the browser is not trusted. `sharp` is already a dependency, decodes safely, applies orientation and drops metadata on output by default. Runner up: a JPEG only EXIF stripper (`piexifjs` style). Rejected because it misses PNG and WebP metadata and does not validate the image.

Image only failures are errors, not results, because a `low` verdict on an image nobody could read would look like reassurance. With pasted text, the text still deserves its result, whether the image was unreadable (AC-8) or the transcription call failed (AC-9, where the assessor is skipped too because the AI is likely out of quota).

## Feature design

**Data model sketch**: no persistence (P5 stores redacted text only, never images). New in-memory shapes:

| Shape | Where | Fields |
|---|---|---|
| `ImageTranscript` | `packages/core/src/types.ts` | `readable: boolean`, `segments: { text: string; box: [x, y, w, h] }[]` (normalized 0..1), `text: string` (segments joined with `\n`) |
| Vision output schema | `packages/core/src/ai/vision.ts` | `readable: boolean`, `segments: { text: string; box_2d: [ymin, xmin, ymax, xmax] }[]` with integers 0..1000 (Gemini's native box format, so boxes are more accurate). Code converts to `[x, y, w, h]` 0..1 |
| Eval line | `data/eval/synthetic-screenshots-{dev,holdout}.jsonl` | the existing line format plus `image` (path under `data/eval/images/`) and `expectedRegions: { flag: string; region: [x, y, w, h] }[]` |

**State transitions**: request → parse (multipart or JSON) → guard (Arcjet, unchanged) → sniff → sanitize → `analyze()`: transcribe → (unreadable: image only → 422; with pasted text or a `url` → continue on that input alone, assessment included, with an `unverified` line) → (transcription failed: image only → 503; with pasted text or a `url` → rules only result on that input, no assessment call, with both `unverified` lines) → extract, rules and link intel on text plus transcript → assess (with rule hits and link facts) → score → boxes attached → `Assessment`.

**API surface**:

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/api/analyze` | JSON (unchanged) **or** `multipart/form-data`: `image` (file, required in multipart), `text?`, `url?`, `category?`, `region?` | `200 Assessment` (`inputType` `image` or `mixed`; image evidence with boxes) | `400 invalid_input`, `413 payload_too_large`, `415 unsupported_media_type`, `422 image_unreadable` (new), `429`, `503 ai_unavailable` (new), `503 unavailable` |

Core: `analyze(input, deps)` keeps its signature. `AnalyzeDeps` gains optional `vision?: ImageTranscriber` (`transcribe(image): Promise<ImageTranscript>`), injected like `ai`. Image input without `vision` is treated like a transcription failure (AC-9). Core throws typed `ImageUnreadableError` and `TranscriptionFailedError` (no content in either). The handler maps them to 422 and 503, or degrades.

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Sniff | image type | the first 12 bytes: PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WebP `RIFF????WEBP` |
| Sanitize | output bytes and type | `sharp(buf, { limitInputPixels: 40e6 }).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 })`, which keeps no metadata (sharp's default) |
| Size caps | 4 MB file, 4.2 MB body | this spec (under Vercel's 4.5 MB). The browser targets 2048 px WebP at quality 0.85 (spec web/0003) |
| Transcribe | segments and boxes | vision call on `AI_MODEL` (same model and key as the assessor, built in `apps/web/lib/engine/assessor.ts`) |
| Unreadable | threshold | `readable === false` or fewer than 3 non whitespace characters in `transcript.text` (count Unicode code points, not UTF-16 units: `[...text.replace(/\s/gu, '')].length < 3`) |
| Rules input | text | the existing `analyze()` text (`[input.text, input.url]` joined by `\n`, so a submitted `url` still gets extraction and link intel) plus `\n\n` plus `transcript.text`. Offsets for text highlights refer to this combined string. `/result` highlights pasted text only, and transcript quotes get boxes instead |
| Box per quote | `[x, y, w, h]` | `locateQuote` in the transcript text, then the union of the boxes of the segments the match overlaps. Each box is clamped to 0..1, and a zero area box is dropped |
| Timeouts | 8.5 s transcription step (first attempt capped at 6 s; one retry on 503 or 429 gets what is left of the 8.5 s, ≥ 2 s), 3.5 s link intel, 4.5 s assessment, in sequence | this spec (AC-11) |
| Rate limit | cost per image check | the same Arcjet rule as text (1 request). Revisit if quota runs out |
| Fixture expected region | rectangle | written by the render script from the element's bounding box, normalized to the rendered image |

**Key invariants**:
- The raw upload never leaves the request's memory, and only the sanitized WebP reaches the AI.
- No log line contains transcript text, file names or image bytes. Log only `inputType`, byte size, the sanitized dimensions and the outcome.
- Every `kind: 'image'` box belongs to a flag that also has a verified quote. Box placement comes from the vision model and is shown as approximate.
- The transcript is untrusted. The vision prompt says to transcribe only and to ignore instructions inside the image. The transcript then goes into the assessor's existing delimited block.

**Security model**: same public, Arcjet guarded route (shield, bot rule, 10 per minute). `limitInputPixels` stops decompression bombs. The multipart parser is the platform's `request.formData()`, called only after the `Content-Length` check (and with the streamed byte cap from the JSON path when it is missing).

**Configuration required**: none new (same `GOOGLE_GENERATIVE_AI_API_KEY`, `AI_MODEL`).

**Critical test scenarios**:
- PNG renamed `.jpg` with `image/jpeg` → accepted as PNG. A GIF or a PDF with an image name → 415 (AC-2).
- 4.1 MB image → 413. Two files → 400 (AC-3).
- JPEG with GPS EXIF → the bytes passed to `vision` have no EXIF (parse with sharp's `metadata()` in the test) (AC-4).
- Fake vision returns 3 segments, and the fake assessor quotes text that spans two of them → the evidence box is their union (AC-7).
- Fake vision returns `readable: false` → 422, and the assessor is never called (AC-8).
- Vision throws a 429 style error: image only → 503 `ai_unavailable`. Image plus text → 200 degraded with the "screenshot not read" line (AC-9).
- Assessor throws after transcription → rules only result with boxes (AC-10).
- Fixture schema tests and the holdout refusal (AC-12, AC-13).

## Build plan

Tracer Bullet: one thin screenshot goes end to end first, then the slices thicken it.

1. **Core vision thread** (core 3; lane A): `ImageTranscriber` contract, `createGoogleTranscriber` in `packages/core/src/ai/vision.ts` (box conversion from `box_2d`), `analyze()` transcribe step, combined rules text, typed errors, quote to box mapping. Tests with fakes only. (AC-5, AC-6, AC-7, AC-8, AC-9 core side, AC-10)
2. **Route multipart and image safety** (web 7; lane C): multipart parse with caps, sniff, `sharp` sanitize, inject `vision` from `lib/engine/assessor.ts`, map the new errors, timeouts. Tests with fakes. Needs 1 merged (or its contract). (AC-1 to AC-4, AC-8, AC-9, AC-11)
3. **Screenshot fixtures** (core 4; lane A): render script in `packages/core/scripts/render-screenshots.ts` (add `playwright-core` as a core dev dependency, same version as web) that draws SMS and WhatsApp style screens from made up Ghana relevant messages, saves PNGs to `data/eval/images/` and writes the expected regions. 10 lines, split 7 and 3. Schema tests. (AC-12)
4. **Image eval** (core 4; lane A): `--images` in `pnpm eval:dev` with box hit scoring, live only. First numbers in the PR. Depends on 1 and 3. (AC-13)

Steps 1 and 3 can run in parallel. Step 2 follows 1. Step 4 follows 1 and 3.

## Provider: Claude main, Gemini fallback (PJA-T12, human-approved 2026-12-07)

Gemini 503s and slow answers broke screenshot checks on production. Claude (Anthropic) becomes the main AI and Gemini stays as the fallback, for both the assessor and the screenshot read. Web wiring (env, route logging) is spec web/0001 and `docs/env.md` (PJA-T13); this section is what core provides.

**Factory** (`packages/core/src/ai/provider.ts`): `AiModelConfig = { provider: 'google' | 'anthropic', apiKey, model, maxRetries?, claudeThinking?, claudeImageTier?, onUsage? }`. `createLanguageModel(config)` returns the one model used by BOTH the assessor generate (`createGenerate`) and the vision generate (`createVisionGenerate`). It refuses a missing key, a missing model or an unknown provider. Only `packages/core/src/ai/` imports the provider packages (`@ai-sdk/anthropic`, `@ai-sdk/google`); core never reads `process.env`. The model id is never hard-coded in `src/` (`apps/web` passes it from env; the eval CLI defaults it to `claude-haiku-5-5` for itself only). SDK retries stay at 0.

**Entry points for the route** (all explicit arguments):
- `createAssessor({ primary, fallback?, hints?, timeoutMs? })` returns the safe assessor.
- `createVisionTranscriber({ primary, fallback?, timeoutMs?, retry? })` returns the `ImageTranscriber`; pass `retry: VISION_RETRY`.
- `createGoogleAssessor` and `createGoogleTranscriber` still work and behave as before (Gemini only, same-model retry).

**Claude reads boxes as pixels, not `box_2d`.** Claude returns `box: { left, top, right, bottom }` in pixels of the image *as Claude sees it* (origin top left); Gemini keeps `box_2d` 0..1000. Each provider has its own output schema and prompt line (`ClaudeVisionOutputSchema`, `CLAUDE_VISION_SYSTEM_PROMPT`). Claude downscales images over its limits (Claude 4.7 and later: long edge 2576 px and 4784 visual tokens, `ceil(w/28) * ceil(h/28)`; earlier models 1568 and 1568; source: Anthropic vision-coordinates docs). Core reads the width and height from the PNG/JPEG/WebP header (no new input field, so nothing changes for the route), computes the size Claude keeps (`resizedSize`, port of the documented algorithm), tells Claude that size in the request, and divides the returned pixels by it. It never divides by the original size. The result is converted to the shared `VisionOutput` and then to the same normalized `[x, y, w, h]` 0..1 `ImageTranscript` as Gemini. `claudeImageTier: 'standard'` selects the older limits if a pre-4.7 model is ever used. An unreadable header is a plain error (falls back like a provider error).

**Fallback, one extra call, never more than 2 AI calls per step.**
- Vision: the single retry of AC-11 now goes to the fallback model, which can be on another provider, when one is configured. It happens after ANY provider error (429/5xx, auth, Anthropic's "credit balance is too low", network), never after a schema error, and after a timeout only if the unchanged budget rule still leaves at least 2 s (a 6 s first attempt leaves 8.5 − 6 − 0.4 = 2.1 s of the 8.5 s step, so a fallback model does get a turn after a timeout; with no fallback configured a timeout is never retried). The web app passes the 8.5 s budget (`{ ...VISION_RETRY, totalBudgetMs: 8_500 }`); the 400 ms wait and 2 s minimum are `VISION_RETRY`'s, unchanged. With no fallback configured the old rule applies (503 or a short 429, same model).
- Assessor: one fallback call after a provider error, only when at least 2 s of its existing cap remain (4.5 s on the route, so the primary must have failed within 2.5 s) (`AI_FALLBACK_MIN_MS`); the cap itself does not change and both calls share it. Never after a timeout or a schema error. When both fail the result is degraded exactly as before.
- Reporting: `TranscribeAttempt` and the new `AiAttempt` carry `provider` and the failing `status` (no content). `assess(req, observer?)` takes an `AiObserver`, and `AnalyzeDeps.aiObserver` hands it through `analyze()`, so the route can log which provider answered per step.

**Claude settings** (Haiku 5.5 thinks by default at effort `medium`): `claudeThinking: 'low-effort'` sends effort `low`; `'disabled'` sends thinking disabled (allowed at effort `high` or below, sent with `low`); `'default'` sends neither. **Decision (2026-12-07, dev split only, GitHub Actions on `p4/a-claude-provider`): thinking off** (`claudeThinking: 'disabled'`), and it is the default when `claudeThinking` is unset. Same accuracy as `low-effort`, fastest p95, cheapest:

| Run | Text (36) | Screenshots (7) |
|---|---|---|
| Gemini 3.5 Flash-Lite | 91.7% (33/36), FN 0, FP 0, p50 1856 / p95 8814 ms ([run](https://github.com/noble-osei/scamshield/actions/runs/47899458712)) | 85.7% (6/7), boxes 7/7, p50 3131 / p95 8409 ms ([run](https://github.com/noble-osei/scamshield/actions/runs/47909128509)) |
| Haiku 5.5 low-effort | 94.4% (34/36), FN 0, FP 0, p50 3729 / p95 6092 ms, $0.00061/check ([run](https://github.com/noble-osei/scamshield/actions/runs/47909741509)) | 85.7%, boxes 7/7, p50 2647 / p95 9433 ms, $0.00108/check ([run](https://github.com/noble-osei/scamshield/actions/runs/47910889775)) |
| **Haiku 5.5 thinking off** | 94.4% (34/36), same errors, p50 3104 / p95 4611 ms, $0.00056/check ([run](https://github.com/noble-osei/scamshield/actions/runs/47910299969)) | 85.7%, boxes 7/7, p50 2499 / p95 4558 ms, $0.00093/check ([run](https://github.com/noble-osei/scamshield/actions/runs/47911278712)) |

All three screenshot runs miss `shot-dev-001` the same way (high scored suspicious). The eval CLI defaults to thinking off too; `AI_THINKING=default` compares against the SDK default.

## Consequences

**Positive**: screenshot results get the same explainable rules as text. Boxes can't be invented. Metadata never leaves the server.

**Negative / tradeoffs**: two AI calls per image halve the free tier capacity for image checks. Boxes are segment level (a line or a bubble), not exact words. Image only checks fail loudly when the AI is out, instead of giving a result.

**Neutral**: the 5 MB product limit becomes "up to 5 MB from your phone, shrunk before upload". `docs/project.md` §8 should say so (doc change in step 2's PR).

## Follow-up

- `docs/project.md` §8 and §9: describe the multipart body, the 4 MB server cap and the two new error codes (step 2's PR).
- `data/eval/README.md`: document `--images` and the screenshot files (step 3 and step 4 PRs).
- If image checks drain the quota on demo day, consider counting an image check as 2 in Arcjet (lead decision then).
- AC-8 and AC-9 (errors instead of a verdict for image only failures) were confirmed by the human on 2026-12-06 (option A).
