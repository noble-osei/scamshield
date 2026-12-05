import { z } from 'zod';
import { locateQuote } from './ai/quotes';
import { extract } from './extract';
import { checkDomain, hostForCheck, parseFinalHost } from './links';
import { recommend } from './recommend';
import { matchRules, officialListWording } from './rules';
import { buildSupersedesMap } from './rules/supersedes';
import {
  AssessmentSchema,
  type Assessment,
  type Evidence,
  type Flag,
  type LinkInfo,
} from './schemas/assessment';
import type { CoreCatalog, RegionPack } from './schemas/catalog';
import { AssessmentCategorySchema, type InputType, type RiskLevel } from './schemas/common';
import { score } from './score';
import type { AiReview, AnalyzeDeps, LinkNetworkInfo, RuleHit } from './types';
import { formatRulesVersion } from './version';

/** Engine version reported in `engine.version`. */
export const ENGINE_VERSION = '0.0.0';

export const LOW_RISK_LINE = "No strong warning signs found. That isn't a guarantee.";

export const AnalyzeInputSchema = z
  .strictObject({
    text: z.string().optional(),
    /** A submitted link. It is analyzed as text and never fetched (AGENTS.md). */
    url: z.string().optional(),
    image: z
      .strictObject({ mimeType: z.string().min(1), data: z.instanceof(Uint8Array) })
      .optional(),
    category: AssessmentCategorySchema.optional(),
  })
  .refine((i) => Boolean(i.text?.trim() || i.url?.trim() || i.image), {
    message: 'provide text, a url or an image',
  });
export type AnalyzeInput = z.infer<typeof AnalyzeInputSchema>;

function inputTypeOf(input: AnalyzeInput, text: string): InputType {
  if (input.image) return text ? 'mixed' : 'image';
  return input.url?.trim() && !input.text?.trim() ? 'url' : 'text';
}

/**
 * One LinkInfo per link: the pure address checks (`checkDomain`, always run, offline) on the input
 * host and on the final host after redirects, merged with whatever the network told us. Without
 * network facts the link has no age and Safe Browsing is `unavailable`.
 */
function buildLinks(
  urls: readonly { href: string; host: string }[],
  network: readonly LinkNetworkInfo[],
  catalog: CoreCatalog,
  region: RegionPack | undefined,
): LinkInfo[] {
  const brands = [...catalog.brands, ...(region?.brands ?? [])];
  return urls.map((u): LinkInfo => {
    const net = network.find((n) => n.input === u.href);
    // The host a browser would open, not the extractor's string split; the extractor's host only
    // when the link will not parse.
    const host = hostForCheck(u.href, u.host);
    const input = checkDomain(host, brands, catalog.shorteners);
    const finalHost = net?.finalUrl ? parseFinalHost(net.finalUrl) : undefined;
    const final =
      finalHost && finalHost !== host
        ? checkDomain(finalHost, brands, catalog.shorteners)
        : undefined;
    const lookalikeOf = input.lookalikeOf ?? final?.lookalikeOf;
    return {
      input: u.href,
      ...(net?.finalUrl ? { finalUrl: net.finalUrl } : {}),
      hops: net?.hops ?? 0,
      domain: host,
      ...(net?.domainAgeDays !== undefined ? { domainAgeDays: net.domainAgeDays } : {}),
      ...(lookalikeOf ? { lookalikeOf } : {}),
      shortener: input.shortener,
      safeBrowsing: net?.safeBrowsing ?? 'unavailable',
    };
  });
}

const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;

function hitToFlag(hit: RuleHit, catalog: CoreCatalog, deps: AnalyzeDeps): Flag | null {
  const indicator = [...catalog.indicators, ...(deps.region?.indicators ?? [])].find(
    (i) => i.id === hit.indicatorId,
  );
  if (indicator) {
    return {
      indicatorId: indicator.id,
      title: indicator.name,
      why: indicator.why,
      severity: hit.severity,
      source: hit.source,
      evidence: hit.evidence,
    };
  }
  const list = deps.region?.officialLists.find((l) => l.id === hit.indicatorId);
  if (list) {
    const wording = officialListWording(list, hit.matchedKeywords);
    return {
      indicatorId: list.id,
      ...wording,
      severity: hit.severity,
      source: 'official-list',
      evidence: hit.evidence,
    };
  }
  return null;
}

/**
 * Turns the AI's extra flags into Assessment flags with evidence located in the submitted text.
 * Flags whose quote can't be located are dropped, and the returned review has them removed too, so
 * `score()` never sees (and can't raise the band on) a flag we don't show.
 */
function verifyAiFlags(
  review: AiReview | undefined,
  text: string,
): { review: AiReview | undefined; flags: Flag[] } {
  if (!review) return { review, flags: [] };
  const flags: Flag[] = [];
  const kept: AiReview['extraFlags'] = [];
  for (const f of review.extraFlags) {
    const evidence: Evidence[] = [];
    for (const quote of f.quotes) {
      const at = locateQuote(text, quote);
      if (at) evidence.push({ kind: 'text', quote: at.text, start: at.start, end: at.end });
    }
    if (evidence.length === 0) continue;
    kept.push(f);
    flags.push({
      indicatorId: `ai:${f.slug}`,
      title: f.title,
      why: f.why,
      severity: f.severity,
      source: 'ai',
      evidence,
    });
  }
  return { review: { ...review, extraFlags: kept }, flags };
}

