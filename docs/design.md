# ScamShield: Design Direction

> Art direction is decided HERE, by humans. Agents implement it; they never invent a new visual style.
> If something isn't covered, pick the most restrained option and note it in the PR so a human can decide.
> Token values live in code (`apps/web/app/globals.css` + Tailwind theme). This file is the intent and the rules.

## 1. The direction in one paragraph

**Dark precision, with one cinematic moment.** The whole product feels like Linear: near-black, quiet, exact, typographically confident. It has *one* spectacular moment, on the landing page only: a glass 3D shield in the hero, then a pinned scroll story that dissects a scam message red flag by red flag. Everything else is fast, calm and readable, because people use the checker when they're anxious, often on a cheap phone.

## 2. References (study these; copy the *qualities*, never the layout, copy or assets)

| Site | Take this | Don't take |
|---|---|---|
| linear.app | **Hero heading that resolves from blur into sharp focus**; near-black canvas; product UI shown right under the headline; hairline borders; subtle radial glow behind content | Purple accent; their exact layout |
| resend.com | Large **serif display headline** on near-black: the trick that stops it looking templated | Their illustrations |
| raycast.com | Bright single accent glowing on dark; generous spacing; crisp keyboard-like UI details | |
| igloo.inc | Glassy, icy 3D material quality and calm scroll-driven pacing (for the shield only) | Full-site WebGL |
| stripe.com | Clarity of explanatory sections ("How it works") | Light theme |

Save screenshots of the exact moments we like into `docs/design/references/` (named `linear-hero.png`, etc.). Agents read those images before building the matching section.

## 3. Brand

- **Name:** ScamShield. **Wordmark:** "ScamShield" set in Geist Medium, tracking −0.02em, with a small shield glyph (a simple geometric shield outline with a check-cut notch) to its left. The glyph is drawn as an inline SVG component, `<Logo />`.
- **Voice:** calm, plain, specific. Like a friend who knows security. Never fear-mongering, never cute. "This message asks for your one-time code. Real banks never do." Not "⚠️ DANGER!!!"

## 4. Color tokens

