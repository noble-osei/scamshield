import { describe, expect, it } from 'vitest';
import { buildSegments, evidenceMatches } from './highlights';
import { OTP_CONTENT, highAssessment } from './test-fixtures';

describe('buildSegments (AC-8)', () => {
  it('marks evidence whose offsets match and keeps the rest verbatim', () => {
    const segs = buildSegments(OTP_CONTENT, highAssessment().flags);
    expect(segs.map((s) => s.text).join('')).toBe(OTP_CONTENT);
    const marked = segs.filter((s) => s.mark).map((s) => s.text);
    expect(marked).toEqual(['Send your OTP 482913', 'within 1 hour']);
    expect(segs.find((s) => s.mark?.flagIndex === 1)?.mark?.severity).toBe('suspicious');
    expect(segs.find((s) => s.mark?.flagIndex === 0)?.mark?.severity).toBe('high');
  });

  it('draws no highlight when offsets do not match the content', () => {
    const a = highAssessment();
    const flags = a.flags.map((f) => ({
      ...f,
      evidence: f.evidence.map((e) =>
        e.kind === 'text' ? { ...e, start: e.start + 3, end: e.end + 3 } : e,
      ),
    }));
    const segs = buildSegments(OTP_CONTENT, flags);
    expect(segs.some((s) => s.mark)).toBe(false);
    expect(segs.map((s) => s.text).join('')).toBe(OTP_CONTENT);
  });

  it('rejects offsets past the end of the content', () => {
    expect(evidenceMatches('abc', { quote: 'abc', start: 0, end: 9 })).toBe(false);
  });

  it('keeps the earlier of two overlapping ranges', () => {
    const content = 'aaa bbb ccc';
    const mk = (quote: string, start: number) => ({
      kind: 'text' as const,
      quote,
      start,
      end: start + quote.length,
    });
    const base = highAssessment().flags[0]!;
    const segs = buildSegments(content, [
      { ...base, evidence: [mk('aaa bbb', 0)] },
      { ...base, title: 'second', evidence: [mk('bbb ccc', 4)] },
    ]);
    expect(segs.filter((s) => s.mark).map((s) => s.text)).toEqual(['aaa bbb']);
    expect(segs.map((s) => s.text).join('')).toBe(content);
  });

  it('lets the higher severity win when two ranges start at the same place', () => {
    const content = 'Send your OTP now';
    const mk = (quote: string) => ({ kind: 'text' as const, quote, start: 0, end: quote.length });
    const base = highAssessment().flags[0]!;
    const low = {
      ...base,
      title: 'minor',
      severity: 'low' as const,
      evidence: [mk('Send your OTP now')],
    };
    const crit = {
      ...base,
      title: 'major',
      severity: 'critical' as const,
      evidence: [mk('Send your OTP')],
    };
    for (const flags of [
      [low, crit],
      [crit, low],
    ]) {
      const segs = buildSegments(content, flags);
      expect(segs.filter((s) => s.mark).map((s) => s.mark!.title)).toEqual(['major']);
      expect(segs.map((s) => s.text).join('')).toBe(content);
    }
  });
});
