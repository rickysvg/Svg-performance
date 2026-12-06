import { WEEKDAYS } from "@/lib/constants";
import { dayKey, mondayOfZoned } from "@/lib/timezone";

export type PlanWeekday = (typeof WEEKDAYS)[number];

/**
 * One week’s voluntary remap.
 * `sourceByDay` swaps whole calendar days.
 * `sessionDays` places one skeleton workout on a calendar weekday.
 * A session key is `Weekday:program-slug:dayNumber` (or `Weekday:kind:index`).
 */
/** A workout pulled from a later week onto a day in this week. */
export type ImportedSession = {
  sessionKey: string;
  toDay: PlanWeekday;
  /** Monday of the week the workout was pulled from. */
  fromWeekStart: string;
};

export type WeekPlanSwap = {
  /** Monday of the week, YYYY-MM-DD in the member’s zone. */
  weekStart: string;
  sourceByDay: Partial<Record<PlanWeekday, PlanWeekday>>;
  sessionDays?: Partial<Record<string, PlanWeekday>>;
  /**
   * Session keys the member placed with Move.
   * Pins without this flag are removed on read. They were not a choice.
   */
  manualSessions?: string[];
  /**
   * Skeleton keys hidden on this week because Do today pulled them onto an earlier week.
   * The row stays. A real workout log is never deleted.
   */
  suppressed?: string[];
  /** Workouts from a later week showing on a day here. */
  imported?: ImportedSession[];
};

const WEEK_START = /^\d{4}-\d{2}-\d{2}$/;
const SESSION_KEY =
  /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday):[a-z0-9-]+:[a-z0-9-]+$/i;

function cleanKeyList(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((key): key is string => typeof key === "string" && isSessionKey(key)))].sort();
}

function cleanImported(raw: unknown): ImportedSession[] {
  if (!Array.isArray(raw)) return [];
  const out: ImportedSession[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as { sessionKey?: unknown; toDay?: unknown; fromWeekStart?: unknown };
    if (typeof row.sessionKey !== "string" || !isSessionKey(row.sessionKey)) continue;
    if (typeof row.toDay !== "string" || !isPlanWeekday(row.toDay)) continue;
    if (typeof row.fromWeekStart !== "string" || !WEEK_START.test(row.fromWeekStart)) continue;
    if (seen.has(row.sessionKey)) continue;
    seen.add(row.sessionKey);
    out.push({ sessionKey: row.sessionKey, toDay: row.toDay, fromWeekStart: row.fromWeekStart });
  }
  return out.sort((a, b) => (a.sessionKey < b.sessionKey ? -1 : 1));
}

export function isSessionKey(value: string) {
  return SESSION_KEY.test(value);
}

export function sessionHomeWeekday(sessionKey: string): PlanWeekday | null {
  const home = sessionKey.split(":")[0] ?? "";
  return isPlanWeekday(home) ? home : null;
}

export function isPlanWeekday(value: string): value is PlanWeekday {
  return (WEEKDAYS as readonly string[]).includes(value);
}

export function parseWeekPlanSwaps(raw: string | null | undefined): WeekPlanSwap[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const swaps: WeekPlanSwap[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const weekStart = (row as { weekStart?: unknown }).weekStart;
    const sourceByDay = (row as { sourceByDay?: unknown }).sourceByDay;
    const sessionDays = (row as { sessionDays?: unknown }).sessionDays;
    if (typeof weekStart !== "string" || !WEEK_START.test(weekStart)) continue;
    const clean: Partial<Record<PlanWeekday, PlanWeekday>> = {};
    if (sourceByDay && typeof sourceByDay === "object" && !Array.isArray(sourceByDay)) {
      for (const [key, value] of Object.entries(sourceByDay)) {
        if (typeof value !== "string") continue;
        if (!isPlanWeekday(key) || !isPlanWeekday(value) || key === value) continue;
        clean[key] = value;
      }
    }
    const cleanSessions: Partial<Record<string, PlanWeekday>> = {};
    if (sessionDays && typeof sessionDays === "object" && !Array.isArray(sessionDays)) {
      for (const [key, value] of Object.entries(sessionDays)) {
        if (typeof value !== "string" || !isSessionKey(key) || !isPlanWeekday(value)) continue;
        cleanSessions[key] = value;
      }
    }
    const manualRaw = (row as { manualSessions?: unknown }).manualSessions;
    const manualSessions = Array.isArray(manualRaw)
      ? [...new Set(manualRaw.filter((key): key is string => typeof key === "string" && isSessionKey(key)))]
          .filter((key) => Boolean(cleanSessions[key]))
          .sort()
      : [];
    const suppressed = cleanKeyList((row as { suppressed?: unknown }).suppressed);
    const imported = cleanImported((row as { imported?: unknown }).imported);
    if (
      Object.keys(clean).length === 0 &&
      Object.keys(cleanSessions).length === 0 &&
      suppressed.length === 0 &&
      imported.length === 0
    ) {
      continue;
    }
    swaps.push({
      weekStart,
      sourceByDay: clean,
      ...(Object.keys(cleanSessions).length > 0 ? { sessionDays: cleanSessions } : {}),
      ...(manualSessions.length > 0 ? { manualSessions } : {}),
      ...(suppressed.length > 0 ? { suppressed } : {}),
      ...(imported.length > 0 ? { imported } : {}),
    });
  }
  return swaps;
}

