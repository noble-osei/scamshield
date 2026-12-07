import { describe, expect, it } from 'vitest';
import type { AiClaim } from '../types';
import {
  AI_UNVERIFIED_NOTE,
  CERTIFICATION,
  enforceAiClaim,
  MAX_CLAIMS,
  mergeClaims,
  type KindedClaim,
} from './enforce';

const official = new Set(['https://csa.gov.gh/cert-gh-alert45.php']);
const ai = (over: Partial<AiClaim> = {}): AiClaim => ({
  text: 'They promise a salary of GH₵3000.',
  status: 'unverifiable',
  note: 'We cannot check this.',
  ...over,
});
const det = (over: Partial<KindedClaim> = {}): KindedClaim => ({
  kind: 'pay-to-work',
  text: "You're asked to pay before starting work.",
  status: 'suspicious',
  note: '',
  ...over,
});

describe('enforceAiClaim', () => {
  it('(a) an AI "verified" becomes unverifiable with the fixed note, even with an official URL', () => {
    const out = enforceAiClaim(
      ai({
        status: 'verified',
        note: 'Matches the notice.',
        sourceUrl: 'https://csa.gov.gh/cert-gh-alert45.php',
      }),
      official,
    );
    expect(out).toMatchObject({
      status: 'unverifiable',
      note: AI_UNVERIFIED_NOTE,
      sourceUrl: 'https://csa.gov.gh/cert-gh-alert45.php',
    });
  });

  it.each([
    'legitimate',
    'licensed',
    'registered',
    'genuine',
    'safe',
    'approved',
    'authorised',
    'authorized',
    'Licensed',
  ])('(b) drops a claim whose text says %s, at any status', (word) => {
    for (const status of ['verified', 'unverifiable', 'suspicious'] as const)
      expect(
        enforceAiClaim(ai({ text: `XYZ Ltd is a ${word} company`, status }), official),
      ).toBeNull();
  });
  it('(b) also drops one with the word only in the note', () => {
    expect(enforceAiClaim(ai({ note: 'Looks like a registered firm.' }), official)).toBeNull();
  });
  it.each([
    'Acme is a legit company',
    'Acme is legit',
    'Acme is a verified company',
    'Acme is a verified business',
    'Acme is a verified organisation',
    'Acme is a verified employer',
    'Acme is verified',
    'this offer is guaranteed',
    'The offer is guaranteed safe',
    'The offer is guaranteed legit',
    'a trustworthy employer',
    'Acme looks Trustworthy',
  ])('(b) drops "%s" (certifies the organisation or offer)', (text) => {
    expect(enforceAiClaim(ai({ text }), official)).toBeNull();
    expect(enforceAiClaim(ai({ note: text }), official)).toBeNull();
  });
  it.each([
    'The company could not be verified.',
    'The employer is unverifiable.',
    'Acme is not verified by any official source.',
    'The message promises guaranteed returns.',
    'Guaranteed income is a common warning sign.',
    'They mention a legitimately busy week and a trust fund.',
  ])('(b) keeps "%s" (warning or note wording)', (text) => {
    expect(enforceAiClaim(ai({ text }), official)).not.toBeNull();
    expect(enforceAiClaim(ai({ note: text }), official)).not.toBeNull();
  });
  it('(b) the certification list alone lets the "scam sign" sentence through (the accusation rule (c) still drops it from an AI claim)', () => {
    expect(CERTIFICATION.test('Guaranteed income is a common scam sign.')).toBe(false);
    expect(
      enforceAiClaim(ai({ text: 'Guaranteed income is a common scam sign.' }), official),
    ).toBeNull();
  });
  it('(b) does not join the text and the note into one phrase', () => {
    const out = enforceAiClaim(
      ai({
        text: 'The sender could not be verified',
        note: 'Company details need independent checks.',
      }),
      official,
    );
    expect(out).not.toBeNull();
  });
  it('does not join the text and the note into an official-notice phrase', () => {
    const out = enforceAiClaim(
      ai({ text: 'The message names the SEC', note: 'Notices of this kind are rare.' }),
      official,
    );
    expect(out).not.toBeNull();
  });
  it('(b) matches whole words only', () => {
    expect(
      enforceAiClaim(ai({ text: 'They mention a safeguard and a licence fee.' }), official),
    ).not.toBeNull();
  });

  it.each(['scam', 'fraud', 'fraudulent', 'fake', 'ponzi', 'illegal', 'unlicensed', 'SCAM'])(
    '(c) drops a claim that says %s',
    (word) => {
      expect(enforceAiClaim(ai({ text: `XYZ is a ${word}` }), official)).toBeNull();
    },
  );
  it('(c) drops a harmless claim with the accusation only in its note', () => {
    expect(
      enforceAiClaim(
        ai({ text: 'XYZ Ltd promises quick money', note: 'XYZ is a scam.' }),
        official,
      ),
    ).toBeNull();
  });
  it.each([
    'scams',
    'scammer',
    'scammers',
    'scammed',
    'scamming',
    'frauds',
    'fraudster',
    'fraudulently',
    'fakes',
    'faked',
    'illegally',
  ])('(c) also drops the inflection %s', (word) => {
    expect(enforceAiClaim(ai({ text: `Acme Ltd are ${word}` }), official)).toBeNull();
    expect(enforceAiClaim(ai({ text: 'Fine offer', note: `Acme ${word}.` }), official)).toBeNull();
  });
  it('(c) whole words only: "scampi" is fine', () => {
    expect(
      enforceAiClaim(ai({ text: 'The offer mentions scampi dinners' }), official),
    ).not.toBeNull();
  });

  it('drops an AI claim of kind official-list, whatever its wording', () => {
    expect(
      enforceAiClaim(ai({ text: 'Acme was flagged somewhere', kind: 'official-list' }), official),
    ).toBeNull();
  });
  it.each([
    'XYZ appears in an SEC notice.',
    'The name is listed in a CSA alert.',
    'It was named in an official warning.',
    'The Securities and Exchange Commission published a list that includes it.',
    'See the official advisory.',
    'Acme appears in a warning from the Securities and Exchange Commission.',
    'It is on a notice from the Cyber Security Authority.',
  ])('drops an AI paraphrase of an official notice (kind other): %s', (text) => {
    expect(enforceAiClaim(ai({ text }), official)).toBeNull();
    expect(enforceAiClaim(ai({ text: 'Fine offer', note: text }), official)).toBeNull();
  });
  it('takes full issuer names from the region pack, in text and note', () => {
    const issuers = ['Bank of Ghana', 'Securities and Exchange Commission, Ghana'];
    for (const text of [
      'Acme appears in a warning from the Bank of Ghana.',
      'A notice issued by the Securities and Exchange Commission names it.',
    ]) {
      expect(enforceAiClaim(ai({ text }), official, issuers)).toBeNull();
      expect(enforceAiClaim(ai({ text: 'Fine offer', note: text }), official, issuers)).toBeNull();
    }
    // Without the issuer the "Bank of Ghana" case is ordinary wording the built-ins don't know.
    expect(
      enforceAiClaim(ai({ text: 'Acme appears in a warning from the Bank of Ghana.' }), official),
    ).not.toBeNull();
  });
  it('handles issuer names that end with punctuation, in text and note', () => {
    const issuers = ['Bank of Ghana (BoG)'];
    const text = 'Acme appears in a warning from the Bank of Ghana (BoG).';
    expect(enforceAiClaim(ai({ text }), official, issuers)).toBeNull();
    expect(enforceAiClaim(ai({ text: 'Fine offer', note: text }), official, issuers)).toBeNull();
    expect(
      enforceAiClaim(ai({ text: 'The Bank of Ghana (BoG) list includes it' }), official, issuers),
    ).toBeNull();
  });
  it('keeps matching whole words: "sec" does not match inside "secret"', () => {
    expect(
      enforceAiClaim(ai({ text: 'Acme keeps a secret list of customers.' }), official),
    ).not.toBeNull();
  });
  it('keeps ordinary AI claims that merely mention a list or a notice', () => {
    expect(
      enforceAiClaim(ai({ text: 'They send a price list on WhatsApp.' }), official),
    ).not.toBeNull();
    expect(
      enforceAiClaim(ai({ text: 'The message gives two days notice.' }), official),
    ).not.toBeNull();
  });
  it('(d) removes a source that is not an official region URL, keeps the claim', () => {
    const out = enforceAiClaim(ai({ sourceUrl: 'https://example.com/page' }), official);
    expect(out).not.toBeNull();
    expect(out).not.toHaveProperty('sourceUrl');
  });
  it('(d) keeps an official source (URL form is normalised)', () => {
    const out = enforceAiClaim(
      ai({ sourceUrl: 'https://CSA.gov.gh/cert-gh-alert45.php' }),
      official,
    );
    expect(out?.sourceUrl).toBeDefined();
  });

  it('defaults the kind to other and keeps a given kind', () => {
    expect(enforceAiClaim(ai(), official)?.kind).toBe('other');
    expect(enforceAiClaim(ai({ kind: 'returns' }), official)?.kind).toBe('returns');
  });
});

