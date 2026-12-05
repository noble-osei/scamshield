import { describe, expect, it } from 'vitest';
import { OTP_CONTENT, highAssessment } from './test-fixtures';
import { validateStored } from './validate';
import {
  clearResult,
  getResultSnapshot,
  loadResult,
  loadSavedRegion,
  saveHandoff,
  saveRegion,
  saveResult,
  takeHandoff,
} from './storage';

function fakeStore() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('result storage (AC-5, AC-13)', () => {
  it('round trips { content, assessment }', () => {
    const s = fakeStore();
    saveResult(OTP_CONTENT, highAssessment(), s);
    expect(loadResult(s)).toMatchObject({ content: OTP_CONTENT, assessment: { risk: 'high' } });
  });

  it('treats a value that is not shaped like a stored result as missing', () => {
    const s = fakeStore();
    clearResult(s);
    s.setItem('scamshield:result', JSON.stringify({ content: 'x', assessment: 'nope' }));
    expect(loadResult(s)).toBeNull();
    s.setItem('scamshield:result', '{not json');
    expect(loadResult(s)).toBeNull();
  });

  it('keeps a well shaped but schema invalid assessment for validateStored to reject (AC-13)', () => {
    const s = fakeStore();
    clearResult(s);
    s.setItem(
      'scamshield:result',
      JSON.stringify({ content: 'x', createdAt: 'now', assessment: { risk: 'safe' } }),
    );
    const raw = loadResult(s);
    expect(raw).not.toBeNull();
    expect(validateStored(raw!)).toBeNull();
  });

  it('validateStored accepts a real assessment', () => {
    const s = fakeStore();
    clearResult(s);
    saveResult(OTP_CONTENT, highAssessment(), s);
    expect(validateStored(loadResult(s)!)).toMatchObject({ content: OTP_CONTENT });
  });

  it('is empty when nothing was stored, and after clearing', () => {
    const s = fakeStore();
    clearResult(s);
    expect(loadResult(s)).toBeNull();
    saveResult(OTP_CONTENT, highAssessment(), s);
    clearResult(s);
    expect(loadResult(s)).toBeNull();
  });

  it('still serves the in-tab navigation when storage is blocked', () => {
    clearResult(null);
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    saveResult(OTP_CONTENT, highAssessment(), blocked);
    expect(loadResult(blocked)?.content).toBe(OTP_CONTENT);
    clearResult(blocked);
  });
});

describe('latest write wins when session storage fails (review)', () => {
  const failing = (m: Map<string, string>) => ({
    getItem: (k: string) => m.get(k) ?? null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: (k: string) => void m.delete(k),
  });

  it('shows the new result B, not the older stored result A', () => {
    const m = new Map<string, string>();
    const good = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
    clearResult(good);
    const a = highAssessment({ summary: 'result A' });
    saveResult('content A', a, good);
    const b = highAssessment({ summary: 'result B' });
    saveResult('content B', b, failing(m));
    expect(loadResult(good)?.content).toBe('content B');
    expect(getResultSnapshot(good)?.content).toBe('content B');
    clearResult(good);
  });

  it('prefers the in memory copy even when the old one cannot be removed', () => {
    const m = new Map<string, string>();
    const stuck = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {
        throw new Error('locked');
      },
    };
    const ok = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
    clearResult(ok);
    saveResult('content A', highAssessment(), ok);
    saveResult('content B', highAssessment(), stuck);
    expect(loadResult(stuck)?.content).toBe('content B');
    clearResult(ok);
  });
});

describe('getResultSnapshot', () => {
  it('returns the same object until the stored string changes', () => {
    const s = fakeStore();
    clearResult(s);
    expect(getResultSnapshot(s)).toBeNull();
    saveResult(OTP_CONTENT, highAssessment(), s);
    const first = getResultSnapshot(s);
    expect(first?.content).toBe(OTP_CONTENT);
    expect(getResultSnapshot(s)).toBe(first);
  });
});

describe('hero hand off (AC-14)', () => {
  it('is read once and then cleared', () => {
    const s = fakeStore();
    saveHandoff('Send your OTP', s);
    expect(takeHandoff(s)).toBe('Send your OTP');
    expect(takeHandoff(s)).toBeNull();
  });

  it('ignores blank text', () => {
    const s = fakeStore();
    saveHandoff('   ', s);
    expect(takeHandoff(s)).toBeNull();
  });
});

describe('saved region (AC-3)', () => {
  it('persists the choice', () => {
    const s = fakeStore();
    expect(loadSavedRegion(s)).toBeNull();
    saveRegion('gh', s);
    expect(loadSavedRegion(s)).toBe('gh');
  });
});
