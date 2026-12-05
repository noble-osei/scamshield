import { describe, expect, it } from 'vitest';
import { createGoogleAssessor } from './google';

describe('createGoogleAssessor', () => {
  it('builds an assessor from explicit arguments', () => {
    const a = createGoogleAssessor({ apiKey: 'k', model: 'some-model-id' });
    expect(typeof a.assess).toBe('function');
    expect(typeof a.assessSafe).toBe('function');
  });

  it('requires an apiKey and a model (no defaults)', () => {
    expect(() => createGoogleAssessor({ apiKey: '', model: 'm' })).toThrow(TypeError);
    expect(() => createGoogleAssessor({ apiKey: 'k', model: '  ' })).toThrow(TypeError);
  });
});
