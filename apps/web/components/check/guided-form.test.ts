import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EMPTY_GUIDED } from '../../lib/check/guided';
import { GuidedForm } from './guided-form';

const render = (category: 'job' | 'investment', state = EMPTY_GUIDED) =>
  renderToStaticMarkup(createElement(GuidedForm, { category, state, onChange: () => {} }));
const labels = (html: string) => (html.match(/<label /g) ?? []).length;
const groups = (html: string) => (html.match(/<legend /g) ?? []).length - 1; // minus the form title

describe('GuidedForm (AC-9)', () => {
  it('job: 3 to 5 questions, all skippable, no pay amount until they were asked to pay', () => {
    const html = render('job');
    expect(html).toContain('data-testid="guided-job"');
    expect(labels(html) + groups(html)).toBe(4);
    expect(html).toContain('Did they ask you to pay anything?');
    expect(html).not.toContain('How much?');
    expect(html).toMatch(/<option value=""[^>]*>Skip<\/option>/);
  });

  it('job: shows the amount once they said yes (5 questions)', () => {
    const html = render('job', { ...EMPTY_GUIDED, job: { askedToPay: 'yes' } });
    expect(html).toContain('How much?');
    expect(labels(html) + groups(html)).toBe(5);
  });

  it('investment: 5 questions, no job fields', () => {
    const html = render('investment');
    expect(html).toContain('data-testid="guided-investment"');
    expect(labels(html) + groups(html)).toBe(5);
    expect(html).toContain('What return did they promise?');
    expect(html).not.toContain('Did they ask you to pay anything?');
  });

  it('shows kept answers', () => {
    const html = render('investment', { ...EMPTY_GUIDED, investment: { organisation: 'Ghstore' } });
    expect(html).toContain('value="Ghstore"');
  });

  it('never claims anything is safe, legitimate, verified or guaranteed', () => {
    for (const c of ['job', 'investment'] as const) {
      const text = render(c).replace(/<[^>]+>/g, ' ');
      expect(text).not.toMatch(/\b(safe|legit|verified company|guaranteed)\b/i);
    }
  });
});
