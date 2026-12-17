# @prsc-nl/consent

PRSC's cookie banner and statistics for a Next.js site, on top of [c15t](https://c15t.com). One settings object gives you:

- **The banner** (c15t, with our consent server `consent.prsc.nl`), in your copy and look.
- **Google Tag Manager** on every page with Google Consent Mode v2: everything denied until the visitor chooses.
- **PostHog without cookies** for everyone, and with a cookie and session recordings after a yes to statistics. The visitor keeps one ID from page to page.
- **Events about the banner itself** (`consent_shown`, `consent_choice`) and a `404` event.
- **The banner for a client portal** you don't build (NieuwbouwOffice on `account.<domain>`): one script tag, the same banner, GTM and PostHog, with the portal's URLs scrubbed.

It's a thin layer: c15t stays in the site, and everything c15t offers can still be passed in (see [Flexibility](#flexibility)).

## Add it to a site

1. Install: `bun add @prsc-nl/consent c15t posthog-js`.
2. Write `lib/consent.ts` with `defineSite` (below). It's the only file with the site's own settings.
3. Add the files in [Files](#files).
4. **Consent server:** add the site's hosts (live domain, `*.domain`, the `prsc.dev` preview) to `trustedOrigins` in `consent-server` and push. Without this, choices are refused with `DOMAIN_NOT_ALLOWED`.
5. **PostHog:** create the project (EU) and connect it to the Vercel project with PostHog's Vercel integration, which sets `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`. In the project's settings, switch on:
   - "Cookieless server hash mode" (without it the cookieless events are dropped);
   - IP anonymisation;
   - exception autocapture.

   Then add the authorised URLs: the live domain and the portal's.
6. **GTM:** every tag in the container other than Google's own needs GTM's "additional consent" check, or it fires before a choice.
7. **Vercel:** switch on Web Analytics for the project (`<Analytics />` from `@vercel/analytics/next` in the root layout); it runs without cookies.
8. **Privacy page:** what runs without consent, what runs after it, and the link to change the choice.
9. Check on the live domain:
   - the banner appears;
   - declining leaves no `_ga` or `ph_*` cookies, and accepting sets them;
   - the footer link opens the settings again;
   - after accepting, a few full page loads keep the same `distinct_id` in the `ph_*` cookie.

## The settings

```ts
// lib/consent.ts
import { defineSite } from "@prsc-nl/consent";

export const site = defineSite({
  domains: ["example.nl"],                // without www; add the portal's domain if it differs
  privacy: "/privacy",
  gtm: "GTM-XXXXXXX",                     // optional
  posthog: { token: process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN, path: "/ingest" }, // optional
  theme: { colors: { primary: "#B45F27" } },  // c15t's theme, without the font
  fonts: {
    site: "var(--font-geist), system-ui, sans-serif",
    portal: { family: "Geist Example", file: "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2" },
  },
  bannerDelay: 3000,                      // optional: let the page come first
  languages: {
    nl: {                                 // the first language is the default
      description: "Voor statistieken en om onze advertenties te meten. Zonder toestemming tellen we alleen bezoeken, zonder cookies.",
      privacy: "Privacy en cookies",
      settings: "Cookie-instellingen",
      messages: { common: { acceptAll: "Accepteren", rejectAll: "Weigeren" } }, // c15t's own message keys
    },
  },
});
```

Also available:

- `presentation`: where the banner sits and how its buttons are ordered (c15t's own format).
- `liveHosts`: default is every domain with and without `www.`.
- `clearOnRevocation`: added to the defaults.
- `storageKey`: a different name for the consent cookie.
- `portalCss`.
- `backendURL`.
- Per language: `privacyPath`.
- Under `posthog`: `region`, `defaults`, `sessionReplay`, `init` and `scrubParams`.

GTM and PostHog only run on the live hosts, so previews and localhost stay out of the numbers. To try PostHog on a preview or locally, open a page with `?posthog`. It stays on for that tab, and its events are recognisable by `$host`.

## Files

```ts
// c15t.config.ts
import { consentConfig } from "@prsc-nl/consent/c15t";
import { defineConsentConfig } from "c15t/next";
import { site } from "./lib/consent";
export default defineConsentConfig(consentConfig(site));
```

```ts
// instrumentation-client.ts
import { initPostHog } from "@prsc-nl/consent/posthog";
import { site } from "./lib/consent";
initPostHog(site);
```

```ts
// next.config.ts: PostHog's rewrites, a redirect that drops trailing slashes (PostHog needs
// skipTrailingSlashRedirect, which would stop Next from doing it), and c15t's build step
// (a consent-server outage doesn't block deploys). The site's own rewrites and redirects are kept.
import { withConsent } from "@prsc-nl/consent/next";
import { site } from "./lib/consent";
export default withConsent(nextConfig, site);
```

```ts
// app/api/c15t/[...c15t]/route.ts: the browser resolves consent here, so pages stay static
import { createConsentRoute } from "c15t/next/api";
export const { GET } = createConsentRoute();
```

```tsx
// components/Consent.tsx: the banner, the settings dialog and the PostHog switch
"use client";
import { Consent as Banner } from "@prsc-nl/consent/react";
import Link from "next/link";
import { site } from "@/lib/consent";

export function Consent() {
  return <Banner site={site} privacyLink={({ href, children }) => <Link href={href}>{children}</Link>} />;
}
```

```tsx
// app/layout.tsx
import { siteTheme } from "@prsc-nl/consent";
import { ConsentRoot, ConsentTheme } from "c15t/next";

<body>
  <ConsentTheme theme={siteTheme(site)} />
  <ConsentRoot>
    {children}
    <Consent />
  </ConsentRoot>
</body>
```

```tsx
// Footer: reopening the settings
import { ConsentDialogLink } from "c15t/next";
<ConsentDialogLink>{site.languages.nl.settings}</ConsentDialogLink>
```

```tsx
// app/not-found.tsx: the 404 event (which old links need a redirect after a relaunch)
import { NotFoundEvent } from "@prsc-nl/consent/react";
```

If the site has a `proxy.ts` (for example next-intl), exclude `/api/c15t`, `/consent.js`, `/consent/` and the PostHog path from it.

### A client portal

```ts
// app/consent.js/route.ts
import { portalScript } from "@prsc-nl/consent/portal";
export const GET = portalScript(site);

// app/consent/[file]/route.ts: c15t's script build and the font, so the portal loads nothing from a CDN
import { portalFiles } from "@prsc-nl/consent/portal";
export const { GET, generateStaticParams } = portalFiles(site);
```

The portal's header gets `<script src="https://<site>/consent.js" defer></script>` and a link to `#c15t-preferences`. The consent cookie is on the whole domain, so one choice holds on the site and in the portal when both are on it. The portal's language comes from `<html lang>`. PostHog runs there without session replay, and every event is scrubbed before it leaves the browser:

- hex tokens in paths become `:token`;
- the values of `email`, `m`, `u`, `p`, `e`, `mid` and `uid` (plus your `scrubParams`) are emptied;
- e-mail addresses are removed from every string.

## Flexibility

- `consentConfig(site, extra)` takes any c15t config. `scripts` are added to ours, `options.callbacks` run after ours, and other options win over ours.
- `<Consent banner={…} dialog={…}>` passes props to c15t's `<ConsentBanner>` and `<ConsentDialog>`.
- Using your own banner? Call `usePostHogConsent(site)` inside `<ConsentRoot>` and PostHog still follows the choice.
- `initPostHog(site, { … })` takes posthog-js init options.
- Use c15t's own hooks and components (`useSnapshot`, `ConsentDialogLink`, …) as usual.

## Why it is built this way

- **PostHog waits for c15t.** On every full page load, c15t briefly reports everything denied while `policyPending` is true. Passing that on to PostHog opts a visitor who accepted out and back in, and every opt-in after an opt-out starts a new ID: a new visitor on every page. Both earlier sites had this bug.
- **posthog-js keeps its consent in a cookie** (`ph_consent`), written only once someone chooses. Before that, nothing is stored.
- **A yes gives the visitor a fresh ID,** so nothing from the cookieless part ends up in their history.
- **`view`** on the banner events is random per page load. It ties a choice to the banner it answered.
- **The consent server.** If it is down, the site keeps working: the banner stays hidden and optional scripts stay blocked. Consent records are legal evidence: don't clear the consent database.

## Develop

`bun run build` compiles `src/` to `dist/`. To try a change in a site without publishing: `npm pack`, then `bun add /path/to/prsc-nl-consent-x.y.z.tgz` in the site.
