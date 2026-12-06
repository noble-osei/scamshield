import { describe, expect, it } from 'vitest';
import { MAX_CHARS } from './constants';
import { isSubmittable, secondsLeft, shouldAutoSubmit } from './limits';

describe('hand off limit (AC-14, AC-1)', () => {
  it('allows an empty text with a screenshot, but not an over long one (AC-6)', () => {
    expect(isSubmittable('', true)).toBe(true);
    expect(isSubmittable('x'.repeat(MAX_CHARS + 1), true)).toBe(false);
    expect(isSubmittable('', false)).toBe(false);
  });

  it('auto submits text within the limit', () => {
    expect(shouldAutoSubmit('Send your OTP')).toBe(true);
    expect(shouldAutoSubmit('x'.repeat(MAX_CHARS))).toBe(true);
  });

  it('fills but does not auto submit over 10,000 characters', () => {
    expect(shouldAutoSubmit('x'.repeat(MAX_CHARS + 1))).toBe(false);
    expect(isSubmittable('x'.repeat(MAX_CHARS + 1))).toBe(false);
  });

  it('does not submit blank text', () => {
    expect(isSubmittable('   \n')).toBe(false);
  });
});

describe('secondsLeft (AC-6)', () => {
  it('counts from the expiry time, so a long gap between ticks is still right', () => {
    const until = 1_000_000 + 30_000;
    expect(secondsLeft(until, 1_000_000)).toBe(30);
    expect(secondsLeft(until, 1_000_000 + 12_400)).toBe(18);
    // A background tab that was throttled for 25 s wakes up once:
    expect(secondsLeft(until, 1_000_000 + 25_000)).toBe(5);
  });

  it('never goes below zero and rounds partial seconds up', () => {
    expect(secondsLeft(5_000, 9_000)).toBe(0);
    expect(secondsLeft(5_000, 4_100)).toBe(1);
  });
});
