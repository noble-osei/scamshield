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

  describe('evidence boxes (web/0003 AC-9, AC-10)', () => {
    const image = { dataUrl: 'data:image/webp;base64,AAAA', width: 100, height: 50 };
    const withBoxes = () =>
      highAssessment({
        flags: [
          {
            indicatorId: 'fake-login',
            title: 'Fake login page',
            why: 'It imitates a bank.',
            severity: 'critical',
            source: 'ai',
            evidence: [{ kind: 'image', description: 'Login form', box: [0.1, 0.2, 0.5, 0.25] }],
          },
          {
            indicatorId: 'urgent-deadline',
            title: 'Pressure to act fast',
            why: 'Rushing you.',
            severity: 'medium',
            source: 'ai',
            evidence: [{ kind: 'image', description: 'Timer', box: [0.6, 0.7, 0.3, 0.2] }],
          },
          {
            indicatorId: 'text-only',
            title: 'Text only',
            why: 'x',
            severity: 'low',
            source: 'rule',
            evidence: [{ kind: 'text', quote: 'Send your OTP 482913', start: 0, end: 5 }],
          },
        ],
      });
    const renderImg = (a = withBoxes()) =>
      renderToStaticMarkup(
        createElement(ResultContent, { content: '', assessment: a, onAgain: () => {}, image }),
      );

    it('draws each box in percentages with a number and an accessible name', () => {
      const html = renderImg();
      expect(html).toContain('aria-label="Mark 1: Fake login page"');
      expect(html).toContain('aria-label="Mark 2: Pressure to act fast"');
      expect(html).toContain('left:10%;top:20%;width:50%;height:25%');
      expect(html).toContain('left:60%;top:70%;width:30%;height:20%');
      expect(html).not.toContain('Mark 3');
    });

    it('draws one mark labelled "2, 3" for two flags with the same box, named after both', () => {
      const a = withBoxes();
      a.flags[1]!.evidence = [
        { kind: 'image', description: 'Same line', box: [0.1, 0.2, 0.5, 0.25] },
      ];
      const html = renderImg(a);
      expect((html.match(/data-mark=/g) ?? []).length).toBe(1);
      expect(html).toContain('aria-label="Marks 1, 2: Fake login page, Pressure to act fast"');
      expect(html).toMatch(/>1, 2<\/span>/);
      // The cards keep their own numbers.
      expect(text(html)).toContain('Marked on your screenshot: 1');
      expect(text(html)).toContain('Marked on your screenshot: 2');
    });

    it('says the marks are approximate', () => {
      expect(text(renderImg())).toContain('Marks show roughly where each warning sign appears.');
    });

    it('marks the matching flag cards, and only those', () => {
      const html = renderImg();
      expect(text(html)).toContain('Marked on your screenshot: 1');
      expect(text(html)).toContain('Marked on your screenshot: 2');
      expect((html.match(/data-testid="marked-on"/g) ?? []).length).toBe(2);
    });

    it('draws no boxes and no marker lines without a screenshot', () => {
      const html = render(withBoxes());
      expect(html).not.toContain('data-mark=');
      expect(html).not.toContain('Marked on your screenshot');
      expect(text(html)).not.toContain('Marks show roughly');
    });

    it('draws no box for image evidence without one', () => {
      const a = withBoxes();
      a.flags[0]!.evidence = [{ kind: 'image', description: 'No box' }];
      const html = renderImg(a);
      expect(html).not.toContain('Mark 1: Fake login page');
      expect(html).toContain('Mark 1: Pressure to act fast');
    });
  });

  describe('link report with Safe Browsing (web/0003 AC-11, AC-12, web/0004 AC-9)', () => {
    const NOW = Date.parse('2026-12-06T12:00:00Z');
    const withLink = (over: Record<string, unknown>) =>
      highAssessment({
        links: [
          {
            input: 'http://bad.example/x',
            hops: 1,
            finalUrl: 'https://bad2.example/y',
            domain: 'bad.example',
            domainAgeDays: 3,
            shortener: false,
            safeBrowsing: 'not-flagged',
            ...over,
          },
        ],
      });
    const at = (a: ReturnType<typeof highAssessment>, content = OTP_CONTENT) =>
      renderToStaticMarkup(
        createElement(ResultContent, { content, assessment: a, onAgain: () => {}, now: NOW }),
      );

    it('shows the warning, learn more and attribution for a live Google match', () => {
      const html = at(
        withLink({
          safeBrowsing: 'flagged',
          safeBrowsingThreat: 'MALWARE',
          safeBrowsingExpiresAt: '2026-12-06T12:05:00Z',
        }),
      );
      const t = text(html);
      expect(t).toContain('This site may harm your device');
      expect(t).toContain("Protection isn't perfect");
      expect(t).toContain('Advisory provided by Google');
      expect(html).toContain('href="https://developers.google.com/safe-browsing/v4/advisory"');
      expect(html).toContain('developers.google.com/search/docs/monitor-debug/security/malware');
      expect(t).toContain('bad.example');
      expect(t).toContain('Redirects to');
      expect(t).toContain('Domain age: 3 days');
    });

    it('not-flagged and unavailable carry no Google attribution', () => {
      for (const status of ['not-flagged', 'unavailable'] as const) {
        const t = text(at(withLink({ safeBrowsing: status })));
        expect(t).not.toContain('Advisory provided by Google');
        expect(t).not.toContain('Google Safe Browsing');
      }
      expect(text(at(withLink({ safeBrowsing: 'not-flagged' })))).toContain(
        "Not found on known unsafe site lists. That isn't a guarantee.",
      );
      expect(text(at(withLink({ safeBrowsing: 'unavailable' })))).toContain(
        "We couldn't check unsafe site lists for this link.",
      );
    });

    it('attribution appears only on the Google warning (no other warning carries it)', () => {
      expect(text(render())).not.toContain('Advisory provided by Google');
    });

    it('hides the verdict, flags, links and attribution once the match has expired', () => {
      const html = at(
        withLink({
          safeBrowsing: 'flagged',
          safeBrowsingThreat: 'SOCIAL_ENGINEERING',
          safeBrowsingExpiresAt: '2026-12-06T11:59:00Z',
        }),
      );
      const t = text(html);
      expect(t).toContain(
        'Part of this result has expired. Check again to see the current Google Safe Browsing status.',
      );
      expect(t).toContain('Check again');
      expect(t).toContain(OTP_CONTENT);
      expect(t).not.toContain('High risk');
      expect(t).not.toContain('Red flags');
      expect(t).not.toContain('Link report');
      expect(t).not.toContain('What to do now');
      expect(t).not.toContain('Advisory provided by Google');
      expect(t).not.toContain('Suspected deceptive site');
      expect(t).not.toContain(highAssessment().summary);
    });

    it('offers a new check, not Check again, when the original input cannot be resent', () => {
      const a = withLink({
        safeBrowsing: 'flagged',
        safeBrowsingExpiresAt: '2026-12-06T11:00:00Z',
      });
      const html = renderToStaticMarkup(
        createElement(ResultContent, {
          content: '',
          assessment: a,
          onAgain: () => {},
          now: NOW,
          canRecheck: false,
        }),
      );
      const t = text(html);
      expect(t).toContain('Part of this result has expired.');
      expect(html).not.toContain('>Check again<');
      expect(t).toContain('Start a new check');
      expect(t).toContain("screenshot wasn't kept");
    });

    it('says a recheck will cover only the text when the screenshot was not kept', () => {
      const a = withLink({
        safeBrowsing: 'flagged',
        safeBrowsingExpiresAt: '2026-12-06T11:00:00Z',
      });
      const html = renderToStaticMarkup(
        createElement(ResultContent, {
          content: OTP_CONTENT,
          assessment: a,
          onAgain: () => {},
          now: NOW,
          imageOmitted: true,
        }),
      );
      expect(text(html)).toContain('checking again will check only the text you sent');
      expect(html).toContain('>Check again<');
      expect(text(at(withLink({ safeBrowsing: 'not-flagged' })))).not.toContain('only the text');
    });

    it('does not expire results without a Google match', () => {
      const t = text(at(withLink({ safeBrowsing: 'not-flagged' })));
      expect(t).toContain('High risk');
      expect(t).not.toContain('has expired');
    });

    it('keeps the screenshot, without boxes, in the expired view', () => {
      const a = withLink({
        safeBrowsing: 'flagged',
        safeBrowsingExpiresAt: '2026-12-06T11:00:00Z',
      });
      a.flags[0]!.evidence = [{ kind: 'image', description: 'd', box: [0, 0, 0.5, 0.5] }];
      const html = renderToStaticMarkup(
        createElement(ResultContent, {
          content: '',
          assessment: a,
          onAgain: () => {},
          now: NOW,
          image: { dataUrl: 'data:image/webp;base64,AAAA', width: 10, height: 10 },
        }),
      );
      expect(html).toContain('Your screenshot');
      expect(html).not.toContain('data-mark=');
    });
  });
});
