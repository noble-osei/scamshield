import { describe, expect, it } from 'vitest';
import { classifyInput } from './smart-input';

describe('classifyInput (AC-2)', () => {
  it('sends a lone https link as url', () => {
    expect(classifyInput('https://paypa1-secure.com/login')).toEqual({
      kind: 'url',
      url: 'https://paypa1-secure.com/login',
    });
  });

  it('trims surrounding whitespace', () => {
    expect(classifyInput('  http://a.example/x \n')).toEqual({
      kind: 'url',
      url: 'http://a.example/x',
    });
  });

  it('sends a bare domain with a path as url', () => {
    expect(classifyInput('example.com/x')).toEqual({ kind: 'url', url: 'example.com/x' });
  });

  it('sends the same link inside a sentence as text', () => {
    const t = 'Please log in at https://paypa1-secure.com/login today';
    expect(classifyInput(t)).toEqual({ kind: 'text', text: t });
  });

  it.each(['example.com', 'hello world', 'ftp://example.com/x', 'https://nodot', 'just words.'])(
    'sends %j as text',
    (t) => {
      expect(classifyInput(t).kind).toBe('text');
    },
  );

  it('never returns both fields', () => {
    const r = classifyInput('https://a.example/x');
    expect('text' in r && 'url' in r).toBe(false);
  });
});
