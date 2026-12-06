import { createLinkIntelClient as createClient, type LinkIntelDeps } from './client';
import type { LinkIntelClient } from './types';

export { INSPECT_BUDGET_MS, type LinkIntelDeps } from './client';
export type { LinkIntelClient, LinkNetworkInfo } from './types';

/**
 * The link intel client the app uses. The Safe Browsing key is read here, on the server, and injected:
 * `client.ts` never touches the environment. No key means Safe Browsing is `unavailable`.
 */
export function createLinkIntelClient(deps: LinkIntelDeps = {}): LinkIntelClient {
  return createClient({ safeBrowsingKey: () => process.env.SAFE_BROWSING_API_KEY, ...deps });
}
