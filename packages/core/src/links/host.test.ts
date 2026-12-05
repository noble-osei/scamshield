import { describe, expect, it } from 'vitest';
import { hostForCheck, parseHost } from './host';

describe('parseHost: the host a browser would open', () => {
  it.each([
    ['https://paypal.com\\@evil.example/x', 'paypal.com'], // backslash ends the authority
    ['https://paypa1.com\\login@evil.example', 'paypa1.com'],
    ['https://paypal.com@evil.example/', 'evil.example'], // userinfo: the real host is after @
    ['https://user:pw@evil.example:8443/a', 'evil.example'],
    ['HTTPS://WWW.PayPa1-Login.COM/Path', 'paypa1-login.com'],
    ['https://paypa1-login.help./x', 'paypa1-login.help'], // trailing dot
    ['https://pаypal.com/', 'xn--pypal-4ve.com'], // IDN comes back as punycode
    ['paypa1-login.help/x?y=1', 'paypa1-login.help'], // no scheme
    ['example.com', 'example.com'],
  ])('%s -> %s', (link, host) => {
    expect(parseHost(link)).toBe(host);
  });

  it('returns undefined when the text does not parse', () => {
    expect(parseHost('https://')).toBeUndefined();
    expect(parseHost('http://exa mple.com')).toBeUndefined();
    expect(parseHost('')).toBeUndefined();
  });
});

describe('hostForCheck: falls back to the extractor host only when parsing fails', () => {
  it('uses the parsed host when there is one', () => {
    expect(hostForCheck('https://paypal.com\\@evil.example', 'evil.example')).toBe('paypal.com');
  });
  it('falls back for an unparsable link', () => {
    expect(hostForCheck('http://exa mple.com', 'exa mple.com')).toBe('exa mple.com');
  });
});
