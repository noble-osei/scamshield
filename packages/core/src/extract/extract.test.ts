import { describe, expect, it } from 'vitest';
import { extract, normalizeText, splitSentences, toOriginalSpan } from './index';
import type { Features } from '../types';

const brands = [
  { name: 'PayPal', domains: ['paypal.com'] },
  { name: 'Meta / Facebook', domains: ['facebook.com', 'meta.com'] },
  { name: 'MTN Ghana', domains: ['mtn.com.gh'] },
];

const has = (f: Features, feature: string) => f.features.includes(feature as never);
const texts = (items: Array<{ text: string }>) => items.map((i) => i.text);

/** Every extracted item must point back into the original text. */
function allItems(f: Features) {
  return [
    ...f.urls,
    ...f.phones,
    ...f.emails,
    ...f.money,
    ...f.percentages,
    ...f.deadlines,
    ...f.orgs,
    ...f.featureHits,
  ];
}
function expectOffsetsIndexOriginal(original: string, f: Features) {
  for (const item of allItems(f)) {
    expect(original.slice(item.start, item.end), JSON.stringify(item)).toBe(item.text);
  }
}

describe('extract: URLs', () => {
  it('finds scheme URLs and drops trailing punctuation', () => {
    const t =
      'Visit https://example.com/pay?x=1, then (https://a.example/b). Done: https://c.example!';
    const f = extract(t);
    expect(texts(f.urls)).toEqual([
      'https://example.com/pay?x=1',
      'https://a.example/b',
      'https://c.example',
    ]);
  });

  it('finds bare domains with a path (no scheme)', () => {
    const f = extract(
      'ParcelGo: pay $1.99 redelivery fee within 2 hours: parcelgo-redelivery.help/pay',
    );
    expect(f.urls).toHaveLength(1);
    expect(f.urls[0]).toMatchObject({
      text: 'parcelgo-redelivery.help/pay',
      host: 'parcelgo-redelivery.help',
      href: 'https://parcelgo-redelivery.help/pay',
      hasScheme: false,
    });
  });

  it('handles a bare domain at the end of a sentence', () => {
    const f = extract('The portal is now open at apply.mil.gh. Recruitment is free.');
    expect(texts(f.urls)).toEqual(['apply.mil.gh']);
  });

  it('does not treat abbreviations, names or emails as URLs', () => {
    const f = extract(
      'See e.g. Mr.Smith or v1.2.3 and write to kofi.mensah@gmail.com for details.',
    );
    expect(f.urls).toEqual([]);
    expect(texts(f.emails)).toEqual(['kofi.mensah@gmail.com']);
  });

  it('reports the real host, ignoring a user-info trick and www', () => {
    const f = extract('Go to https://paypal.com@evil.example/login or www.Example.com/x');
    expect(f.urls.map((u) => u.host)).toEqual(['evil.example', 'example.com']);
  });

  it('builds href and host from a normalized value but keeps the original as evidence', () => {
    const t = 'Open ｈｔｔｐｓ://example.com/Pay now';
    const f = extract(t);
    expect(f.urls).toHaveLength(1);
    expect(f.urls[0]).toMatchObject({
      text: 'ｈｔｔｐｓ://example.com/Pay',
      href: 'https://example.com/Pay',
      host: 'example.com',
      hasScheme: true,
    });
    expect(f.urlsToAnalyze).toEqual(['https://example.com/Pay']);
    const bare = extract('go to ｅｘａｍｐｌｅ.ｃｏｍ/Pay');
    expect(bare.urls[0]).toMatchObject({
      href: 'https://example.com/Pay',
      host: 'example.com',
      hasScheme: false,
    });
  });

  it('analyses at most 5 distinct URLs', () => {
    const t =
      Array.from({ length: 7 }, (_, i) => `https://s${i}.example/x`).join(' ') +
      ' https://s0.example/x';
    const f = extract(t);
    expect(f.urls).toHaveLength(8);
    expect(f.urlsToAnalyze).toHaveLength(5);
    expect(new Set(f.urlsToAnalyze).size).toBe(5);
  });
});

