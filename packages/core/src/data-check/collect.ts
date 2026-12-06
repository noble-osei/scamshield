/** One place a URL appears: the file, the JSON path (`reportTo[3].url`) and the nearest `id` above it. */
export interface SourceRef {
  file: string;
  path: string;
  id?: string;
}

export interface CollectedUrl {
  url: string;
  /** Every place the URL appears; a URL found twice is checked once. */
  refs: SourceRef[];
}

export interface DataFile {
  /** Path shown in the report, e.g. `data/regions/gh.json`. */
  file: string;
  json: unknown;
}

const URL_KEYS = new Set(['sourceUrl', 'url']);
const isHttp = (value: string): boolean => /^https?:\/\//.test(value);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Walks every string under a `sourceUrl` or `url` key that starts with http(s)://, in file order. */
export function collectUrls(files: readonly DataFile[]): CollectedUrl[] {
  const byUrl = new Map<string, CollectedUrl>();
  const add = (url: string, ref: SourceRef): void => {
    const entry = byUrl.get(url);
    if (entry) entry.refs.push(ref);
    else byUrl.set(url, { url, refs: [ref] });
  };
  const walk = (file: string, node: unknown, path: string, id: string | undefined): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(file, child, `${path}[${i}]`, id));
      return;
    }
    if (!isRecord(node)) return;
    const here = typeof node.id === 'string' ? node.id : id;
    for (const [key, value] of Object.entries(node)) {
      const childPath = path === '' ? key : `${path}.${key}`;
      if (URL_KEYS.has(key) && typeof value === 'string' && isHttp(value))
        add(value, { file, path: childPath, ...(here !== undefined ? { id: here } : {}) });
      else walk(file, value, childPath, here);
    }
  };
  for (const { file, json } of files) walk(file, json, '', undefined);
  return [...byUrl.values()];
}

/**
 * Collected links that are not valid URLs (for example `http://[`). They are a data error: the
 * script lists every place and exits 2, instead of crashing mid-run.
 */
export function findMalformed(collected: readonly CollectedUrl[]): CollectedUrl[] {
  return collected.filter((c) => !URL.canParse(c.url));
}
