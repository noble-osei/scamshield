// TypeScript 6 does not auto-include @types/*; this test uses node:url to build the punycode form.
/// <reference types="node" />
import { domainToASCII } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Brand } from '../schemas/catalog';
import { checkDomain } from './check-domain';
import { foldHomoglyphs } from './homoglyphs';
import { decodeHost } from './punycode';

const brands: Brand[] = [
  { name: 'PayPal', domains: ['paypal.com'] },
  { name: 'Apple', domains: ['apple.com', 'icloud.com'] },
  { name: 'MTN Ghana', domains: ['mtn.com.gh'] },
  { name: 'AT Ghana', domains: ['at.com.gh'] },
  { name: 'Microsoft', domains: ['microsoft.com', 'live.com'] },
  { name: 'UPS', domains: ['ups.com'] },
  { name: 'SEC Ghana', domains: ['sec.gov.gh'] },
];
const shorteners = ['bit.ly', 'tinyurl.com'];
const check = (host: string) => checkDomain(host, brands, shorteners);

describe('checkDomain: lookalikes (AC-2, AC-4)', () => {
  it.each([
    ['paypa1-account-restore.help', 'PayPal'],
    ['paypal-secure-login.xyz', 'PayPal'],
    ['mtn-momo-bonus.com', 'MTN Ghana'],
    ['paypall.com', 'PayPal'], // one edit, 6 letters
    ['apples-orchard.org', 'Apple'], // a token one edit from a 5 letter brand
    ['shop.paypal.example', 'PayPal'], // the brand name on someone else's domain
    ['rnicrosoft.com', 'Microsoft'], // rn -> m
    ['login.paypa1-help.top', 'PayPal'], // the registrable domain, not the subdomain
  ])('%s imitates %s', (host, brand) => {
    expect(check(host).lookalikeOf).toBe(brand);
  });

  it('catches a Cyrillic а given in its punycode form, computed with domainToASCII', () => {
    const ascii = domainToASCII('pаypal.com'); // Cyrillic а (U+0430)
    expect(ascii.startsWith('xn--')).toBe(true);
    expect(check(ascii).lookalikeOf).toBe('PayPal');
    expect(check('pаypal.com').lookalikeOf).toBe('PayPal'); // and as typed
  });

  it.each(['example.com', 'natural.com', 'capital.com'])('%s is not a lookalike', (host) => {
    expect(check(host).lookalikeOf).toBeUndefined();
  });

  it('matches 3 and 4 letter brands only as an exact token', () => {
    expect(check('mtn-bonus.com').lookalikeOf).toBe('MTN Ghana');
    expect(check('mtm-bonus.com').lookalikeOf).toBeUndefined(); // one edit is not enough
    expect(check('mtnbonus.com').lookalikeOf).toBeUndefined(); // not a whole token
  });

  it('a 3 or 4 letter brand token also needs a phishing word in the domain', () => {
    for (const host of ['live-scores.com', 'ups-and-downs.net', 'sec-filings.org', 'mtn.xyz']) {
      expect(check(host).lookalikeOf, host).toBeUndefined();
    }
    expect(check('mtn-momo-bonus.com').lookalikeOf).toBe('MTN Ghana');
    expect(check('ups-delivery-pay.com').lookalikeOf).toBe('UPS');
    expect(check('sec-verify.org').lookalikeOf).toBe('SEC Ghana');
    expect(check('live-login.com').lookalikeOf).toBe('Microsoft');
  });

  it('the phishing word does not loosen the 5 letter rule or help a one edit 3 letter token', () => {
    expect(check('paypa1.com').lookalikeOf).toBe('PayPal'); // no phishing word needed
    expect(check('upz-login.com').lookalikeOf).toBeUndefined();
  });

  it('judges platform hosted sites on the tenant part (private suffixes)', () => {
    for (const host of [
      'paypal-login.s3.amazonaws.com',
      'paypal-login.github.io',
      'paypal-login.blogspot.com',
      'paypal-login.web.app',
    ]) {
      const r = check(host);
      expect(r.lookalikeOf, host).toBe('PayPal');
      expect(r.registrableDomain).toBe(host);
    }
    expect(check('docs.github.io').lookalikeOf).toBeUndefined();
  });

  it('never matches a brand label of two letters', () => {
    expect(check('at-home.com').lookalikeOf).toBeUndefined();
  });
});

