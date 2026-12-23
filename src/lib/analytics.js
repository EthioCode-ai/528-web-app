// Thin wrapper around posthog-js. Using a helper gives us:
//   1. A single place to swap out the analytics provider later
//   2. Safe no-ops in SSR / test / init-not-yet-run environments
//   3. Dynamic import so non-browser entry points (stores that also run
//      on the server for type-checking) don't eagerly pull in posthog-js
//   4. Silent failure — analytics errors should NEVER break the product
//
// GA4 dual-write (property 543460798):
//   - PostHog receives ALL events (existing behavior preserved).
//   - GA4 receives ONLY events in GA4_ALLOWED_EVENTS (explicit allowlist).
//     Events NOT in the allowlist stay PostHog-only.
//   - GA4 events additionally strip high-cardinality entity IDs
//     (GA4_FORBIDDEN_KEYS) at the emission boundary. PostHog keeps
//     the full sanitized shape for debugging / session investigation.
//   - For canonical events renamed from legacy PostHog names, we ALSO
//     capture the legacy name to PostHog (POSTHOG_LEGACY_ALIASES) via
//     dual-capture — NOT posthog.alias(). Both names exist independently;
//     existing PostHog dashboards keep working unchanged.
//   - GA4 uses send_to: G-YCEJQLJ7K5 so events only reach the GA4 tag,
//     never the Google Ads AW- tag also configured in root layout.
//
// Sanitization:
//   - Every param passes through sanitizeParams() which:
//     * strips PII-sensitive keys (SENSITIVE_KEY_PATTERNS denylist)
//     * drops non-scalars (objects, arrays, functions)
//     * coerces booleans to 0/1
//     * truncates strings to 100 chars
//   - Belt-and-suspenders: even if a call site accidentally passes raw
//     student answers, scanned document contents, or auth tokens, they
//     never leave the browser.
//
// User identity:
//   - identify() may only be called with the app's internal pseudonymous
//     DB ID (integer/UUID). Verified: users.id is SERIAL PRIMARY KEY in
//     Postgres — safe to send to GA4. Never call identify(email).
//   - GA4 user_id is set via gtag('config', ...) with send_page_view:
//     false to avoid triggering an unintended page_view.
//   - reset() clears both PostHog identity AND GA4 user_id + user_tier
//     on logout.

const GA4_MEASUREMENT_ID = "G-YCEJQLJ7K5";

const CLICK_ATTRIBUTION_STORAGE = {
  redditClickId: { key: "528_reddit_click_attribution", query: "rdt_cid", maxLength: 512 },
  tiktokClickId: { key: "528_tiktok_click_attribution", query: "ttclid", maxLength: 1000 },
  chatgptOppref: { key: "528_chatgpt_oppref_attribution", query: "oppref", maxLength: 512 },
};
const CLICK_ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Persist only opaque ad attribution IDs from the landing URL; never collect ad-platform user data.
export function captureAdAttribution() {
  if (typeof window === "undefined") return {};
  const captured = {};
  try {
    const params = new URLSearchParams(window.location.search);
    for (const [field, config] of Object.entries(CLICK_ATTRIBUTION_STORAGE)) {
      const value = params.get(config.query)?.trim();
      if (!value || value.length > config.maxLength || /[\u0000-\u001f\u007f]/.test(value)) continue;
      window.localStorage.setItem(config.key, JSON.stringify({ value, capturedAt: Date.now() }));
      captured[field] = value;
    }
  } catch {}
  return captured;
}

export function getAdAttribution() {
  if (typeof window === "undefined") return {};
  captureAdAttribution();
  const attribution = {};
  for (const [field, config] of Object.entries(CLICK_ATTRIBUTION_STORAGE)) {
    try {
      const saved = JSON.parse(window.localStorage.getItem(config.key) || "null");
      if (!saved || typeof saved.value !== "string" || !saved.value.trim() || saved.value.length > config.maxLength || !Number.isFinite(saved.capturedAt) || Date.now() - saved.capturedAt > CLICK_ATTRIBUTION_TTL_MS) {
        window.localStorage.removeItem(config.key);
        continue;
      }
      attribution[field] = saved.value;
    } catch {}
  }
  return attribution;
}

// Compatibility helpers retained for callers that only need Reddit attribution.
export function captureRedditClickId() {
  return captureAdAttribution().redditClickId || null;
}

export function getRedditClickId() {
  return getAdAttribution().redditClickId || null;
}