function manualForSessions(
  manual: Iterable<string> | undefined,
  sessionDays: Partial<Record<string, PlanWeekday>>,
) {
  return [...new Set(manual ?? [])].filter((key) => Boolean(sessionDays[key])).sort();
}

function planRow(
  weekStart: string,
  sourceByDay: Partial<Record<PlanWeekday, PlanWeekday>>,
  sessionDays: Partial<Record<string, PlanWeekday>>,
  manual: Iterable<string> | undefined,
  extra?: { suppressed?: string[]; imported?: ImportedSession[] },
): WeekPlanSwap | null {
  const hasSessions = Object.keys(sessionDays).length > 0;
  const suppressed = cleanKeyList(extra?.suppressed);
  const imported = cleanImported(extra?.imported);
  if (
    Object.keys(sourceByDay).length === 0 &&
    !hasSessions &&
    suppressed.length === 0 &&
    imported.length === 0
  ) {
    return null;
  }
  const manualSessions = manualForSessions(manual, sessionDays);
  return {
    weekStart,
    sourceByDay,
    ...(hasSessions ? { sessionDays } : {}),
    ...(manualSessions.length > 0 ? { manualSessions } : {}),
    ...(suppressed.length > 0 ? { suppressed } : {}),
    ...(imported.length > 0 ? { imported } : {}),
  };
}

/**
 * A later workout pulled onto a day already past.
 * Today stays selectable. Monday’s missed session can still move forward.
 */
export function futureWorkoutPulledBack(
  sessionKey: string,
  toDay: string,
  today: string | null | undefined,
) {
  if (!today || !isPlanWeekday(toDay) || !isPlanWeekday(today)) return false;
  const home = sessionHomeWeekday(sessionKey);
  if (!home) return false;
  const toIndex = WEEKDAYS.indexOf(toDay);
  const homeIndex = WEEKDAYS.indexOf(home);
  const todayIndex = WEEKDAYS.indexOf(today);
  return toIndex < homeIndex && toIndex < todayIndex;
}

/**
 * Drop session pins the member did not make with Move.
 * Whole-day swaps in `sourceByDay` stay.
 * Idempotent: a second pass returns the same list.
 */
export function pruneAutoRolledSwaps(swaps: WeekPlanSwap[]) {
  const next: WeekPlanSwap[] = [];
  for (const row of swaps) {
    const manual = new Set(row.manualSessions ?? []);
    const sessionDays: Partial<Record<string, PlanWeekday>> = {};
    for (const [key, day] of Object.entries(row.sessionDays ?? {})) {
      if (!day || !manual.has(key)) continue;
      sessionDays[key] = day;
    }
    const built = planRow(row.weekStart, row.sourceByDay, sessionDays, manual, {
      suppressed: row.suppressed,
      imported: row.imported,
    });
    if (built) next.push(built);
  }
  return next;
}

/** Calendar weekday that currently shows a skeleton weekday, before per-workout pins. */
export function calendarDayForSource(
  sourceByDay: Partial<Record<PlanWeekday, PlanWeekday>>,
  source: PlanWeekday,
): PlanWeekday {
  for (const day of WEEKDAYS) {
    if (sourceByDay[day] === source) return day;
  }
  return source;
}