describe('checkDomain: a brand own domain is never a lookalike (AC-3)', () => {
  it.each([
    'paypal.com',
    'www.paypal.com',
    'momo.mtn.com.gh',
    'mtn.com.gh',
    'icloud.com',
    'PAYPAL.COM.',
  ])('%s', (host) => {
    expect(check(host).lookalikeOf).toBeUndefined();
  });
});

describe('checkDomain: ownership compares canonical spellings', () => {
  const idn = [{ name: 'Muenchen Bank', domains: ['xn--mnchen-3ya.de'] }];
  const idnUnicode = [{ name: 'Muenchen Bank', domains: ['münchen.de'] }];
  it.each([
    ['münchen.de', idn],
    ['www.münchen.de', idn],
    ['xn--mnchen-3ya.de', idnUnicode],
    ['shop.xn--mnchen-3ya.de', idnUnicode],
  ])('%s is the brand own site, never a lookalike', (host, list) => {
    expect(checkDomain(host, list, []).lookalikeOf).toBeUndefined();
  });

  it('a different spelling that only looks alike is still a lookalike', () => {
    expect(checkDomain('münchen-login.de', idn, []).lookalikeOf).toBe('Muenchen Bank');
  });
});

describe('checkDomain: registrable domain and shorteners (AC-1, AC-5)', () => {
  it('uses the public suffix list', () => {
    expect(check('a.b.paypa1-account-restore.help').registrableDomain).toBe(
      'paypa1-account-restore.help',
    );
    expect(check('momo.mtn.com.gh').registrableDomain).toBe('mtn.com.gh');
    expect(check('example.co.uk').registrableDomain).toBe('example.co.uk');
  });

  it('falls back to the host for an IP address', () => {
    expect(check('203.0.113.9')).toEqual({ registrableDomain: '203.0.113.9', shortener: false });
  });

  it('flags a known shortener, not a lookalike of one', () => {
    expect(check('bit.ly').shortener).toBe(true);
    expect(check('www.tinyurl.com').shortener).toBe(true);
    expect(check('bitly.example.com').shortener).toBe(false);
  });

  it('is pure: the same input gives the same answer', () => {
    expect(check('paypa1-account-restore.help')).toEqual(check('paypa1-account-restore.help'));
  });
});

describe('foldHomoglyphs and decodeHost', () => {
  it('folds digits, rn, vv, Cyrillic and Greek', () => {
    expect(foldHomoglyphs('paypa1')).toBe('paypal');
    expect(foldHomoglyphs('g00gle')).toBe('google');
    expect(foldHomoglyphs('rnicrosoft')).toBe('microsoft');
    expect(foldHomoglyphs('vvhatsapp')).toBe('whatsapp');
    expect(foldHomoglyphs('pаypal')).toBe('paypal');
    expect(foldHomoglyphs('ρaypal')).toBe('paypal');
  });

  it('returns quickly on malformed or hostile xn-- labels and leaves them as they are', () => {
    const hostile = [
      `xn--${'9'.repeat(400)}b.com`, // arithmetic overflow, used to spin forever
      `xn--${'9'.repeat(60)}b.com`,
      `xn--${'a'.repeat(5000)}.com`,
      'xn--.com',
      'xn--a-.com',
      'xn--\u00e9\u00e9-abc.com',
      `${'xn--a.'.repeat(500)}com`,
    ];
    const started = performance.now();
    for (const h of hostile) {
      expect(typeof decodeHost(h)).toBe('string');
      expect(typeof checkDomain(h, brands, shorteners).registrableDomain).toBe('string');
    }
    expect(performance.now() - started).toBeLessThan(500);
    expect(decodeHost(`xn--${'9'.repeat(400)}b.com`)).toBe(`xn--${'9'.repeat(400)}b.com`);
  });

  it('decodes punycode labels and leaves other labels alone', () => {
    expect(decodeHost(domainToASCII('münchen.example'))).toBe('münchen.example');
    expect(decodeHost('xn--invalid-!.com')).toBe('xn--invalid-!.com');
    expect(decodeHost('plain.example')).toBe('plain.example');
  });
});
