import { describe, expect, it } from 'vitest';
import { AssessmentSchema, ReportToSchema, type Assessment } from './assessment';

type Json = Record<string, unknown>;

function valid() {
  return {
    id: '3f0c1f0e-6a52-4c53-9d1e-0c1f1a2b3c4d',
    createdAt: '2026-12-05T10:00:00.000Z',
    inputType: 'text',
    category: 'message',
    region: 'gh',
    risk: 'high',
    confidence: 'medium',
    summary: 'This message asks for your MoMo PIN. Do not reply.',
    flags: [
      {
        indicatorId: 'gh-momo-pin-request',
        title: 'Asks for your MoMo PIN',
        why: 'Providers never ask for your PIN.',
        severity: 'critical',
        source: 'rule',
        evidence: [
          { kind: 'text', quote: 'enter your pin', start: 10, end: 24 },
          { kind: 'image', description: 'Screenshot of an SMS', box: [0.1, 0.2, 0.5, 0.4] },
          { kind: 'url', url: 'http://mtn-pay.example', part: 'domain', detail: 'Imitates MTN' },
        ],
      },
      {
        indicatorId: 'ai:fake-agent',
        title: 'Claims to be an agent',
        why: 'No way to verify.',
        severity: 'low',
        source: 'ai',
        evidence: [{ kind: 'text', quote: 'agent', start: 0, end: 5 }],
      },
    ],
    claims: [{ text: 'Licensed', status: 'unverifiable', note: 'No licence number given' }],
    unverified: ['Sender identity'],
    links: [
      {
        input: 'bit.ly/x',
        finalUrl: 'https://example.com/',
        hops: 1,
        domain: 'example.com',
        domainAgeDays: 3,
        shortener: true,
        safeBrowsing: 'unavailable',
      },
    ],
    recommendations: [
      { id: 'dont-pay', title: "Don't pay", body: 'Hard to recover.', urgency: 'now' },
    ],
    reportTo: [
      {
        id: 'gh-csa-report',
        name: 'CSA',
        channels: [{ type: 'phone', value: '292' }],
        sourceUrl: 'https://csa.gov.gh/cert-gh-alert32.php',
        sourceType: 'official',
        tip: 'Call before you pay.',
      },
    ],
    engine: {
      version: '0.0.0',
      rulesVersion: 'core@0.1.0+gh@0.2.0',
      latencyMs: 1200,
      degraded: false,
    },
  };
}

const ok = (v: unknown) => AssessmentSchema.safeParse(v).success;

describe('AssessmentSchema', () => {
  it('accepts a full valid assessment', () => {
    const r = AssessmentSchema.safeParse(valid());
    expect(r.success).toBe(true);
    if (r.success) {
      const a: Assessment = r.data;
      expect(a.flags[0]?.evidence).toHaveLength(3);
    }
  });

  it('accepts a minimal assessment (optional fields omitted, region global)', () => {
    const a = valid() as Json;
    delete a.category;
    delete a.claims;
    a.region = 'global';
    a.flags = [];
    a.reportTo = [];
    expect(ok(a)).toBe(true);
  });

  it("rejects risk 'safe' and other values outside low|suspicious|high", () => {
    for (const risk of ['safe', 'critical', 'medium', 'HIGH', '']) {
      expect(ok({ ...valid(), risk }), risk).toBe(false);
    }
  });

  it('rejects a flag with no evidence', () => {
    const a = valid();
    a.flags[0]!.evidence = [];
    expect(ok(a)).toBe(false);
  });

  it('rejects bad region codes', () => {
    for (const region of ['GH', 'gha', 'g', '', 'Global']) {
      expect(ok({ ...valid(), region }), region).toBe(false);
    }
  });

  it('rejects image boxes outside 0..1 or not of length 4', () => {
    for (const box of [
      [0, 0, 1, 1.2],
      [-0.1, 0, 1, 1],
      [0, 0, 1],
      [0, 0, 1, 1, 1],
    ]) {
      const a = valid();
      (a.flags[0]!.evidence[1] as Json).box = box;
      expect(ok(a), JSON.stringify(box)).toBe(false);
    }
  });

  it('rejects text evidence with end before start or negative offsets', () => {
    for (const [start, end] of [
      [10, 5],
      [-1, 3],
    ] as const) {
      const a = valid();
      Object.assign(a.flags[0]!.evidence[0]!, { start, end });
      expect(ok(a), `${start}-${end}`).toBe(false);
    }
  });

  it('rejects an unknown evidence kind and an invalid url part', () => {
    const a = valid();
    (a.flags[0]!.evidence[0] as Json).kind = 'audio';
    expect(ok(a)).toBe(false);
    const b = valid();
    (b.flags[0]!.evidence[2] as Json).part = 'query';
    expect(ok(b)).toBe(false);
  });

  it('rejects malformed AI-only flag ids', () => {
    for (const indicatorId of ['ai:', 'AI:Fake', 'ai: x', '']) {
      const a = valid();
      a.flags[0]!.indicatorId = indicatorId;
      expect(ok(a), indicatorId).toBe(false);
    }
  });

  it('rejects an unknown key (strict)', () => {
    expect(ok({ ...valid(), score: 9 })).toBe(false);
  });

  it('rejects a non-uuid id and a non-ISO createdAt', () => {
    expect(ok({ ...valid(), id: 'abc' })).toBe(false);
    expect(ok({ ...valid(), createdAt: 'yesterday' })).toBe(false);
  });

  it('rejects negative hops and domain age', () => {
    const a = valid();
    a.links[0]!.hops = -1;
    expect(ok(a)).toBe(false);
    const b = valid();
    b.links[0]!.domainAgeDays = -2;
    expect(ok(b)).toBe(false);
  });
});

describe('ReportToSchema (extended contract)', () => {
  const base = () => valid().reportTo[0]!;

  it('requires id and sourceType', () => {
    const noId = { ...base() } as Json;
    delete noId.id;
    expect(ReportToSchema.safeParse(noId).success).toBe(false);
    const noType = { ...base() } as Json;
    delete noType.sourceType;
    expect(ReportToSchema.safeParse(noType).success).toBe(false);
  });

  it('accepts official, news and state-news; tip and note are optional', () => {
    for (const sourceType of ['official', 'news', 'state-news']) {
      expect(
        ReportToSchema.safeParse({ ...base(), sourceType, note: 'Re-check before use' }).success,
      ).toBe(true);
    }
  });

  it('rejects catalog-only fields (for, extraSources)', () => {
    expect(ReportToSchema.safeParse({ ...base(), for: ['all'] }).success).toBe(false);
    expect(
      ReportToSchema.safeParse({ ...base(), extraSources: ['https://a.example'] }).success,
    ).toBe(false);
  });

  it('requires an https sourceUrl', () => {
    expect(ReportToSchema.safeParse({ ...base(), sourceUrl: 'http://x.example' }).success).toBe(
      false,
    );
  });
});