function firstStart(flag: Flag): number {
  const e = flag.evidence.find((x) => x.kind === 'text');
  return e && e.kind === 'text' ? e.start : Number.MAX_SAFE_INTEGER;
}

/** Plain-language summary for rules-only results, or when the AI gives none (≤ 2 sentences). */
function ruleSummary(risk: RiskLevel, flags: readonly Flag[]): string {
  if (risk === 'low') return LOW_RISK_LINE;
  const titles = flags
    .slice(0, 3)
    .map((f) => f.title)
    .join('; ');
  return risk === 'high'
    ? `This shows strong warning signs: ${titles}. Don't act on it until you've checked through an official channel.`
    : `This shows some warning signs: ${titles}. Check through an official channel before you act on it.`;
}

/**
 * The orchestrator (docs/specs/p1-engine.md §1): extract → URL intel → rules → AI → score →
 * flags/recommendations → validated Assessment.
 *
 * Never throws for AI or URL-intel trouble: a missing or failing AI gives a degraded result
 * (rules + URL intel, `confidence: 'low'`, `engine.degraded: true`); a missing or failing URL intel
 * gives `safeBrowsing: 'unavailable'`. It throws only for invalid input, or if it ever builds an
 * Assessment that fails its own schema (a bug).
 */
export async function analyze(rawInput: AnalyzeInput, deps: AnalyzeDeps): Promise<Assessment> {
  const started = performance.now();
  const input = AnalyzeInputSchema.parse(rawInput);
  const { catalog, region } = deps;

  // Not trimmed: evidence offsets must index the submitted text (whitespace-only parts are skipped).
  const text = [input.text, input.url].filter((p) => p?.trim()).join('\n');
  const inputType = inputTypeOf(input, text);
  const features = extract(text, { brands: [...catalog.brands, ...(region?.brands ?? [])] });

  const toInspect = features.urls.filter((u) => features.urlsToAnalyze.includes(u.href));
  const unique = [...new Map(toInspect.map((u) => [u.href, u])).values()];
  let network: LinkNetworkInfo[] = [];
  if (deps.urlIntel && features.urlsToAnalyze.length > 0) {
    try {
      network = await deps.urlIntel.inspect(features.urlsToAnalyze);
    } catch {
      /* keep the offline address checks */
    }
  }
  const links = buildLinks(unique, network, catalog, region);

  const hits = matchRules(
    { text, inputType, category: input.category, links },
    features,
    catalog,
    region,
  );

  let review: AiReview | undefined;
  if (deps.ai) {
    try {
      review = await deps.ai.assess({
        text: text || undefined,
        image: input.image,
        inputType,
        category: input.category,
        region: region?.code ?? 'global',
        regionSummary: region?.summary,
        ruleHits: hits,
        links,
      });
    } catch {
      review = undefined;
    }
  }
  const degraded = review === undefined;
  const verified = verifyAiFlags(review, text);

  const result = score(
    hits,
    {
      aiReview: verified.review,
      text: text || undefined,
      textLength: text ? text.length : undefined,
      degraded,
      supersedes: buildSupersedesMap(region),
    },
    catalog.scoring,
  );

  const flags = [
    ...result.confirmed.flatMap((h) => hitToFlag(h, catalog, deps) ?? []),
    ...verified.flags,
  ].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || firstStart(a) - firstStart(b),
  );

  const { recommendations, reportTo } = recommend(
    result.confirmed,
    input.category,
    catalog,
    region,
  );

  let summary = review?.summary.trim() || ruleSummary(result.risk, flags);
  if (result.risk === 'low' && !summary.includes(LOW_RISK_LINE))
    summary = `${summary} ${LOW_RISK_LINE}`;

  const unverified: string[] = [];
  if (links.some((l) => l.safeBrowsing === 'unavailable')) {
    unverified.push('We could not check the links against a reputation service.');
  }
  if (links.some((l) => l.domainAgeDays === undefined)) {
    unverified.push('We could not tell how old the linked websites are.');
  }
  if (degraded) unverified.push('The AI review was not available, so only automatic checks ran.');

  const now = deps.now?.() ?? new Date();
  return AssessmentSchema.parse({
    id: deps.id?.() ?? globalThis.crypto.randomUUID(),
    createdAt: now.toISOString(),
    inputType,
    ...(input.category ? { category: input.category } : {}),
    region: region?.code ?? 'global',
    risk: result.risk,
    confidence: result.confidence,
    summary,
    flags,
    ...(review && review.claims.length > 0 ? { claims: review.claims } : {}),
    unverified,
    links,
    recommendations,
    reportTo,
    engine: {
      version: ENGINE_VERSION,
      rulesVersion: formatRulesVersion(catalog.version, region),
      latencyMs: Math.max(0, Math.round(performance.now() - started)),
      degraded,
    },
  });
}
