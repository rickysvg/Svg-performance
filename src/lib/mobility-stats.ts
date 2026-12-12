import { prisma } from "@/lib/prisma";
import { completedDrillKeys, getMobilityRoutine, MOBILITY_STREAK_MIN_SECONDS } from "@/lib/mobility";
import { sessionCountDay } from "@/lib/performed-at";
import { APP_TIMEZONE, addZonedDays, mondayOfZoned, zonedCivilToUtc } from "@/lib/timezone";

function mondayWeekBounds(now: Date, timeZone: string) {
  const from = mondayOfZoned(now, timeZone);
  return { from, endExclusive: addZonedDays(from, 7, timeZone) };
}

/**
 * Mobility totals for Progress, the weekly wrap, streaks and staff screens.
 *
 * Mobility is counted as its own category (sessions and minutes). It is never
 * mixed into lifting volume, bagwork training load, intensity or difficulty
 * numbers. It does count as a training day for the streak once the saved
 * time is at least MOBILITY_STREAK_MIN_SECONDS (8 minutes).
 */

export type MobilitySessionLike = {
  status: string;
  performedAt: Date;
  durationSeconds: number;
  routineId?: string;
};

export type MobilitySummary = {
  weekSessions: number;
  weekMinutes: number;
  allSessions: number;
  allMinutes: number;
  lastAt: Date | null;
  lastRoutineId: string | null;
};

const COUNTED_STATUSES = new Set(["complete", "partial"]);

/** A saved mobility session counts. A draft or an empty row does not. */
export function mobilitySessionCounts(row: Pick<MobilitySessionLike, "status" | "durationSeconds">) {
  return COUNTED_STATUSES.has(row.status) && row.durationSeconds > 0;
}

/** Long enough to count as a streak / training day. */
export function mobilitySessionCountsForStreak(
  row: Pick<MobilitySessionLike, "status" | "durationSeconds">,
) {
  return mobilitySessionCounts(row) && row.durationSeconds >= MOBILITY_STREAK_MIN_SECONDS;
}

export function minutesFromSeconds(seconds: number) {
  return Math.round(seconds / 60);
}

export function summarizeMobility(
  rows: MobilitySessionLike[],
  now = new Date(),
  timeZone = APP_TIMEZONE,
): MobilitySummary {
  const week = mondayWeekBounds(now, timeZone);
  let weekSessions = 0;
  let weekSeconds = 0;
  let allSessions = 0;
  let allSeconds = 0;
  let lastAt: Date | null = null;
  let lastRoutineId: string | null = null;
  for (const row of rows) {
    if (!mobilitySessionCounts(row)) continue;
    allSessions += 1;
    allSeconds += row.durationSeconds;
    if (!lastAt || row.performedAt > lastAt) {
      lastAt = row.performedAt;
      lastRoutineId = row.routineId ?? null;
    }
    if (row.performedAt >= week.from && row.performedAt < week.endExclusive) {
      weekSessions += 1;
      weekSeconds += row.durationSeconds;
    }
  }
  return {
    weekSessions,
    weekMinutes: minutesFromSeconds(weekSeconds),
    allSessions,
    allMinutes: minutesFromSeconds(allSeconds),
    lastAt,
    lastRoutineId,
  };
}

/** Local-day instants (noon-free civil midnights) for mobility days that keep a streak alive. */
export function mobilityStreakInstants(rows: MobilitySessionLike[], timeZone = APP_TIMEZONE) {
  const keys = new Set<string>();
  for (const row of rows) {
    if (mobilitySessionCountsForStreak(row)) keys.add(sessionCountDay(row, timeZone));
  }
  return [...keys].map((key) => {
    const [year, month, day] = key.split("-").map(Number);
    return zonedCivilToUtc(year!, month!, day!, timeZone);
  });
}

const STATS_SELECT = {
  status: true,
  performedAt: true,
  durationSeconds: true,
  routineId: true,
} as const;

export async function listMobilitySessionRows(userId: string, since?: Date) {
  return prisma.mobilitySession.findMany({
    where: {
      userId,
      status: { in: ["complete", "partial"] },
      durationSeconds: { gt: 0 },
      ...(since ? { performedAt: { gte: since } } : {}),
    },
    orderBy: { performedAt: "desc" },
    select: STATS_SELECT,
  });
}

export type RecentMobilitySession = {
  id: string;
  routineId: string;
  performedAt: Date;
  durationSeconds: number;
  status: string;
  drillCount: number;
};

/**
 * Status to show for a saved session, worked out from the drills that were logged.
 * Sessions saved before this check compared drill-and-side rows (Cooldown has 7)
 * and could store "partial" for a full routine, so the stored value is not trusted.
 * A session with no drill rows (minutes only) keeps its stored status.
 */
export function displayMobilityStatus(row: {
  routineId: string;
  status: string;
  sets: Array<{ exerciseKey: string; side: string }>;
}) {
  const routine = getMobilityRoutine(row.routineId);
  if (!routine || row.sets.length === 0) return row.status;
  return completedDrillKeys(routine, row.sets).length >= routine.blocks.length ? "complete" : "partial";
}

/** Drills logged at least once (a drill done on one side still counts as logged). */
export function loggedDrillCount(sets: Array<{ exerciseKey: string }>) {
  return new Set(sets.map((set) => set.exerciseKey)).size;
}

export async function listRecentMobilitySessions(userId: string, take = 3): Promise<RecentMobilitySession[]> {
  const rows = await prisma.mobilitySession.findMany({
    where: { userId, status: { in: ["complete", "partial"] }, durationSeconds: { gt: 0 } },
    orderBy: { performedAt: "desc" },
    take,
    select: {
      id: true,
      routineId: true,
      performedAt: true,
      durationSeconds: true,
      status: true,
      sets: { select: { exerciseKey: true, side: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    routineId: row.routineId,
    performedAt: row.performedAt,
    durationSeconds: row.durationSeconds,
    status: displayMobilityStatus(row),
    drillCount: loggedDrillCount(row.sets),
  }));
}

export async function getMobilitySummary(userId: string, now = new Date(), timeZone = APP_TIMEZONE) {
  return summarizeMobility(await listMobilitySessionRows(userId), now, timeZone);
}

/** Days with a long-enough mobility session, for the streak builders. */
export async function mobilityStreakDatesForUser(userId: string, since: Date, timeZone = APP_TIMEZONE) {
  return mobilityStreakInstants(await listMobilitySessionRows(userId, since), timeZone);
}
