// The site's cookie banner for pages we don't build: a client portal (e.g. NieuwbouwOffice on account.<domain>).
// Its header gets one tag instead of its own GTM snippet or CookieScript:
//
//   <script src="https://<site>/consent.js" defer></script>
//
// Two routes in the site:
//   app/consent.js/route.ts:        export const GET = portalScript(site);
//   app/consent/[file]/route.ts:    export const { GET, generateStaticParams } = portalFiles(site);
//
// The script runs c15t's script-tag build (@c15t/browser, served by the second route, so the portal makes no
// request to a CDN or Google Fonts before a choice) with the site's copy, theme and backend; keeps the consent
// cookie on the whole domain, so a choice holds on site and portal when both are on it; loads GTM as the site
// does (every page, Consent Mode v2); and PostHog: the site's project, cookieless until a yes, autocapture, no
// session replay, every event scrubbed before it leaves the browser (see below). The portal needs a link to
// `#c15t-preferences` for changing the choice.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { messagesFor, POSTHOG_CONSENT_COOKIE, POSTHOG_CONSENT_OPTIONS, posthogHosts, themeFor, type Site } from "./index.js";

/** Query parameters whose values never leave the portal: found in password reset, unsubscribe and mailbox links. */
const SCRUB_PARAMS = ["email", "m", "u", "p", "e", "mid", "uid"];

export interface PortalOptions {
  /** Cache-Control for the script. */
  cacheControl?: string;
}

