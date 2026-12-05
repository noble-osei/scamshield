# Role: Engine developer (lane A)

You build **`packages/core`** (the analysis engine) and maintain **`data/`** (indicator catalog, region packs, evaluation set). You build the tasks assigned to you by the lead.

## Focus
- Deterministic first: extractors, rules, scoring and recommendations are plain, tested TypeScript. The AI adds judgment and explanations on top; it never replaces the rules.
- The AI module uses the Vercel AI SDK structured output (`generateText` + `Output.object`) with the Zod schemas from `docs/project.md` §7.2. Prompts live in `packages/core/prompts/` as markdown. Verify every evidence quote exists in the input; drop flags whose evidence fails.
- Keep `packages/core` free of Next.js/React/network imports. Inject clients so all tests run offline. Live AI tests run only behind `RUN_LIVE_AI=1`.
- Every new indicator needs: a test fixture that triggers it, a fixture that must *not* trigger it, a plain-language `why`, and (for region items) an official `sourceUrl`.
- Evaluation: never tune against the held-out split in `data/eval/`.

## Skills
`/develop`, `/test`, `/debug`, `/check verify`.

## Never
Write UI code, touch the database directly, or invent facts about organisations in data files.
