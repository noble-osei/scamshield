# 0003. Guided mode and claims: job and investment answers, claim statuses, official sources

**Date**: 2026-12-06
**Status**: In Progress

## Summary

This spec decides how Phase 4 assesses opportunities. A person checking a job or an investment offer can answer a few optional questions. The answers travel as a typed `guided` object, separate from the message, and never mix into the quoted content. Core builds **claims** in two ways. Deterministic builders cover the cases the product rules care most about: a name on an official list, an organisation we can't confirm, being asked to pay for a job, guaranteed or very high returns. The AI adds any other claims it finds. Core then enforces the rules on every claim: an AI claim is never `verified`, an AI claim that certifies or accuses an organisation is dropped, and only official region pack URLs survive as sources. Official list claims use the issuer's wording ("named in an official warning by …"). Nothing ever certifies an organisation. `/result` shows a claims table and a "How to verify this yourself" panel, built from new `howToVerify` entries in the region pack.

Scope features: core 5 (guided claims), web 10 (guided input on the route), web 11 (guided forms), web 12 (claims table and verify panel).

## Context

Most of the plumbing exists:
- `Assessment.claims` with `ClaimSchema` (`text`, `status: verified | unverifiable | suspicious`, `note`, `sourceUrl?`).
- The AI prompt already asks for claims (`packages/core/src/ai/system-prompt.ts` step 3).
- `matchOfficialLists` turns names on the region pack's lists (`gh-sec-unlicensed`, `gh-csa-investment-aliases`) into `official-list` rule hits with source evidence, but only in investment context.

Missing pieces:
- There's no guided input. The route schema is strict and notes that `guided` is a later addition.
- Claims come only from the AI, so they vanish when the AI is down. Nothing checks a `verified` status, and nothing turns an official list match into a claim.
- There's no claims UI and no verify panel.

Demo samples: demo-2 (job: Armed Forces recruitment, pay GH₵350) and demo-5 (investment: "Ghstore Investment", 40% monthly guaranteed; "Ghstore" is on the CSA aliases list) must show claims with correct statuses and sources (plan, P4 "Done when").

Product rules (AGENTS.md, `docs/project.md` §3): never certify an organisation. Never call a named organisation a scam unless an official region pack source says so, and link it. `state-news` and `news` sources are "Reported by …", never official instructions.

## Requirements

**User stories**:
- As someone offered a job that asks for a fee, I want ScamShield to point out that real employers don't charge to hire, so that I don't pay.
- As someone offered an investment, I want to know if the scheme's name appears in an official warning, with the link, so that I can check it myself.
- As the product owner, I want no screen ever to say an organisation is legitimate, so that we never vouch for a scam.

