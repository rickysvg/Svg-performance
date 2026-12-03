import { prisma } from "@/lib/prisma";
import {
  completionListLabel,
  setCountsForTotals,
  setIsTicked,
  setIsUntickedPrefill,
  setQualifiesForCredit,
  type CountedSet,
} from "@/lib/logged-work";

type ActivitySet = CountedSet & {
  loadUnit?: string | null;
  notes?: string | null;
  prescriptionKey?: string | null;
  logMode?: string | null;
};
import { mondayWeekBounds } from "@/lib/wrapped";
import { APP_TIMEZONE, addZonedDays, dayKey } from "@/lib/timezone";

/**
 * A saved workout the staff screens can count.
 * Finish stores status "complete" even when only a few sets were logged
 * (a short save). Home and history call that partial. A mixed-day or
 * backfill save can also be stored as status "partial". An empty draft,
 * an unticked library prefill, and a session with no qualifying set are
 * not a logged workout.
 */
export type CountableSession = {
  status: string;
  performedAt: Date;
  plannedSetCount?: number | null;
  difficultyRating?: string;
  sets: ActivitySet[];
  programDay?: { exercises?: { name?: string | null; sets?: number | null }[] } | null;
};

export type WorkoutCountBucket = "complete" | "partial";

export type WorkoutCounts = {
  completeThisWeek: number;
  partialThisWeek: number;
  completeAllTime: number;
  partialAllTime: number;
  lastWorkoutAt: Date | null;
};

const COUNTED_STATUSES = new Set(["draft", "partial", "complete"]);

function setWasLogged(set: ActivitySet, status: string) {
  if (set.skipped || setIsUntickedPrefill(set)) return false;
  if (setCountsForTotals(set, status)) return true;
  if (status === "draft") return false;
  // A partial or finished save can keep a typed set that was not re-checked.
  return setIsTicked(set) || setQualifiesForCredit(set);
}

/** Complete only when history would call the save finished. Everything else logged is partial or unfinished. */
export function loggedWorkoutBucket(session: CountableSession): WorkoutCountBucket | null {
  if (!COUNTED_STATUSES.has(session.status)) return null;
  if (!session.sets.some((set) => setWasLogged(set, session.status))) return null;
  if (session.status !== "complete") return "partial";
  return completionListLabel(session) === "complete" ? "complete" : "partial";
}

export function emptyWorkoutCounts(): WorkoutCounts {
  return {
    completeThisWeek: 0,
    partialThisWeek: 0,
    completeAllTime: 0,
    partialAllTime: 0,
    lastWorkoutAt: null,
  };
}

export function countLoggedWorkouts(
  sessions: CountableSession[],
  week: { from: Date; endExclusive: Date },
): WorkoutCounts {
  const counts = emptyWorkoutCounts();
  for (const session of sessions) {
    const bucket = loggedWorkoutBucket(session);
    if (!bucket) continue;
    if (!counts.lastWorkoutAt || session.performedAt > counts.lastWorkoutAt) {
      counts.lastWorkoutAt = session.performedAt;
    }
    if (bucket === "complete") counts.completeAllTime += 1;
    else counts.partialAllTime += 1;
    if (session.performedAt < week.from || session.performedAt >= week.endExclusive) continue;
    if (bucket === "complete") counts.completeThisWeek += 1;
    else counts.partialThisWeek += 1;
  }
  return counts;
}

/** Monday–Sunday window the admin week key names. Mountain time, same key coach comments use. */
export function staffWeekWindow(now = new Date(), timeZone = APP_TIMEZONE) {
  const bounds = mondayWeekBounds(now, timeZone);
  const weekStartKey = dayKey(bounds.from, timeZone);
  const dayKeys = Array.from({ length: 7 }, (_, index) =>
    dayKey(addZonedDays(bounds.from, index, timeZone), timeZone),
  );
  return { ...bounds, weekStartKey, dayKeys, timeZone };
}

export const ACTIVITY_ORDER = [
  "completeWorkout",
  "partialWorkout",
  "checkIn",
  "sparring",
  "mobility",
  "mobilityCheck",
  "readiness",
  "testing",
  "food",
  "journal",
  "lesson",
  "body",
  "formCheck",
  "clip",
] as const;

export type ActivityKind = (typeof ACTIVITY_ORDER)[number];

