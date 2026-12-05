import { describe, expect, it } from 'vitest';
import { FEATURES } from '../features';
import type { RuleHit } from '../types';
import { STRONG_FEATURES, hasStrongFeature, isStrongCritical } from './strength';

const hit = (over: Partial<RuleHit>): RuleHit => ({
  indicatorId: 'x',
  severity: 'critical',
  weight: 10,
  source: 'rule',
  evidence: [{ kind: 'text', quote: 'q', start: 0, end: 1 }],
  matchedKeywords: [],
  matchedFeatures: [],
  ...over,
});

describe('STRONG_FEATURES', () => {
  it('is exactly the three features from spec §5, all valid FEATURES', () => {
    expect([...STRONG_FEATURES].sort()).toEqual([
      'payment_request',
      'requests_secret_code',
      'safe_browsing_match',
    ]);
    for (const f of STRONG_FEATURES) expect(FEATURES).toContain(f);
  });
});

describe('isStrongCritical', () => {
  it('is strong with a strong feature, weak with keywords or context features only', () => {
    expect(isStrongCritical(hit({ matchedFeatures: ['requests_secret_code'] }))).toBe(true);
    expect(isStrongCritical(hit({ matchedFeatures: ['job_context', 'payment_request'] }))).toBe(
      true,
    );
    expect(isStrongCritical(hit({ matchedKeywords: ['password'] }))).toBe(false);
    expect(isStrongCritical(hit({ matchedFeatures: ['job_context'] }))).toBe(false);
    expect(isStrongCritical(hit({ matchedFeatures: ['claims_institution', 'deadline'] }))).toBe(
      false,
    );
  });

  it('only applies to critical hits', () => {
    expect(isStrongCritical(hit({ severity: 'high', matchedFeatures: ['payment_request'] }))).toBe(
      false,
    );
    expect(hasStrongFeature(hit({ severity: 'high', matchedFeatures: ['payment_request'] }))).toBe(
      true,
    );
  });

  it('treats an official-list match as strong', () => {
    expect(isStrongCritical(hit({ source: 'official-list' }))).toBe(true);
    expect(isStrongCritical(hit({ source: 'official-list', severity: 'high' }))).toBe(false);
  });
});
