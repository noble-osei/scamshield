import type { RegionPack } from '../schemas/catalog';

const normalizeUrl = (url: string): string => {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
};

/**
 * The URLs a claim may cite (spec _root/0003 AC-7d): official list entries, official `reportTo`
 * channels and `howToVerify` pages of the region pack. A `sources[]` page counts only when it is
 * also one of those, because `sources` carries news pages too and has no source type of its own.
 */
export function officialSourceUrls(region: RegionPack | undefined): Set<string> {
  const urls = new Set<string>();
  if (!region) return urls;
  for (const list of region.officialLists)
    for (const entry of list.entries)
      if (entry.sourceType === 'official') urls.add(normalizeUrl(entry.sourceUrl));
  for (const r of region.reportTo)
    if (r.sourceType === 'official') urls.add(normalizeUrl(r.sourceUrl));
  for (const v of region.howToVerify) urls.add(normalizeUrl(v.sourceUrl));
  return urls;
}

export const isOfficialSourceUrl = (url: string, official: ReadonlySet<string>): boolean =>
  official.has(normalizeUrl(url));
