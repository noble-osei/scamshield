# 0003. Screenshot upload on /check, evidence boxes and the link report card on /result

**Date**: 2026-12-05
**Status**: In Progress

## Summary

This spec decides the screens for screenshots in Phase 3. On `/check`, a person can add one screenshot by picking a file (on a phone that offers the camera and the photo library), dropping it on the input card, or pasting it. The browser checks the file, then shrinks it to at most 2048 px and re-encodes it, which also drops its metadata. Then it sends the image as multipart to `/api/analyze` (spec _root/0002). The shrunk copy travels to `/result` in session storage, so it's gone when the tab closes. There, each image flag's box is drawn over the screenshot and numbered to match its flag card. The link report becomes one card per link that also shows the Safe Browsing line, with Google's attribution only on Google sourced warnings.

Scope features: web 8 (screenshot upload on the check page) and web 9 (screenshot evidence boxes and link report card). Design source: `docs/design.md` and the current `/check` and `/result` UI (no new visual language).

## Context

Spec web/0002 built `/check` and `/result`. The screenshot button was hidden until P3 (web scope feature 2). `/check` saves `{ content, assessment, createdAt }` through `lib/check/storage.ts` (session storage, with a memory fallback) and `/result` reads it. The link report already lists the domain, the observed redirect (B17), shortener, look alike and domain age (`components/result/result-content.tsx`), but it has no Safe Browsing line.

The API returns image evidence as `{ kind: 'image', description, box: [x, y, w, h] }`, normalized 0..1 (spec _root/0002 AC-7), and never returns the image itself. Vercel refuses bodies over 4.5 MB, so the browser must shrink the image (_root/0002). The performance budget still applies to `/check` and `/result` (mobile LCP under 2.5 s, Fast 3G under 3.5 s, see `docs/design.md`).

## Requirements

**User stories**:
- As someone holding a screenshot on my phone, I want to add it in the way I'm used to (camera roll, camera, paste), so that I don't have to retype the message.
- As someone reading the result, I want to see exactly where on my screenshot each warning sign is, so that I understand the verdict.
- As someone who pasted a link, I want one clear card per link, so that I can see where it really goes and whether it's on Google's unsafe list.

**Acceptance criteria**:
- **AC-1**: `/check` shows a "Add screenshot" button in the input card. It opens a file picker limited to PNG, JPEG and WebP (`accept="image/png,image/jpeg,image/webp"`, no `capture` attribute, so phones offer both the camera and the library).
- **AC-2**: Dropping an image file on the input card, or pasting an image while the page has focus, adds it the same way. The card shows a clear drop state while a file is dragged over it.
- **AC-3**: One image at a time. A new image replaces the old one. The card shows a thumbnail, the file size after shrinking and a remove button with an accessible label.
- **AC-4**: Before upload, a file over 5 MB, or one whose first bytes are not PNG, JPEG or WebP, is refused in place with a plain message, and nothing is sent.
- **AC-5**: The browser decodes the image with its orientation applied, scales it to at most 2048 px on the long edge and re-encodes it as WebP at quality 0.85. If the browser can't encode WebP (the blob comes back with another type), it uses JPEG at quality 0.85. If the result is still over 4 MB, it tries again at 1600 px, then refuses with a message.
- **AC-6**: With an image, the text field is optional. Submit sends `multipart/form-data` with `image`, plus `text`, `category` and `region` when set. The scan state, the 429 cooldown and the error messages work as for text. `422 image_unreadable` and `503 ai_unavailable` show the API's message, with the image kept so the person can paste the text instead.
- **AC-7**: The image code loads only after a person picks, drops or pastes an image. `/check` keeps its performance budget.
- **AC-8**: The shrunk image is saved for `/result` as a data URL in session storage, next to the result. If storage refuses it (full or blocked), the result still shows without the screenshot and says "Your screenshot isn't shown here, but it was checked." Nothing is saved to the server.
- **AC-9**: `/result` with an image shows the screenshot in a "Your screenshot" section, with each image evidence box drawn over it. Boxes are positioned in percentages, so they stay on the right spot at 360, 768 and 1440 px. The section says the marks are approximate ("Marks show roughly where each warning sign appears."), because box placement comes from the vision model (spec _root/0002).
- **AC-10**: Each box carries a number that matches a marker on its flag card ("Marked on your screenshot: 2"). Hovering or focusing either one highlights both. Activating a box moves focus to its flag card. Boxes have accessible names (the flag title). Under `prefers-reduced-motion` there is no animation.
- **AC-11**: The link report shows one card per link: the domain, the observed final destination (B17 wording), shortener, look alike, domain age and a Safe Browsing line.
- **AC-12**: Safe Browsing line by status. `flagged`: "Suspected unsafe site: Google Safe Browsing lists this link as possibly harmful. Protection isn't perfect.", then "Advisory provided by Google", linking to the Safe Browsing advisory page (exact URL and any threat type wording come from spec web/0004). `not-flagged`: "Not found on known unsafe site lists. That isn't a guarantee.", with no Google attribution. `unavailable`: "We couldn't check unsafe site lists for this link." No other warning carries the Google attribution.
- **AC-13**: Copy never says "safe", "legit" or "verified" (AGENTS.md product rules). Tokens only, and the anti generic checklist (`docs/design.md` §11) passes.

