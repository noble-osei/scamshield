import type { Evidence } from '../schemas/assessment';
import type { OfficialList, OfficialListEntry } from '../schemas/catalog';
import type { NormalizedText } from '../extract/normalize';
import type { RuleHit } from '../types';
import { findPhrase } from './keywords';

/** The entries of a list that are named in the text, with the evidence for each. */
export interface OfficialListMatch {
  entry: OfficialListEntry;
  /** The name or alias that matched. */
  matchedName: string;
  evidence: Evidence[];
}

/** The entries of one list that are named in the text (the caller applies `matchRule`). */
export function matchListEntries(n: NormalizedText, list: OfficialList): OfficialListMatch[] {
  const out: OfficialListMatch[] = [];
  for (const entry of list.entries) {
    for (const name of [entry.name, ...(entry.aliases ?? [])]) {
      const found = findPhrase(n, name);
      if (!found) continue;
      out.push({
        entry,
        matchedName: name,
        evidence: [
          found,
          {
            kind: 'url',
            url: entry.sourceUrl,
            part: 'reputation',
            detail: `Named in an official notice by ${list.issuer}`,
          },
        ],
      });
      break; // one match per entry is enough
    }
  }
  return out;
}

/**
 * Official-list hits. A list only applies in the context its `matchRule` allows
 * (`investment-context-only`: category is investment, or an investment indicator/feature hit).
 * Name matching is case-insensitive, whole-phrase and word-bounded; there is no fuzzy matching.
 */
export function matchOfficialLists(
  n: NormalizedText,
  lists: readonly OfficialList[],
  context: { investment: boolean },
  weightOf: (severity: OfficialList['severity']) => number,
): RuleHit[] {
  const hits: RuleHit[] = [];
  for (const list of lists) {
    if (list.matchRule === 'investment-context-only' && !context.investment) continue;
    const matches = matchListEntries(n, list);
    if (matches.length === 0) continue;
    hits.push({
      indicatorId: list.id,
      severity: list.severity,
      weight: weightOf(list.severity),
      source: 'official-list',
      evidence: matches.flatMap((m) => m.evidence),
      matchedKeywords: matches.map((m) => m.matchedName),
      matchedFeatures: [],
    });
  }
  return hits;
}

/**
 * Wording for an official-list flag. It says a name "was named in an official notice by <issuer>",
 * never that the organisation "is a scam" (AGENTS.md product rule).
 */
export function officialListWording(
  list: Pick<OfficialList, 'issuer'>,
  names: readonly string[],
): { title: string; why: string } {
  const quoted = names.map((n) => `“${n}”`).join(', ');
  return {
    title: `Name appears in an official notice by ${list.issuer}`,
    why: `A scheme using the name ${quoted} was named in an official notice by ${list.issuer}. Names can be misused by unrelated businesses, so check the notice linked below.`,
  };
}
