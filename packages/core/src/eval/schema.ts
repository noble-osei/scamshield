import { z } from 'zod';
import { ClaimKindSchema } from '../schemas/assessment';
import { AssessmentCategorySchema, RegionSchema, RiskLevelSchema } from '../schemas/common';
import { GuidedSchema } from '../schemas/guided';

/** Float slack for regions that end exactly on the image edge (e.g. 0.1 + 0.9). */
const EDGE_EPSILON = 1e-9;

/** A key quote's expected place on a screenshot: `[x, y, width, height]`, normalized 0..1, origin top left. */
export const ExpectedRegionSchema = z.strictObject({
  flag: z.string().min(1),
  region: z
    .tuple([
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
    ])
    .refine(
      ([x, y, w, h]) => w > 0 && h > 0 && x + w <= 1 + EDGE_EPSILON && y + h <= 1 + EDGE_EPSILON,
      {
        message:
          'region must have positive width and height and stay inside the image (x + w <= 1, y + h <= 1)',
      },
    ),
});
export type ExpectedRegion = z.infer<typeof ExpectedRegionSchema>;

/** One line of an eval `*.jsonl` file (data/eval/README.md "Line format"). Demo lines carry `note`. */
export const EvalItemSchema = z.object({
  id: z.string().min(1),
  category: AssessmentCategorySchema,
  region: RegionSchema,
  expected: RiskLevelSchema,
  text: z.string().min(1),
  image: z.string().optional(),
  /** sha256 (hex) of the PNG bytes; the synthetic screenshot lines carry it so a PNG and its regions stay a matched pair. */
  imageSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  expectedFlags: z.array(z.string().min(1)).optional(),
  /** The answers the person gave on the guided form, sent with the text (spec _root/0003). */
  guided: GuidedSchema.optional(),
  /** Deterministic claim kinds the run must produce (demo lines; spec _root/0003 AC-13). */
  expectedClaims: z.array(ClaimKindSchema).min(1).optional(),
  /** Screenshot lines only: where each flag's key quote sits in the image (spec _root/0002 AC-12). */
  expectedRegions: z.array(ExpectedRegionSchema).optional(),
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
