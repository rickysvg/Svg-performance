import { prisma } from "@/lib/prisma";
import { AppError, ForbiddenError } from "@/lib/errors";
import {
  classifyCompletedWorkout,
  difficultyBuckets,
  difficultyLabel,
  difficultyScore,
  emptyDifficultyFeedback,
  isDifficultyRating,
  recentDifficultyAverage,
  sortWorkoutTypeBuckets,
  tooEasyCoachNote,
  tooEasyStreak,
  WORKOUT_TYPE_LABELS,
  type DifficultyFeedbackView,
} from "@/lib/difficulty";
import { countLoggedWorkouts, loggedWorkoutBucket, staffWeekWindow } from "@/lib/member-activity";
import { summarizeMobility } from "@/lib/mobility-stats";

export type MemberTrend = {
  userId: string;
  email: string;
  displayName: string;
  /** Finished sessions in the current Monday–Sunday week (Mountain time). */
  workoutsCompleteThisWeek: number;
  /** Short saves, partial saves, and drafts that already have a logged set, this week. */
  workoutsPartialThisWeek: number;
  workoutsCompleteAllTime: number;
  workoutsPartialAllTime: number;
  /** Saved mobility sessions and minutes. Counted apart from workouts. */
  mobilitySessionsThisWeek: number;
  mobilityMinutesThisWeek: number;
  mobilitySessionsAllTime: number;
  mobilityMinutesAllTime: number;
  lessonsCompleted: number;
  aiHandoffFlags: number;
  /** Newest counted workout. Sign-in time is not included. */
  lastWorkoutAt: string | null;
  openHelpRequests: number;
  recentDifficultyLabel: string;
  tooEasyStreak: number;
  tooEasyNote: string;
};

function assertStaff(role: string) {
  if (role !== "admin" && role !== "coach") {
    throw new ForbiddenError("Only a coach or admin can open member reports.");
  }
}

export async function assignMemberToCoach(input: {
  adminUserId: string;
  coachUserId: string;
  memberUserId: string;
}) {
  const admin = await prisma.user.findUnique({ where: { id: input.adminUserId } });
  if (!admin || admin.role !== "admin") {
    throw new ForbiddenError("Only an admin can assign coaches.");
  }
  const coach = await prisma.user.findUnique({ where: { id: input.coachUserId } });
  if (!coach || (coach.role !== "coach" && coach.role !== "admin")) {
    throw new AppError("STAFF", "Pick an account with the coach role.");
  }
  const member = await prisma.user.findUnique({ where: { id: input.memberUserId } });
  if (!member) {
    throw new AppError("STAFF", "That member was not found.");
  }
  return prisma.coachAssignment.upsert({
    where: {
      coachUserId_memberUserId: {
        coachUserId: input.coachUserId,
        memberUserId: input.memberUserId,
      },
    },
    create: {
      coachUserId: input.coachUserId,
      memberUserId: input.memberUserId,
    },
    update: {},
  });
}

export async function listAssignableUsers() {
  return prisma.user.findMany({
    orderBy: { email: "asc" },
    include: { profile: true },
  });
}

