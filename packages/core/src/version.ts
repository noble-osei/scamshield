/** "core@<v>" for global, "core@<v>+<code>@<v>" with a region (docs: engine.rulesVersion). */
export function formatRulesVersion(
  coreVersion: string,
  region?: { code: string; version: string },
): string {
  return region ? `core@${coreVersion}+${region.code}@${region.version}` : `core@${coreVersion}`;
}
