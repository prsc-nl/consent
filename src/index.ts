// @prsc-nl/consent: PRSC's cookie banner and statistics setup for a Next.js site, on top of c15t.
// This entry has no runtime dependencies: the site's settings (`defineSite`) and the helpers every other entry
// shares. It is also read at build time, outside the app.

import type { ConsentConfig } from "c15t/next";

type ProviderOptions = NonNullable<ConsentConfig["options"]>;
/** c15t's theme (tokens, consentActions, slots). The font is set per place by this package. */
export type Theme = NonNullable<ProviderOptions["theme"]>;
/** c15t's presentation: where the banner sits and how its buttons are ordered. */
export type Presentation = NonNullable<ProviderOptions["presentation"]>;
type ClearOnRevocation = NonNullable<ConsentConfig["clearOnRevocation"]>;

/** The copy for one language. */
export interface Copy {
  /** The banner's sentence. The privacy link follows it. */
  description: string;
  /** The privacy link's label. */
  privacy: string;
  /** The label for reopening the settings (footer link). */
  settings: string;
  /** The privacy page for this language, when it differs from `privacy` in the site settings. */
  privacyPath?: string;
  /** c15t's own message keys (buttons, dialog, categories), passed to c15t as they are. */
  messages?: Record<string, unknown>;
}

export interface PostHogSettings {
  /** The project token (phc_…), usually `process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`. Without it PostHog stays off. */
  token: string | undefined;
  /** Where requests go on the site itself, so ad blockers leave them alone. Default `/ingest`. */
  path?: string;
  /** PostHog's region. Default `eu`. */
  region?: "eu" | "us";
  /** posthog-js's `defaults` date. */
  defaults?: string;
  /** Session recordings after a yes to statistics, on the site (never in the portal). Default true. */
  sessionReplay?: boolean;
  /** Extra posthog-js init options for the site, spread over ours. */
  init?: Record<string, unknown>;
  /** Query parameters whose values are emptied in the portal, on top of the defaults (`email`, `m`, `u`, `p`, `e`, `mid`, `uid`). */
  scrubParams?: string[];
}

export interface SiteSettings {
  /** The project's domains, without www (e.g. `["bloom-merwede.nl"]`). The portal may be on another one. */
  domains: string[];
  /** The hosts where GTM and PostHog run. Default: every domain with and without `www.`. */
  liveHosts?: string[];
  /** The privacy page's path. */
  privacy: string;
  /** Copy per language; the first is the default. */
  languages: Record<string, Copy>;
  /** The client's Google Tag Manager container, loaded on every page with Consent Mode v2. */
  gtm?: string;
  posthog?: PostHogSettings;
  /** c15t's theme, without the font (see `fonts`). */
  theme?: Theme;
  /** The banner's font: a CSS font-family on the site; a family name and a font file for the portal script. */
  fonts?: {
    site?: string;
    /** `file` is a module path (e.g. `@fontsource-variable/geist/files/geist-latin-wght-normal.woff2`). */
    portal?: { family: string; file: string };
  };
  presentation?: Presentation;
  /** Wait this many ms before showing the banner, so the page comes first. Default 0. */
  bannerDelay?: number;
  /** Cookies to clear when a category is withdrawn, on top of the defaults. */
  clearOnRevocation?: ClearOnRevocation;
  /** The consent cookie's name, when it can't be c15t's default. */
  storageKey?: string;
  /** PRSC's consent server. A new host has to be on its `trustedOrigins`. */
  backendURL?: string;
  /** Extra CSS for the portal script's banner (c15t's `ui.css`). */
  portalCss?: string;
}

export interface Site extends SiteSettings {
  liveHosts: string[];
  backendURL: string;
  defaultLanguage: string;
  posthog?: PostHogSettings & { path: string; region: "eu" | "us" };
  clearOnRevocation: ClearOnRevocation;
}

export const DEFAULT_BACKEND_URL = "https://consent.prsc.nl";

/** Cookies of the tools we use, cleared when their category is withdrawn. */
const DEFAULT_CLEAR: ClearOnRevocation = {
  measurement: { cookies: ["_ga", "_ga_*", "_clck", "_clsk", "ph_*"] },
  marketing: { cookies: ["_fbp", "_fbc", "_gcl_*"] },
};

