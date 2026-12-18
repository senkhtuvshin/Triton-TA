/**
 * "Now" for the app. Setting NEXT_PUBLIC_PREVIEW_TODAY=2027-02-09 when running
 * the dev server shows the app as if it were that day (the current time of
 * day is kept), for screenshots and local demos of the sample quarter. It's
 * ignored in production builds. Pair it with TRITON_PREVIEW_TODAY on the
 * server so both sides agree on the date.
 */
export function appNow(): Date {
  const raw = process.env.NEXT_PUBLIC_PREVIEW_TODAY;
  const real = new Date();
  if (!raw || process.env.NODE_ENV === "production") return real;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return real;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), real.getHours(), real.getMinutes(), real.getSeconds());
}
