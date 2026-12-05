export type RegionGuessInput = {
  saved?: string | null;
  timeZone?: string | null;
  languages?: readonly string[] | null;
  /** Region codes that exist; a saved value outside this list is ignored. */
  known?: readonly string[];
};

/**
 * AC-3: a saved choice wins; else `gh` for the Africa/Accra time zone or a `-GH` browser language;
 * else `global`. Browser hints only: no IP lookup, no network.
 */
export function guessRegion({ saved, timeZone, languages, known }: RegionGuessInput): string {
  if (saved && (!known || known.includes(saved))) return saved;
  const gh = timeZone === 'Africa/Accra' || (languages ?? []).some((l) => /-gh$/i.test(l.trim()));
  const guess = gh ? 'gh' : 'global';
  return !known || known.includes(guess) ? guess : 'global';
}
