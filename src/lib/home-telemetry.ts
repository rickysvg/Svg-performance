import { prisma } from "@/lib/prisma";
import { isDurationMode, isLogMode } from "@/lib/exercise-log-mode";
import { loggedSetSome, setCountsForTotals } from "@/lib/logged-work";
import { memberFacingTitle } from "@/lib/member-copy";
import { sessionCompletionDay, sessionCountDay } from "@/lib/performed-at";
import { getProfileForUser } from "@/lib/profile";
import { buildTrainingStreak, plannerPrefsFromProfile, streakQuerySince } from "@/lib/streaks";
import { addZonedDays, dayKey, mondayOfZoned, zonedCivilToUtc, APP_TIMEZONE } from "@/lib/timezone";
import { bagworkTrainingLoadFromSession } from "@/lib/bagwork";
import { mobilityStreakDatesForUser } from "@/lib/mobility-stats";
import { volumeInUnit, type LoadUnit } from "@/lib/units";

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"] as const;
const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type TelemetryDay = {
  key: string;
  label: (typeof DAY_LABELS)[number];
  name: (typeof DAY_NAMES)[number];
  load: number;
  /** Bagwork session load: rounds × minutes × RPE. */
  bagLoad: number;
  rounds: number;
  sessions: number;
};

export function trainingLoadForDay(day: Pick<TelemetryDay, "load" | "bagLoad">) {
  return day.load + day.bagLoad;
}

/** Sparring rounds logged on the round timer, counted beside outside-gym rounds. */
export function sparringRoundsFromSets(
  sets: Array<{
    exerciseName?: string | null;
    prescriptionKey?: string | null;
    completed?: boolean | null;
    skipped?: boolean | null;
    reps?: number | null;
    loadValue?: number | null;
    durationSeconds?: number | null;
  }>,
  sessionStatus?: string | null,
) {
  return sets.reduce((sum, set) => {
    if (!setCountsForTotals(set, sessionStatus)) return sum;
    const key = set.prescriptionKey ?? "";
    const name = set.exerciseName ?? "";
    const sparring = key.startsWith("round:sparring:") || /\bspar/i.test(name);
    if (!sparring) return sum;
    if ((set.durationSeconds ?? 0) <= 0 && !key.startsWith("round:sparring:")) return sum;
    return sum + 1;
  }, 0);
}

type VolumeSet = {
  reps?: number | null;
  loadValue?: number | null;
  loadUnit?: string | null;
  durationSeconds?: number | null;
  logMode?: string | null;
  completed?: boolean | null;
  skipped?: boolean | null;
};

/**
 * Reps that count toward lifting load.
 * Timed sets with no reps contribute 0. A suitcase carry logged as 50 lb × 20 s
 * is time under a weight, not one rep, so a missing rep count is not treated as 1.
 * Timed modes (`load_timed`, `timed`, `timed_round`) stay at 0 even if a count
 * was stored — meters on a carry are not reps. Rep sets keep reps × the weight
 * the athlete typed, including bodyweight-plus-added entered as one total.
 */
function liftingReps(set: VolumeSet) {
  const mode = isLogMode(set.logMode) ? set.logMode : null;
  if (mode && isDurationMode(mode)) return 0;
  const seconds =
    typeof set.durationSeconds === "number" &&
    Number.isFinite(set.durationSeconds) &&
    set.durationSeconds > 0
      ? set.durationSeconds
      : 0;
  const reps =
    typeof set.reps === "number" && Number.isFinite(set.reps) && set.reps > 0 ? set.reps : 0;
  if (seconds > 0 && reps <= 0) return 0;
  return reps;
}

/**
 * Lifting volume from sets the member actually logged: reps × typed load.
 * Timed sets with no reps contribute 0 (see liftingReps). Bagwork
 * (rounds × minutes × RPE) is added beside this number, not inside it.
 */
export function loggedSetVolume(
  sets: VolumeSet[],
  displayUnit: LoadUnit,
  sessionStatus?: string | null,
) {
  return sets.reduce((sum, set) => {
    if (!setCountsForTotals(set, sessionStatus)) return sum;
    if (set.loadValue == null) return sum;
    const reps = liftingReps(set);
    if (reps <= 0) return sum;
    return sum + volumeInUnit(reps, set.loadValue, set.loadUnit || displayUnit, displayUnit);
  }, 0);
}

/** One logged session on the current week, split into lifting and bagwork. */
export type TelemetrySessionLoad = {
  id: string;
  name: string;
  /** Civil day, YYYY-MM-DD. */
  dayKey: string;
  /** Reps × typed load. Timed sets with no reps are 0. */
  lifting: number;
  /** Bagwork rounds × minutes × RPE. */
  bagwork: number;
};

export type HomeTelemetrySnapshot = {
  days: TelemetryDay[];
  weekLoad: number;
  weekRounds: number;
  weekSessions: number;
  streakCurrent: number;
  streakLongest: number;
  sessionLoads: TelemetrySessionLoad[];
};

const SESSION_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const SESSION_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "Mon Oct 12" from a civil day key. UTC so the label cannot shift a day. */
export function formatTelemetrySessionDate(dayKey: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!match) return dayKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
    return dayKey;
  }
  const weekday = SESSION_WEEKDAYS[utc.getUTCDay()] ?? "";
  const monthName = SESSION_MONTHS[month - 1] ?? "";
  return `${weekday} ${monthName} ${day}`;
}

export function formatTelemetryNumber(value: number) {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1000) {
    const compact = Math.round((abs / 1000) * 10) / 10;
    return `${sign}${compact}k`;
  }
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10) / 10);
}

