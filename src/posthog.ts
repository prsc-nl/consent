// Starts PostHog in the browser, for the site's instrumentation-client.ts: `initPostHog(site)`.
// Only on the live hosts, or in a tab opened with ?posthog (it stays on for that tab; those events are
// recognisable by $host). Cookieless until a yes to statistics; <Consent> from @prsc-nl/consent/react switches it.

import posthog, { type PostHogConfig } from "posthog-js";
import { isLive, POSTHOG_CONSENT_OPTIONS, posthogHosts, setPostHogInstance, type PostHogLike, type Site } from "./index.js";

/** True in a tab opened with ?posthog, for testing on a preview or locally. */
export function posthogTestMode() {
  try {
    if (new URLSearchParams(window.location.search).has("posthog")) sessionStorage.setItem("posthog", "1");
    return sessionStorage.getItem("posthog") === "1";
  } catch {
    return false;
  }
}

export function initPostHog(site: Site, init: Partial<PostHogConfig> = {}) {
  const ph = site.posthog;
  if (typeof window === "undefined" || !ph?.token) return undefined;
  if (!isLive(site, window.location.hostname) && !posthogTestMode()) return undefined;
  posthog.init(ph.token, {
    api_host: ph.path,
    ui_host: posthogHosts(ph.region).ui,
    ...(ph.defaults ? { defaults: ph.defaults as PostHogConfig["defaults"] } : {}),
    person_profiles: "identified_only",
    ...POSTHOG_CONSENT_OPTIONS,
    // Recordings start after a yes (<Consent>), never before.
    disable_session_recording: true,
    ...(ph.init as Partial<PostHogConfig>),
    ...init,
  });
  setPostHogInstance(posthog as unknown as PostHogLike);
  return posthog;
}
