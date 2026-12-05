import { describe, expect, it } from 'vitest';
import { normalizeText } from '../extract/normalize';
import { compilePhrase, findPhrase } from './keywords';

const find = (text: string, phrase: string) => findPhrase(normalizeText(text), phrase);

describe('keyword matching', () => {
  it('matches on word boundaries: pin ≠ spinning, tax ≠ taxi, refer ≠ reference', () => {
    expect(find('Send your pin now', 'pin')).toMatchObject({ quote: 'pin' });
    expect(find('Spinning wheels and shipping', 'pin')).toBeUndefined();
    expect(find('Pay your tax today', 'tax')).toBeDefined();
    expect(find('Book a taxi', 'tax')).toBeUndefined();
    expect(find('See the reference list', 'refer')).toBeUndefined();
    expect(find('Please refer a friend', 'refer')).toBeDefined();
  });

  it('is case-insensitive and applies NFKC', () => {
    expect(find('SEND YOUR OTP', 'otp')).toMatchObject({ quote: 'OTP' });
    expect(find('ＳＥＮＤ ＹＯＵＲ ＰＩＮ', 'pin')).toMatchObject({ quote: 'ＰＩＮ' });
  });

  it('maps spans back to the ORIGINAL text', () => {
    const original = '😀  Dear   Customer, ＰＩＮ needed';
    const n = normalizeText(original);
    const hit = findPhrase(n, 'dear customer');
    expect(hit).toBeDefined();
    expect(original.slice(hit!.start, hit!.end)).toBe(hit!.quote);
    expect(hit!.quote).toBe('Dear   Customer');
  });

  it('lets a space in a phrase match any whitespace run', () => {
    expect(find('act\n now', 'act now')).toBeDefined();
    expect(find('one   time code', 'one time code')).toBeDefined();
  });

  it('treats straight and curly apostrophes alike', () => {
    expect(find('Please don’t tell anyone', "don't tell")).toBeDefined();
    expect(find("Please don't tell anyone", 'don’t tell')).toBeDefined();
  });

  it('handles phrases that start or end with a symbol', () => {
    expect(find('Earn 40% weekly', '% weekly')).toBeDefined();
    expect(find('write to a@gmail.com now', '@gmail.com')).toBeDefined();
    expect(find('write to a@gmail.community', '@gmail.com')).toBeUndefined();
    expect(find('Earn $500 a day', 'earn $')).toBeDefined();
    expect(find('dial *170# now', 'dial *170#')).toBeDefined();
    expect(find('your 6-digit code', '6-digit code')).toBeDefined();
  });

  it('does not match inside a longer word on either side', () => {
    expect(find('Mazzumaland', 'mazzuma')).toBeUndefined();
    expect(find('Smart Gains', 'smart gain')).toBeUndefined();
    expect(find('Smart Gain!', 'smart gain')).toBeDefined();
  });

  it('returns null for an empty phrase and never throws on regex characters', () => {
    expect(compilePhrase('   ')).toBeNull();
    expect(() => find('a (b) [c] *d* +e', '(b) [c]')).not.toThrow();
    expect(find('a (b) [c] *d* +e', '(b) [c]')).toBeDefined();
  });
});