## Options considered

### Option 1: Shrink in the browser, multipart upload, image handed to /result in session storage (chosen)
**Pros**: fits Vercel's body limit. Strips metadata before anything leaves the phone. Uploads are faster on slow networks. Session storage clears when the tab closes, which matches the privacy rule.
**Cons**: about 30 lines of canvas code. A large data URL uses up session storage (about 1 MB of a roughly 5 MB quota).

### Option 2: Upload the original file, let the server shrink it
**Pros**: the browser does less.
**Cons**: breaks on files over 4.5 MB (Vercel refuses them), uploads up to 5 MB on a phone network and sends metadata over the wire.

### Option 3: Keep the image in memory only and render /result on the same page
**Pros**: no storage at all.
**Cons**: a reload or opening the result again loses the screenshot. It also breaks the existing `/check` to `/result` handoff from spec web/0002.

## Decision

**Chosen option**: Option 1.

**Implementation skills**: none beyond the repo's Next.js docs (`node_modules/next/dist/docs/`) and `docs/design.md`.

## Rationale

The browser has to shrink the image anyway because of the body limit, and doing it there also removes metadata at the source. Session storage keeps the existing handoff and drops the image when the tab closes. The memory fallback in `storage.ts` already covers blocked storage. Boxes are percentages over a container with the image's aspect ratio, so they need no measuring code and can't drift at any width. Numbered markers pair a box with its card without relying on colour alone.

## Feature design

**Data model sketch**: `StoredResult` gains `image?: { dataUrl: string; width: number; height: number }`, saved under the same key and through the same validation as today (`lib/check/validate.ts` checks that it's a `data:image/(webp|jpeg);base64,` URL).

**API surface**: uses `POST /api/analyze` multipart (spec _root/0002). New client modules: `lib/check/image.ts` (sniff, shrink, re-encode, loaded with dynamic `import()`), `submit.ts` builds `FormData` when an image is present.

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Accept a file | type | first bytes (same signatures as _root/0002), then `file.type` only as a hint |
| Shrink | size and type | `createImageBitmap(file, { imageOrientation: 'from-image' })`, a canvas at most 2048 px on the long edge, `toBlob('image/webp', 0.85)`, falling back to JPEG 0.85 |
| Thumbnail and stored copy | data URL | the shrunk blob (`FileReader.readAsDataURL`) |
| Box position | CSS `left/top/width/height` in % | `evidence.box` × 100 |
| Box number | 1, 2, … | order of image evidence in the order flags render |
| Safe Browsing line | status | `link.safeBrowsing` (`flagged`, `not-flagged`, `unavailable`) |
| Advisory link and threat wording | URL, text | spec web/0004 |

**Key invariants**: the original file is never uploaded. Only the shrunk copy leaves the browser. The image is never sent to analytics or logs. A box is drawn only for evidence that has a `box`.

**Security model**: no new server surface. Data URLs from session storage are validated before use (only `webp` or `jpeg` base64), so a tampered value can't inject markup.

**Configuration required**: none.

**Critical test scenarios**: GIF renamed `.png` refused (AC-4). 6 MB file refused (AC-4). A 4000×3000 JPEG shrinks to a 2048 px wide WebP or JPEG (AC-5, unit test with a fake canvas, plus a real browser check in the PR). Paste and drop each add an image (AC-2, real browser). Storage refusing the data URL still shows the result and the note (AC-8). Box percentages from a fixture assessment (AC-9). Copy and attribution per Safe Browsing status (AC-12). No Google attribution on a non Google warning (AC-12).

## Build plan

Tracer Bullet: one screenshot end to end first, then the finish.

1. **Thin thread** (web 8; lane B): the "Add screenshot" button, the file picker, sniff and shrink, multipart submit, the image saved for `/result`, the plain screenshot shown on `/result` without boxes. Works against the real route once _root/0002 step 2 merges. Until then, use a fake `fetch` in tests. (AC-1, AC-3 to AC-8)
2. **Drop and paste** (web 8): drop state and the paste listener. (AC-2)
3. **Evidence boxes** (web 9): overlay, numbering, linked highlight and focus, reduced motion. (AC-9, AC-10)
4. **Link report card** (web 9): one card per link plus the Safe Browsing line and attribution. Needs spec web/0004's exact advisory URL and wording. (AC-11, AC-12)

Screenshots at 360, 768 and 1440 px plus Lighthouse mobile numbers for `/check` and `/result` in each PR (AGENTS.md).

## Consequences

**Positive**: works within the platform limits. Privacy holds from the phone onward. It reuses the existing handoff and styles.

**Negative / tradeoffs**: the canvas re-encode slightly softens small text (2048 px keeps SMS text readable). Old browsers without `createImageBitmap` orientation support may show a rotated photo of a screen (rare for screenshots).

**Neutral**: the feature is split into 4 PRs, so step 4 can wait for the Safe Browsing spec.

## Follow-up

- Step 4 needs spec web/0004 (Safe Browsing client) for the advisory URL and any threat type wording.
- PWA share target for images is P8, not here.
