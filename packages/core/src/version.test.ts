import { describe, expect, it } from 'vitest';
import { formatRulesVersion } from './version';

describe('formatRulesVersion', () => {
  it('formats a global version', () => {
    expect(formatRulesVersion('0.1.0')).toBe('core@0.1.0');
  });
  it('formats a region version', () => {
    expect(formatRulesVersion('0.1.0', { code: 'gh', version: '0.2.0' })).toBe(
      'core@0.1.0+gh@0.2.0',
    );
  });
});