export async function listCoachAssignments() {
  return prisma.coachAssignment.findMany({
    include: {
      coach: { include: { profile: true } },
      member: { include: { profile: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function memberIdsVisibleToStaff(staffUserId: string, staffRole: string) {
  if (staffRole === "admin") {
    const users = await prisma.user.findMany({
      where: { role: "member" },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }
  const assigned = await prisma.coachAssignment.findMany({
    where: { coachUserId: staffUserId },
    select: { memberUserId: true },
  });
  return assigned.map((row) => row.memberUserId);
}

/**
 * High-level trends only. Food diary rows are never included.
 */
export async function listMemberTrendsForStaff(input: {
  staffUserId: string;
  staffRole: string;
  now?: Date;
}): Promise<MemberTrend[]> {
  assertStaff(input.staffRole);
  const memberIds = await memberIdsVisibleToStaff(input.staffUserId, input.staffRole);
  if (memberIds.length === 0) {
    return [];
  }

  const week = staffWeekWindow(input.now ?? new Date());
  const members = await prisma.user.findMany({
    where: { id: { in: memberIds } },
    include: {
      profile: true,
      workoutSessions: {
        select: {
          status: true,
          performedAt: true,
          plannedSetCount: true,
          difficultyRating: true,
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
        },
      },
      lessonProgress: { select: { completed: true, completedAt: true } },
      mobilitySessions: {
        where: { status: { in: ["complete", "partial"] }, durationSeconds: { gt: 0 } },
        select: { status: true, performedAt: true, durationSeconds: true },
      },
      chatThreads: {
        include: {
          messages: {
            where: { refused: true },
            select: { createdAt: true },
          },
        },
      },
      helpRequests: { select: { status: true, createdAt: true, updatedAt: true } },
    },
    orderBy: { email: "asc" },
  });

  return members.map((member) => {
    const counts = countLoggedWorkouts(member.workoutSessions, week);
    const mobility = summarizeMobility(member.mobilitySessions, input.now ?? new Date());
    const counted = member.workoutSessions.filter((row) => loggedWorkoutBucket(row));
    const difficulty = recentDifficultyAverage(counted);
    const easyStreak = tooEasyStreak(counted);
    const lessons = member.lessonProgress.filter((row) => row.completed);
    const handoffs = member.chatThreads.reduce(
      (sum, thread) => sum + thread.messages.length,
      0,
    );

    return {
      userId: member.id,
      email: member.email,
      displayName: member.profile?.displayName || member.email,
      workoutsCompleteThisWeek: counts.completeThisWeek,
      workoutsPartialThisWeek: counts.partialThisWeek,
      workoutsCompleteAllTime: counts.completeAllTime,
      workoutsPartialAllTime: counts.partialAllTime,
      mobilitySessionsThisWeek: mobility.weekSessions,
      mobilityMinutesThisWeek: mobility.weekMinutes,
      mobilitySessionsAllTime: mobility.allSessions,
      mobilityMinutesAllTime: mobility.allMinutes,
      lessonsCompleted: lessons.length,
      aiHandoffFlags: handoffs,
      lastWorkoutAt: counts.lastWorkoutAt?.toISOString() ?? null,
      openHelpRequests: member.helpRequests.filter((row) => row.status === "open").length,
      recentDifficultyLabel: difficulty.label,
      tooEasyStreak: easyStreak,
      tooEasyNote: tooEasyCoachNote(easyStreak),
    };
  });
}

const RECENT_FEEL_TAKE = 80;
const FEEL_LIST_TAKE = 30;

/**
 * Recent finished workouts and how hard they felt.
 * Food diaries stay out. Coaches see assigned members; admins see everyone.
 */
export async function listDifficultyFeedbackForStaff(input: {
  staffUserId: string;
  staffRole: string;
}): Promise<DifficultyFeedbackView> {
  assertStaff(input.staffRole);
  const memberIds = await memberIdsVisibleToStaff(input.staffUserId, input.staffRole);
  if (memberIds.length === 0) {
    return emptyDifficultyFeedback();
  }

  const rows = await prisma.workoutSession.findMany({
    where: { userId: { in: memberIds }, status: "complete" },
    orderBy: { performedAt: "desc" },
    take: RECENT_FEEL_TAKE,
    include: {
      user: { select: { email: true, profile: { select: { displayName: true } } } },
      programDay: { select: { id: true, title: true, focus: true } },
      sets: { select: { exerciseName: true } },
    },
  });

  const rated = rows.filter((row) => isDifficultyRating(row.difficultyRating));
  const sessions = rows.slice(0, FEEL_LIST_TAKE).map((row) => {
    const type = classifyCompletedWorkout({
      title: row.title,
      programDayTitle: row.programDay?.title,
      programDayFocus: row.programDay?.focus,
      exerciseNames: row.sets.map((set) => set.exerciseName),
    });
    return {
      sessionId: row.id,
      userId: row.userId,
      displayName: row.user.profile?.displayName || row.user.email,
      title: row.title,
      programDayTitle: row.programDay?.title ?? "",
      workoutType: WORKOUT_TYPE_LABELS[type],
      performedAt: row.performedAt.toISOString(),
      difficultyRating: row.difficultyRating,
      difficultyLabel: difficultyLabel(row.difficultyRating) || "Not rated",
      score: difficultyScore(row.difficultyRating),
    };
  });

  const byProgramDay = difficultyBuckets(
    rated.flatMap((row) =>
      row.programDay
        ? [{ key: row.programDay.id, label: row.programDay.title, rating: row.difficultyRating }]
        : [],
    ),
  ).sort((a, b) => a.label.localeCompare(b.label));

  const byWorkoutType = sortWorkoutTypeBuckets(
    difficultyBuckets(
      rated.map((row) => {
        const type = classifyCompletedWorkout({
          title: row.title,
          programDayTitle: row.programDay?.title,
          programDayFocus: row.programDay?.focus,
          exerciseNames: row.sets.map((set) => set.exerciseName),
        });
        return {
          key: type,
          label: WORKOUT_TYPE_LABELS[type],
          rating: row.difficultyRating,
        };
      }),
    ),
  );

  return {
    sessions,
    byProgramDay,
    byWorkoutType,
    ratedCount: rated.length,
    unratedCount: rows.length - rated.length,
  };
}

export async function assertCanViewMemberTrend(input: {
  staffUserId: string;
  staffRole: string;
  memberUserId: string;
}) {
  assertStaff(input.staffRole);
  if (input.staffRole === "admin") {
    return;
  }
  const assigned = await prisma.coachAssignment.findUnique({
    where: {
      coachUserId_memberUserId: {
        coachUserId: input.staffUserId,
        memberUserId: input.memberUserId,
      },
    },
  });
  if (!assigned) {
    throw new ForbiddenError("You can only see trends for members assigned to you.");
  }
}
