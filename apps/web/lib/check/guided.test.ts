import { describe, expect, it } from 'vitest';
import { BANNED } from './copy.test';
import { buildGuided, EMPTY_GUIDED, GUIDED_COPY, type GuidedState } from './guided';
import { buildFormData, buildRequestBody } from './submit';

const state = (over: Partial<GuidedState> = {}): GuidedState => ({ ...EMPTY_GUIDED, ...over });

describe('buildGuided (AC-9: what is sent per category)', () => {
  it('sends nothing for no category, message, link and other', () => {
    const s = state({ job: { askedToPay: 'yes' }, investment: { deposit: '500' } });
    expect(buildGuided(null, s)).toBeUndefined();
    expect(buildGuided('message', s)).toBeUndefined();
    expect(buildGuided('link', s)).toBeUndefined();
    expect(buildGuided('other', s)).toBeUndefined();
  });

  it('sends only the job answers for a job check, even if investment answers exist', () => {
    const g = buildGuided(
      'job',
      state({
        job: { contactChannel: 'whatsapp', askedToPay: 'yes', payAmount: ' GH₵350 ' },
        investment: { deposit: '500', promisedReturn: '40% monthly' },
      }),
    );
    expect(g).toEqual({
      kind: 'job',
      contactChannel: 'whatsapp',
      askedToPay: 'yes',
      payAmount: 'GH₵350',
    });
  });

  it('sends only the investment answers for an investment check', () => {
    const g = buildGuided(
      'investment',
      state({
        job: { askedToPay: 'yes', promise: 'driver' },
        investment: { deposit: '500', recruitBonus: 'unsure', organisation: 'Ghstore' },
      }),
    );
    expect(g).toEqual({
      kind: 'investment',
      deposit: '500',
      recruitBonus: 'unsure',
      organisation: 'Ghstore',
    });
  });

  it('does not send empty or blank answers, or an empty object', () => {
    expect(
      buildGuided('job', state({ job: { organisation: '   ', promise: '' } })),
    ).toBeUndefined();
    expect(buildGuided('investment', state())).toBeUndefined();
    expect(buildGuided('job', state({ job: { organisation: ' Acme ', promise: '' } }))).toEqual({
      kind: 'job',
      organisation: 'Acme',
    });
  });

  it('keeps answers across a category switch: switching back sends them again', () => {
    const s = state({ job: { promise: 'driver' }, investment: { deposit: '500' } });
    expect(buildGuided('job', s)).toEqual({ kind: 'job', promise: 'driver' });
    expect(buildGuided('investment', s)).toEqual({ kind: 'investment', deposit: '500' });
    expect(buildGuided('job', s)).toEqual({ kind: 'job', promise: 'driver' });
  });

  it('drops a pay amount unless the person said they were asked to pay', () => {
    expect(buildGuided('job', state({ job: { askedToPay: 'no', payAmount: '350' } }))).toEqual({
      kind: 'job',
      askedToPay: 'no',
    });
    expect(buildGuided('job', state({ job: { payAmount: '350' } }))).toBeUndefined();
  });
});

describe('guided in the request', () => {
  const guided = { kind: 'job' as const, askedToPay: 'yes' as const };

  it('JSON body carries guided as an object, and omits it when absent', () => {
    expect(buildRequestBody('hello', 'gh', 'job', guided)).toEqual({
      text: 'hello',
      region: 'gh',
      category: 'job',
      guided,
    });
    expect('guided' in buildRequestBody('hello', 'gh', 'job')).toBe(false);
  });

  it('multipart carries guided as one JSON string field, and omits it when absent', () => {
    const blob = new Blob(['x'], { type: 'image/webp' });
    const { form } = buildFormData('hi', 'gh', 'job', blob, guided);
    expect(form.get('guided')).toBe(JSON.stringify(guided));
    expect(buildFormData('hi', 'gh', 'job', blob).form.has('guided')).toBe(false);
  });
});

describe('guided copy', () => {
  it('uses no banned certainty words', () => {
    expect(Object.values(GUIDED_COPY.job).join('\n')).not.toMatch(BANNED);
    expect(Object.values(GUIDED_COPY.investment).join('\n')).not.toMatch(BANNED);
  });
});
