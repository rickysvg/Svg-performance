/**
 * Train header follows the day that is actually shown.
 * - An out-of-range ?day= (for example 2027-02-02) is not on the strip, so the page
 *   falls back to the current week. The header then describes today.
 * - Chip taps switch days on the client (history.pushState), so the header reads
 *   the URL day on the client and updates instantly.
 */
export function trainHeaderDay(
  urlDay: string | null | undefined,
  knownDays: readonly string[],
  fallbackDay: string,
) {
  if (urlDay && knownDays.includes(urlDay)) return urlDay;
  return fallbackDay;
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** Weekday name of a civil day key (YYYY-MM-DD). */
export function civilWeekdayName(dayParam: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayParam.trim());
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return WEEKDAY_NAMES[date.getUTCDay()] ?? "";
}

/** "Today’s session." only when today is the shown day; otherwise "Sunday’s session." */
export function trainSessionSubtitle(shownDay: string, todayDay: string) {
  if (shownDay === todayDay) return "Today’s session.";
  const name = civilWeekdayName(shownDay);
  return name ? `${name}’s session.` : "Today’s session.";
}