describe('extract: phones and emails', () => {
  it('finds Ghana local, +233, international and masked numbers', () => {
    const f = extract(
      'Call 024 123 4567 or +233 24 123 4567 or +44 20 7946 0958. Send to 0559XXXXXX.',
    );
    expect(f.phones.map((p) => [p.kind, p.value])).toEqual([
      ['ghana-local', '+233241234567'],
      ['ghana-intl', '+233241234567'],
      ['international', '+442079460958'],
      ['masked', '0559xxxxxx'],
    ]);
  });

  it('does not mistake IDs, amounts or dates for phone numbers', () => {
    const f = extract(
      'Transaction ID: 3829104, balance GHS 462.10 on 03-12-2026 ref 123456789012345678',
    );
    expect(f.phones).toEqual([]);
  });

  it('flags free email providers', () => {
    const f = extract('Email hr.globalstaffing@gmail.com or jobs@acme-corp.com.');
    expect(f.emails.map((e) => [e.text, e.domain, e.freeProvider])).toEqual([
      ['hr.globalstaffing@gmail.com', 'gmail.com', true],
      ['jobs@acme-corp.com', 'acme-corp.com', false],
    ]);
  });
});

describe('extract: money and percentages', () => {
  it('parses currencies, commas and cedi words', () => {
    const f = extract('GH₵350, GHS 2,300.00, $1,299.50, ₦5,000, £20, €15, 300 cedis, USD 45/hr');
    expect(f.money.map((m) => [m.currency, m.amount])).toEqual([
      ['GHS', 350],
      ['GHS', 2300],
      ['USD', 1299.5],
      ['NGN', 5000],
      ['GBP', 20],
      ['EUR', 15],
      ['GHS', 300],
      ['USD', 45],
    ]);
  });

  it('does not read plain numbers or units as money', () => {
    const f = extract('Your 5GB bundle, order #4821, 3 friends, level 2');
    expect(f.money).toEqual([]);
  });

  it('keeps the trailing full stop out of an amount', () => {
    const f = extract('You owe GHS 2,300. Pay today.');
    expect(f.money[0]).toMatchObject({ text: 'GHS 2,300', amount: 2300 });
  });

  it('extracts percentages with a period or a timeframe', () => {
    const f = extract(
      'Earn 40% monthly. Get 3% every day. Turn 300% in two weeks. Also 90% off today.',
    );
    expect(f.percentages.map((p) => [p.value, p.period, p.timeframeDays])).toEqual([
      [40, 'month', undefined],
      [3, 'day', undefined],
      [300, undefined, 14],
      [90, undefined, undefined],
    ]);
  });
});

describe('extract: percentage context', () => {
  it('does not carry a period from an earlier sentence', () => {
    const f = extract('Earn 2% monthly. 90% off.');
    expect(f.percentages.map((p) => [p.value, p.period])).toEqual([
      [2, 'month'],
      [90, undefined],
    ]);
    expect(has(f, 'high_return_percentage')).toBe(false);
  });

  it('still reads a period that precedes the percentage in the same sentence', () => {
    const f = extract('Monthly 8% returns, guaranteed');
    expect(f.percentages[0]).toMatchObject({ value: 8, period: 'month' });
    expect(has(f, 'high_return_percentage')).toBe(true);
  });
});

describe('extract: deadlines', () => {
  it('finds short windows, named days and urgency phrases', () => {
    const f = extract('Pay within 2 hours. Reply before Friday. Today only! Final notice.');
    expect(f.deadlines.map((d) => [d.kind, d.text.toLowerCase()])).toEqual([
      ['window', 'within 2 hours'],
      ['date', 'before friday'],
      ['urgency', 'today only'],
      ['urgency', 'final notice'],
    ]);
    expect(f.deadlines[0]?.seconds).toBe(7200);
  });

  it('does not treat delivery estimates or long windows as time pressure', () => {
    const f = extract(
      'Delivered within 2-3 working days. Refunds within 7 days. Apply by 31 December.',
    );
    expect(f.deadlines).toEqual([]);
    expect(has(f, 'deadline')).toBe(false);
  });

  it('rejects the end of a range in "N hours left"', () => {
    expect(extract('Offer ends: 2-3 hours left').deadlines).toEqual([]);
    expect(extract('Offer ends: 2 - 3 hours left').deadlines).toEqual([]);
    const f = extract('Only 3 hours left');
    expect(f.deadlines.map((d) => [d.text, d.seconds])).toEqual([['3 hours left', 10_800]]);
  });

  it('understands number words', () => {
    const f = extract('You must reply within twenty four hours');
    expect(f.deadlines[0]?.seconds).toBe(86_400);
  });
});

