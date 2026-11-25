"use client";

import Script from "next/script";
import { OPTIONAL_TRACKING } from "@/lib/privacy/tracking-config";
import { useCookieConsent } from "./CookieConsent";

/** No scripts, preloads, pixels or consent-mode pings are rendered before an explicit opt-in.
 * All optional tracking integrations must use this component and the central registry.
 */
export function ConsentTracking() {
  const consent = useCookieConsent();
  if (consent !== "accepted") return null;
  return <>{OPTIONAL_TRACKING.map(script => <Script key={script.id} id={script.id} src={script.src} strategy="afterInteractive" data-r3d-tracking={script.id} />)}</>;
}
