import { describe, expect, it } from 'vitest';
import { makeCore, makeRegion } from '../test-fixtures';
import { CoreCatalogSchema, RegionPackSchema } from '../schemas/catalog';
import { buildLlmHints } from './hints';

describe('buildLlmHints', () => {
  it('collects non-empty llmHints from core and region indicators', () => {
    const core = CoreCatalogSchema.parse({
      ...makeCore(),
      indicators: makeCore().indicators.map((i) => ({ ...i, llmHint: 'A hint.' })),
    });
    const r = makeRegion();
    const region = RegionPackSchema.parse({
      ...r,
      indicators: r.indicators.map((i) => ({ ...i, llmHint: 'Region hint.' })),
    });
    const hints = buildLlmHints(core, region);
    expect(hints['credential-request']).toBe('A hint.');
    expect(hints['gh-momo-pin-request']).toBe('Region hint.');
  });

  it('skips indicators with an empty hint', () => {
    const core = CoreCatalogSchema.parse(makeCore());
    expect(buildLlmHints(core)).toEqual({});
  });
});
