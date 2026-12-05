import { describe, expect, it } from 'vitest';
import { channelAction, domainAgeText, reportedBy } from './report';

describe('channelAction (AC-11)', () => {
  it('builds tappable links per channel type', () => {
    expect(channelAction({ type: 'phone', value: '+233302000000' }).href).toBe('tel:+233302000000');
    expect(channelAction({ type: 'ussd', value: '*170#' }).href).toBe('tel:*170%23');
    expect(channelAction({ type: 'sms', value: '+233201111111' }).href).toBe('sms:+233201111111');
    expect(channelAction({ type: 'whatsapp', value: '+233 20 123 4567' }).href).toBe(
      'https://wa.me/233201234567',
    );
    expect(channelAction({ type: 'email', value: 'a@b.example' }).href).toBe('mailto:a@b.example');
    expect(channelAction({ type: 'web', value: 'https://www.bank.example/x' })).toMatchObject({
      href: 'https://www.bank.example/x',
      external: true,
      label: 'bank.example',
    });
  });
});

describe('reportedBy', () => {
  it('is null for official sources', () => {
    expect(reportedBy({ sourceType: 'official', sourceUrl: 'https://csa.gov.gh/x' })).toBeNull();
  });

  it.each(['news', 'state-news'] as const)('names the host without www for %s', (sourceType) => {
    expect(reportedBy({ sourceType, sourceUrl: 'https://www.news.example/story' })).toBe(
      'Reported by news.example',
    );
  });
});

describe('domainAgeText (AC-10)', () => {
  it('shows days when known', () => {
    expect(domainAgeText({ domain: 'a.com', domainAgeDays: 3 })).toBe('Domain age: 3 days');
  });
  it('uses the .gh wording when unknown', () => {
    expect(domainAgeText({ domain: 'bank.com.gh' })).toBe(
      'Domain age: not available for .gh addresses',
    );
  });
  it('is neutral for other unknown domains', () => {
    expect(domainAgeText({ domain: 'a.com' })).toBe('Domain age: not available');
  });
});
