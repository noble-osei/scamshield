import { describe, expect, it } from 'vitest';
import { COPY, cooldownMessage } from './copy';

export const BANNED = /\b(safe|legit|verified company|guaranteed)\b/i;

describe('fixed copy (AC-9)', () => {
  it('uses no banned certainty words', () => {
    const all = [...Object.values(COPY).flat(), cooldownMessage(1), cooldownMessage(30)].join('\n');
    expect(all).not.toMatch(BANNED);
  });

  it('says the exact degraded and low lines', () => {
    expect(COPY.degraded).toBe(
      "Our AI review wasn't available, so only automatic checks ran. Treat this result with extra care.",
    );
    expect(COPY.low).toBe("No strong warning signs found. That isn't a guarantee.");
  });

  it('counts down in plain words', () => {
    expect(cooldownMessage(1)).toContain('1 second.');
    expect(cooldownMessage(30)).toContain('30 seconds.');
  });
});
