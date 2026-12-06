import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COPY } from '../../lib/check/copy';
import { OTP_CONTENT, highAssessment } from '../../lib/check/test-fixtures';
import { ResultContent, redirectHost, redirectNote } from './result-content';

const render = (assessment = highAssessment(), content = OTP_CONTENT) =>
  renderToStaticMarkup(createElement(ResultContent, { content, assessment, onAgain: () => {} }));

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'");
const BANNED = /\b(safe|legit|verified company|guaranteed)\b/i;

describe('ResultContent', () => {
  it('shows the high risk band with icon word, confidence, summary and sections in order (AC-7)', () => {
    const html = render();
    expect(html).toContain('High risk');
    expect(html).toContain('High confidence');
    const order = [
      'High risk',
      'What you sent',
      'Red flags',
      'What to do now',
      'Report it',
      'Was this right?',
      'Check something else',
    ].map((h) => html.indexOf(h));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('highlights matching evidence as <mark> named by the flag title (AC-8, AC-16)', () => {
    const html = render();
    expect(html.match(/<mark/g)).toHaveLength(2);
    expect(html).toContain('flagged: Asks for your one-time code');
  });

  it('shows a chip, not a highlight, when offsets do not match (AC-8)', () => {
    const a = highAssessment();
    a.flags = a.flags.map((f) => ({
      ...f,
      evidence: f.evidence.map((e) =>
        e.kind === 'text' ? { ...e, start: 0, end: e.quote.length } : e,
      ),
    }));
    const html = render(a);
    expect(html).not.toContain('<mark');
    expect(html).toContain('“Send your OTP 482913”');
  });

  it('shows at least one evidence chip on every flag card', () => {
    const html = render();
    expect(html).toContain('“within 1 hour”');
    expect(html).toContain('“Send your OTP 482913”');
  });

  it('shows the degraded notice (AC-9)', () => {
    const a = highAssessment({ engine: { ...highAssessment().engine, degraded: true } });
    expect(text(render(a))).toContain(COPY.degraded);
  });

  it('shows the low risk line and no banned words (AC-9)', () => {
    const a = highAssessment({
      risk: 'low',
      confidence: 'low',
      summary: 'Nothing here matched a known scam pattern.',
      flags: [],
      recommendations: [
        { id: 'stay-alert', title: 'Stay alert', body: 'Check before you pay.', urgency: 'info' },
      ],
      engine: { ...highAssessment().engine, degraded: true },
    });
    const html = render(a, 'Hi, are we still on for lunch?');
    const t = text(html);
    expect(t).toContain('Low risk');
    expect(t).toContain(COPY.low);
    expect(t).not.toMatch(BANNED);
    expect(t).not.toContain('Red flags');
  });

  it('never uses banned words outside the visitor content on a full result', () => {
    const html = render(highAssessment({ unverified: ['We could not check the sender.'] }));
    const withoutContent = text(html.replace(/<p data-testid="content".*?<\/p>/s, ''));
    expect(withoutContent).not.toMatch(BANNED);
  });

  it('shows the .gh link card without a warning about the missing age (AC-10)', () => {
    const a = highAssessment({
      links: [
        {
          input: 'https://bank.com.gh/x',
          domain: 'bank.com.gh',
          hops: 2,
          finalUrl: 'https://bank.com.gh/y',
          shortener: true,
          lookalikeOf: 'Bank of Example',
          safeBrowsing: 'unavailable',
        },
      ],
    });
    const t = text(render(a));
    expect(t).toContain('Domain age: not available for .gh addresses');
    expect(t).toContain('Shortened link');
    expect(t).toContain('Looks like Bank of Example');
    expect(t).toContain('Redirects to');
    expect(t).toContain('bank.com.gh');
    expect(t).toContain("after 2 redirects. We don't open the page itself.");
    expect(t).not.toContain('Ends up at');
    expect(t).not.toContain('Safe Browsing');
    expect(render(a)).not.toMatch(/<a [^>]*href="https:\/\/bank\.com\.gh/);
  });

  it('renders report channels as tappable links with safe external attributes (AC-11)', () => {
    const html = render();
    expect(html).toContain('href="tel:+233302000000"');
    expect(html).toContain('href="tel:*170%23"');
    expect(html).toContain('href="https://wa.me/233201234567"');
    expect(html).toContain('href="mailto:fraud@example.com"');
    expect(html).toContain('href="sms:+233201111111"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(text(html)).toContain('Reported by news.example');
    expect(text(html)).toContain('Reported in a news story.');
    expect(html).toContain('href="https://bank.example/security"');
    expect(text(html)).not.toContain('Reported by bank.example');
  });

  it('shows "Couldn\'t verify" only when there is something unverified', () => {
    expect(text(render())).not.toContain("Couldn't verify");
    expect(text(render(highAssessment({ unverified: ['x'] })))).toContain("Couldn't verify");
  });

  it('escapes user content instead of rendering markup', () => {
    const content = '<img src=x onerror=alert(1)> Send your OTP 482913';
    const a = highAssessment();
    a.flags = [
      {
        ...a.flags[0]!,
        evidence: [
          {
            kind: 'text',
            quote: 'Send your OTP 482913',
            start: content.indexOf('Send'),
            end: content.length,
          },
        ],
      },
    ];
    const html = render(a, content);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('redirect copy (observed, not confirmed)', () => {
  const withLink = (hops: number, finalUrl: string | undefined) =>
    highAssessment({
      links: [
        {
          input: 'https://bit.example/x',
          domain: 'bit.example',
          hops,
          finalUrl,
          shortener: true,
          safeBrowsing: 'unavailable',
        },
      ],
    });

  it('uses the singular for one redirect and the plural otherwise', () => {
    expect(text(render(withLink(1, 'https://target.example/p')))).toContain('after 1 redirect.');
    expect(text(render(withLink(3, 'https://target.example/p')))).toContain('after 3 redirects.');
    expect(redirectNote(0)).toBe("We don't open the page itself.");
  });

  it('shows the host only, never the full URL or a path or token', () => {
    const t = text(render(withLink(1, 'https://target.example/p?utm=secret#frag'))).replace(
      /\s+/g,
      ' ',
    );
    expect(t).toContain('Redirects to target.example');
    expect(t).not.toContain('secret');
    expect(t).not.toContain('target.example/');
  });

  it('shows nothing when finalUrl is missing or does not parse', () => {
    expect(redirectHost('not a url')).toBeNull();
    expect(redirectHost(undefined)).toBeNull();
    expect(text(render(withLink(1, 'not a url')))).not.toContain('Redirects to');
    expect(text(render(withLink(1, undefined)))).not.toContain('Redirects to');
  });

  it('shows the screenshot section, or the not shown note (spec web/0003, AC-8)', () => {
    const image = { dataUrl: 'data:image/webp;base64,AAAA', width: 100, height: 50 };
    const base = { content: OTP_CONTENT, assessment: highAssessment(), onAgain: () => {} };
    const withImage = renderToStaticMarkup(createElement(ResultContent, { ...base, image }));
    expect(withImage).toContain('Your screenshot');
    expect(withImage).toContain('data:image/webp;base64,AAAA');
    const omitted = renderToStaticMarkup(
      createElement(ResultContent, { ...base, imageOmitted: true }),
    );
    expect(omitted).toContain('Your screenshot isn&#x27;t shown here, but it was checked.');
  });

  it('hides "What you sent" when only a screenshot was sent', () => {
    const html = render(highAssessment({ flags: [] }), '');
    expect(html).not.toContain('What you sent');
  });
});
