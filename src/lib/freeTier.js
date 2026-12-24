// Free-tier quota helpers shared by the score trend and the cap notice.
//
// The backend meters free usage per ISO week — middleware/subscription.js
// periodKey('week') builds a '2026-W16' key, so a user's pool refills at
// the ISO week boundary: Monday 00:00 UTC. Computing it here keeps the
// date we show honest instead of a vague "next week".
export function nextWeeklyResetUTC(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay() || 7; // Sunday(0) → 7 so Monday is day 1
  d.setUTCDate(d.getUTCDate() + (8 - dow));
  return d;
}

export function formatDay(value) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Whole days from now until the pool refills; 0 means later today.
export function daysUntilReset(now = new Date()) {
  const ms = nextWeeklyResetUTC(now).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86400000));
}