describe('extract: organisations', () => {
  it('matches catalog brands case-insensitively and by domain label', () => {
    const f = extract('Your PAYPAL account and paypal login. Also Facebook and MTN.', { brands });
    const found = f.orgs.filter((o) => o.kind === 'brand').map((o) => [o.text, o.brand]);
    expect(found).toEqual([
      ['PAYPAL', 'PayPal'],
      ['paypal', 'PayPal'],
      ['Facebook', 'Meta / Facebook'],
      ['MTN', 'MTN Ghana'],
    ]);
  });

  it('derives the alias from the domain label for any TLD', () => {
    const more = [
      { name: 'Acme Payments', domains: ['acme.io'] },
      { name: 'Beta Corp', domains: ['betaco.com.gh'] },
      { name: 'Gamma', domains: ['gammaline.co.uk'] },
      { name: 'Delta Forces', domains: ['deltaforces.mil.gh'] },
    ];
    const f = extract('Acme and betaco and GammaLine and DeltaForces', { brands: more });
    expect(f.orgs.filter((o) => o.kind === 'brand').map((o) => [o.text, o.brand])).toEqual([
      ['Acme', 'Acme Payments'],
      ['betaco', 'Beta Corp'],
      ['GammaLine', 'Gamma'],
      ['DeltaForces', 'Delta Forces'],
    ]);
  });

  it('does not report a brand inside a URL or email', () => {
    const f = extract('Open https://paypal.com/x or mail help@paypal.com', { brands });
    expect(f.orgs).toEqual([]);
  });

  it('finds a sender label and capitalized name sequences', () => {
    const f = extract('Police Cybercrime Unit: Hello Kofi, contact Ghana Armed Forces now.');
    expect(f.orgs.map((o) => [o.kind, o.text])).toEqual([
      ['sender', 'Police Cybercrime Unit'],
      ['proper-noun', 'Ghana Armed Forces'],
    ]);
  });

  it('keeps currency codes and leading greetings out of names', () => {
    const f = extract('Earn GHS 300 today. Hello Ama, Recharge GHS 200 now.');
    expect(f.orgs).toEqual([]);
  });
});

describe('extract: secret code requests', () => {
  it.each([
    'Reply with the 6-digit code we just sent you.',
    'Please enter your PIN to receive the money.',
    'Give us the 9-digit code so we can fix it.',
    'SEND YOUR OTP NOW',
    'I sent you a 6 digit code by mistake. Please forward it to me.',
    'Send photos of the codes to claim your prize.',
    'Do not forget to send your OTP to confirm.',
    "Don't fail to enter your PIN.",
  ])('flags: %s', (t) => {
    expect(has(extract(t), 'requests_secret_code')).toBe(true);
  });

  it.each([
    'Your verification code is 482913. Do not share it with anyone.',
    'Never share your OTP or PIN with anyone.',
    "We're spinning up your new account. Shipping starts Monday.",
    'Reset your password using the link in the email you requested.',
    'Reply C to confirm your appointment.',
  ])('does not flag: %s', (t) => {
    expect(has(extract(t), 'requests_secret_code')).toBe(false);
  });

  it('does not match "pin" inside other words', () => {
    expect(has(extract('Spinning, shipping and pinching are fun.'), 'requests_secret_code')).toBe(
      false,
    );
    expect(has(extract('Send me your pin'), 'requests_secret_code')).toBe(true);
  });
});

describe('extract: payment requests', () => {
  it.each([
    'Pay GH₵350 for your medical and uniform.',
    'Recharge GHS 200 to activate your account.',
    'Please send me GHS 800 on this new number.',
    'Pay a fine of $500 in gift cards.',
    'Deposit USDT and earn 3% every day.',
    'Kindly send it back to this number.',
    'Join now. Minimum GHS 500.',
    'Do not forget to pay GHS 200 today.',
  ])('flags: %s', (t) => {
    expect(has(extract(t), 'payment_request')).toBe(true);
  });

  it.each([
    'Do not pay anybody for forms or placement.',
    'We never ask candidates for payment.',
    'Your account was debited GHS 200.00 at the ATM.',
    'Track your order in the app.',
  ])('does not flag: %s', (t) => {
    expect(has(extract(t), 'payment_request')).toBe(false);
  });
});

