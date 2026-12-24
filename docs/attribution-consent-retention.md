# Ad attribution: where it runs, consent, and retention

## Where the snippet must be deployed
The snippet (`docs/marketing-site-attribution-snippet.html`) must run on every `neuromart.ai` page that ad traffic can
land on, at minimum `/solutions/528-mcat-study-engine`. Put it once in the site-wide footer or tag manager so it also
covers future landing pages. It must load on the landing page itself, because ad platforms put the click ID on the
landing URL only. The `neuromart.ai` marketing site is not in any repository or Vercel project available to the
engineering session (the domain's DNS is at GoDaddy), so whoever manages that site must add it.
The web app (`528web.neuromart.ai`) already captures IDs through `src/lib/attribution.js`.

## Consent
- Stored data: opaque ad click IDs and the GA4 client ID. No email, name, IP address or user agent.
- Not stored when the browser sends Global Privacy Control.
- For EU/UK/other consent-required traffic, set `window.__528_REQUIRE_CONSENT = true` before the scripts run and have
  the consent banner write `localStorage.__528_consent = "granted"` on opt-in; call `clearAttribution()` on withdrawal.
- Current assumption: US-only audience, so consent is not required by default. A lawyer should confirm before
  running ads outside the US. Update the privacy policy (neuromart.ai/privacy-policy) to name advertising click IDs.

## Retention
- Browser cookie / localStorage: 30 days.
- Server (`user_attribution`, `ad_conversion_deliveries`): 90 days, then purged by
  `node scripts/retry-conversions.js --purge` (run weekly).
- Account deletion removes `user_attribution` rows immediately (foreign key, ON DELETE CASCADE); delivery records follow the 90-day purge.