export function buildWeekTelemetry(input: {
  weekKeys: string[];
  sessions: Array<{
    dayKey: string;
    volume: number;
    bagLoad?: number;
    id?: string;
    name?: string;
  }>;
  rounds: Array<{ dayKey: string; rounds: number }>;
  streakCurrent: number;
  streakLongest: number;
}): HomeTelemetrySnapshot {
  const days: TelemetryDay[] = input.weekKeys.slice(0, 7).map((key, index) => ({
    key,
    label: DAY_LABELS[index] ?? "M",
    name: DAY_NAMES[index] ?? "Monday",
    load: 0,
    bagLoad: 0,
    rounds: 0,
    sessions: 0,
  }));
  const byKey = new Map(days.map((day) => [day.key, day]));
  const sessionLoads: TelemetrySessionLoad[] = [];
  for (const session of input.sessions) {
    const day = byKey.get(session.dayKey);
    if (!day) continue;
    day.load += session.volume;
    day.bagLoad += session.bagLoad ?? 0;
    day.sessions += 1;
    const name = session.name?.trim() || "Session";
    sessionLoads.push({
      id: session.id ?? `${session.dayKey}:${sessionLoads.length}`,
      name,
      dayKey: session.dayKey,
      lifting: session.volume,
      bagwork: session.bagLoad ?? 0,
    });
  }
  for (const row of input.rounds) {
    const day = byKey.get(row.dayKey);
    if (!day) continue;
    day.rounds += row.rounds;
  }
  for (const day of days) {
    day.load = Math.round(day.load);
    day.bagLoad = Math.round(day.bagLoad);
  }
  return {
    days,
    weekLoad: days.reduce((sum, day) => sum + day.load, 0),
    weekRounds: days.reduce((sum, day) => sum + day.rounds, 0),
    weekSessions: days.reduce((sum, day) => sum + day.sessions, 0),
    streakCurrent: input.streakCurrent,
    streakLongest: input.streakLongest,
    sessionLoads,
  };
}

export function emptyHomeTelemetry(
  now = new Date(),
  timeZone = APP_TIMEZONE,
): HomeTelemetrySnapshot {
  const monday = mondayOfZoned(now, timeZone);
  return buildWeekTelemetry({
    weekKeys: Array.from({ length: 7 }, (_, index) =>
      dayKey(addZonedDays(monday, index, timeZone), timeZone),
    ),
    sessions: [],
    rounds: [],
    streakCurrent: 0,
    streakLongest: 0,
  });
}

export async function getHomeTelemetry(input: {
  userId: string;
  now?: Date;
  timeZone: string;
  displayUnit?: LoadUnit;
}): Promise<HomeTelemetrySnapshot> {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone;
  const displayUnit = input.displayUnit ?? "lb";
  const monday = mondayOfZoned(now, timeZone);
  const next = addZonedDays(monday, 7, timeZone);
  const from = addZonedDays(monday, -1, timeZone);
  const to = addZonedDays(next, 1, timeZone);
  const weekKeys = Array.from({ length: 7 }, (_, index) =>
    dayKey(addZonedDays(monday, index, timeZone), timeZone),
  );

  const [profile, weekSessions, roundRows, completed] = await Promise.all([
    getProfileForUser(input.userId),
    prisma.workoutSession.findMany({
      where: {
        userId: input.userId,
        status: { in: ["complete", "partial", "draft"] },
        sets: loggedSetSome,
        performedAt: { gte: from, lt: to },
      },
      orderBy: { performedAt: "asc" },
      select: {
        id: true,
        title: true,
        performedAt: true,
        createdAt: true,
        status: true,
        sessionRpe: true,
        sets: {
          select: {
            reps: true,
            loadValue: true,
            loadUnit: true,
            logMode: true,
            prescriptionKey: true,
            exerciseName: true,
            durationSeconds: true,
            completed: true,
            skipped: true,
          },
        },
      },
    }),
    prisma.outsideSessionLog.findMany({
      where: { userId: input.userId, dateKey: { in: weekKeys } },
      select: { dateKey: true, rounds: true },
    }),
    prisma.workoutSession.findMany({
      where: {
        userId: input.userId,
        status: "complete",
        sets: loggedSetSome,
        performedAt: { gte: streakQuerySince(now) },
      },
      select: { performedAt: true, createdAt: true },
    }),
  ]);

  const sessions = weekSessions.map((session) => {
    const key = sessionCountDay(session, timeZone);
    const volume = loggedSetVolume(session.sets, displayUnit, session.status);
    const name = memberFacingTitle(session.title).trim();
    return {
      id: session.id,
      name: name || "Session",
      dayKey: key,
      volume,
      bagLoad: bagworkTrainingLoadFromSession(session),
    };
  });
  const mobilityDates = await mobilityStreakDatesForUser(input.userId, streakQuerySince(now), timeZone);
  const streak = buildTrainingStreak({
    completedDates: [
      ...completed.map((row) => {
        const key = sessionCompletionDay(row, timeZone);
        const [year, month, day] = key.split("-").map(Number);
        return zonedCivilToUtc(year!, month!, day!, timeZone);
      }),
      ...mobilityDates,
    ],
    prefs: plannerPrefsFromProfile(profile ?? {}),
    now,
    timeZone,
  });

  return buildWeekTelemetry({
    weekKeys,
    sessions,
    rounds: [
      ...roundRows.map((row) => ({ dayKey: row.dateKey, rounds: row.rounds })),
      ...weekSessions.flatMap((session) => {
        const rounds = sparringRoundsFromSets(session.sets, session.status);
        if (rounds < 1) return [];
        return [{ dayKey: sessionCountDay(session, timeZone), rounds }];
      }),
    ],
    streakCurrent: streak.current,
    streakLongest: streak.longest,
  });
}
