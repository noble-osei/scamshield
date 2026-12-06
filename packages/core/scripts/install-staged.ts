import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Moves what the renderer produced from its staging folder into data/eval/: each staged PNG over
 * the PNG of the same name (the PNGs first), then each staged JSONL file. Only those files are
 * replaced; anything else in `images/` stays where it is. Each rename replaces its target in one
 * step, so a stopped run leaves files that the stored sha256 checks catch, never half a file.
 */
export function installStaged(stageDir: string, evalDir: string): string[] {
  const imagesDir = join(evalDir, 'images');
  mkdirSync(imagesDir, { recursive: true });
  const installed: string[] = [];
  const stagedImages = join(stageDir, 'images');
  const pngs = existsSync(stagedImages) ? readdirSync(stagedImages).sort() : [];
  for (const name of pngs) {
    renameSync(join(stagedImages, name), join(imagesDir, name));
    installed.push(`images/${name}`);
  }
  for (const name of readdirSync(stageDir)
    .filter((n) => n.endsWith('.jsonl'))
    .sort()) {
    renameSync(join(stageDir, name), join(evalDir, name));
    installed.push(name);
  }
  return installed;
}
