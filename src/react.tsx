"use client";

// The banner and its settings dialog for the site, inside c15t's <ConsentRoot>: `<Consent site={site} />`.
// It also passes the visitor's choice to PostHog. c15t's components stay usable on their own: pass props through
// `banner` and `dialog`, or leave this out and use `usePostHogConsent` with your own banner.

import { ConsentBanner, ConsentDialog, useInit, useSetLanguage, useSnapshot } from "c15t/next";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { copyFor, posthogInstance, type Site } from "./index.js";

/**
 * Passes the choice to PostHog: a yes to statistics opts in (a cookie, a fresh ID, session recordings),
 * taking it back goes cookieless again. Only once c15t has read the stored choice (`policyPending` false):
 * before that its permissions are a placeholder with everything off, and acting on it would opt a visitor who
 * said yes out and straight back in, and every opt-in after an opt-out starts a new visitor ID.
 */
export function usePostHogConsent(site: Site) {
  const snapshot = useSnapshot();
  const settled = !snapshot.policyPending;
  const measurement = !!snapshot.effectivePermissions?.measurement;
  const replay = site.posthog?.sessionReplay ?? true;
  useEffect(() => {
    const ph = posthogInstance();
    if (!ph?.__loaded || !settled) return;
    if (measurement) {
      if (ph.get_explicit_consent_status() !== "granted") ph.opt_in_capturing({ captureEventName: null });
      if (replay) ph.startSessionRecording();
    } else if (ph.get_explicit_consent_status() === "granted") {
      ph.stopSessionRecording();
      ph.opt_out_capturing();
    }
  }, [settled, measurement, replay]);
}

/** Keeps c15t in the site's language (it starts in the browser's). */
function useLanguage(language: string) {
  const setLanguage = useSetLanguage();
  const init = useInit();
  const current = useSnapshot().translations?.language;
  useEffect(() => {
    if (!current || current === language) return;
    setLanguage(language);
    void init();
  }, [current, language, setLanguage, init]);
}

export interface ConsentProps {
  site: Site;
  /** The page's language; default the site's first. */
  language?: string;
  /** Renders the privacy link after the banner's sentence. Default a plain <a>; pass next/link or the site's Link. */
  privacyLink?: (props: { href: string; children: ReactNode }) => ReactNode;
  /** Extra props for c15t's <ConsentBanner>. */
  banner?: Partial<ComponentProps<typeof ConsentBanner>>;
  /** Extra props for c15t's <ConsentDialog>. */
  dialog?: Partial<ComponentProps<typeof ConsentDialog>>;
}

export function Consent({ site, language, privacyLink, banner, dialog }: ConsentProps) {
  const lang = language && site.languages[language] ? language : site.defaultLanguage;
  const copy = copyFor(site, lang);
  useLanguage(lang);
  usePostHogConsent(site);

  // The banner waits a moment, so the page comes first; nothing that needs consent runs in the meantime.
  const delay = site.bannerDelay ?? 0;
  const [due, setDue] = useState(delay === 0);
  useEffect(() => {
    if (delay === 0) return;
    const t = setTimeout(() => setDue(true), delay);
    return () => clearTimeout(t);
  }, [delay]);

  const href = copy.privacyPath ?? site.privacy;
  const link = privacyLink ? privacyLink({ href, children: copy.privacy }) : <a href={href}>{copy.privacy}</a>;

  return (
    <>
      {due && (
        <ConsentBanner
          hideBranding
          description={
            <>
              {copy.description} {link}
            </>
          }
          {...banner}
        />
      )}
      <ConsentDialog hideBranding {...dialog} />
    </>
  );
}

/**
 * Put this on the 404 page: the event `404` with the path and the referrer, to see which old links need a
 * redirect after a relaunch.
 */
export function NotFoundEvent() {
  useEffect(() => {
    const ph = posthogInstance();
    if (ph?.__loaded) ph.capture("404", { path: location.pathname, referrer: document.referrer || undefined });
  }, []);
  return null;
}
