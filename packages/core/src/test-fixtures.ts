// Minimal valid catalog objects shared by tests. Plain JSON-shaped data (not typed on purpose, so
// tests can break it in ways the types would forbid).
export function makeCore() {
  return {
    version: '0.1.0',
    scoring: {
      weights: { critical: 10, high: 4, medium: 2, low: 1 },
      thresholds: { high: 7, suspicious: 3 },
      rules: ['Any confirmed critical indicator => high'],
    },
    indicators: [
      {
        id: 'credential-request',
        name: 'Asks for a code, PIN or password',
        category: 'credentials',
        severity: 'critical',
        weight: 10,
        why: 'Real providers never ask for these.',
        appliesTo: ['message', 'image'],
        signals: { keywords: ['otp'], features: ['requests_secret_code'] },
        llmHint: '',
        recommendations: ['dont-pay'],
      },
    ],
    recommendations: [
      { id: 'dont-pay', title: "Don't send any money", body: 'Hard to recover.', urgency: 'now' },
    ],
    brands: [{ name: 'PayPal', domains: ['paypal.com'] }],
    shorteners: ['bit.ly'],
  };
}

export function makeRegion() {
  return {
    code: 'gh',
    name: 'Ghana',
    version: '0.1.0',
    lastReviewed: '2026-12-05',
    currency: 'GHS',
    summary: 'Common patterns.',
    indicators: [
      {
        id: 'gh-momo-pin-request',
        name: 'Asks for your MoMo PIN',
        category: 'credentials',
        severity: 'critical',
        weight: 10,
        why: 'Providers never ask for your PIN.',
        appliesTo: ['message'],
        signals: { keywords: ['momo pin'], features: [] },
        llmHint: '',
        recommendations: ['dont-pay'],
        sourceUrl: 'https://help-center.mtn.com.gh/hc/en-us/articles/1',
      },
    ],
    officialLists: [
      {
        id: 'gh-sec-unlicensed',
        issuer: 'SEC Ghana',
        matchRule: 'investment-context-only',
        entries: [{ name: 'Example Scheme', sourceUrl: 'https://sec.gov.gh/?p=1' }],
      },
    ],
    reportTo: [
      {
        id: 'gh-report',
        name: 'Report it',
        for: ['all'],
        channels: [{ type: 'phone', value: '292' }],
        sourceUrl: 'https://csa.gov.gh/cert-gh-alert32.php',
        sourceType: 'official',
      },
    ],
    brands: [{ name: 'MTN Ghana', domains: ['mtn.com.gh'] }],
    sources: [{ key: 'csa_contact', url: 'https://csa.gov.gh/cert-gh-alert32.php' }],
  };
}
