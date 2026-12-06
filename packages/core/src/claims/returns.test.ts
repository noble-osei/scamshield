import { describe, expect, it } from 'vitest';
import { isHighReturn, maxMonthlyPercent, mentionsGuarantee } from './returns';

describe('maxMonthlyPercent', () => {
  it('reads monthly, no period (monthly), annual and daily', () => {
    expect(maxMonthlyPercent('40% monthly')).toBe(40);
    expect(maxMonthlyPercent('40% per month')).toBe(40);
    expect(maxMonthlyPercent('15%')).toBe(15);
    expect(maxMonthlyPercent('12% per year')).toBeCloseTo(1);
    expect(maxMonthlyPercent('8% annually')).toBeCloseTo(8 / 12);
    expect(maxMonthlyPercent('2% daily')).toBe(60);
    expect(maxMonthlyPercent('Annual 12%')).toBeCloseTo(1);
    expect(maxMonthlyPercent('12% p.a.')).toBeCloseTo(1);
    expect(maxMonthlyPercent('12% p.a')).toBeCloseTo(1);
    expect(maxMonthlyPercent('12% pa')).toBeCloseTo(1);
    expect(maxMonthlyPercent('2% daily\n0% fee')).toBe(60);
    expect(maxMonthlyPercent('2% daily\nmonthly 0% fee')).toBe(60);
    expect(maxMonthlyPercent('Annual 12%, monthly 2%')).toBe(2);
    expect(maxMonthlyPercent('Annual 12%, monthly 20%')).toBe(20);
    expect(maxMonthlyPercent('Monthly 2% and annual 12%')).toBe(2);
    expect(maxMonthlyPercent('12% per annum')).toBeCloseTo(1);
    expect(maxMonthlyPercent('12% P.A. and 2% fee')).toBeCloseTo(2);
  });
  it('takes the highest, so a fee percentage cannot hide the return', () => {
    expect(maxMonthlyPercent('5% fee, then 40% monthly')).toBe(40);
    expect(maxMonthlyPercent('40% monthly after a 5% fee')).toBe(40);
  });
  it('handles decimals and no percentage', () => {
    expect(maxMonthlyPercent('10.5% monthly')).toBe(10.5);
    expect(maxMonthlyPercent('about double my money')).toBeUndefined();
    expect(maxMonthlyPercent('')).toBeUndefined();
  });
});

describe('mentionsGuarantee', () => {
  it('counts "guaranteed" on its own', () => {
    expect(mentionsGuarantee('Guaranteed returns')).toBe(true);
    expect(mentionsGuarantee('they guarantee a profit')).toBe(true);
    expect(mentionsGuarantee('40% monthly GUARANTEED')).toBe(true);
  });
  it('ignores a negation within the 3 words before it', () => {
    expect(mentionsGuarantee('target 2% annually, not guaranteed')).toBe(false);
    expect(mentionsGuarantee('there is no guaranteed profit')).toBe(false);
    expect(mentionsGuarantee("returns aren't ... it isn't guaranteed")).toBe(false);
    expect(mentionsGuarantee('never guaranteed')).toBe(false);
    expect(mentionsGuarantee('without any guaranteed income')).toBe(false);
  });
  it('a negation further back does not cancel it', () => {
    expect(mentionsGuarantee('not sure what they said but it is guaranteed')).toBe(true);
  });
});

describe('isHighReturn (AC-5d threshold: 10% a month)', () => {
  it.each([
    ['40% monthly', true],
    ['5% fee, then 40% monthly', true],
    ['10.5% monthly', true],
    ['10% monthly', true],
    ['9.5% monthly', false],
    ['8% per year', false],
    ['12% p.a.', false],
    ['Annual 12%, monthly 2%', false],
    ['12% pa', false],
    ['12% per annum', false],
    ['target 2% annually, not guaranteed', false],
    ['guaranteed', true],
    ['', false],
  ])('%s -> %s', (text, expected) => {
    expect(isHighReturn(text)).toBe(expected);
  });
});