const ACTIVITY_PHRASE: Record<ActivityKind, { one: string; many: string }> = {
  completeWorkout: { one: "1 complete workout", many: "complete workouts" },
  partialWorkout: { one: "1 partial workout", many: "partial workouts" },
  checkIn: { one: "check-in", many: "check-ins" },
  sparring: { one: "sparring", many: "sparring logs" },
  mobility: { one: "mobility", many: "mobility logs" },
  mobilityCheck: { one: "mobility check", many: "mobility checks" },
  readiness: { one: "readiness log", many: "readiness logs" },
  testing: { one: "testing log", many: "testing logs" },
  food: { one: "food log", many: "food logs" },
  journal: { one: "journal", many: "journal entries" },
  lesson: { one: "lesson", many: "lessons" },
  body: { one: "body log", many: "body logs" },
  formCheck: { one: "form check", many: "form checks" },
  clip: { one: "clip", many: "clips" },
};

/** Names the logs. Never includes food names, journal text, or other member writing. */
export function formatActivityCounts(counts: Partial<Record<ActivityKind, number>>) {
  const parts: string[] = [];
  for (const kind of ACTIVITY_ORDER) {
    const count = counts[kind] ?? 0;
    if (count <= 0) continue;
    const phrase = ACTIVITY_PHRASE[kind];
    parts.push(count === 1 ? phrase.one : `${count} ${phrase.many}`);
  }
  return parts.join(", ");
}

export const COMMENT_QUEUE_TAKE = 25;

export type CommentQueueMember = {
  id: string;
  email: string;
  displayName: string;
  activityLabel: string;
  latestAt: Date;
};

export function limitCommentQueue<T extends { latestAt: Date; email: string }>(
  rows: T[],
  take = COMMENT_QUEUE_TAKE,
) {
  const sorted = [...rows].sort((a, b) => {
    const delta = b.latestAt.getTime() - a.latestAt.getTime();
    if (delta !== 0) return delta;
    return a.email.localeCompare(b.email);
  });
  return { rows: sorted.slice(0, Math.max(0, take)), truncated: sorted.length > take };
}

type ActivityBucket = {
  latestAt: Date;
  counts: Partial<Record<ActivityKind, number>>;
};

function noteActivity(
  buckets: Map<string, ActivityBucket>,
  userId: string,
  kind: ActivityKind,
  at: Date,
) {
  const current = buckets.get(userId) ?? { latestAt: at, counts: {} };
  current.counts[kind] = (current.counts[kind] ?? 0) + 1;
  if (at > current.latestAt) current.latestAt = at;
  buckets.set(userId, current);
}

const WORKOUT_SELECT = {
  userId: true,
  status: true,
  performedAt: true,
  plannedSetCount: true,
  sets: {
    select: {
      exerciseName: true,
      reps: true,
      loadValue: true,
      loadUnit: true,
      durationSeconds: true,
      completed: true,
      skipped: true,
      notes: true,
      prescriptionKey: true,
      logMode: true,
    },
  },
  programDay: {
    select: { exercises: { select: { name: true, sets: true } } },
  },
} as const;

/**
 * Members who logged something in this Monday–Sunday week and still have
 * no coach comment on that weekly report. Quiet accounts stay off the list.
 * This is the weekly report comment queue, not the check-in desk.
 */
