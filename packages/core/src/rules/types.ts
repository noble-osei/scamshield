import type { Evidence } from '../schemas/assessment';
import type { LinkInfo } from '../schemas/assessment';
import type { AssessmentCategory, InputType } from '../schemas/common';

/** What the rule matcher needs to know about the submission. */
export interface RuleInput {
  /** The submitted text (or text read from a URL input). May be empty for an image-only input. */
  text: string;
  inputType: InputType;
  /** Unknown category means every indicator is eligible (spec §2). */
  category?: AssessmentCategory;
  /** URL-intel results; they drive the URL-reputation indicators. */
  links?: readonly LinkInfo[];
}

export type TextEvidenceLike = Extract<Evidence, { kind: 'text' }>;
