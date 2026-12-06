import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Assessment, Claim } from '@scamshield/core';
import { OTP_CONTENT, highAssessment } from '../../lib/check/test-fixtures';
import type { VerifyData } from '../../lib/check/claims';
import { ResultContent } from './result-content';

const SEC = 'https://sec.gov.gh/notice';
const NEWS = 'https://www.news.example/story';
const DATA: VerifyData = {
  howToVerify: [
    {
      id: 'job-1',
      for: ['job'],
      title: 'Check a recruitment advert with the agency itself',
      body: 'Genuine employers do not charge fees.',
      sourceUrl: 'https://csa.gov.gh/alert',
      sourceType: 'official',
    },
    {
      id: 'inv-1',
      for: ['investment'],
      title: 'Look for the firm on the licensee register',
      body: 'Ask the SEC before you pay.',
      sourceUrl: 'https://licensees.sec.gov.gh/',
      sourceType: 'official',
    },
  ],
  sourceTypes: { [SEC]: 'official', [NEWS]: 'news' },
};

const claims: Claim[] = [
  {
    text: 'A scheme using the name Ghstore was named in an official warning by the SEC.',
    status: 'suspicious',
    note: 'Check the notice yourself.',
    sourceUrl: SEC,
  },
  {
    text: "We couldn't confirm who is behind this offer.",
    status: 'unverifiable',
    note: 'See below.',
  },
  { text: 'Listed by an official body.', status: 'verified', note: 'Matches the register.' },
  { text: 'Reported by a paper.', status: 'suspicious', note: 'n', sourceUrl: NEWS },
];

const NO_ENTRIES: VerifyData = { howToVerify: [], sourceTypes: {} };

const render = (a: Assessment, verify: VerifyData = DATA) =>
  renderToStaticMarkup(
    createElement(ResultContent, {
      content: OTP_CONTENT,
      assessment: a,
      onAgain: () => {},
      verify,
    }),
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'");

describe('claims table (AC-10)', () => {
  const html = render(highAssessment({ category: 'investment', claims }));

  it('shows each status in words', () => {
    const t = text(html);
    expect(t).toContain('Suspicious');
    expect(t).toContain("Couldn't confirm");
    expect(t).toContain('Confirmed by an official source');
    expect(html).toContain('Claims');
  });

  it('pairs each status with an icon', () => {
    expect(html.match(/lucide-/g)!.length).toBeGreaterThanOrEqual(4);
  });

  it('links official sources without a "Reported by" note', () => {
    expect(html).toContain(`href="${SEC}"`);
    expect(text(html)).not.toContain('Reported by sec.gov.gh');
  });

  it('says "Reported by <source>" for news sources', () => {
    expect(text(html)).toContain('Reported by news.example');
  });

  it('is omitted when there are no claims', () => {
    expect(render(highAssessment({ category: 'investment' }))).not.toContain('claims-heading');
    expect(render(highAssessment({ category: 'investment', claims: [] }))).not.toContain(
      'claims-heading',
    );
  });

  it('never uses banned certification words in its own copy', () => {
    const t = text(render(highAssessment({ category: 'job', claims: [claims[1]!] })));
    expect(t).not.toMatch(/\b(safe|legit|legitimate|verified company|guaranteed)\b/i);
  });
});

describe('How to verify this yourself (AC-11)', () => {
  it('lists the job entries linked, then a pointer to Report it', () => {
    const html = render(highAssessment({ category: 'job' }));
    expect(html).toContain('How to verify this yourself');
    expect(html).toContain('Check a recruitment advert with the agency itself');
    expect(html).toContain('href="https://csa.gov.gh/alert"');
    expect(html).not.toContain('licensee register');
    expect(html.indexOf('Check a recruitment advert')).toBeLessThan(
      html.indexOf('href="#report-heading"'),
    );
  });

  it('does not list the report channels again', () => {
    const html = render(highAssessment({ category: 'job' }));
    expect(html).not.toContain('Ask or report here');
    const panel = html.slice(html.indexOf('verify-heading'), html.indexOf('What to do now'));
    expect(panel).not.toContain('tel:');
    expect(panel).not.toContain('news.example');
    // Each channel appears once, under Report it.
    expect(html.match(/href="tel:\+233302000000"/g)).toHaveLength(1);
  });

  it('points at a Report it heading that exists', () => {
    const html = render(highAssessment({ category: 'job' }));
    expect(html).toContain('href="#report-heading"');
    expect(html).toMatch(/<h3 id="report-heading"[^>]*>\s*Report it/);
  });

  it('lists the investment entries for investment checks', () => {
    const html = render(highAssessment({ category: 'investment' }));
    expect(html).toContain('licensee register');
    expect(html).not.toContain('Check a recruitment advert');
  });

  it('is hidden for other categories', () => {
    expect(render(highAssessment({ category: 'message' }))).not.toContain('verify-heading');
    expect(render(highAssessment())).not.toContain('verify-heading');
  });

  it('shows just the pointer when the region has no entries', () => {
    const html = render(highAssessment({ category: 'job' }), NO_ENTRIES);
    expect(html).toContain('verify-heading');
    expect(text(html).replace(/\s+/g, ' ')).toContain('use the contacts under Report it below');
    expect(html).not.toContain('Check a recruitment advert');
  });

  it('is hidden when there are no entries and no report channels', () => {
    const html = render(highAssessment({ category: 'job', reportTo: [] }), NO_ENTRIES);
    expect(html).not.toContain('verify-heading');
    expect(html).not.toContain('report-heading');
  });
});