export function portalScript(site: Site, options: PortalOptions = {}) {
  const font = site.fonts?.portal;
  const settings = {
    backendURL: site.backendURL,
    gtm: site.gtm ?? null,
    domains: site.domains,
    storageKey: site.storageKey ?? null,
    clearOnRevocation: site.clearOnRevocation,
    defaultLanguage: site.defaultLanguage,
    messages: messagesFor(site),
    privacy: Object.fromEntries(
      Object.entries(site.languages).map(([lang, c]) => [lang, { path: c.privacyPath ?? site.privacy, label: c.privacy }]),
    ),
    presentation: site.presentation ?? null,
    theme: themeFor(site, font ? `"${font.family}", system-ui, sans-serif` : undefined) ?? null,
    font: font ? font.family : null,
    css: site.portalCss ?? "",
    posthog: site.posthog?.token
      ? {
          token: site.posthog.token,
          path: site.posthog.path.replace(/^\//, ""),
          uiHost: posthogHosts(site.posthog.region).ui,
          defaults: site.posthog.defaults ?? null,
          consent: POSTHOG_CONSENT_OPTIONS,
          consentCookie: POSTHOG_CONSENT_COOKIE,
          scrub: [...new Set([...SCRUB_PARAMS, ...(site.posthog.scrubParams ?? [])])],
        }
      : null,
  };

  const body = `/* Cookie banner for a client portal, by @prsc-nl/consent. */
(function () {
  var S = ${JSON.stringify(settings)};
  var me = document.currentScript;
  var base = new URL(".", me && me.src ? me.src : location.href).href;
  var host = location.hostname;
  var domain = S.domains.filter(function (d) { return host === d || host.slice(-d.length - 1) === "." + d; })[0];
  var live = !!domain;
  var pageLang = (document.documentElement.lang || "").slice(0, 2).toLowerCase();
  var lang = S.messages[pageLang] ? pageLang : S.defaultLanguage;

  // The banner's font, from the site. Fonts are declared on the page; the shadow root uses them.
  if (S.font) {
    var font = document.createElement("style");
    font.textContent = '@font-face { font-family: "' + S.font + '"; src: url("' + base + 'consent/font.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }';
    document.head.appendChild(font);
  }

  // Google Consent Mode v2, as on the site: GTM loads at once with everything denied, and c15t's answer follows
  // as an update. wait_for_update holds Google's tags briefly for a returning visitor's stored choice.
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  var state = function (on) { return on ? "granted" : "denied"; };
  var signals = function (p) {
    return {
      analytics_storage: state(p.measurement),
      ad_storage: state(p.marketing),
      ad_user_data: state(p.marketing),
      ad_personalization: state(p.marketing),
      security_storage: "granted",
    };
  };
  var defaults = signals({});
  defaults.wait_for_update = 500;
  gtag("consent", "default", defaults);
  if (live && S.gtm) {
    window.dataLayer.push({ event: "gtm.js", "gtm.start": Date.now() });
    var gtm = document.createElement("script");
    gtm.async = true;
    gtm.src = "https://www.googletagmanager.com/gtm.js?id=" + S.gtm;
    document.head.appendChild(gtm);
  }

  // PostHog: hex tokens in paths become :token (password reset links), the values of S.posthog.scrub are
  // emptied, and e-mail addresses are removed from every string, element texts and hrefs included.
  var EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g;
  var DROP = S.posthog ? new RegExp("^(" + S.posthog.scrub.join("|") + ")$", "i") : null;
  var cleanUrl = function (u) {
    return u
      .replace(/\\/[0-9a-f]{16,}(?=[\\/?#"]|$)/gi, "/:token")
      .replace(/([?&])([^=&#"]+)=([^&#"]*)/g, function (m, sep, k) { return DROP.test(k) ? sep + k + "=" : m; });
  };
  var clean = function (v) {
    if (typeof v === "string") {
      var c = /^(https?:|\\/|#)/.test(v) ? cleanUrl(v) : v;
      return c.replace(EMAIL, "[email]");
    }
    if (v && typeof v === "object") {
      for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) v[k] = clean(v[k]);
    }
    return v;
  };
  var scrub = function (e) {
    if (!e) return e;
    clean(e.properties);
    clean(e.$set);
    clean(e.$set_once);
    var chain = e.properties && e.properties.$elements_chain;
    if (typeof chain === "string") e.properties.$elements_chain = cleanUrl(chain).replace(EMAIL, "[email]");
    return e;
  };
  var ph = null;
  if (live && S.posthog) {
    ph = window.posthog = window.posthog || [];
    if (!ph.__SV) {
      var init = {
        api_host: base + S.posthog.path,
        ui_host: S.posthog.uiHost,
        person_profiles: "identified_only",
        autocapture: true,
        disable_session_recording: true,
        disable_surveys: true,
        before_send: scrub,
      };
      if (S.posthog.defaults) init.defaults = S.posthog.defaults;
      for (var o in S.posthog.consent) init[o] = S.posthog.consent[o];
      ph._i = [[S.posthog.token, init, "posthog"]];
      ph.people = [];
      ["capture", "opt_in_capturing", "opt_out_capturing"].forEach(function (m) {
        ph[m] = function () { ph.push([m].concat(Array.prototype.slice.call(arguments))); };
      });
      ph.__SV = 1;
      var phs = document.createElement("script");
      phs.async = true;
      phs.src = base + S.posthog.path + "/static/array.js";
      document.head.appendChild(phs);
    }
  }
  var phOptedIn = false;
  var phConsentGiven = function () {
    return !!S.posthog && new RegExp("(?:^|;\\\\s*)" + S.posthog.consentCookie + "=(?:1|true|yes)(?:;|$)").test(document.cookie);
  };

  function onConsent(snapshot) {
    var p = snapshot.effectivePermissions || {};
    gtag("consent", "update", signals(p));
    gtag("event", "consent-update");
    // Only once c15t has read the stored choice. Before that it reports everything off, and passing that on
    // would opt a visitor who said yes out and straight back in: a new PostHog ID on every page.
    var pending = snapshot.policyPending || (snapshot.resolution && snapshot.resolution.status === "unconfigured");
    if (ph && !pending) {
      if (p.measurement) {
        if (!phOptedIn && !phConsentGiven()) window.posthog.opt_in_capturing({ captureEventName: null });
        phOptedIn = true;
      } else if (phOptedIn || phConsentGiven()) {
        // Statistics withdrawn after a yes: back to cookieless. Before any choice nothing is called.
        window.posthog.opt_out_capturing();
        phOptedIn = false;
      }
    }
  }

  // The banner itself in PostHog, as on the site.
  var view = Math.random().toString(36).slice(2, 10);
  var capture = function (event, props) { if (ph) { props.view = view; window.posthog.capture(event, props); } };

  var storage = {};
  if (S.storageKey) storage.storageKey = S.storageKey;
  if (live) storage.defaultDomain = "." + domain;
  var ui = { css: S.css, banner: { legalLinks: ["privacyPolicy"], hideBranding: true }, dialog: { hideBranding: true } };
  if (S.theme) ui.theme = S.theme;
  var config = {
    backendURL: S.backendURL,
    callbacks: {
      onSurfaceShown: function (e) { capture("consent_shown", { surface: e.surface }); },
      onChoiceRecorded: function (e) {
        var p = (e.snapshot && e.snapshot.effectivePermissions) || {};
        capture("consent_choice", {
          action: e.consentAction,
          source: e.uiSource,
          statistics: !!p.measurement,
          marketing: !!p.marketing,
          seconds_to_decide: e.timeToDecisionMs == null ? undefined : Math.round(e.timeToDecisionMs / 100) / 10,
        });
      },
    },
    // GTM and PostHog load outside c15t's script list, so name the categories; otherwise only necessary exists.
    consentCategories: ["measurement", "marketing"],
    storageConfig: storage,
    clearOnRevocation: S.clearOnRevocation,
    i18n: { locale: lang, messages: S.messages },
    legalLinks: { privacyPolicy: { href: new URL(S.privacy[lang].path.replace(/^\\//, ""), base).href, label: S.privacy[lang].label } },
    ui: ui,
  };
  if (S.presentation) config.presentation = S.presentation;

  window.c15t = window.c15t || [];
  window.c15t.push(["config", config]);
  window.c15t.push(["on", "ready", onConsent]);
  window.c15t.push(["on", "consent", onConsent]);

  var tag = document.createElement("script");
  tag.src = base + "consent/c15t.js";
  tag.setAttribute("data-backend-url", S.backendURL);
  tag.setAttribute("data-hide-branding", "");
  tag.setAttribute("data-language", lang);
  document.head.appendChild(tag);
})();
`;

  return async function GET() {
    return new Response(body, {
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": options.cacheControl ?? "public, max-age=300, s-maxage=3600",
      },
    });
  };
}

