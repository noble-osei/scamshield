import type { Assessment } from '@scamshield/core';

export const OTP_CONTENT =
  'GTBank: Your account is locked. Send your OTP 482913 now or visit http://gtb-secure.example/login within 1 hour.';

function at(content: string, quote: string) {
  const start = content.indexOf(quote);
  return { kind: 'text' as const, quote, start, end: start + quote.length };
}

/** A high risk assessment whose evidence offsets match OTP_CONTENT. */
export function highAssessment(overrides: Partial<Assessment> = {}): Assessment {
  return {
    id: '3f1c2d7a-6f0e-4a55-9c1b-0a1b2c3d4e5f',
    createdAt: '2026-12-05T10:00:00.000Z',
    inputType: 'text',
    region: 'gh',
    risk: 'high',
    confidence: 'high',
    summary: 'This message asks for your one-time code and pushes you to act within an hour.',
    flags: [
      {
        indicatorId: 'asks-for-otp',
        title: 'Asks for your one-time code',
        why: 'Banks never ask you to send a one-time code.',
        severity: 'critical',
        source: 'rule',
        evidence: [at(OTP_CONTENT, 'Send your OTP 482913')],
      },
      {
        indicatorId: 'urgent-deadline',
        title: 'Pressure to act fast',
        why: 'Scammers rush you so you do not stop to check.',
        severity: 'medium',
        source: 'rule',
        evidence: [at(OTP_CONTENT, 'within 1 hour')],
      },
    ],
    unverified: [],
    links: [],
    recommendations: [
      {
        id: 'dont-share-otp',
        title: "Don't share the code",
        body: 'Call your bank on the number printed on your card.',
        urgency: 'now',
      },
    ],
    reportTo: [
      {
        id: 'bank-fraud',
        name: 'Your bank fraud line',
        channels: [
          { type: 'phone', value: '+233302000000' },
          { type: 'ussd', value: '*170#' },
          { type: 'whatsapp', value: '+233201234567' },
          { type: 'email', value: 'fraud@example.com' },
          { type: 'sms', value: '+233201111111' },
          { type: 'web', value: 'https://bank.example/report' },
        ],
        sourceUrl: 'https://bank.example/security',
        sourceType: 'official',
      },
      {
        id: 'news-tip',
        name: 'Consumer tip line',
        channels: [{ type: 'web', value: 'https://www.news.example/tips' }],
        sourceUrl: 'https://www.news.example/story',
        sourceType: 'news',
        note: 'Reported in a news story.',
      },
    ],
    engine: {
      version: '0.0.0',
      rulesVersion: '1',
      latencyMs: 420,
      degraded: false,
    },
    ...overrides,
  };
}
