// Advertising attribution capture.
//
// Ad platforms append an opaque click identifier to the landing URL. To credit a paid
// subscription to the right ad, that identifier has to survive: landing page ->
// registration -> free trial days later -> checkout. We keep it in a first-party cookie
// scoped to the parent domain (so neuromart.ai and 528web.neuromart.ai share it), mirror it
// to localStorage, and save it against the signed-in user on the backend.
//
// Stored: opaque click IDs and the GA4 client ID only. No email, name, IP or user agent.

const COOKIE_NAME = "__528_attr";
// Retention: 30 days (ad click attribution windows are at most this long; see docs/attribution-consent-retention.md)
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const VALUE_PATTERN = /^[A-Za-z0-9._~+/=:-]{1,512}$/;

// URL parameter -> stored field (and the field name the backend expects)
const PARAM_MAP = {
  rdt_cid: "redditClickId", // Reddit
  ttclid: "tiktokClickId", // TikTok
  oppref: "chatgptOppref", // ChatGPT Ads (OpenAI)
  gclid: "gclid", // Google Ads
  wbraid: "wbraid", // Google Ads (iOS web-to-app)
  gbraid: "gbraid", // Google Ads (iOS app)
};

// Consent. Click IDs are advertising identifiers. They are NOT stored when:
//  - the browser sends Global Privacy Control (legally binding opt-out in several US states), or
//  - the site is configured to require consent (window.__528_REQUIRE_CONSENT = true, e.g. for EU/UK
//    traffic) and the visitor has not granted it (cookie/localStorage __528_consent = "granted").
// Default for the current US-only audience: allowed unless GPC is on.
export function attributionAllowed() {
  if (typeof window === "undefined") return false;
  if (navigator.globalPrivacyControl === true) return false;
  if (window.__528_REQUIRE_CONSENT === true) {
    try {
      return localStorage.getItem("__528_consent") === "granted";
    } catch {
      return false;
    }
  }
  return true;
}

// Called by a consent banner when the visitor withdraws consent: removes every stored click ID.
export function clearAttribution() {
  if (typeof window === "undefined") return;
  try {
    document.cookie = `${COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${cookieDomain()}`;
    localStorage.removeItem(COOKIE_NAME);
    sessionStorage.removeItem("__528_attr_synced");
  } catch {
    /* nothing to clear */
  }
}

function cookieDomain() {
  if (typeof window === "undefined") return "";
  const host = window.location.hostname;
  return host === "neuromart.ai" || host.endsWith(".neuromart.ai") ? "; Domain=.neuromart.ai" : "";
}

function readStored() {
  if (typeof window === "undefined") return {};
  let fromCookie = {};
  try {
    const match = document.cookie.split("; ").find((c) => c.startsWith(COOKIE_NAME + "="));
    if (match) fromCookie = JSON.parse(decodeURIComponent(match.slice(COOKIE_NAME.length + 1)));
  } catch {
    fromCookie = {};
  }
  let fromLocal = {};
  try {
    fromLocal = JSON.parse(localStorage.getItem(COOKIE_NAME) || "{}");
  } catch {
    fromLocal = {};
  }
  return { ...fromLocal, ...fromCookie };
}

function sanitize(obj) {
  const out = {};
  for (const field of Object.values(PARAM_MAP)) {
    const v = obj?.[field];
    if (typeof v === "string" && VALUE_PATTERN.test(v)) out[field] = v;
  }
  return out;
}

function persist(values) {
  const json = JSON.stringify(values);
  try {
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent(json)}; Path=/; Max-Age=${MAX_AGE_SECONDS}; SameSite=Lax${
      window.location.protocol === "https:" ? "; Secure" : ""
    }${cookieDomain()}`;
  } catch {
    /* cookies blocked: localStorage below still helps within this site */
  }
  try {
    localStorage.setItem(COOKIE_NAME, json);
  } catch {
    /* storage blocked */
  }
}

// Read click IDs from the current URL; newest value per field wins, others are kept.
export function captureAttribution() {
  if (typeof window === "undefined") return {};
  if (!attributionAllowed()) {
    clearAttribution();
    return {};
  }
  const params = new URLSearchParams(window.location.search);
  const fresh = {};
  for (const [param, field] of Object.entries(PARAM_MAP)) {
    const v = params.get(param);
    if (v && VALUE_PATTERN.test(v)) fresh[field] = v;
  }
  const merged = { ...sanitize(readStored()), ...fresh };
  if (Object.keys(fresh).length > 0) persist(merged);
  return merged;
}

// GA4 client ID from the _ga cookie ("GA1.1.<n>.<timestamp>" -> "<n>.<timestamp>").
export function getGa4ClientId() {
  if (typeof document === "undefined") return null;
  const m = document.cookie.split("; ").find((c) => c.startsWith("_ga="));
  const parts = m ? m.slice(4).split(".") : [];
  return parts.length >= 4 ? parts.slice(-2).join(".") : null;
}

// Everything the backend needs, in its request shape.
export function getAttribution() {
  if (!attributionAllowed()) return {};
  const stored = sanitize(readStored());
  const ga4ClientId = getGa4ClientId();
  return { ...stored, ...(ga4ClientId ? { ga4ClientId } : {}) };
}

// Save to the signed-in user (idempotent; skipped when nothing changed this session).
export async function syncAttributionToUser(apiFetch) {
  if (typeof window === "undefined") return false;
  const attribution = getAttribution();
  if (Object.keys(attribution).length === 0) return false;
  const signature = JSON.stringify(attribution);
  try {
    if (sessionStorage.getItem("__528_attr_synced") === signature) return false;
    await apiFetch("/attribution", { method: "POST", body: signature });
    sessionStorage.setItem("__528_attr_synced", signature);
    return true;
  } catch {
    return false; // attribution must never break the app
  }
}
