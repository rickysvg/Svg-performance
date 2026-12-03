import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { addedPrescriptionKey } from "@/lib/logger-insert";
import {
  formatActivityCounts,
  limitCommentQueue,
  loggedWorkoutBucket,
  type CountableSession,
} from "@/lib/member-activity";
import { getPilotQueues } from "@/lib/pilot";
import { listMemberTrendsForStaff } from "@/lib/reports";

const NOW = new Date("2026-12-03T18:00:00.000Z");
const THIS_WEEK = new Date("2026-12-01T18:00:00.000Z");
const LAST_WEEK = new Date("2026-11-24T18:00:00.000Z");
const BEFORE_MONDAY = new Date("2026-11-30T06:00:00.000Z");

function session(overrides: Partial<CountableSession> & { status: string }): CountableSession {
  return {
    performedAt: THIS_WEEK,
    plannedSetCount: 1,
    sets: [
      {
        exerciseName: "Goblet squat",
        reps: 8,
        loadValue: 40,
        loadUnit: "lb",
        completed: true,
        logMode: "load_reps",
      },
    ],
    ...overrides,
  };
}

describe("logged workout buckets", () => {
  it("counts a finished save as complete and a short or partial save as partial", () => {
    expect(loggedWorkoutBucket(session({ status: "complete" }))).toBe("complete");
    expect(
      loggedWorkoutBucket(session({ status: "complete", plannedSetCount: 20 })),
    ).toBe("partial");
    expect(loggedWorkoutBucket(session({ status: "partial", plannedSetCount: 1 }))).toBe("partial");
    expect(loggedWorkoutBucket(session({ status: "draft", plannedSetCount: null }))).toBe("partial");
    expect(
      loggedWorkoutBucket(
        session({
          status: "complete",
          sets: [],
        }),
      ),
    ).toBeNull();
    expect(
      loggedWorkoutBucket(
        session({
          status: "draft",
          sets: [
            {
              exerciseName: "Push-up",
              reps: 10,
              completed: false,
              logMode: "reps_only",
              prescriptionKey: addedPrescriptionKey({
                exerciseName: "Push-up",
                reps: "10",
                restSeconds: 60,
              }),
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(loggedWorkoutBucket(session({ status: "deleted" }))).toBeNull();
  });

  it("names the logs without member writing, and keeps the newest rows", () => {
    expect(
      formatActivityCounts({
        completeWorkout: 1,
        partialWorkout: 2,
        checkIn: 1,
        food: 3,
      }),
    ).toBe("1 complete workout, 2 partial workouts, check-in, 3 food logs");
    expect(formatActivityCounts({})).toBe("");
    const limited = limitCommentQueue(
      [
        { email: "a@example.com", latestAt: new Date("2026-12-01T00:00:00.000Z") },
        { email: "c@example.com", latestAt: new Date("2026-12-03T00:00:00.000Z") },
        { email: "b@example.com", latestAt: new Date("2026-12-02T00:00:00.000Z") },
      ],
      2,
    );
    expect(limited.truncated).toBe(true);
    expect(limited.rows.map((row) => row.email)).toEqual(["c@example.com", "b@example.com"]);
  });
});

describe("weekly comment queue and staff workout counts", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function logSet(
    userId: string,
    input: {
      status: string;
      performedAt: Date;
      plannedSetCount?: number | null;
      reps?: number | null;
      completed?: boolean;
      difficultyRating?: string;
      prescriptionKey?: string;
      title?: string;
    },
  ) {
    return prisma.workoutSession.create({
      data: {
        userId,
        status: input.status,
        title: input.title ?? "Lift",
        performedAt: input.performedAt,
        plannedSetCount: input.plannedSetCount === undefined ? 1 : input.plannedSetCount,
        difficultyRating: input.difficultyRating ?? "",
        sets: {
          create: [
            {
              exerciseName: "Goblet squat",
              setNumber: 1,
              reps: input.reps === undefined ? 8 : input.reps,
              loadValue: 40,
              loadUnit: "lb",
              completed: input.completed ?? true,
              logMode: "load_reps",
              prescriptionKey: input.prescriptionKey ?? "",
            },
          ],
        },
      },
    });
  }

  it("queues only members who logged something this week and shows that log", async () => {
    const admin = await makeUser("queue-admin@example.com", false, "admin");
    const finished = await makeUser("finished@example.com");
    const short = await makeUser("short@example.com");
    const quiet = await makeUser("quiet@example.com");
    const already = await makeUser("already@example.com");
    const lastWeek = await makeUser("last-week@example.com");
    const checkInOnly = await makeUser("checkin-only@example.com");
    const oldCheckIn = await makeUser("old-checkin@example.com");
    const foodAndPartial = await makeUser("food-partial@example.com");
    const coach = await makeUser("queue-coach@example.com", false, "coach");

    await logSet(finished.id, { status: "complete", performedAt: THIS_WEEK, plannedSetCount: 1 });
    await logSet(finished.id, { status: "partial", performedAt: THIS_WEEK, plannedSetCount: 4 });
    await logSet(short.id, { status: "complete", performedAt: THIS_WEEK, plannedSetCount: 20 });
    await logSet(already.id, { status: "complete", performedAt: THIS_WEEK, plannedSetCount: 1 });
    await logSet(lastWeek.id, { status: "complete", performedAt: LAST_WEEK, plannedSetCount: 1 });
    await logSet(foodAndPartial.id, {
      status: "partial",
      performedAt: new Date("2026-12-02T15:00:00.000Z"),
      plannedSetCount: 3,
    });
    await logSet(foodAndPartial.id, {
      status: "partial",
      performedAt: new Date("2026-12-02T16:00:00.000Z"),
      plannedSetCount: 3,
    });
    await logSet(coach.id, { status: "complete", performedAt: THIS_WEEK, plannedSetCount: 1 });
    await prisma.workoutSession.create({
      data: {
        userId: quiet.id,
        status: "draft",
        title: "Empty",
        performedAt: THIS_WEEK,
        sets: {
          create: [
            {
              exerciseName: "Push-up",
              setNumber: 1,
              reps: 10,
              completed: false,
              logMode: "reps_only",
              prescriptionKey: addedPrescriptionKey({
                exerciseName: "Push-up",
                reps: "10",
                restSeconds: 60,
              }),
            },
          ],
        },
      },
    });
    await prisma.weeklyCoachComment.create({
      data: {
        userId: already.id,
        weekStartKey: "2026-11-30",
        authorUserId: admin.id,
        body: "Nice week.",
      },
    });
    await prisma.weeklyCheckIn.create({
      data: {
        userId: checkInOnly.id,
        weekKey: "2026-11-30",
        sleepQuality: 3,
        energy: 3,
        stress: 2,
        submittedAt: THIS_WEEK,
      },
    });
    await prisma.weeklyCheckIn.create({
      data: {
        userId: oldCheckIn.id,
        weekKey: "2026-11-23",
        sleepQuality: 3,
        energy: 3,
        stress: 2,
        submittedAt: LAST_WEEK,
      },
    });
    await prisma.nutritionEntry.create({
      data: {
        userId: foodAndPartial.id,
        eatenAt: THIS_WEEK,
        mealType: "lunch",
        name: "Secret burrito",
        servings: 1,
        calories: 700,
        proteinG: 30,
        carbsG: 70,
        fatG: 25,
      },
    });
    await prisma.journalEntry.create({
      data: {
        userId: checkInOnly.id,
        kind: "note",
        title: "Private journal title",
        body: "Private journal body",
        createdAt: THIS_WEEK,
      },
    });
    await prisma.outsideSessionLog.create({
      data: {
        userId: short.id,
        dateKey: "2026-12-02",
        rounds: 3,
        minutesPerRound: 3,
        notes: "Private sparring note",
        createdAt: THIS_WEEK,
      },
    });
    await prisma.session.create({
      data: {
        userId: quiet.id,
        token: "quiet-sign-in",
        expiresAt: new Date("2027-01-01T00:00:00.000Z"),
        createdAt: NOW,
      },
    });

    const queues = await getPilotQueues(NOW);
    expect(queues.weekStartKey).toBe("2026-11-30");
    const byEmail = new Map(queues.commentsWaiting.map((row) => [row.email, row]));
    expect([...byEmail.keys()].sort()).toEqual(
      [
        "checkin-only@example.com",
        "finished@example.com",
        "food-partial@example.com",
        "short@example.com",
      ].sort(),
    );
    expect(byEmail.get("finished@example.com")?.activityLabel).toBe(
      "1 complete workout, 1 partial workout",
    );
    expect(byEmail.get("short@example.com")?.activityLabel).toBe("1 partial workout, sparring");
    expect(byEmail.get("checkin-only@example.com")?.activityLabel).toBe("check-in, journal");
    expect(byEmail.get("food-partial@example.com")?.activityLabel).toBe(
      "2 partial workouts, food log",
    );
    expect(queues.commentsWaiting.map((row) => row.email)[0]).toBe("food-partial@example.com");
    const dumped = JSON.stringify(queues.commentsWaiting);
    expect(dumped).not.toMatch(/Secret burrito/i);
    expect(dumped).not.toMatch(/Private journal/i);
    expect(dumped).not.toMatch(/Private sparring/i);
    expect(queues.commentsWaitingTruncated).toBe(false);

    const trends = await listMemberTrendsForStaff({
      staffUserId: admin.id,
      staffRole: "admin",
      now: NOW,
    });
    const trend = (email: string) => trends.find((row) => row.email === email);
    expect(trend("finished@example.com")).toMatchObject({
      workoutsCompleteThisWeek: 1,
      workoutsPartialThisWeek: 1,
      workoutsCompleteAllTime: 1,
      workoutsPartialAllTime: 1,
    });
    expect(trend("short@example.com")).toMatchObject({
      workoutsCompleteThisWeek: 0,
      workoutsPartialThisWeek: 1,
      workoutsCompleteAllTime: 0,
      workoutsPartialAllTime: 1,
    });
    expect(trend("last-week@example.com")).toMatchObject({
      workoutsCompleteThisWeek: 0,
      workoutsPartialThisWeek: 0,
      workoutsCompleteAllTime: 1,
      workoutsPartialAllTime: 0,
    });
    expect(trend("quiet@example.com")).toMatchObject({
      workoutsCompleteThisWeek: 0,
      workoutsPartialThisWeek: 0,
      workoutsCompleteAllTime: 0,
      workoutsPartialAllTime: 0,
      lastWorkoutAt: null,
    });
    expect(trend("food-partial@example.com")?.lastWorkoutAt).toBe(
      new Date("2026-12-02T16:00:00.000Z").toISOString(),
    );
    expect(JSON.stringify(trends)).not.toMatch(/Secret burrito/i);
  });

  it("keeps last workout on the counted session and splits this week from all time", async () => {
    const admin = await makeUser("trend-admin@example.com", false, "admin");
    const member = await makeUser("trend-member@example.com");
    await logSet(member.id, {
      status: "complete",
      performedAt: BEFORE_MONDAY,
      plannedSetCount: 1,
    });
    await logSet(member.id, {
      status: "complete",
      performedAt: THIS_WEEK,
      plannedSetCount: 20,
      difficultyRating: "too_easy",
    });
    await logSet(member.id, {
      status: "draft",
      performedAt: new Date("2026-12-02T12:00:00.000Z"),
      plannedSetCount: null,
      completed: true,
    });
    await prisma.workoutSession.create({
      data: {
        userId: member.id,
        status: "complete",
        title: "Empty finish",
        performedAt: new Date("2026-12-03T12:00:00.000Z"),
      },
    });
    await prisma.session.create({
      data: {
        userId: member.id,
        token: "later-sign-in",
        expiresAt: new Date("2027-01-01T00:00:00.000Z"),
        createdAt: new Date("2026-12-03T20:00:00.000Z"),
      },
    });

    const [row] = await listMemberTrendsForStaff({
      staffUserId: admin.id,
      staffRole: "admin",
      now: NOW,
    });
    expect(row).toMatchObject({
      workoutsCompleteThisWeek: 0,
      workoutsPartialThisWeek: 2,
      workoutsCompleteAllTime: 1,
      workoutsPartialAllTime: 2,
      recentDifficultyLabel: "Too easy",
      tooEasyStreak: 1,
    });
    expect(row?.lastWorkoutAt).toBe(new Date("2026-12-02T12:00:00.000Z").toISOString());
  });
});
