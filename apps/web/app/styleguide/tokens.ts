import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const COLOR_TOKENS = [
  ['--bg', 'Page background'],
  ['--surface-1', 'Cards, input'],
  ['--surface-2', 'Raised, hover, popovers'],
  ['--border', 'Hairlines'],
  ['--border-strong', 'Dividers, focus-adjacent'],
  ['--text', 'Primary text'],
  ['--text-muted', 'Secondary text'],
  ['--text-faint', 'Disabled, decorative, or ≥24px on --bg only'],
  ['--accent', 'Brand accent, used sparingly'],
  ['--accent-ink', 'Text on accent buttons'],
  ['--risk-low', 'Low risk only'],
  ['--risk-suspicious', 'Suspicious only'],
  ['--risk-high', 'High risk only'],
  ['--evidence-bg', 'Evidence highlight (high)'],
] as const;

export const SPACE_TOKENS = [
  '--space-1',
  '--space-2',
  '--space-3',
  '--space-4',
  '--space-6',
  '--space-8',
  '--space-12',
  '--space-16',
  '--space-24',
  '--space-32',
] as const;

export const RADIUS_TOKENS = [
  ['--radius-control', 'Inputs, buttons'],
  ['--radius-card', 'Cards'],
  ['--radius-panel', 'Big panels'],
] as const;

/** Read token values from globals.css at build time so the page never hard-codes them. */
export function readTokenValues(): Record<string, string> {
  const css = readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf8');
  const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  const values: Record<string, string> = {};
  for (const m of rootBlock.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    const [, name, value] = m;
    if (name && value) values[name] = value.trim();
  }
  return values;
}