function flipSessionDays(
  sessionDays: Partial<Record<string, PlanWeekday>> | undefined,
  a: PlanWeekday,
  b: PlanWeekday,
) {
  if (!sessionDays) return undefined;
  const next: Partial<Record<string, PlanWeekday>> = {};
  for (const [key, day] of Object.entries(sessionDays)) {
    if (!day || !isPlanWeekday(day)) continue;
    next[key] = day === a ? b : day === b ? a : day;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export function sourceWeekday(
  swaps: WeekPlanSwap[],
  weekStart: string,
  day: PlanWeekday,
): PlanWeekday {
  const row = swaps.find((item) => item.weekStart === weekStart);
  return row?.sourceByDay[day] ?? day;
}

/** Trade the workouts currently sitting on two calendar days. Swap again to undo. */
export function swapWeekdays(
  swaps: WeekPlanSwap[],
  weekStart: string,
  a: PlanWeekday,
  b: PlanWeekday,
): WeekPlanSwap[] {
  if (a === b) return swaps;
  const rest = swaps.filter((row) => row.weekStart !== weekStart);
  const row = swaps.find((item) => item.weekStart === weekStart);
  const current = { ...(row?.sourceByDay ?? {}) };
  const sourceA = current[a] ?? a;
  const sourceB = current[b] ?? b;
  const next: Partial<Record<PlanWeekday, PlanWeekday>> = { ...current };
  if (sourceB === a) delete next[a];
  else next[a] = sourceB;
  if (sourceA === b) delete next[b];
  else next[b] = sourceA;
  const sessionDays = flipSessionDays(row?.sessionDays, a, b) ?? {};
  const imported = (row?.imported ?? []).map((item) =>
    item.toDay === a ? { ...item, toDay: b } : item.toDay === b ? { ...item, toDay: a } : item,
  );
  const built = planRow(weekStart, next, sessionDays, row?.manualSessions, {
    suppressed: row?.suppressed,
    imported,
  });
  if (!built) return rest;
  return [...rest, built];
}

/** Calendar weekday a session is on, after whole-day swaps and per-session pins. */
export function placedWeekdayForSession(
  sourceByDay: Partial<Record<PlanWeekday, PlanWeekday>>,
  sessionDays: Partial<Record<string, PlanWeekday>> | undefined,
  sessionKey: string,
): PlanWeekday | null {
  const home = sessionHomeWeekday(sessionKey);
  if (!home) return null;
  const pinned = sessionDays?.[sessionKey];
  if (pinned && isPlanWeekday(pinned)) return pinned;
  return calendarDayForSource(sourceByDay, home);
}

/**
 * Trade two sessions that currently sit on different days.
 * The rest of each day stays put. Swapping the same pair again undoes it.
 */
export function swapSessionsOnPlan(
  swaps: WeekPlanSwap[],
  weekStart: string,
  sessionKey: string,
  otherKey: string,
): WeekPlanSwap[] {
  if (!WEEK_START.test(weekStart) || !isSessionKey(sessionKey) || !isSessionKey(otherKey)) {
    return swaps;
  }
  if (sessionKey === otherKey) return swaps;
  const row = swaps.find((item) => item.weekStart === weekStart);
  const sourceByDay = row?.sourceByDay ?? {};
  const dayA = placedWeekdayForSession(sourceByDay, row?.sessionDays, sessionKey);
  const dayB = placedWeekdayForSession(sourceByDay, row?.sessionDays, otherKey);
  if (!dayA || !dayB || dayA === dayB) return swaps;
  const moved = moveSessionOnPlan(swaps, weekStart, sessionKey, dayB);
  return moveSessionOnPlan(moved, weekStart, otherKey, dayA);
}

/**
 * Gentle note when a lift or hard session lands on class, sparring, or the day
 * before sparring. Sparring can take any session. Never a reason to refuse.
 */
export function sessionMoveCaution(input: {
  heavy: boolean;
  outside?: "class" | "sparring" | null;
  beforeSparring?: boolean;
  dayName: string;
}): string | null {
  const day = input.dayName;
  if (input.outside === "sparring") {
    return `${day} is usually sparring, with no app workout. You can still put this session there.`;
  }
  if (!input.heavy) return null;
  const heavyNote = "A lift or hard session is heavier than the usual plan. You can still move it.";
  if (input.beforeSparring && input.outside === "class") {
    return `${day} is class, and the day before sparring. ${heavyNote}`;
  }
  if (input.beforeSparring) {
    return `${day} is the day before sparring. ${heavyNote}`;
  }
  if (input.outside === "class") {
    return `${day} is a class day. ${heavyNote}`;
  }
  return null;
}

/** Hide one skeleton key on a week. The pin, if any, stays so Undo can show it again. */
export function suppressSession(swaps: WeekPlanSwap[], weekStart: string, sessionKey: string): WeekPlanSwap[] {
  if (!WEEK_START.test(weekStart) || !isSessionKey(sessionKey)) return swaps;
  const rest = swaps.filter((row) => row.weekStart !== weekStart);
  const current = swaps.find((row) => row.weekStart === weekStart);
  const suppressed = [...new Set([...(current?.suppressed ?? []), sessionKey])].sort();
  const built = planRow(
    weekStart,
    { ...(current?.sourceByDay ?? {}) },
    { ...(current?.sessionDays ?? {}) },
    current?.manualSessions,
    {
      suppressed,
      imported: (current?.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
    },
  );
  if (!built) return rest;
  return [...rest, built];
}

/** Put one skeleton workout on a calendar weekday. Sending it home clears the pin. */
export function moveSessionOnPlan(
  swaps: WeekPlanSwap[],
  weekStart: string,
  sessionKey: string,
  toDay: PlanWeekday,
): WeekPlanSwap[] {
  if (!WEEK_START.test(weekStart) || !isSessionKey(sessionKey) || !isPlanWeekday(toDay)) {
    return swaps;
  }
  const home = sessionHomeWeekday(sessionKey);
  if (!home) return swaps;
  const rest = swaps.filter((row) => row.weekStart !== weekStart);
  const current = swaps.find((row) => row.weekStart === weekStart);
  const sourceByDay = { ...(current?.sourceByDay ?? {}) };
  const sessionDays = { ...(current?.sessionDays ?? {}) };
  const manual = new Set(current?.manualSessions ?? []);
  const base = calendarDayForSource(sourceByDay, home);
  if ((sessionDays[sessionKey] ?? base) === toDay && toDay === base) return swaps;
  if (toDay === base) {
    delete sessionDays[sessionKey];
    manual.delete(sessionKey);
  } else {
    sessionDays[sessionKey] = toDay;
    manual.add(sessionKey);
  }
  const built = planRow(weekStart, sourceByDay, sessionDays, manual, {
    suppressed: current?.suppressed,
    imported: (current?.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
  });
  if (!built) return rest;
  return [...rest, built];
}

/**
 * Pull one workout from a later week onto a day in an earlier week.
 * The later week hides that key. The earlier week shows it on `toDay`.
 * Nothing is deleted from workout logs.
 */
export function pullSessionOntoWeek(
  swaps: WeekPlanSwap[],
  fromWeekStart: string,
  toWeekStart: string,
  sessionKey: string,
  toDay: PlanWeekday,
): WeekPlanSwap[] {
  if (
    !WEEK_START.test(fromWeekStart) ||
    !WEEK_START.test(toWeekStart) ||
    fromWeekStart === toWeekStart ||
    !isSessionKey(sessionKey) ||
    !isPlanWeekday(toDay)
  ) {
    return swaps;
  }
  const from = swaps.find((row) => row.weekStart === fromWeekStart);
  const to = swaps.find((row) => row.weekStart === toWeekStart);
  const fromSuppressed = [...new Set([...(from?.suppressed ?? []), sessionKey])].sort();
  const toImported = [
    ...(to?.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
    { sessionKey, toDay, fromWeekStart },
  ];
  const rest = swaps.filter((row) => row.weekStart !== fromWeekStart && row.weekStart !== toWeekStart);
  const fromBuilt = planRow(fromWeekStart, from?.sourceByDay ?? {}, { ...(from?.sessionDays ?? {}) }, from?.manualSessions, {
    suppressed: fromSuppressed,
    imported: (from?.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
  });
  const toBuilt = planRow(toWeekStart, to?.sourceByDay ?? {}, { ...(to?.sessionDays ?? {}) }, to?.manualSessions, {
    suppressed: (to?.suppressed ?? []).filter((key) => key !== sessionKey),
    imported: toImported,
  });
  return [...rest, ...(fromBuilt ? [fromBuilt] : []), ...(toBuilt ? [toBuilt] : [])];
}

/** Undo a pull. The workout shows on its later week again. Logs stay. */
export function releasePulledSession(
  swaps: WeekPlanSwap[],
  fromWeekStart: string,
  toWeekStart: string,
  sessionKey: string,
): WeekPlanSwap[] {
  if (!isSessionKey(sessionKey)) return swaps;
  return swaps.flatMap((row) => {
    if (row.weekStart !== fromWeekStart && row.weekStart !== toWeekStart) return [row];
    const built = planRow(row.weekStart, row.sourceByDay, { ...(row.sessionDays ?? {}) }, row.manualSessions, {
      suppressed: (row.suppressed ?? []).filter((key) => key !== sessionKey),
      imported: (row.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
    });
    return built ? [built] : [];
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Mon Dec 7" for a weekday inside `weekStart`. */
export function moveBackDayLabel(weekday: string, weekStart: string) {
  if (!isPlanWeekday(weekday)) return weekday;
  const date = shiftDayKey(weekStart, WEEKDAYS.indexOf(weekday));
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return weekday;
  const month = MONTHS[Number(match[2]) - 1] ?? "";
  return `${weekday.slice(0, 3)} ${month} ${Number(match[3])}`;
}

/**
 * Week a pulled session was planned on, when it is showing in `sittingWeekStart`.
 * An import records the week directly. A later week that still hides the key is
 * the same signal after Move back cleared the pin and left the session on a past day.
 */
export function sessionPullOrigin(
  swaps: WeekPlanSwap[],
  sessionKey: string,
  sittingWeekStart: string,
): { weekStart: string; weekday: PlanWeekday } | null {
  if (!isSessionKey(sessionKey)) return null;
  const weekday = sessionHomeWeekday(sessionKey);
  if (!weekday) return null;
  const sitting = swaps.find((row) => row.weekStart === sittingWeekStart);
  const imported = sitting?.imported?.find((item) => item.sessionKey === sessionKey);
  if (imported && imported.fromWeekStart !== sittingWeekStart) {
    return { weekStart: imported.fromWeekStart, weekday };
  }
  const later = swaps
    .filter((row) => row.weekStart > sittingWeekStart && row.suppressed?.includes(sessionKey))
    .map((row) => row.weekStart)
    .sort();
  const originWeek = later[later.length - 1];
  if (!originWeek) return null;
  return { weekStart: originWeek, weekday };
}

/** Session key → original week, for every key that is sitting outside that week. */
export function pullOriginMap(swaps: WeekPlanSwap[], sittingWeekStarts: string[]) {
  const keys = new Set<string>();
  for (const row of swaps) {
    for (const item of row.imported ?? []) keys.add(item.sessionKey);
    for (const key of Object.keys(row.sessionDays ?? {})) keys.add(key);
    for (const key of row.suppressed ?? []) keys.add(key);
  }
  const map: Record<string, { weekStart: string; weekday: PlanWeekday }> = {};
  for (const key of keys) {
    for (const sitting of sittingWeekStarts) {
      const origin = sessionPullOrigin(swaps, key, sitting);
      if (origin && origin.weekStart !== sitting) {
        map[key] = origin;
        break;
      }
    }
  }
  return map;
}

function editWeek(
  swaps: WeekPlanSwap[],
  weekStart: string,
  edit: (row: WeekPlanSwap | undefined) => {
    sourceByDay: Partial<Record<PlanWeekday, PlanWeekday>>;
    sessionDays: Partial<Record<string, PlanWeekday>>;
    manual: Iterable<string> | undefined;
    suppressed: string[];
    imported: ImportedSession[];
  },
) {
  const row = swaps.find((item) => item.weekStart === weekStart);
  const rest = swaps.filter((item) => item.weekStart !== weekStart);
  const next = edit(row);
  const built = planRow(weekStart, next.sourceByDay, next.sessionDays, next.manual, {
    suppressed: next.suppressed,
    imported: next.imported,
  });
  return built ? [...rest, built] : rest;
}

/**
 * Put a workout pulled across weeks back on its original week and day.
 * The week it was sitting on hides that key, so it does not fall onto the past
 * weekday of the same name. Workout logs are not touched.
 */
export function restorePulledSession(
  swaps: WeekPlanSwap[],
  sessionKey: string,
  sittingWeekStart: string,
  toDay?: PlanWeekday,
) {
  if (!isSessionKey(sessionKey)) return swaps;
  const origin = sessionPullOrigin(swaps, sessionKey, sittingWeekStart);
  if (!origin || origin.weekStart === sittingWeekStart) return swaps;
  const landing = toDay && isPlanWeekday(toDay) ? toDay : origin.weekday;
  const holders = new Set<string>();
  for (const row of swaps) {
    if (row.weekStart === origin.weekStart) continue;
    if (row.sessionDays?.[sessionKey]) holders.add(row.weekStart);
    if (row.imported?.some((item) => item.sessionKey === sessionKey)) holders.add(row.weekStart);
  }
  if (sittingWeekStart !== origin.weekStart) holders.add(sittingWeekStart);

  let next = editWeek(swaps, origin.weekStart, (row) => {
    const sessionDays = { ...(row?.sessionDays ?? {}) };
    const manual = new Set(row?.manualSessions ?? []);
    if (landing === origin.weekday) {
      delete sessionDays[sessionKey];
      manual.delete(sessionKey);
    } else {
      sessionDays[sessionKey] = landing;
      manual.add(sessionKey);
    }
    return {
      sourceByDay: { ...(row?.sourceByDay ?? {}) },
      sessionDays,
      manual,
      suppressed: (row?.suppressed ?? []).filter((key) => key !== sessionKey),
      imported: (row?.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
    };
  });
  for (const week of holders) {
    next = editWeek(next, week, (row) => {
      const sessionDays = { ...(row?.sessionDays ?? {}) };
      delete sessionDays[sessionKey];
      return {
        sourceByDay: { ...(row?.sourceByDay ?? {}) },
        sessionDays,
        manual: (row?.manualSessions ?? []).filter((key) => key !== sessionKey),
        suppressed: [...new Set([...(row?.suppressed ?? []).filter((key) => key !== sessionKey), sessionKey])].sort(),
        imported: (row?.imported ?? []).filter((item) => item.sessionKey !== sessionKey),
      };
    });
  }
  return next;
}

/** "this week" when the session stayed in the week on screen. Otherwise the week it came from. */
export function overrideWeekPhrase(originWeekStart: string | null | undefined, shownWeekStart: string) {
  if (!originWeekStart || originWeekStart === shownWeekStart) return "this week";
  if (shiftDayKey(shownWeekStart, 7) === originWeekStart) return "next week";
  if (shiftDayKey(originWeekStart, 7) === shownWeekStart) return "last week";
  return "another week";
}

/**
 * Override line for a session that is not on its planned day.
 * Home weekday in the home week returns null, so a label cannot linger after Move back.
 */
export function movedWorkoutPhrase(input: {
  sourceWeekday?: string | null;
  calendarWeekday: string;
  originWeekStart?: string | null;
  shownWeekStart: string;
}) {
  const source = input.sourceWeekday ?? "";
  const dayMoved = Boolean(source && source !== input.calendarWeekday);
  const weekMoved = Boolean(input.originWeekStart && input.originWeekStart !== input.shownWeekStart);
  if (!dayMoved && !weekMoved) return null;
  const dayName = source || input.calendarWeekday;
  return `${dayName}’s workout, ${overrideWeekPhrase(input.originWeekStart, input.shownWeekStart)}`;
}

/** Day heading. Blank once every session on that day is back on its planned weekday. */
export function dayMovedPhrase(input: {
  movedFrom?: string | null;
  weekday: string;
  shownWeekStart: string;
  sessionKeys?: Array<string | undefined>;
  swaps: WeekPlanSwap[];
}) {
  if (!input.movedFrom || input.movedFrom === input.weekday) return null;
  const origins = new Set<string>();
  for (const key of input.sessionKeys ?? []) {
    if (!key) continue;
    const origin = sessionPullOrigin(input.swaps, key, input.shownWeekStart);
    if (origin && origin.weekStart !== input.shownWeekStart) origins.add(origin.weekStart);
  }
  const originWeek = origins.size === 1 ? [...origins][0] : null;
  return movedWorkoutPhrase({
    sourceWeekday: input.movedFrom,
    calendarWeekday: input.weekday,
    originWeekStart: originWeek,
    shownWeekStart: input.shownWeekStart,
  });
}

function weekShowsSession(row: WeekPlanSwap | undefined, sessionKey: string) {
  if (!row) return true;
  return !row.suppressed?.includes(sessionKey);
}

/**
 * A move override must leave the session on a day the calendar can draw.
 * A pin or import hidden by suppression is uncovered.
 * A key suppressed on every recorded week, with nowhere else to render, is
 * shown again on the latest of those weeks (its original planned week).
 * Weeks with no row still show their own skeleton, so a single suppression is left alone.
 */
export function revealHiddenSessions(swaps: WeekPlanSwap[]): WeekPlanSwap[] {
  const keys = new Set<string>();
  for (const row of swaps) {
    for (const key of row.suppressed ?? []) keys.add(key);
  }
  let next = swaps;
  for (const key of keys) {
    if (!isSessionKey(key)) continue;
    const buried = next.find(
      (row) =>
        row.suppressed?.includes(key) &&
        (Boolean(row.sessionDays?.[key]) || row.imported?.some((item) => item.sessionKey === key)),
    );
    if (buried) {
      next = editWeek(next, buried.weekStart, (row) => ({
        sourceByDay: { ...(row?.sourceByDay ?? {}) },
        sessionDays: { ...(row?.sessionDays ?? {}) },
        manual: row?.manualSessions,
        suppressed: (row?.suppressed ?? []).filter((item) => item !== key),
        imported: row?.imported ?? [],
      }));
      continue;
    }
    const rows = next.filter((row) => row.weekStart);
    if (rows.length < 2) continue;
    if (rows.some((row) => weekShowsSession(row, key))) continue;
    const origin = rows
      .filter((row) => row.suppressed?.includes(key))
      .map((row) => row.weekStart)
      .sort()
      .at(-1);
    if (!origin) continue;
    next = editWeek(next, origin, (row) => ({
      sourceByDay: { ...(row?.sourceByDay ?? {}) },
      sessionDays: { ...(row?.sessionDays ?? {}) },
      manual: row?.manualSessions,
      suppressed: (row?.suppressed ?? []).filter((item) => item !== key),
      imported: row?.imported ?? [],
    }));
  }
  return next;
}

export function clearWeekSwap(swaps: WeekPlanSwap[], weekStart: string) {
  return swaps.filter((row) => row.weekStart !== weekStart);
}

/** How far back Calendar can show and edit a moved week. */
export const WEEK_PLAN_HISTORY_WEEKS = 16;
/** One week ahead of the current Monday. */
export const WEEK_PLAN_FUTURE_WEEKS = 1;

/** Shift a YYYY-MM-DD civil date by whole days. */
export function shiftDayKey(key: string, days: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const shifted = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days),
  );
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Drop weeks older than the history window. Newer weeks stay so editing the past does not erase today. */
export function pruneWeekPlanSwaps(swaps: WeekPlanSwap[], anchorWeekStart: string) {
  const cutoff = shiftDayKey(anchorWeekStart, -7 * WEEK_PLAN_HISTORY_WEEKS);
  return swaps.filter((row) => row.weekStart >= cutoff);
}

export function weekStartInRange(weekStart: string, currentWeekStart: string) {
  const oldest = shiftDayKey(currentWeekStart, -7 * WEEK_PLAN_HISTORY_WEEKS);
  const newest = shiftDayKey(currentWeekStart, 7 * WEEK_PLAN_FUTURE_WEEKS);
  return weekStart >= oldest && weekStart <= newest;
}

export function weekStartKey(date: Date, timeZone: string) {
  return dayKey(mondayOfZoned(date, timeZone), timeZone);
}