export function getGA4ClientId() {
  const gtag = getGtag();
  if (!gtag || typeof window === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    let timeoutId;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      resolve(typeof value === "string" && value.length <= 255 && /^[A-Za-z0-9._-]+$/.test(value) ? value : null);
    };
    timeoutId = window.setTimeout(() => finish(null), 1200);
    try {
      gtag("get", GA4_MEASUREMENT_ID, "client_id", finish);
    } catch {
      finish(null);
    }
  });
}

// Explicit allowlist — events NOT in this set stay PostHog-only.
// Revenue/subscription events are deliberately excluded until the
// revenue tracking pass ships.
const GA4_ALLOWED_EVENTS = new Set([
  "signup_started",
  "mcat_528_registration_completed",
  "mcat_528_login_completed",
  "mcat_528_subscription_started",
  "mcat_528_subscription_completed",
  "mcat_528_paid_subscription_completed",
  "diagnostic_started",
  "diagnostic_completed",
  "study_plan_created",
  "study_plan_viewed",
  "flashcard_created",
  "flashcard_reviewed",
  "wrong_answer_logged",
  "wrong_answer_reviewed",
  "document_scan_started",
  "document_scan_completed",
  "tutor_opened",
  "power_study_group_opened",
  "section_drill_started",
  "email_verified",
  "settings_viewed",
  "pricing_viewed",
  "study_group_started",
  "study_group_completed",
  "account_deleted",
]);

// Canonical event name -> legacy PostHog event name to ALSO capture.
// This keeps existing dashboards intact while the shared mcat_528
// conversion taxonomy becomes the canonical cross-site vocabulary.
const POSTHOG_LEGACY_ALIASES = {
  mcat_528_registration_completed: "signup_completed",
  mcat_528_subscription_started: "checkout_started",
  mcat_528_subscription_completed: "checkout_completed",
};

// Conversion events cross an especially strict privacy boundary. Call sites
// may only send these fixed dimensions and categorical values. Any accidental
// ID, free-form string, or personal field is dropped before either provider.
const CONVERSION_EVENT_PROPERTIES = {
  mcat_528_registration_completed: {
    auth_method: new Set(["email"]),
    plan: new Set(["free"]),
    product: new Set(["528_ai"]),
  },
  mcat_528_login_completed: {
    auth_method: new Set(["email"]),
    product: new Set(["528_ai"]),
  },
  mcat_528_subscription_started: {
    billing_interval: new Set(["monthly", "six_month", "annual"]),
    plan: new Set(["scholar", "elite"]),
    product: new Set(["528_ai"]),
  },
  mcat_528_subscription_completed: {
    billing_interval: new Set(["monthly", "six_month", "annual"]),
    plan: new Set(["scholar", "elite"]),
    product: new Set(["528_ai"]),
  },
  mcat_528_paid_subscription_completed: {
    billing_interval: new Set(["monthly", "six_month", "annual"]),
    plan: new Set(["scholar", "elite"]),
    product: new Set(["528_ai"]),
  },
};

// High-cardinality entity IDs — allowed in PostHog (useful for
// debugging / session investigation) but STRIPPED from GA4 events at
// the emission boundary. GA4's data model penalizes high-cardinality
// dimensions with dimension explosion and aggregation slowdown.
// PostHog handles high-cardinality gracefully.
// user_id / userId are also here: user identity flows to GA4 via
// identify() -> gtag('config', ..., {user_id}), never as event params.
const GA4_FORBIDDEN_KEYS = new Set([
  "attempt_id", "attemptId",
  "question_id", "questionId",
  "card_id", "cardId",
  "session_id", "sessionId",
  "scan_id", "scanId",
  "topic_id", "topicId",
  "user_id", "userId",
]);

// Params whose normalized key contains any of these substrings are
// DROPPED before events leave the browser. Backstop against accidental
// PII/secret leakage. Call sites should already avoid these; this is
// defense in depth.
const SENSITIVE_KEY_PATTERNS = [
  "email",
  "password",
  "token",
  "secret",
  "phone",
  "full_name",
  "first_name",
  "last_name",
  "answer_text",
  "raw_answer",
  "scan_text",
  "document_text",
  "prompt",
  "response_text",
  "image",
  "base64",
];

function isSensitiveKey(key) {
  const lower = String(key).toLowerCase();
  for (const pat of SENSITIVE_KEY_PATTERNS) {
    if (lower.includes(pat)) return true;
  }
  return false;
}

