import type { RegionOption } from './constants';

/** `Global` first, then every loaded region pack by name (spec web/0002 value sourcing). */
export function regionOptions(
  packs: ReadonlyMap<string, { code: string; name: string }>,
): RegionOption[] {
  return [
    { code: 'global', name: 'Global' },
    ...[...packs.values()].map(({ code, name }) => ({ code, name })),
  ];
}