/** The site's settings, with defaults filled in. Everything else in this package takes the result. */
export function defineSite(settings: SiteSettings): Site {
  const languages = Object.keys(settings.languages);
  if (!languages.length) throw new Error("@prsc-nl/consent: `languages` needs at least one language");
  type Targets = { cookies?: readonly unknown[] } & Record<string, unknown>;
  const clear: Record<string, Targets> = { ...(DEFAULT_CLEAR as Record<string, Targets>) };
  for (const [category, value] of Object.entries((settings.clearOnRevocation ?? {}) as Record<string, Targets | undefined>)) {
    const cookies = value?.cookies ?? [];
    clear[category] = { ...clear[category], ...value, cookies: [...new Set([...(clear[category]?.cookies ?? []), ...cookies])] };
  }
  return {
    ...settings,
    liveHosts: settings.liveHosts ?? settings.domains.flatMap((d) => [d, `www.${d}`]),
    backendURL: settings.backendURL ?? DEFAULT_BACKEND_URL,
    defaultLanguage: languages[0]!,
    posthog: settings.posthog && { ...settings.posthog, path: settings.posthog.path ?? "/ingest", region: settings.posthog.region ?? "eu" },
    clearOnRevocation: clear as ClearOnRevocation,
  };
}

/** The project domain a host belongs to, or undefined (previews, localhost). */
export const domainOf = (site: Site, host: string) => site.domains.find((d) => host === d || host.endsWith(`.${d}`));

/** The consent cookie's domain: the whole domain, so site and portal on it share one choice. Host-only elsewhere. */
export const cookieDomainFor = (site: Site, host: string) => {
  const d = domainOf(site, host);
  return d ? `.${d}` : undefined;
};

/** Whether GTM and PostHog may run here: the live hosts only, so tests and previews stay out of the numbers. */
export const isLive = (site: Site, host: string) => site.liveHosts.includes(host);

/** The copy for a language, falling back to the default language. */
export const copyFor = (site: Site, language?: string) =>
  site.languages[language && site.languages[language] ? language : site.defaultLanguage]!;

/** c15t's messages per language, with the banner's sentence in it (the portal shows it without a link). */
export const messagesFor = (site: Site) =>
  Object.fromEntries(
    Object.entries(site.languages).map(([lang, c]) => {
      const m = (c.messages ?? {}) as { cookieBanner?: Record<string, unknown> };
      return [lang, { ...m, cookieBanner: { ...m.cookieBanner, description: c.description } }];
    }),
  );

/** The theme with a font family filled in: `site` for the site, the portal's family for the script. */
export const themeFor = (site: Site, fontFamily?: string): Theme | undefined => {
  if (!site.theme && !fontFamily) return undefined;
  const t = (site.theme ?? {}) as Theme & { typography?: Record<string, unknown> };
  return fontFamily ? ({ ...t, typography: { ...t.typography, fontFamily } } as Theme) : t;
};

/** The theme for the site, for c15t's `<ConsentTheme>` in the root layout and for c15t.config.ts. */
export const siteTheme = (site: Site) => themeFor(site, site.fonts?.site);

/** PostHog's hosts for a region: ingestion, static assets, app. */
export const posthogHosts = (region: "eu" | "us") => ({
  api: `https://${region}.i.posthog.com`,
  assets: `https://${region}-assets.i.posthog.com`,
  ui: `https://${region}.posthog.com`,
});

/** posthog-js's own consent record: a cookie, written only once someone chooses. */
export const POSTHOG_CONSENT_COOKIE = "ph_consent";

/**
 * PostHog without cookies until a yes to statistics: before a choice and after a no it counts with a daily
 * rotating hash made on PostHog's side (needs "Cookieless server hash mode" on in the project's settings).
 * A yes writes `ph_consent=1` and PostHog's cookie, and gives the visitor a fresh ID.
 */
export const POSTHOG_CONSENT_OPTIONS = {
  cookieless_mode: "on_reject",
  opt_out_capturing_by_default: true,
  opt_out_capturing_persistence_type: "cookie",
  consent_persistence_name: POSTHOG_CONSENT_COOKIE,
} as const;

/** The posthog-js instance, once `initPostHog` (from `@prsc-nl/consent/posthog`) has started it. */
export interface PostHogLike {
  __loaded?: boolean;
  capture: (event: string, properties?: Record<string, unknown>) => unknown;
  opt_in_capturing: (options?: { captureEventName?: string | null }) => void;
  opt_out_capturing: () => void;
  get_explicit_consent_status: () => "granted" | "denied" | "pending";
  startSessionRecording: () => void;
  stopSessionRecording: () => void;
}

const KEY = "__prscConsentPostHog";
/** The running PostHog, or undefined (not on a live host, or no token). Kept on window so every bundle sees it. */
export const posthogInstance = (): PostHogLike | undefined =>
  typeof window === "undefined" ? undefined : (window as unknown as Record<string, PostHogLike | undefined>)[KEY];
/** @internal */
export const setPostHogInstance = (ph: PostHogLike) => {
  (window as unknown as Record<string, PostHogLike>)[KEY] = ph;
};

/** Send an event to PostHog if it runs here; a no-op otherwise. */
export const capture = (event: string, properties?: Record<string, unknown>) => {
  const ph = posthogInstance();
  if (ph?.__loaded) ph.capture(event, properties);
};
