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
  { name: 'Microsoft', domains: ['microsoft.com'] },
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

  it('decodes punycode labels and leaves other labels alone', () => {
    expect(decodeHost(domainToASCII('münchen.example'))).toBe('münchen.example');
    expect(decodeHost('xn--invalid-!.com')).toBe('xn--invalid-!.com');
    expect(decodeHost('plain.example')).toBe('plain.example');
  });
});
