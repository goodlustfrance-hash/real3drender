/** Optional audience-measurement scripts belong here, never directly in a layout.
 * No tracker is configured today. Adding/changing a provider invalidates prior consent.
 * Keep authentication, language preference and anti-bot protection outside this list.
 */
export interface TrackingScript {
  id: string;
  provider: string;
  purpose: string;
  src: string;
  cookiePrefixes?: readonly string[];
  storageKeys?: readonly string[];
}

export const OPTIONAL_TRACKING: readonly TrackingScript[] = [];

export function trackingPolicy(scripts: readonly TrackingScript[]): string {
  return `cookies-v1:${JSON.stringify(scripts)}`;
}

export const CONSENT_POLICY = trackingPolicy(OPTIONAL_TRACKING);