describe('extract: job context, institutions, returns', () => {
  it('flags job context', () => {
    expect(has(extract('You have been shortlisted for the 2026 recruitment.'), 'job_context')).toBe(
      true,
    );
    expect(has(extract('Your order has shipped.'), 'job_context')).toBe(false);
  });

  it('flags institution claims from sender labels, introductions and ranks', () => {
    expect(has(extract('SecureBank: we noticed an unusual sign-in.'), 'claims_institution')).toBe(
      true,
    );
    expect(
      has(
        extract('This is Microsoft Support. Your PC has a virus.', { brands }),
        'claims_institution',
      ),
    ).toBe(true);
    expect(has(extract('Send it to Officer Mensah today.'), 'claims_institution')).toBe(true);
    expect(has(extract('Hi Ama, your order has shipped.'), 'claims_institution')).toBe(false);
  });

  it('flags high returns by monthly equivalent (> 5%/month)', () => {
    expect(has(extract('Earn 3% every day'), 'high_return_percentage')).toBe(true);
    expect(has(extract('40% monthly returns'), 'high_return_percentage')).toBe(true);
    expect(has(extract('Guarantee 300% in two weeks'), 'high_return_percentage')).toBe(true);
    expect(has(extract('Bonds pay 8% per year'), 'high_return_percentage')).toBe(false);
    expect(has(extract('90% off everything'), 'high_return_percentage')).toBe(false);
  });

  it('flags short return timeframes only when a return is promised', () => {
    expect(has(extract('Double your money in 7 days'), 'short_timeframe')).toBe(true);
    expect(has(extract('I guarantee 300% in two weeks'), 'short_timeframe')).toBe(true);
    expect(has(extract('Withdrawals open after 30 days.'), 'short_timeframe')).toBe(false);
    expect(has(extract('Earn returns over 91 days'), 'short_timeframe')).toBe(false);
  });

  it('never sets URL-intel features', () => {
    const f = extract('Click https://bit.ly/x now, the new domain paypa1.com is pending');
    for (const feature of [
      'is_shortener',
      'lookalike_of_brand',
      'safe_browsing_match',
      'domain_age_days_lt_30',
    ]) {
      expect(has(f, feature)).toBe(false);
    }
  });

  it('lists each feature once, in FEATURES order, with evidence for every one', () => {
    const f = extract('SecureBank: reply with the 6-digit code within 15 minutes. Pay GHS 200.');
    expect(f.features).toEqual([...new Set(f.features)]);
    for (const feature of f.features) {
      expect(
        f.featureHits.some((h) => h.feature === feature),
        feature,
      ).toBe(true);
    }
  });
});

describe('extract: offsets index the ORIGINAL text', () => {
  const messy =
    '😀  SECURE​BANK ALERT:\r\n\r\nＰａｙ  ＧＨ₵350  within\t2 hours!!  Reply with the ６-digit CODE → paypa1-help.com/Login, ' +
    'hr@Gmail.com or 0559XXXXXX. Earn 3% DAILY.';

  it('reports spans that slice back to the original for every item', () => {
    const f = extract(messy, { brands });
    expectOffsetsIndexOriginal(messy, f);
    expect(f.money[0]?.amount).toBe(350);
    expect(f.urls[0]?.text).toBe('paypa1-help.com/Login');
    expect(f.emails[0]?.text).toBe('hr@Gmail.com');
    expect(has(f, 'requests_secret_code')).toBe(true);
    expect(has(f, 'deadline')).toBe(true);
  });

  it('gives exact start/end values', () => {
    const t = 'abc  GHS 2,300 now';
    const f = extract(t);
    expect(f.money[0]).toMatchObject({ start: 5, end: 14, text: 'GHS 2,300' });
  });

  it('survives a surrogate pair before the match', () => {
    const t = '🙂🙂 pay $5 today';
    const f = extract(t);
    expectOffsetsIndexOriginal(t, f);
    expect(f.money[0]?.text).toBe('$5');
    expect(t.slice(f.money[0]!.start, f.money[0]!.end)).toBe('$5');
  });

  it('returns nothing for empty or whitespace-only input', () => {
    for (const t of ['', '   ', '\n\n']) {
      const f = extract(t);
      expect(allItems(f)).toEqual([]);
      expect(f.features).toEqual([]);
      expect(f.urlsToAnalyze).toEqual([]);
    }
  });
});

describe('normalizeText', () => {
  it('lower-cases, applies NFKC, collapses whitespace and drops zero-width characters', () => {
    const n = normalizeText('ＰＩＮ   Co​de\n\n x');
    expect(n.text).toBe('pin code\nx');
  });

  it('maps normalized ranges back to original ranges', () => {
    const original = 'Hi  ＯＴＰ now';
    const n = normalizeText(original);
    const s = n.text.indexOf('otp');
    const span = toOriginalSpan(n, s, s + 3);
    expect(original.slice(span.start, span.end)).toBe('ＯＴＰ');
  });

  it('splits sentences without breaking on decimals or domains', () => {
    const n = normalizeText('Pay $1.99 at a.com/pay. Then reply!\nOk');
    const parts = splitSentences(n).map((s) => n.text.slice(s.s, s.e).trim());
    expect(parts).toEqual(['pay $1.99 at a.com/pay.', 'then reply!', 'ok']);
  });
});
