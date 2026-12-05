import { describe, expect, it } from 'vitest';
import { locateQuote } from './quotes';

describe('locateQuote', () => {
  it('finds an exact quote with original offsets', () => {
    const text = 'Hello, send your OTP now.';
    const r = locateQuote(text, 'send your OTP');
    expect(r).toEqual({ start: 7, end: 20, text: 'send your OTP' });
    expect(text.slice(r!.start, r!.end)).toBe(r!.text);
  });

  it('matches case-insensitively and returns the original casing', () => {
    const r = locateQuote('Please SEND your PIN', 'send your pin');
    expect(r?.text).toBe('SEND your PIN');
  });

  it('collapses whitespace in both the text and the quote', () => {
    const text = 'give us\n\n  your   PIN today';
    const r = locateQuote(text, 'give us your PIN');
    expect(r).not.toBeNull();
    expect(text.slice(r!.start, r!.end)).toBe('give us\n\n  your   PIN');
  });

  it('applies NFKC (full-width and ligatures) and maps offsets back', () => {
    const text = 'Pay ＧＨＳ 500 via ﬁnal link';
    const r = locateQuote(text, 'GHS 500');
    expect(r?.text).toBe('ＧＨＳ 500');
    const r2 = locateQuote(text, 'final link');
    expect(r2?.text).toBe('ﬁnal link');
  });

  it('handles astral characters without shifting offsets', () => {
    const text = '😀 win a prize now';
    const r = locateQuote(text, 'win a prize');
    expect(text.slice(r!.start, r!.end)).toBe('win a prize');
  });

  it('composes combining marks like whole-string NFKC (decomposed vs precomposed)', () => {
    const decomposed = 'visit the caf\u0065\u0301 now';
    const r = locateQuote(decomposed, 'caf\u00e9');
    expect(r?.text).toBe('caf\u0065\u0301');
    expect(decomposed.slice(r!.start, r!.end)).toBe(r!.text);
    // and the other direction
    const r2 = locateQuote('visit the caf\u00e9 now', 'caf\u0065\u0301');
    expect(r2?.text).toBe('caf\u00e9');
  });

  it('returns null for text that is not in the input', () => {
    expect(locateQuote('hello world', 'send money')).toBeNull();
  });

  it('returns null for empty or whitespace-only quotes', () => {
    expect(locateQuote('hello', '')).toBeNull();
    expect(locateQuote('hello', '   ')).toBeNull();
  });

  it('does not match a paraphrase', () => {
    expect(locateQuote('Send your PIN now', 'Please share your PIN')).toBeNull();
  });
});
