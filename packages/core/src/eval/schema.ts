import { z } from 'zod';
import { AssessmentCategorySchema, RegionSchema, RiskLevelSchema } from '../schemas/common';

/** One line of an eval `*.jsonl` file (data/eval/README.md "Line format"). Demo lines carry `note`. */
export const EvalItemSchema = z.object({
  id: z.string().min(1),
  category: AssessmentCategorySchema,
  region: RegionSchema,
  expected: RiskLevelSchema,
  text: z.string().min(1),
  image: z.string().optional(),
  expectedFlags: z.array(z.string().min(1)).optional(),
  source: z.string().optional(),
  basis: z.string().optional(),
  notes: z.string().optional(),
  note: z.string().optional(),
});
export type EvalItem = z.infer<typeof EvalItemSchema>;

/** Parses a JSONL body. Throws, naming the line number, on the first bad line or duplicate id. */
export function parseEvalJsonl(body: string, label = 'eval file'): EvalItem[] {
  const items: EvalItem[] = [];
  const seen = new Set<string>();
  body.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const where = `${label}:${index + 1}`;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new Error(`${where}: not valid JSON`);
    }
    const parsed = EvalItemSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`${where}: ${issue?.path.join('.') || '(line)'}: ${issue?.message}`);
    }
    if (seen.has(parsed.data.id)) throw new Error(`${where}: duplicate id "${parsed.data.id}"`);
    seen.add(parsed.data.id);
    items.push(parsed.data);
  });
  if (items.length === 0) throw new Error(`${label}: no items`);
  return items;
}
