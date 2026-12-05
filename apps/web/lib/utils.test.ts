import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it.each(['display', 'h2', 'h3', 'body', 'small', 'code'])(
    'keeps text-%s when a colour class follows',
    (size) => {
      expect(cn(`text-${size}`, 'text-text-muted')).toBe(`text-${size} text-text-muted`);
    },
  );

  it('still lets a later colour replace an earlier colour', () => {
    expect(cn('text-text', 'text-text-muted')).toBe('text-text-muted');
  });

  it('lets a later size replace an earlier size', () => {
    expect(cn('text-body', 'text-small')).toBe('text-small');
  });

  it('keeps size and colour from a typical component class string', () => {
    expect(cn('w-full text-body text-text', 'text-text-muted')).toBe(
      'w-full text-body text-text-muted',
    );
  });
});