**Acceptance criteria**:
- **AC-1**: `POST /api/analyze` (JSON and multipart) accepts an optional `guided` object. It's validated strictly per category (schema below). `guided` with `category` other than `job` or `investment`, a wrong type, an unknown field or a too long answer gets `400 invalid_input`. Requests without `guided` stay valid with the same input shape. Their claims still go through AC-7, so the claims returned can differ from before.
- **AC-2**: Every guided field is optional. An empty `guided` object (`{}`, no keys) counts as no `guided` at all: the route drops it before parsing, so it never reaches `GuidedSchema`. A non empty object must carry `kind` and pass the strict schema. Guided answers alone, with no message, link or image, are refused (`400 invalid_input`: "Paste the message or add a screenshot too.").
- **AC-3**: Guided answers are never part of the content: no text highlights, no quote verification against them and no offsets. They go to the AI in their own delimited, labelled data block ("The person's answers"), marked as the person's account, not the sender's.
- **AC-4**: The organisation answer, if given, is matched against the region pack's official lists like message text, with the list's `matchRule`. An `investment` category or guided form counts as investment context.
- **AC-5**: Deterministic claims (core, no AI needed):
  - (a) Each official list match gives a `suspicious` claim: text "A scheme using the name <matched name> was named in an official warning by <issuer>.", `sourceUrl` = the entry's source.
  - (b) An organisation named (guided answer or the AI's claim subject) with no official list match gives an `unverifiable` claim: "We couldn't confirm who is behind this offer." Its note points to the verify panel.
  - (c) Job with `askedToPay = yes`, or a confirmed upfront fee indicator, gives a `suspicious` claim: "You're asked to pay before starting work. Genuine employers don't charge you to get a job."
  - (d) Investment with a promised return of 10% or more per month, or any "guaranteed" return (guided answer or a confirmed returns indicator), gives a `suspicious` claim: "Promises of fixed or very high returns are a common sign of investment fraud."
- **AC-6**: AI claims are merged after the deterministic ones. The AI labels each claim with a `kind` from the same set as the deterministic ones (`official-list | organisation | pay-to-work | returns | other`, default `other`). An AI claim with the same kind as a deterministic claim, or whose normalised text matches one, is dropped. The deterministic one wins. Two AI claims of kind `other` are deduped by normalised text only.
- **AC-7**: Claim enforcement (core, after the merge):
  - (a) An AI claim is never `verified`. Core can't read the source page (it never fetches pages), so it can't check that the page supports the claim. An AI `verified` becomes `unverifiable`, with the note "We couldn't confirm this from an official source." No P4 claim is `verified`; the status stays in the schema for later phases.
  - (b) An AI claim whose `text` or `note` contains a certification word (Value sourcing) is dropped, whatever its status. Rewriting it could still leave a certification in the text. Deterministic claim copy is fixed by this spec and is exempt.
  - (c) An AI claim whose `text` or `note` contains an accusation word (`scam`, `fraud`, `fraudulent`, `fake`, `ponzi`, `illegal`, `unlicensed`, whole words, case insensitive) is dropped. Only deterministic claim (a) says a named scheme was in an official warning, in the issuer's terms and with its link.
  - (d) A `sourceUrl` that isn't an official region pack source URL (`sources`, `officialLists` entries or `reportTo`, each with `sourceType: 'official'`) is removed.
  - (e) Claims capped at 6, deterministic first.
- **AC-8**: With the AI unavailable, deterministic claims still appear.
- **AC-9**: `/check` shows the job form when "Job offer" is selected and the investment form when "Investment" is. Each has 3 to 5 short questions, all skippable, on a phone without horizontal scrolling. Answers go with the check (JSON or multipart). Switching category keeps the answers until submit, but only the selected category's answers are sent.
- **AC-10**: `/result` shows a "Claims" table when claims exist: claim text, status in words with an icon (not colour alone), note, and the source link when present. `news` and `state-news` sources say "Reported by <source>". Copy never says "safe", "legit", "verified company" or "guaranteed".
- **AC-11**: `/result` shows "How to verify this yourself" for job and investment checks. It lists the region pack's `howToVerify` entries for that category (official sources only, each linked), then a pointer to the `reportTo` channels shown under Report it (they are not listed again). With no entries it shows only the pointer, and it is hidden when there are no entries and no channels.
- **AC-12**: The region pack gains `howToVerify: { id, for: ('job' | 'investment')[], title, body, sourceUrl, sourceType: 'official' }[]`, validated by the catalog schema. Ghana gets at least one entry per category. Every URL is an official page that was checked live when it was added. If no official page exists for a category, the entry isn't added (no invented links).
- **AC-13**: The demo samples: demo-2 yields (c) and (b, "Armed Forces"). demo-5 yields (a, CSA, "Ghstore") and (d). Both stay `high`. `pnpm eval:dev --demo` checks the expected claim kinds (new optional `expectedClaims` on demo lines).

## Options considered

### Option 1: Typed `guided` object plus deterministic claim builders, then AI claims under enforcement (chosen)
**Pros**: the most important claims don't depend on the AI, which runs out of quota daily. Enforcement makes "never certify" a code guarantee, not a prompt hope. Answers stay out of the quoted content, so highlights stay honest.
**Cons**: more core code. The claim kinds are a fixed list that will need extending.

### Option 2: Append the answers to the message text
**Pros**: almost no new code, and the rules run on the answers for free.
**Cons**: highlights would point at text the sender never wrote. Quote verification would accept the person's own words as evidence against the sender. That breaks the "evidence comes from the input" contract.

### Option 3: AI only claims, as today
**Pros**: nothing new in core.
**Cons**: no claims when the AI is down, and certification can only be policed by the prompt. It fails the plan's "never" wording.

## Decision

**Chosen option**: Option 1.

**Implementation skills**: none beyond the repo's.

## Rationale

The plan's P4 promise is about claims people can trust even when the AI fails, and a hard "never certify" rule. Both need code, not prompt wording. Keeping answers in their own block protects the evidence contract the whole product rests on. Ten percent a month is far above any licensed product in Ghana and well below the 30 to 40% that typical schemes promise, so it flags real schemes without catching ordinary savings rates. Runner up for the threshold: 5% a month, rejected because some legitimate short term promotions quote figures near it.

## Feature design

**Data model sketch** (`packages/core/src/schemas/guided.ts`, exported, used by core and the route):

```ts
const Channel = z.enum(['whatsapp', 'sms', 'call', 'email', 'social', 'website', 'in-person', 'other']);
const YesNo = z.enum(['yes', 'no', 'unsure']);
export const JobGuidedSchema = z.strictObject({
  kind: z.literal('job'),
  contactChannel: Channel.optional(),
  askedToPay: YesNo.optional(),
  payAmount: z.string().trim().max(40).optional(),
  organisation: z.string().trim().max(100).optional(),
  promise: z.string().trim().max(200).optional(), // "what job or pay they promise"
});
export const InvestmentGuidedSchema = z.strictObject({
  kind: z.literal('investment'),
  contactChannel: Channel.optional(),
  deposit: z.string().trim().max(40).optional(),
  promisedReturn: z.string().trim().max(100).optional(), // free text, e.g. "40% monthly"
  organisation: z.string().trim().max(100).optional(),
  recruitBonus: YesNo.optional(),
});
export const GuidedSchema = z.discriminatedUnion('kind', [JobGuidedSchema, InvestmentGuidedSchema]);
```

`AnalyzeInput.guided?: Guided`, and `guided.kind` must equal `category`. `Claim` stays as is. Internally, claims carry a `kind` (`official-list | organisation | pay-to-work | returns | other`) used for dedupe and eval, not shown in the API. The AI output schema gains an optional `kind` on each claim with the same enum (default `other`). The route drops an empty `guided` object before parsing (AC-2). `RegionPack.howToVerify` is as in AC-12.

**API surface**: `POST /api/analyze` JSON gets `guided` as an object. Multipart gets `guided` as one JSON string field, parsed and validated the same way. No other routes.

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Returns test | monthly percent | every `NN%` in `promisedReturn` (or in the extracted percentages) converted to a monthly rate; the highest one counts, so a fee percentage before the return can't hide it ("5% fee, then 40% monthly" gives 40%). "per month", "monthly" or no period count as monthly. "per year" or "annual" divide by 12. "daily" multiplies by 30. Percentages may have a decimal part (`10.5%`). "guaranteed" counts on its own unless a negation (`not`, `no`, `never`, `isn't`, `without`) appears within the 3 words before it |
| Official sources | URL set | region pack `sources[]` with `sourceType: 'official'`, `officialLists[].entries[].sourceUrl`, and `reportTo[]` with `sourceType: 'official'` |
| Certification words | list | `legit`, `legitimate`, `licensed`, `registered`, `genuine`, `safe`, `approved`, `authori[sz]ed`, `trustworthy`, matched case insensitively as whole words in claim text; plus `verified` and `guaranteed` only when they certify: `is verified`, `verified company/business/organisation/employer`, `is guaranteed`, `guaranteed safe/legit/legitimate`. Bare "verified" and "guaranteed" stay allowed ("could not be verified", "promises guaranteed returns") |
| Verify panel | entries | `region.howToVerify` filtered by `for` including the category |
| Claim text and notes | copy | this spec (AC-5, AC-7) |

**Key invariants**: no claim says an organisation is legitimate, and no AI claim calls one a scam. Every `sourceUrl` on a claim is an official region source. Guided answers never become evidence quotes or highlights, and are never logged.

**Security model**: the answers are untrusted user text, delimited in the prompt like content. Same Arcjet guarded route, and length caps keep the prompt small.

**Configuration required**: none.

**Critical test scenarios**:
- `guided` with category `message` → 400.
- An unknown field → 400.
- Guided answers alone → 400.
- No guided → unchanged (AC-1, AC-2).
- The organisation "Ghstore" with category investment → (a) with the CSA source. The same name with category job → no official list claim (AC-4, AC-5a).
- `askedToPay: yes` → (c). "40% monthly" → (d). "8% per year" → no (d) (AC-5).
- AI claim `verified` with an official URL → unverifiable (AC-7a). AI claim "XYZ Ltd is a licensed company" at any status → dropped (AC-7b). AI claim "XYZ is a scam" → dropped (AC-7c). AI pay to work paraphrase labelled `pay-to-work` next to deterministic (c) → only (c) remains (AC-6). `guided: {}` → treated as absent (AC-2). `promisedReturn: "5% fee, then 40% monthly"` → (d) fires. `"10.5% monthly"` → (d) fires; `"9.5% monthly"` → no (d). `"target 2% annually, not guaranteed"` → no (d). AI claim with harmless text and "XYZ is a scam" in its note → dropped (AC-7c).
- AI down → deterministic claims present (AC-8).
- Demo-2 and demo-5 claim kinds (AC-13).

## Build plan

Tracer Bullet:

1. **Core guided claims** (core 5; lane A): `GuidedSchema`, `AnalyzeInput.guided`, the answers prompt block, organisation matching, the deterministic builders, merge and enforcement, `howToVerify` in the catalog schema plus Ghana entries (sourced live, official only), `expectedClaims` in the demo set and eval. (AC-3 to AC-8, AC-12, AC-13)
2. **Route** (web 10; lane C): JSON and multipart `guided` parse, validation, error copy, no logging. Depends on 1's schema export. (AC-1, AC-2)
3. **Guided forms** (web 11; lane B): the two forms on `/check`, plus submit wiring. Can start against the schema in this spec. (AC-9)
4. **Claims table and verify panel** (web 12; lane B): `/result` sections. Test with fixture assessments until 1 merges. (AC-10, AC-11)

## Consequences

**Positive**: claims survive AI outages. Certification is impossible by construction. Official warnings are linked with the issuer's wording.

**Negative / tradeoffs**: deterministic claim kinds are few and fixed. The returns parser is simple and will miss unusual phrasings (the AI still catches many).

**Neutral**: the claim `kind` is internal. It can be exposed later if the UI needs it.

## Follow-up

- `docs/project.md` §5 and §9: document `guided` and `howToVerify` (in steps 1 and 2).
- Spec _root/0004 (source link checker) covers `howToVerify` URLs too.
