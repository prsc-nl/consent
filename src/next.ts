// The site's next.config.ts: `export default withConsent(nextConfig, site)`.
// Adds PostHog's rewrites (requests through the site itself, so ad blockers leave them alone) and c15t's build
// step, which fetches the banner's settings at build time; an outage of the consent server must not block a deploy.

import type { NextConfig } from "next";
import { withConsentManifest } from "c15t/next/build";
import { posthogHosts, type Site } from "./index.js";

type Rewrite = { source: string; destination: string };
type Redirect = { source: string; destination: string; permanent: boolean };
type Rewrites = Rewrite[] | { beforeFiles?: Rewrite[]; afterFiles?: Rewrite[]; fallback?: Rewrite[] };

/** PostHog's rewrites: its script and remote config from the asset host, everything else to ingestion. */
export function posthogRewrites(site: Site): Rewrite[] {
  if (!site.posthog) return [];
  const { path, region } = site.posthog;
  const hosts = posthogHosts(region);
  return [
    { source: `${path}/static/:path*`, destination: `${hosts.assets}/static/:path*` },
    { source: `${path}/array/:path*`, destination: `${hosts.assets}/array/:path*` },
    { source: `${path}/:path*`, destination: `${hosts.api}/:path*` },
  ];
}

/**
 * PostHog's paths end in a slash, so the site needs skipTrailingSlashRedirect; that also stops Next from dropping
 * a trailing slash anywhere else (/plan/ → /plan). This redirect does it again, for every path but PostHog's.
 */
export function trailingSlashRedirect(site: Site): Redirect[] {
  if (!site.posthog) return [];
  const skip = site.posthog.path.replace(/^\//, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [{ source: `/:path((?!${skip}/).+)/`, destination: "/:path", permanent: true }];
}

export function withConsent(config: NextConfig, site: Site, options: { onBuildError?: "runtime" | "throw" } = {}) {
  const ours = posthogRewrites(site);
  const withRewrites: NextConfig = {
    ...config,
    // PostHog's paths end in a slash; trailingSlashRedirect keeps dropping it everywhere else.
    ...(ours.length ? { skipTrailingSlashRedirect: true } : {}),
    redirects: async () => [...trailingSlashRedirect(site), ...((await config.redirects?.()) ?? [])],
    rewrites: async () => {
      const theirs = ((await config.rewrites?.()) ?? []) as Rewrites;
      if (Array.isArray(theirs)) return [...ours, ...theirs];
      return { ...theirs, beforeFiles: [...ours, ...(theirs.beforeFiles ?? [])] };
    },
  };
  return withConsentManifest(withRewrites, { onBuildError: options.onBuildError ?? "runtime" } as never);
}