export async function listMembersNeedingWeeklyComment(now = new Date()) {
  const week = staffWeekWindow(now);
  const { from, endExclusive, weekStartKey, dayKeys } = week;
  const inWeek = { gte: from, lt: endExclusive };
  const member = { role: "member" as const };

  const [
    workouts,
    checkIns,
    sparring,
    mobility,
    mobilityChecks,
    readiness,
    testing,
    food,
    journals,
    lessons,
    body,
    formChecks,
    clips,
  ] = await Promise.all([
    prisma.workoutSession.findMany({
      where: {
        user: member,
        status: { in: ["draft", "partial", "complete"] },
        performedAt: inWeek,
      },
      select: WORKOUT_SELECT,
    }),
    prisma.weeklyCheckIn.findMany({
      where: { user: member, OR: [{ weekKey: weekStartKey }, { submittedAt: inWeek }] },
      select: { userId: true, submittedAt: true },
    }),
    prisma.outsideSessionLog.findMany({
      where: { user: member, OR: [{ dateKey: { in: dayKeys } }, { createdAt: inWeek }] },
      select: { userId: true, createdAt: true },
    }),
    prisma.mobilitySession.findMany({
      where: {
        user: member,
        performedAt: inWeek,
        OR: [{ status: { in: ["complete", "partial"] } }, { durationSeconds: { gt: 0 } }],
      },
      select: { userId: true, performedAt: true },
    }),
    prisma.mobilityCheckIn.findMany({
      where: { user: member, performedAt: inWeek },
      select: { userId: true, performedAt: true },
    }),
    prisma.readinessCheckIn.findMany({
      where: { user: member, dayKey: { in: dayKeys } },
      select: { userId: true, createdAt: true },
    }),
    prisma.testingResult.findMany({
      where: { user: member, performedAt: inWeek },
      select: { userId: true, performedAt: true },
    }),
    prisma.nutritionEntry.findMany({
      where: { user: member, eatenAt: inWeek },
      select: { userId: true, eatenAt: true },
    }),
    prisma.journalEntry.findMany({
      where: { user: member, createdAt: inWeek },
      select: { userId: true, createdAt: true },
    }),
    prisma.lessonProgress.findMany({
      where: { user: member, completed: true, completedAt: inWeek },
      select: { userId: true, completedAt: true },
    }),
    prisma.bodyMetric.findMany({
      where: { user: member, recordedAt: inWeek },
      select: { userId: true, recordedAt: true },
    }),
    prisma.formCheck.findMany({
      where: { user: member, submittedAt: inWeek },
      select: { userId: true, submittedAt: true },
    }),
    prisma.trainingClip.findMany({
      where: { user: member, createdAt: inWeek },
      select: { userId: true, createdAt: true },
    }),
  ]);

  const buckets = new Map<string, ActivityBucket>();
  for (const session of workouts) {
    const bucket = loggedWorkoutBucket(session);
    if (!bucket) continue;
    noteActivity(
      buckets,
      session.userId,
      bucket === "complete" ? "completeWorkout" : "partialWorkout",
      session.performedAt,
    );
  }
  for (const row of checkIns) noteActivity(buckets, row.userId, "checkIn", row.submittedAt);
  for (const row of sparring) noteActivity(buckets, row.userId, "sparring", row.createdAt);
  for (const row of mobility) noteActivity(buckets, row.userId, "mobility", row.performedAt);
  for (const row of mobilityChecks) noteActivity(buckets, row.userId, "mobilityCheck", row.performedAt);
  for (const row of readiness) noteActivity(buckets, row.userId, "readiness", row.createdAt);
  for (const row of testing) noteActivity(buckets, row.userId, "testing", row.performedAt);
  for (const row of food) noteActivity(buckets, row.userId, "food", row.eatenAt);
  for (const row of journals) noteActivity(buckets, row.userId, "journal", row.createdAt);
  for (const row of lessons) {
    if (row.completedAt) noteActivity(buckets, row.userId, "lesson", row.completedAt);
  }
  for (const row of body) noteActivity(buckets, row.userId, "body", row.recordedAt);
  for (const row of formChecks) noteActivity(buckets, row.userId, "formCheck", row.submittedAt);
  for (const row of clips) noteActivity(buckets, row.userId, "clip", row.createdAt);

  const ids = [...buckets.keys()];
  if (ids.length === 0) {
    return { weekStartKey, members: [] as CommentQueueMember[], truncated: false };
  }

  const users = [];
  for (let index = 0; index < ids.length; index += 400) {
    const slice = ids.slice(index, index + 400);
    const found = await prisma.user.findMany({
      where: {
        id: { in: slice },
        role: "member",
        weeklyComments: { none: { weekStartKey } },
      },
      select: { id: true, email: true, profile: { select: { displayName: true } } },
    });
    users.push(...found);
  }

  const queued: CommentQueueMember[] = [];
  for (const user of users) {
    const activity = buckets.get(user.id);
    if (!activity) continue;
    const activityLabel = formatActivityCounts(activity.counts);
    if (!activityLabel) continue;
    const displayName = user.profile?.displayName?.trim() || user.email;
    queued.push({
      id: user.id,
      email: user.email,
      displayName,
      activityLabel,
      latestAt: activity.latestAt,
    });
  }
  const limited = limitCommentQueue(queued);
  return { weekStartKey, members: limited.rows, truncated: limited.truncated };
}