| Token | Value | Use |
|---|---|---|
| `--bg` | `#08090B` | Page background |
| `--surface-1` | `#0F1114` | Cards, input |
| `--surface-2` | `#15181D` | Raised/hover, popovers |
| `--border` | `rgba(255,255,255,0.08)` | Hairlines (1px) |
| `--border-strong` | `rgba(255,255,255,0.14)` | Focus-adjacent, dividers |
| `--text` | `#EDEEF0` | Primary text |
| `--text-muted` | `#8A8F98` | Secondary text |
| `--text-faint` | `#5B606A` | Tertiary/labels |
| `--accent` | `#7CE7F2` | **Brand accent (ice cyan).** Links, focus rings, key highlights, the shield's glow. Use sparingly: ≤ 5% of any screen. |
| `--accent-ink` | `#04171A` | Text on accent buttons |
| `--risk-low` | `#3DDC97` | Low risk ONLY |
| `--risk-suspicious` | `#F5B544` | Suspicious ONLY |
| `--risk-high` | `#FF5D5D` | High risk ONLY |
| `--evidence-bg` | `rgba(255,93,93,0.14)` | Highlight behind quoted red-flag text (use the risk colour of the flag's severity) |

Rules:
- Green/amber/red mean risk and **nothing else**. No green "success" toasts, no red decorative accents.
- No purple, no rainbow gradients, no gradient text except the single hero glow.
- The background gets depth from **one** soft radial glow (accent at 6–10% opacity) behind the hero, plus a faint noise texture (2–3% opacity) to stop banding.

## 5. Typography

| Role | Font | Size (desktop / mobile) | Notes |
|---|---|---|---|
| Display (hero) | **Instrument Serif** | 88 / 48 px, line-height 1.0, tracking −0.02em | Normal + *italic* for one emphasised word ("Know a scam *before* it costs you.") |
| H2 | Instrument Serif | 56 / 36 px | Section titles on landing only |
| H3 / UI titles | Geist Medium | 20 / 18 px | Inside the app, headings are Geist, not serif |
| Body | Geist Regular | 16 / 16 px, lh 1.6 | Max line length 68ch |
| Small / labels | Geist Medium | 13 px, tracking +0.01em | Uppercase only for tiny eyebrow labels |
| Quoted message text, URLs, codes | **Geist Mono** | 14–15 px | All user-submitted content and evidence quotes render in mono |

All three fonts load through `next/font/google` (`apps/web/app/fonts.ts`): self hosted at build time, subset to Latin, `display: swap`, with next/font's size adjusted fallbacks so the swap does not shift layout. Only Geist Sans is preloaded; Geist Mono and Instrument Serif use `preload: false` and load when first used.

## 6. Layout and shape

- Max content width 1120 px; landing sections are full-bleed with content centred.
- 8 px spacing scale (4, 8, 12, 16, 24, 32, 48, 64, 96, 128). Landing sections are separated by 128–160 px desktop, 96 px mobile.
- Radius: 10 px (inputs, buttons), 14 px (cards), 20 px (big panels). Never fully rounded pill buttons except chips.
- Borders over shadows. Elevation = slightly lighter surface + 1 px border + optional inner top highlight (`inset 0 1px 0 rgba(255,255,255,0.04)`).

## 7. Motion system

**Libraries:** GSAP (+ `@gsap/react` `useGSAP`, ScrollTrigger, SplitText) for the landing page; **Lenis** smooth scroll on the landing page only; **Motion** (`motion/react`) for in-app micro-interactions; **React Three Fiber + drei** for the shield.

**Easing and timing:** default `power3.out` / CSS `cubic-bezier(0.22, 1, 0.36, 1)`. Micro: 150–200 ms. UI transitions: 250–400 ms. Hero sequences: ≤ 1.4 s total. Nothing loops forever except the shield's slow idle rotation.

### 7.1 Signature: the blur-into-focus heading (Linear-style)
- **Enter:** split the hero headline into words (SplitText). Each word animates from `filter: blur(12px); opacity: 0; y: 12px` to `blur(0); opacity: 1; y: 0`, duration 0.9 s, stagger 0.06 s, `power3.out`, starting 150 ms after fonts are ready.
- **Exit on scroll:** as the hero scrolls away, the headline scales to 0.96, blurs to 8px and fades to 0.2 (ScrollTrigger scrub), while the checker box and shield come *forward*. That's the "blur into the foreground" depth effect.
  - *As built (PJA-T09):* scrubbing `filter: blur()` repaints the text every frame, so the look is made from compositor properties only: a second, statically blurred copy of the headline (`aria-hidden`, transparent text with a 16px `text-shadow`, the same Gaussian as `blur(8px)`) sits over the sharp one. The scrub scales the wrapper to 0.96, fades the sharp headline out by the halfway point while the blurred copy fades in to 0.6, then on to 0.2. The enter blur-in runs once and stays as it was.
- Reuse the same blur-in (lighter: 6 px, 0.6 s) for every H2 entering the viewport. This is our motion signature.
- Reduced motion: no blur, no movement; simple 200 ms opacity fade.

### 7.2 The 3D glass shield (hero, desktop/tablet only)
- Built in **React Three Fiber**: an extruded shield silhouette (from our logo SVG path, `ExtrudeGeometry` with bevel) using drei `MeshTransmissionMaterial` (thickness ~0.6, roughness ~0.15, chromatic aberration ~0.04, IOR ~1.4), lit by a dark studio `Environment` plus an accent-coloured rim light. Subtle `Float`.
  - *As built (P-T06):* to fit the 250 KB budget the scene deep-imports `MeshTransmissionMaterial`, bakes a procedural dark-studio environment (PMREM, no HDR file) instead of drei's `Environment`/`Lightformer`, and uses a small sine bob instead of `Float`. A few faint accent streaks inside the glass (`inclusions.ts`: ~60% accent, 0.022 thick, 0.3–0.7 long) give the transmission something to refract. They are kept fully inside the silhouette with a margin (unit-tested against the logo outline, so none shows outside the glass at any rotation) and never read as beams.
  - *Glass tuning (P-T14):* transmission `samples 4`, `resolution 384`, `roughness 0.08`, `anisotropicBlur 0.03`, `distortion 0.05` (no visible grain at the poster pose or across the spin). Studio lights are kept low at grazing angles (accent rim softbox 2, tall fill 3, accent point light 8, `envMapIntensity 1.4`) so the side walls stay dark and glassy through a full 360° turn instead of flashing flat white.
- Idle: Y rotation at 12°/s plus the gentle float. Pointer: normalised to the hero section's rect (not the window), up to 15° tilt plus up to ~0.12 units of x/y parallax toward the cursor, damping λ ≈ 8 (≈ 120 ms to settle). It eases back to neutral when the pointer leaves the hero or the window.
- Scroll: during the hero exit it rotates ~30° and moves back, handing off to the scroll story.
  - *One clock (PJA-T09):* `components/motion/scroll-clock.ts`. Lenis runs from `gsap.ticker`; right after `lenis.raf`, the same tick steps the poster motion and draws the scene (`Canvas frameloop="never"` + `advance()`), and all of them read the scroll value Lenis has just produced, not a stale `scroll` event value. Without Lenis (still loading) a plain rAF loop drives them and `window.scrollY` is used. Nothing is drawn while the hero is off-screen, and scene time advances in steps of at most 100 ms, so a pause never causes a jump.
- **Loading / handoff (no visible swap, never waits for `load`):** `load` waits for every subresource (analytics, preview toolbars, slow networks: 17 s was measured), so it is not used. The poster `<img>` is in the HTML. After hydration (first rAF, then `requestIdleCallback` with timeout ≤ 300 ms) the dynamic import (`ssr: false`) starts.
  - *Live poster:* on eligible desktops (≥ 1024 px, motion allowed, not low-power) the poster is never frozen: from first paint it gets the same gentle float (amplitude 0.07 units, 1.1 rad/s) and the same pointer tilt/parallax as the scene, as a CSS `perspective` + `translate` + `rotateX/rotateY` transform driven by a tiny rAF loop (no three.js). Mobile, reduced-motion and low-power posters stay static; the loop stops if the frame-rate guard falls back to the poster.
  - *Handoff:* the scene mounts at opacity 0 over the poster, pre-compiles its shaders (`gl.compileAsync`), renders warm-up frames, and reports ready after 10 consecutive frames under 20 ms. It reads the same motion state (tilt, parallax, float phase) as the poster, so its first frame equals the poster's current pose. The canvas then crossfades in over 400 ms (`cubic-bezier(0.22,1,0.36,1)`) and the 12°/s spin ramps in over ~800 ms after the crossfade. If the user already scrolled when it becomes ready, it starts at the current scroll pose (poster and canvas dissolve; no jump).
  - *Deadline:* if the scene is not ready 8 s after the import started, the (live) poster stays for this page view. The clock counts only time the hero is on-screen (paused while it is off-screen, so a takeover never happens while nobody is looking).
  - Poster asset: static pre-rendered `public/hero/shield-poster.avif` (capture it from the R3F scene with Playwright, ≤ 80 KB).
  - *Poster only* (never loads three.js) when any of: viewport < 1024 px, `prefers-reduced-motion`, `navigator.hardwareConcurrency <= 2` (**"low-power"**; 4-thread laptops such as the 2020 MacBook Air get the 3D scene), `saveData`, or no WebGL2.
  - *Runtime frame-rate guard:* once the scene is drawing, the average frame rate is measured over ~1.5 s after a ~1.5 s warm-up (long enough for the DPR step-down to settle) (the measurement restarts while the tab is hidden or the hero is off-screen). Below ~40 fps the canvas unmounts and the poster stays for the rest of the session (`sessionStorage` key `shield-force-poster`, so navigation doesn't retry).
  - *Debug:* `?shield=debug` logs the deciding rule and the measured fps to the console (no UI).
- Budget: the 3D chunk ≤ 250 KB gzipped, a steady 60 fps on a 2020 MacBook Air-class laptop. Transmission is kept cheap (samples 4, resolution 320, backside at 160). `dpr` starts at min(devicePixelRatio, 1.5) and steps down once to 1 if the average fps is under 55 over 1 s; the < 40 fps guard above remains the last resort.
  - *Debug additions:* `?shield=debug` also logs import→reveal time, shader warm-up duration, the dpr in use (and any step-down) and the 8 s deadline rule.

### 7.3 "Anatomy of a scam" (pinned scroll story)
A section pinned for ~300vh of scroll. The left side shows a phone mock (pure CSS/HTML, no image) with an SMS from a **fictional** brand. The phone is a generic modern smartphone drawn to the references `iphone-looks.jpg` and `imessage-view.jpg`: a thin metal rim with an edge sheen, a black bezel, a dynamic island, a status bar (time, signal, Wi-Fi, battery), and a messaging screen with a frosted round back button (`backdrop-filter` plus a hairline token border), a centred avatar with the name in a small frosted pill under it, a timestamp divider, an incoming bubble with a curved tail, and an input bar (plus button, pill field with mic, home indicator). All sizes are in `cqw`, so it scales as one object, and it uses tokens only. No real company's name, logo or app chrome. Never impersonate a real company:

> **ParcelGo:** Your parcel is on hold due to unpaid customs fee ($1.99). Pay within 2 hours or it will be returned: parcelgo-redelivery.help/pay

Scroll frames (each frame is a scrubbed GSAP timeline step):
1. The message appears (typewriter-fast, 0.6 s). The right side says "Looks routine, right?"
2. "**within 2 hours**" gets a highlight sweep (amber) + an annotation card: *Pressure to act fast*: "Scammers rush you so you don't stop to check."
3. "**$1.99**" highlights + card: *Small fee, big catch*: "A tiny payment is how they get your card details."
4. The link highlights; it splits apart to show `parcelgo-redelivery.help` vs `parcelgo.com` + card: *Look-alike link*: "Not the company's real website. Registered 3 days ago."
5. All cards collapse into a result card: the risk band animates to **HIGH RISK** (red), confidence High, plus 2 next steps.
6. Unpin; the CTA "Check something you received →".
- **Pin rule:** pin when the viewport is ≥ 1024 px wide AND ≥ 560 px tall AND motion is allowed (no taller gate: a 1366×768 laptop has about 632 px of viewport). The section pins just below the 64 px nav, the phone is sized from the viewport height and the cards/result stay compact, so every frame fits fully from 1024×560 to 1440×900 with nothing under the nav.
- Mobile / short viewports (< 1024 px wide or < 560 px tall): the same story but stacked (the phone mock on top, cards below), driven by simple in-view reveals (the message highlights draw in when the bubble scrolls into view), **no pinning**.
- Reduced motion: show the final annotated state statically.

### 7.4 In-app motion (checker and result)
- Analyzing state: a thin accent scan-line passes over the submitted content (1.2 s loop, max 3 loops), with the step labels "Reading message → Checking links → Weighing evidence". The steps are honest, driven by real progress events if streaming, otherwise timed.
- Result reveal: the risk band fades/slides in (300 ms), then flags stagger in (60 ms). The evidence highlights in the original text sweep in left→right (200 ms each).
- Nothing else animates. No parallax, no 3D, no Lenis in the app.

## 8. Landing page structure (top to bottom)

1. **Nav:** logo, Learn, How it works, Accuracy, "Check now" button (accent). Transparent, then `--bg` at 80% with backdrop-blur once scrolled.
2. **Hero:** eyebrow "AI scam checker · free"; display headline "Know a scam *before* it costs you."; sub "Paste a message, link or screenshot. ScamShield shows you the red flags, explains them, and tells you what to do next."; **the checker box itself** (textarea + upload button + "Check" button) as the main CTA; the shield to the right (desktop) / behind and above the input (mobile poster). Trust line under it: "No sign-up · We don't keep your screenshots".
3. **Anatomy of a scam:** §7.3.
4. **What you can check:** a bento grid of 5 tiles (Messages & emails, Links, Screenshots, Job offers, Investments), each with a tiny looping micro-demo (CSS/Motion, ≤ 3 s, pauses off-screen).
5. **How it works:** 3 columns: *Rules* that know scam patterns · *Link intelligence* (redirects, domain age, look-alikes, Google Safe Browsing) · *AI that must show its evidence*. Ends with "Built on public advisories from cybersecurity authorities and regulators" + region chips.
6. **Honest by design:** "We never say 'safe'." Explain the risk levels, the confidence, and that we never certify a company. Link to `/accuracy`.
7. **Privacy promise:** 3 short bullets + link to `/privacy`.
8. **Final CTA:** the big serif line "Got something suspicious?" + the checker button.
9. **Footer:** links, region selector, "Not a substitute for official advice; report to your local authorities", sources.

## 9. App screens

- **/check:** a single centred column (max 720 px). The input is a large `--surface-1` panel with mono placeholder text; drop zone; category chips; region picker (small, top-right of the panel). Sticky submit on mobile.
- **/result:**
  - **Risk band** at top: full-width panel tinted 8% with the risk colour, a big word (Geist Semibold 32 px) "High risk" + icon + confidence pill + a 1–2 sentence summary.
  - **Your content**, in mono, with evidence highlights (`--evidence-bg`, underline in the risk colour). Hovering or tapping a highlight scrolls to and pulses its flag card.
  - **Red flags:** cards ordered by severity; each has a title, why, and evidence chips.
  - **Claims** table (job/investment): status pill verified / unverifiable / suspicious.
  - **Link report** card(s).
  - **What to do now:** numbered steps; "Report it" with channels as tappable actions (tel:, sms:, wa.me, mailto:).
  - **"Was this right?"** thumbs + "Check something else".
- **/learn:** an editorial layout: serif article titles, Geist body, a sources box at the end of each article.
- **/admin:** a dense, functional Linear-style table UI; no decoration.

## 10. Components
Use **shadcn/ui** primitives (Radix) restyled to these tokens. Animated components from Aceternity UI / Magic UI / React Bits may be adapted **only** if restyled to our tokens and they fit §7; list each one used in the PR description. Icons: `lucide-react` at 1.5 px stroke, 18–20 px.

## 11. The anti-generic checklist (review every UI PR against it)
- [ ] No Inter, no default shadcn grey theme, no purple, no gradient blobs.
- [ ] No centred-hero + three-identical-feature-cards layout.
- [ ] No emoji as icons. No stock illustrations. No AI-generated people.
- [ ] Copy is specific ("asks for your one-time code"), never generic ("AI-powered protection for everyone").
- [ ] Risk colours only mean risk. The accent is used sparingly.
- [ ] Every animation has a purpose (explain, guide, or give feedback) and a reduced-motion fallback.
- [ ] Checked at 360 px wide, 768 px and 1440 px. Checked on throttled mobile.
- [ ] Screenshots of desktop + mobile attached to the PR.
