import { describe, expect, it } from 'vitest';
import { GuidedSchema } from './guided';

describe('GuidedSchema', () => {
  it('accepts a job and an investment object, with every field optional', () => {
    expect(GuidedSchema.parse({ kind: 'job' })).toEqual({ kind: 'job' });
    expect(GuidedSchema.parse({ kind: 'investment' })).toEqual({ kind: 'investment' });
    expect(
      GuidedSchema.parse({
        kind: 'job',
        contactChannel: 'whatsapp',
        askedToPay: 'yes',
        payAmount: ' GH₵350 ',
        organisation: 'Armed Forces',
        promise: 'Soldier',
      }),
    ).toMatchObject({ payAmount: 'GH₵350' });
    expect(
      GuidedSchema.parse({
        kind: 'investment',
        deposit: '200',
        promisedReturn: '40% monthly',
        recruitBonus: 'unsure',
      }),
    ).toMatchObject({ promisedReturn: '40% monthly' });
  });

  it('is strict: an unknown field, a foreign field or a wrong type is refused', () => {
    expect(GuidedSchema.safeParse({ kind: 'job', extra: 1 }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'job', deposit: '1' }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'investment', askedToPay: 'yes' }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'job', askedToPay: true }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'job', contactChannel: 'pigeon' }).success).toBe(false);
  });

  it('needs a kind: an empty object does not parse (the route drops it first)', () => {
    expect(GuidedSchema.safeParse({}).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'message' }).success).toBe(false);
  });

  it('caps the length of every answer', () => {
    const long = (n: number) => 'x'.repeat(n);
    expect(GuidedSchema.safeParse({ kind: 'job', payAmount: long(40) }).success).toBe(true);
    expect(GuidedSchema.safeParse({ kind: 'job', payAmount: long(41) }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'job', organisation: long(101) }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'job', promise: long(201) }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'investment', deposit: long(41) }).success).toBe(false);
    expect(GuidedSchema.safeParse({ kind: 'investment', promisedReturn: long(101) }).success).toBe(
      false,
    );
  });
});