describe('mergeClaims', () => {
  it('puts deterministic claims first', () => {
    const out = mergeClaims([det()], [{ ...ai(), kind: 'other' }]);
    expect(out.map((c) => c.kind)).toEqual(['pay-to-work', 'other']);
  });
  it('drops an AI claim of a kind a deterministic claim already covers (a paraphrase)', () => {
    const out = mergeClaims(
      [det()],
      [{ ...ai({ text: 'The recruiters want money before you start.' }), kind: 'pay-to-work' }],
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.text).toContain("You're asked to pay");
  });
  it('drops an AI claim whose normalised text equals a deterministic one', () => {
    const out = mergeClaims(
      [det()],
      [{ ...ai({ text: "YOU'RE ASKED TO PAY before starting work" }), kind: 'other' }],
    );
    expect(out).toHaveLength(1);
  });
  it('dedupes two AI claims of kind other by normalised text only', () => {
    const a: KindedClaim = { ...ai({ text: 'Salary is GH₵3000!' }), kind: 'other' };
    const b: KindedClaim = { ...ai({ text: 'salary is GH₵3000' }), kind: 'other' };
    const c: KindedClaim = { ...ai({ text: 'Start date is Monday' }), kind: 'other' };
    expect(mergeClaims([], [a, b, c]).map((x) => x.text)).toEqual([
      'Salary is GH₵3000!',
      'Start date is Monday',
    ]);
  });
  it('(e) caps at 6, deterministic first', () => {
    const many = Array.from({ length: 8 }, (_, i): KindedClaim => ({
      ...ai({ text: `Claim number ${i}` }),
      kind: 'other',
    }));
    const out = mergeClaims([det(), det({ kind: 'returns', text: 'R' })], many);
    expect(out).toHaveLength(MAX_CLAIMS);
    expect(out.slice(0, 2).map((c) => c.kind)).toEqual(['pay-to-work', 'returns']);
  });
});
