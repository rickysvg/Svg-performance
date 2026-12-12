import { loggedSetSome } from "@/lib/logged-work";
import { prisma } from "@/lib/prisma";
import { recentDifficultyAverage } from "@/lib/difficulty";
import { timeZoneForUser } from "@/lib/profile";
import { mobilitySessionCounts, mobilitySessionCountsForStreak, minutesFromSeconds } from "@/lib/mobility-stats";
import {
  APP_TIMEZONE,
  addZonedDays,
  dayKey as zonedDayKey,
  mondayOfZoned,
  startOfZonedDay,
} from "@/lib/timezone";

export type WeeklyWrapped = {
  from: Date;
  to: Date;
  daysTrained: number;
  workoutsLogged: number;
  /** Saved mobility sessions in the window. Counted apart from workouts. */
  mobilitySessions: number;
  mobilityMinutes: number;
  mealsLogged: number;
  lessonsCompleted: number;
  ratedWorkouts: number;
  avgDifficulty: number | null;
  avgDifficultyLabel: string;
  copy: string;
};

export function lastSevenLocalDays(now = new Date(), timeZone = APP_TIMEZONE) {
  const to = startOfZonedDay(now, timeZone);
  const from = addZonedDays(to, -6, timeZone);
  const endExclusive = addZonedDays(to, 1, timeZone);
  return { from, to, endExclusive };
}

/** Monday 00:00 through the next Monday, in the member's zone. Coach comments use this key. */
export function mondayWeekBounds(now = new Date(), timeZone = APP_TIMEZONE) {
  const from = mondayOfZoned(now, timeZone);
  const to = addZonedDays(from, 6, timeZone);
  const endExclusive = addZonedDays(from, 7, timeZone);
  return { from, to, endExclusive };
}

export function weeklyWrappedCopy(input: {
  daysTrained: number;
  workoutsLogged: number;
  mobilitySessions?: number;
  mealsLogged: number;
  lessonsCompleted: number;
}) {
  const total =
    input.daysTrained +
    input.workoutsLogged +
    (input.mobilitySessions ?? 0) +
    input.mealsLogged +
    input.lessonsCompleted;
  if (total === 0) {
    return "A quiet seven days. That is okay — counts stay at zero until you log something.";
  }
  return "Last seven days, counts only. No meal names. Not a report card.";
}

export async function getWeeklyWrapped(
  userId: string,
  now = new Date(),
  timeZone?: string,
  bounds?: { from: Date; to: Date; endExclusive: Date },
): Promise<WeeklyWrapped> {
  const tz = timeZone ?? (await timeZoneForUser(userId));
  const { from, to, endExclusive } = bounds ?? lastSevenLocalDays(now, tz);
  const [workouts, meals, lessons, mobility] = await Promise.all([
    prisma.workoutSession.findMany({
      where: {
        userId,
        status: "complete",
        sets: loggedSetSome,
        performedAt: { gte: from, lt: endExclusive },
      },
      select: { performedAt: true, difficultyRating: true },
    }),
    prisma.nutritionEntry.count({
      where: { userId, eatenAt: { gte: from, lt: endExclusive } },
    }),
    prisma.lessonProgress.count({
      where: {
        userId,
        completed: true,
        completedAt: { gte: from, lt: endExclusive },
      },
    }),
    prisma.mobilitySession.findMany({
      where: {
        userId,
        status: { in: ["complete", "partial"] },
        durationSeconds: { gt: 0 },
        performedAt: { gte: from, lt: endExclusive },
      },
      select: { performedAt: true, status: true, durationSeconds: true },
    }),
  ]);
  const mobilityCounted = mobility.filter((row) => mobilitySessionCounts(row));
  const trainedDays = new Set([
    ...workouts.map((row) => zonedDayKey(row.performedAt, tz)),
    ...mobility
      .filter((row) => mobilitySessionCountsForStreak(row))
      .map((row) => zonedDayKey(row.performedAt, tz)),
  ]);
  const difficulty = recentDifficultyAverage(workouts, workouts.length);
  const daysTrained = trainedDays.size;
  const workoutsLogged = workouts.length;
  return {
    from,
    to,
    daysTrained,
    workoutsLogged,
    mobilitySessions: mobilityCounted.length,
    mobilityMinutes: minutesFromSeconds(
      mobilityCounted.reduce((sum, row) => sum + row.durationSeconds, 0),
    ),
    mealsLogged: meals,
    lessonsCompleted: lessons,
    ratedWorkouts: difficulty.count,
    avgDifficulty: difficulty.average,
    avgDifficultyLabel: difficulty.label,
    copy: weeklyWrappedCopy({
      daysTrained,
      workoutsLogged,
      mobilitySessions: mobilityCounted.length,
      mealsLogged: meals,
      lessonsCompleted: lessons,
    }),
  };
}
