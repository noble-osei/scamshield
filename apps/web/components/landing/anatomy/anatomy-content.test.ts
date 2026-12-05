import { describe, expect, it } from 'vitest';
import { CARDS, LINK_FAKE, LINK_REAL, MESSAGE, MESSAGE_TEXT, RESULT } from './anatomy-content';

describe('anatomy content', () => {
  it('matches the §7.3 message and highlights the three evidence phrases verbatim', () => {
    expect(MESSAGE_TEXT).toBe(
      'ParcelGo: Your parcel is on hold due to unpaid customs fee ($1.99). Pay within 2 hours or it will be returned: parcelgo-redelivery.help/pay',
    );
    const marks = Object.fromEntries(MESSAGE.filter((s) => s.mark).map((s) => [s.mark, s.text]));
    expect(marks).toEqual({
      fee: '$1.99',
      time: 'within 2 hours',
      link: 'parcelgo-redelivery.help/pay',
    });
  });

  it('has one card per mark, each with evidence in the message', () => {
    expect(CARDS.map((c) => c.mark)).toEqual(['time', 'fee', 'link']);
    for (const c of CARDS) expect(MESSAGE.some((s) => s.mark === c.mark)).toBe(true);
  });

  it('the fake link domain is the one in the message and is not the real one', () => {
    expect(MESSAGE_TEXT).toContain(LINK_FAKE);
    expect(LINK_FAKE).not.toBe(LINK_REAL);
  });

  it('never uses forbidden certainty wording', () => {
    const all = JSON.stringify({ CARDS, RESULT }).toLowerCase();
    for (const w of ['safe', 'legit', 'verified company', 'guaranteed']) {
      expect(all).not.toContain(w);
    }
  });

  it('gives exactly two next steps', () => {
    expect(RESULT.steps).toHaveLength(2);
  });
});
