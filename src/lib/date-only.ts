/**
 * Calendar days are YYYY-MM-DD strings.
 * They are not instants: `new Date("YYYY-MM-DD")` is UTC midnight, which is the
 * previous evening in America/Denver and walks the day backward on every save.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDay(year: number, month: number, day: number) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  // Date.UTC only rejects impossible days (Feb 31). The stored value stays the original digits.
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/** The same YYYY-MM-DD digits, or null when the text is not a real calendar day. */
export function parseDateOnly(raw: string): string | null {
  const match = DATE_ONLY.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isCalendarDay(year, month, day)) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Carrier instant for a date-only column. UTC noon keeps the UTC calendar day
 * equal to the YYYY-MM-DD digits in every offset from UTC-12 through UTC+12.
 * Read it back with `formatDateOnly`, never with local getters or `toISOString`.
 */
export function dateOnlyToUtcNoon(raw: string): Date | null {
  const key = parseDateOnly(raw);
  if (!key) return null;
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!, 12, 0, 0, 0));
}

/** YYYY-MM-DD from a date-only string or from the UTC calendar day of a stored instant. */
export function formatDateOnly(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") {
    const key = parseDateOnly(value);
    if (key) return key;
    const iso = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return iso?.[1] ?? "";
  }
  if (Number.isNaN(value.getTime())) return "";
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Monday YYYY-MM-DD of the calendar week that contains `raw`. Weeks start Monday. */
export function mondayKeyFromDateOnly(raw: string): string | null {
  const key = parseDateOnly(raw);
  if (!key) return null;
  const [year, month, day] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(year!, month! - 1, day!));
  const weekday = utc.getUTCDay();
  const diff = weekday === 0 ? -6 : 1 - weekday;
  const monday = new Date(Date.UTC(year!, month! - 1, day! + diff));
  return formatDateOnly(monday);
}
