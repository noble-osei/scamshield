// A7 tuning: every keyword/negation change has a text that must trigger and one that must not.
// Texts are generic examples, not eval items.
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadCoreCatalog, loadRegionPack } from '../catalog/loaders';
import { extract } from '../extract';
import { matchRules } from './match';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const core = loadCoreCatalog(read('data/indicators/core.json'));
const gh = loadRegionPack(read('data/regions/gh.json'));
if (!core.ok || !gh.ok) throw new Error('shipped data does not validate');
const catalog = core.data;
const region = gh.data;

function hitIds(text: string, category?: 'message' | 'job' | 'investment' | 'link') {
  const features = extract(text, { brands: [...catalog.brands, ...region.brands] });
  return matchRules({ text, inputType: 'text', category }, features, catalog, region).map(
    (h) => h.indicatorId,
  );
}

describe('keyword negation (spec §2)', () => {
  it('ignores a keyword right after a negator', () => {
    expect(hitIds('Returns are not guaranteed above the auction rate.')).not.toContain(
      'guaranteed-high-returns',
    );
    expect(hitIds('Never share your OTP with anyone.')).not.toContain('credential-request');
  });
  it('still matches the same keyword when it is not negated', () => {
    expect(hitIds('Returns guaranteed every week, join today.')).toContain(
      'guaranteed-high-returns',
    );
  });
  it('a negator only reaches the keyword it directly precedes', () => {
    expect(hitIds('You cannot lose with guaranteed returns.')).toContain('guaranteed-high-returns');
    expect(hitIds('Returns are not really guaranteed.')).not.toContain('guaranteed-high-returns');
  });
  it('does not look back across punctuation', () => {
    expect(hitIds("Don't worry, guaranteed profit awaits.")).toContain('guaranteed-high-returns');
  });
});

describe('keywords added or removed in A7', () => {
  const cases: [string, string, string, string][] = [
    [
      'account-threat',
      'Pay now to avoid suspension of your service.',
      'The suspensions on this bike are great.',
      '',
    ],
    [
      'account-threat',
      'Please update your profile using the link below.',
      'Our profile page has a new look.',
      '',
    ],
    [
      'prize-or-refund-bait',
      'You are our lucky visitor today.',
      'Visitors are welcome on Friday.',
      '',
    ],
    ['prize-or-refund-bait', 'Claim your refund now.', 'I will refund you tomorrow, promise.', ''],
    [
      'guaranteed-high-returns',
      'Buy this token before it 100x.',
      'I have 100x more work today.',
      '',
    ],
    [
      'unsolicited-offer',
      'Hi, I saw your profile and have an idea.',
      'Your profile photo was updated.',
      '',
    ],
    [
      'too-good-to-be-true-offer',
      'Start with $500 on my platform today.',
      'I can teach you how to start a side business.',
      '',
    ],
  ];
  it.each(cases)('%s fires on its new phrase and not on a lookalike', (id, yes, no) => {
    expect(hitIds(yes)).toContain(id);
    expect(hitIds(no)).not.toContain(id);
  });

  it('gh-momo-fake-reversal needs a MoMo phrase, not any mention of MoMo', () => {
    expect(hitIds('I sent GHS 50 to your MoMo by accident.')).toContain('gh-momo-fake-reversal');
    expect(hitIds('Pay your bill with MoMo at the till.')).not.toContain('gh-momo-fake-reversal');
    expect(hitIds('Your MoMo balance is GHS 50.')).not.toContain('gh-momo-fake-reversal');
  });

  it('a plain mention of "password" is not a credential request; asking for it still is', () => {
    expect(hitIds('Reset your password using the link you requested.')).not.toContain(
      'credential-request',
    );
    expect(hitIds('Please send me your password now.')).toContain('credential-request');
  });

  it('"bank" alone is not authority impersonation; "security team" still is', () => {
    expect(hitIds('Treasury Bills are sold through your bank.')).not.toContain(
      'authority-impersonation',
    );
    expect(hitIds('This is the security team, call us back.')).toContain('authority-impersonation');
  });

  it('a recruitment notice is not a fee scam unless money is requested', () => {
    expect(
      hitIds('The Armed Forces recruitment portal is open. Do not pay anybody.', 'job'),
    ).not.toContain('gh-security-recruitment-fee');
    expect(
      hitIds('Armed Forces recruitment: pay GHS 350 for your medical to 0241234567.', 'job'),
    ).toContain('gh-security-recruitment-fee');
  });
});
