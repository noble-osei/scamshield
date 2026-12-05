import {
  loadCoreCatalog,
  loadRegionPack,
  type CoreCatalog,
  type RegionPack,
} from '@scamshield/core';
import coreJson from '../../../../data/indicators/core.json';
import ghJson from '../../../../data/regions/gh.json';

/** Throws at module load when product content is invalid, so a bad data file fails the build, not a request. */
function must<T>(
  label: string,
  result: ReturnType<typeof loadCoreCatalog> | ReturnType<typeof loadRegionPack>,
): T {
  if (result.ok) return result.data as T;
  const issues = result.error.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
  throw new Error(`${label}: ${result.error.message} (${issues})`);
}

export const catalog: CoreCatalog = must('core catalog', loadCoreCatalog(coreJson));

const packs: RegionPack[] = [must<RegionPack>('region pack gh', loadRegionPack(ghJson))];

/** Loaded region packs by code. `global` is not a pack: it means "no region". */
export const regions: ReadonlyMap<string, RegionPack> = new Map(packs.map((p) => [p.code, p]));
