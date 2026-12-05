// Lets Node 24 run the package's TypeScript directly (no tsx/esbuild): the sources use
// extensionless relative imports, so retry a failed relative import as `.ts` or `/index.ts`.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (!specifier.startsWith('.') || !['ERR_MODULE_NOT_FOUND', 'ERR_UNSUPPORTED_DIR_IMPORT'].includes(err?.code)) throw err;
    for (const suffix of ['.ts', '/index.ts']) {
      try {
        return await nextResolve(specifier + suffix, context);
      } catch {
        /* try the next candidate */
      }
    }
    throw err;
  }
}
`),
  import.meta.url,
);