function sanitizeParams(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, value] of Object.entries(input)) {
    if (isSensitiveKey(key)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "boolean") { out[key] = value ? 1 : 0; continue; }
    if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
      continue;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) continue;
      out[key] = trimmed.length > 100 ? trimmed.slice(0, 100) : trimmed;
      continue;
    }
    // objects, arrays, functions, symbols, bigints: silently dropped
  }
  return out;
}

function sanitizeEventParams(event, input) {
  const schema = CONVERSION_EVENT_PROPERTIES[event];
  if (!schema) return sanitizeParams(input);

  const out = {};
  for (const [key, allowedValues] of Object.entries(schema)) {
    const value = input?.[key];
    if (allowedValues.has(value)) out[key] = value;
  }
  return out;
}

function stripGa4Forbidden(props) {
  const out = {};
  for (const [k, v] of Object.entries(props)) {
    if (GA4_FORBIDDEN_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function getPosthog() {
  if (typeof window === "undefined") return null;
  try {
    return window.posthog || null;
  } catch {
    return null;
  }
}

function getGtag() {
  if (typeof window === "undefined") return null;
  return typeof window.gtag === "function" ? window.gtag : null;
}

export function track(event, properties) {
  const props = {
    platform: "web",
    ...sanitizeEventParams(event, properties),
  };
  let accepted = false;

  // PostHog: canonical name + optional legacy dual-capture. Gets the
  // full sanitized props — high-cardinality entity IDs are valuable
  // for debugging / session investigation.
  const posthog = getPosthog();
  if (posthog) {
    try {
      posthog.capture(event, props);
      accepted = true;
    } catch {}
    const legacy = POSTHOG_LEGACY_ALIASES[event];
    if (legacy) {
      try {
        posthog.capture(legacy, props);
        accepted = true;
      } catch {}
    }
  }

  // GA4: only if the event is in the allowlist AND with entity IDs
  // stripped. Prevents high-cardinality dimension explosion in GA4
  // while PostHog keeps the full detail.
  if (!GA4_ALLOWED_EVENTS.has(event)) return accepted;
  const gtag = getGtag();
  if (gtag) {
    const ga4Props = stripGa4Forbidden(props);
    try {
      gtag("event", event, { send_to: GA4_MEASUREMENT_ID, ...ga4Props });
      accepted = true;
    } catch {}
  }
  return accepted;
}

const GOOGLE_ADS_PURCHASE_SEND_TO = "AW-18172788332/tr3dCInlz9IdEOz8utlD";
const OPAQUE_ORDER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Send the actual first paid charge to Google Ads only. Do not route revenue
// or the opaque order ID through GA4/PostHog.
export function trackGoogleAdsPurchase({ value, currency, orderId } = {}) {
  const gtag = getGtag();
  const currencyCode = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  if (
    !gtag ||
    !Number.isFinite(value) ||
    value <= 0 ||
    !/^[A-Z]{3}$/.test(currencyCode) ||
    typeof orderId !== "string" ||
    !OPAQUE_ORDER_ID_PATTERN.test(orderId)
  ) {
    return false;
  }

  try {
    gtag("event", "conversion", {
      send_to: GOOGLE_ADS_PURCHASE_SEND_TO,
      value,
      currency: currencyCode,
      transaction_id: orderId,
    });
    return true;
  } catch {
    return false;
  }
}

export function identify(distinctId, properties) {
  const posthog = getPosthog();
  const gtag = getGtag();
  if (!distinctId) return;
  const idString = String(distinctId);
  const cleanProps = sanitizeParams(properties);

  if (posthog) {
    try { posthog.identify(idString, cleanProps); } catch {}
  }
  if (gtag) {
    // send_page_view: false prevents this config call from firing
    // an automatic page_view (which would double-count against the
    // GA4PageViewTracker's controlled page_view emission).
    try {
      gtag("config", GA4_MEASUREMENT_ID, {
        user_id: idString,
        send_page_view: false,
      });
    } catch {}
    if (Object.keys(cleanProps).length) {
      try { gtag("set", "user_properties", cleanProps); } catch {}
    }
  }
}

export function reset() {
  const posthog = getPosthog();
  const gtag = getGtag();

  if (posthog) {
    try { posthog.reset(); } catch {}
  }

  if (gtag) {
    // Clear GA4 user_id association on logout. send_page_view: false
    // prevents an unwanted page_view. Also clear user_tier (only
    // user property we currently set) explicitly.
    try {
      gtag("config", GA4_MEASUREMENT_ID, {
        user_id: null,
        send_page_view: false,
      });
    } catch {}
    try {
      gtag("set", "user_properties", { user_tier: null });
    } catch {}
  }
}