/**
 * The files the portal script needs, served from the site (`/consent/c15t.js`, `/consent/font.woff2`), so the
 * portal makes no request to a CDN or Google Fonts before a choice. Prerendered: read at build time.
 */
export function portalFiles(site: Site) {
  // By path in node_modules, not require.resolve: bundlers replace that with a module ID.
  const modules = path.join(process.cwd(), "node_modules");
  const find = (...candidates: string[]) => {
    const hit = candidates.find((c) => existsSync(c));
    if (!hit) throw new Error(`@prsc-nl/consent: not found: ${candidates[0]}`);
    return hit;
  };
  const files: Record<string, { file: () => string; type: string }> = {
    // c15t's script-tag build, the version this package was installed with.
    "c15t.js": {
      file: () =>
        find(
          path.join(modules, "@prsc-nl/consent/node_modules/@c15t/browser/dist/c15t.js"),
          path.join(modules, "@c15t/browser/dist/c15t.js"),
        ),
      type: "text/javascript; charset=utf-8",
    },
  };
  const font = site.fonts?.portal;
  if (font) files["font.woff2"] = { file: () => find(path.join(modules, font.file)), type: "font/woff2" };

  return {
    generateStaticParams: () => Object.keys(files).map((file) => ({ file })),
    GET: async (_request: Request, { params }: { params: Promise<{ file: string }> }) => {
      const entry = files[(await params).file];
      if (!entry) return new Response("Not found", { status: 404 });
      return new Response(new Uint8Array(readFileSync(entry.file())), {
        headers: { "Content-Type": entry.type, "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600, s-maxage=86400" },
      });
    },
  };
}
