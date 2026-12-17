// The site's c15t config, from the site's settings: `export default defineConsentConfig(consentConfig(site))`.
// Everything c15t offers stays available: pass your own config as the second argument and it is merged in
// (scripts are added, callbacks both run, other options win over ours).

import { googleTagManager } from "@c15t/integrations/google-tag-manager";
import type { ConsentConfig } from "c15t/next";
import { capture, cookieDomainFor, isLive, messagesFor, siteTheme, type Site } from "./index.js";

type Options = NonNullable<ConsentConfig["options"]>;
type Callbacks = NonNullable<Options["callbacks"]>;

/**
 * The banner itself in PostHog: `consent_shown` every time the banner or dialog shows, and `consent_choice`
 * for every choice, with the button (all / necessary / custom), where it was made and how long it took.
 * Shown without a choice = ignored. No personal data, so these also go out cookieless. `view` ties a choice to
 * the banner it answered (a yes gives a new visitor ID); random per page load, in memory only.
 */
export function bannerEvents(): Callbacks {
  const view = Math.random().toString(36).slice(2, 10);
  return {
    onSurfaceShown: ({ surface }) => capture("consent_shown", { surface, view }),
    onChoiceRecorded: ({ snapshot, uiSource, consentAction, timeToDecisionMs }) =>
      capture("consent_choice", {
        action: consentAction,
        source: uiSource,
        statistics: !!snapshot.effectivePermissions.measurement,
        marketing: !!snapshot.effectivePermissions.marketing,
        seconds_to_decide: timeToDecisionMs === undefined ? undefined : Math.round(timeToDecisionMs / 100) / 10,
        view,
      }),
  };
}

/** Both sets of callbacks run, ours first. */
function mergeCallbacks(a: Callbacks = {}, b: Callbacks = {}): Callbacks {
  const out: Record<string, unknown> = { ...a };
  for (const [name, fn] of Object.entries(b)) {
    const ours = (a as Record<string, unknown>)[name];
    out[name] =
      typeof ours === "function" && typeof fn === "function"
        ? (...args: unknown[]) => {
            (ours as (...x: unknown[]) => void)(...args);
            return (fn as (...x: unknown[]) => unknown)(...args);
          }
        : fn;
  }
  return out as Callbacks;
}

export function consentConfig(site: Site, extra: ConsentConfig = {}): ConsentConfig {
  const host = typeof window !== "undefined" ? window.location.hostname : "";
  const defaultDomain = cookieDomainFor(site, host);

  const ours: ConsentConfig = {
    backendURL: site.backendURL,
    routePrefix: "/api/c15t",
    scripts: [
      // Only on the live hosts. Loads on every page, before a choice, with Google Consent Mode v2: everything
      // denied by default, the visitor's answer as an update (measurement → analytics_storage, marketing →
      // ad_storage, ad_user_data, ad_personalization) plus the event `consent-update`. Google's own tags follow
      // that; every other tag in the container needs GTM's "additional consent" check, or it fires before a choice.
      ...(site.gtm && isLive(site, host) ? [googleTagManager({ id: site.gtm, loadMode: "always" })] : []),
    ],
    clearOnRevocation: site.clearOnRevocation,
    options: {
      consentCategories: ["measurement", "marketing"],
      presentation: site.presentation,
      theme: siteTheme(site),
      i18n: { messages: messagesFor(site) as never },
      storageConfig: site.storageKey || defaultDomain ? { storageKey: site.storageKey, defaultDomain } : undefined,
      callbacks: bannerEvents(),
    },
  };

  const { scripts, options, ...rest } = extra;
  return {
    ...ours,
    ...rest,
    scripts: [...(ours.scripts ?? []), ...(scripts ?? [])],
    options: {
      ...ours.options,
      ...options,
      callbacks: mergeCallbacks(ours.options?.callbacks, options?.callbacks),
    },
  };
}
