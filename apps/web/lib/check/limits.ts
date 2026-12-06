import { MAX_CHARS } from './constants';

/**
 * The input can be sent: something to check, and not over the limit (AC-1). With a screenshot the
 * text is optional (spec web/0003, AC-6) but still can't be over the limit.
 */
export function isSubmittable(text: string, hasImage = false): boolean {
  return (hasImage || text.trim().length > 0) && text.length <= MAX_CHARS;
}

/**
 * The hero hand off starts the check at once (AC-14), but only when the text is within the limit;
 * a longer paste just fills the box and the "too long" state takes over.
 */
export function shouldAutoSubmit(handoff: string): boolean {
  return isSubmittable(handoff);
}

/** Whole seconds left until `until` (ms since epoch). Driven by the clock, so a throttled background tab stays correct. */
export function secondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}
