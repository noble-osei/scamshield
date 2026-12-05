import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';
import { globalIgnores } from 'eslint/config';

export default [
  globalIgnores([
    '**/node_modules/**',
    '**/.next/**',
    '**/coverage/**',
    '**/next-env.d.ts',
    'docs/**',
    'data/**',
  ]),
  ...nextVitals.map((c) => ({ ...c, files: ['apps/web/**/*.{js,jsx,ts,tsx,mjs}'] })),
  ...nextTs.map((c) => ({ ...c, files: ['apps/web/**/*.{js,jsx,ts,tsx,mjs}'] })),
  {
    files: ['apps/web/**'],
    settings: { next: { rootDir: 'apps/web' } },
  },
  ...[js.configs.recommended, ...tseslint.configs.recommended].map((c) => ({
    ...c,
    files: ['packages/core/**/*.ts'],
  })),
  {
    files: ['**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
  prettier,
];
