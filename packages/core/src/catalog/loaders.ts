import type { z } from 'zod';
import {
  CoreCatalogSchema,
  RegionPackSchema,
  type CoreCatalog,
  type RegionPack,
} from '../schemas/catalog';

export interface LoadIssue {
  path: string;
  message: string;
}

export interface LoadError {
  message: string;
  issues: LoadIssue[];
}

export type LoadResult<T> = { ok: true; data: T } | { ok: false; error: LoadError };

function parseWith<T>(schema: z.ZodType<T>, label: string, json: unknown): LoadResult<T> {
  const parsed = schema.safeParse(json);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issues = parsed.error.issues.map((i) => ({
    path: i.path.map(String).join('.'),
    message: i.message,
  }));
  return { ok: false, error: { message: `Invalid ${label}: ${issues.length} issue(s)`, issues } };
}

/** Validate an already-parsed core catalog (the caller reads the file; core never touches fs). */
export function loadCoreCatalog(json: unknown): LoadResult<CoreCatalog> {
  return parseWith(CoreCatalogSchema, 'core catalog', json);
}

/** Validate an already-parsed region pack. */
export function loadRegionPack(json: unknown): LoadResult<RegionPack> {
  return parseWith(RegionPackSchema, 'region pack', json);
}
