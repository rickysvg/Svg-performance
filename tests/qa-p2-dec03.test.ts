import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { getDemoProgram } from "@/lib/programs";
import { APP_TIMEZONE, addZonedDays } from "@/lib/timezone";
import { applyExerciseSwap, listSwapsForDay } from "@/lib/exercise-swap-store";
import { trainingBlockKey } from "@/lib/exercise-swap";
import { isLogMode } from "@/lib/exercise-log-mode";
import { exerciseSetProgress } from "@/lib/logged-work";
import { nextSecondsEntry } from "@/lib/logged-work";
import { restoreLoggerSets } from "@/lib/logger-sets";
import { gymExerciseKey } from "@/lib/gym-exercise";
import { restToStartAfterCheck } from "@/lib/logger-prefill";
import { weekNarrativeHeading } from "@/lib/report-history";
import { getHomeToday } from "@/lib/home";
import { visibleFinishDose } from "@/lib/finish-plan";
import { sessionProgress } from "@/lib/session-progress";
import { detectNewPrsForSession } from "@/lib/progress-companion";
import { creditsByExerciseName, liftBadgeExerciseName } from "@/lib/session-credits";
import { headlineForBest } from "@/lib/personal-bests";
import { EXERCISE_REMOVE_TOAST_MS, REMOVE_TOAST_MS } from "@/components/training/RemoveToast";
import {
  startWorkoutFromDay,
  updateWorkoutSessionForUser,
} from "@/lib/workouts";

function read(rel: string) {
  return readFileSync(rel, "utf8");
}

describe("rest starts when a set is checked", () => {
  it("starts on the check and does not restart while that set stays checked", () => {
    const now = 10_000;
    const started = restToStartAfterCheck({
      wasCompleted: false,
      nowCompleted: true,
      exerciseName: "Back squat",
      restSeconds: 120,
      nowMs: now,
    });
    expect(started).toMatchObject({
      exerciseName: "Back squat",
      durationSeconds: 90,
      endsAtMs: now + 90_000,
    });
    expect(
      restToStartAfterCheck({
        wasCompleted: true,
        nowCompleted: true,
        exerciseName: "Back squat",
        restSeconds: 90,
        nowMs: now,
      }),
    ).toBeNull();
    expect(
      restToStartAfterCheck({
        wasCompleted: false,
        nowCompleted: false,
        exerciseName: "Back squat",
        restSeconds: 90,
        nowMs: now,
      }),
    ).toBeNull();
  });

  it("wires the checkbox and a valid entry to that same start", () => {
    const form = read("src/components/training/WorkoutLogForm.tsx");
    expect(form).toContain("restToStartAfterCheck");
    expect(form).toContain("markDone(set.id, name, restSeconds, event.target.checked)");
    expect(form).toContain("data-rest-minus");
    expect(form).toContain("data-rest-plus");
    expect(form).toContain("data-rest-skip");
  });
});

describe("seconds stay in the seconds field and on resume", () => {
  it("keeps a typed second count in the seconds field", () => {
    expect(nextSecondsEntry("45")).toMatchObject({ seconds: 45, display: "45", error: "" });
    expect(nextSecondsEntry("")).toMatchObject({ seconds: null, display: "" });
    expect(nextSecondsEntry("3601").seconds).toBeNull();
    const form = read("src/components/training/WorkoutLogForm.tsx");
    const timed = form.slice(form.indexOf(") : timed ? ("), form.indexOf(") : (", form.indexOf(") : timed ? (")));
    expect(timed).toContain("parseSecondsDraft");
    expect(timed).not.toContain('type="number"');
  });

  it("does not let an empty draft erase a saved hold", () => {
    const restored = restoreLoggerSets<{
      exerciseName: string;
      setNumber: number;
      durationSeconds: number | null;
      logMode: string;
      completed: boolean;
    }>(
      [
        {
          exerciseName: "Side plank",
          setNumber: 1,
          durationSeconds: 45,
          logMode: "timed",
          completed: true,
        },
      ],
      {
        sets: [
          {
            exerciseName: "Side plank",
            setNumber: 1,
            durationSeconds: null,
            completed: false,
          },
        ],
      },
      [{ name: "Side plank", sets: 1 }],
      (exerciseName, setNumber) => ({
        exerciseName,
        setNumber,
        durationSeconds: null as number | null,
        logMode: "timed",
        completed: false,
      }),
      gymExerciseKey,
    );
    expect(restored[0]?.durationSeconds).toBe(45);
  });
});

describe("past week headings", () => {
  it("names a past week by its dates", () => {
    const now = new Date("2026-12-03T20:00:00.000Z");
    expect(weekNarrativeHeading("2026-11-23", now, APP_TIMEZONE)).not.toBe("This week");
    expect(weekNarrativeHeading("2026-11-23", now, APP_TIMEZONE)).toMatch(/Nov 23/);
    expect(weekNarrativeHeading("2026-11-30", now, APP_TIMEZONE)).toBe("This week");
    const page = read("src/app/(member)/report/[weekStartKey]/page.tsx");
    expect(page).toContain("weekNarrativeHeading");
  });
});

describe("exercise remove undo", () => {
  it("stays up long enough to tap and sits at the top of the logger", () => {
    expect(EXERCISE_REMOVE_TOAST_MS).toBeGreaterThanOrEqual(4000);
    expect(EXERCISE_REMOVE_TOAST_MS).toBeLessThan(REMOVE_TOAST_MS);
    const toast = read("src/components/training/RemoveToast.tsx");
    expect(toast).toContain('placement="top"');
    expect(toast).toContain("EXERCISE_REMOVE_TOAST_MS");
    expect(toast).toContain("data-remove-undo");
  });
});

describe("a swap credits the exercise that was performed", () => {
  it("does not move a logged set onto the previous card", () => {
    const rows = exerciseSetProgress(
      [
        { name: "Nordic hamstring curl", sets: 3 },
        { name: "Bulgarian split squat", sets: 3 },
      ],
      [
        {
          exerciseName: "Nordic hamstring curl",
          completed: false,
          reps: null,
          loadValue: null,
        },
        {
          exerciseName: "Back squat",
          completed: true,
          reps: 8,
          loadValue: 135,
        },
      ],
    );
    const nordic = rows.find((row) => row.name === "Nordic hamstring curl");
    const squat = rows.find((row) => row.name === "Back squat");
    expect(nordic).toMatchObject({ ticked: 0 });
    expect(squat).toMatchObject({ ticked: 1 });
    const credits = creditsByExerciseName({
      prs: [
        {
          exerciseName: "Back squat",
          kind: "heaviest",
          headline: headlineForBest(
            {
              kind: "heaviest",
              exerciseName: "Back squat",
              value: 135,
              unit: "lb",
              reps: 8,
              load: 135,
              date: new Date("2026-12-03T18:00:00.000Z"),
            },
            "lb",
          ),
        },
      ],
      badgeTitle: "135 lb lift",
      badgeExerciseName: liftBadgeExerciseName(
        [
          {
            exerciseName: "Back squat",
            loadValue: 135,
            loadUnit: "lb",
            reps: 8,
            logMode: "load_reps",
            completed: true,
          },
          {
            exerciseName: "Nordic hamstring curl",
            loadValue: null,
            loadUnit: "lb",
            reps: null,
            logMode: "load_reps",
            completed: false,
          },
        ],
        "lb",
      ),
    });
    expect(credits.get(gymExerciseKey("Back squat"))).toMatchObject({
      pr: "135 lb × 8",
      badge: "135 lb lift",
    });
    expect(credits.get(gymExerciseKey("Nordic hamstring curl"))?.pr ?? "").toBe("");
  });
});

describe("home and finish credit after a short or swapped log", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("labels a 2-set save partial on home and DONE only when the day is finished", async () => {
    const user = await makeUser("short-home-done@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: { timeZone: APP_TIMEZONE },
    });
    const dose = (session: { day?: { exercises?: { sets?: number | null }[] } | null }) =>
      (session.day?.exercises ?? []).reduce((sum, exercise) => sum + Math.max(0, exercise.sets ?? 0), 0);
    let now = new Date();
    let before = await getHomeToday(user.id, now, APP_TIMEZONE);
    let planned = before.plannedSessions.find((session) => session.dayId && dose(session) > 2);
    for (let step = 0; step < 7 && !planned?.dayId; step += 1) {
      now = addZonedDays(now, 1, APP_TIMEZONE);
      before = await getHomeToday(user.id, now, APP_TIMEZONE);
      planned = before.plannedSessions.find((session) => session.dayId && dose(session) > 2);
    }
    expect(planned?.dayId, "today needs a planned session").toBeTruthy();
    const session = await startWorkoutFromDay({
      userId: user.id,
      programDayId: planned!.dayId!,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      now,
    });
    expect(session.plannedSetCount ?? session.sets.length).toBeGreaterThan(2);
    const sample = session.sets.slice(0, 2);
    await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: session.id,
      title: session.title,
      performedAt: now,
      notes: "",
      status: "complete",
      sets: sample.map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.logMode === "timed" || set.logMode === "timed_round" ? null : 8,
        loadValue:
          set.logMode === "reps_only" || set.logMode === "timed" || set.logMode === "timed_round"
            ? null
            : 95,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : "load_reps",
        durationSeconds:
          set.logMode === "timed" || set.logMode === "timed_round" || set.logMode === "load_timed"
            ? 30
            : null,
        completed: true,
      })),
    });
    const partial = await getHomeToday(user.id, now, APP_TIMEZONE);
    expect(partial.completedDayIds).not.toContain(planned!.dayId);
    expect(partial.partialDayIds).toContain(planned!.dayId);
    const counts = partial.partialByDay[planned!.dayId!];
    expect(counts.ticked).toBeGreaterThan(0);
    expect(counts.ticked).toBeLessThan(counts.planned);

    await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: session.id,
      title: session.title,
      performedAt: now,
      notes: "",
      status: "complete",
      sets: session.sets.map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.logMode === "timed" || set.logMode === "timed_round" ? null : 8,
        loadValue:
          set.logMode === "reps_only" || set.logMode === "timed" || set.logMode === "timed_round"
            ? null
            : 95,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : "load_reps",
        durationSeconds:
          set.logMode === "timed" || set.logMode === "timed_round" || set.logMode === "load_timed"
            ? 30
            : null,
        completed: true,
      })),
    });
    const done = await getHomeToday(user.id, now, APP_TIMEZONE);
    expect(done.completedDayIds).toContain(planned!.dayId);
    expect(done.partialDayIds).not.toContain(planned!.dayId);
  });

  it("credits 135 lb x 8 to Back squat after it replaces Bulgarian split squat", async () => {
    const user = await makeUser("swap-pr-credit@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: { timeZone: APP_TIMEZONE, experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const program = await getDemoProgram();
    const day = program.days.find(
      (row) =>
        row.exercises.some((exercise) => /nordic/i.test(exercise.name)) &&
        row.exercises.some((exercise) => /bulgarian/i.test(exercise.name)),
    );
    expect(day, "block with Nordic and Bulgarian").toBeTruthy();
    const session = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day!.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      scale: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const nordicName = session.sets.find((set) => /nordic/i.test(set.exerciseName))?.exerciseName;
    const splitName = session.sets.find((set) => /bulgarian/i.test(set.exerciseName))?.exerciseName;
    expect(nordicName).toBeTruthy();
    expect(splitName).toBeTruthy();
    const split = session.sets.find((set) => set.exerciseName === splitName)!;
    const swapped = await applyExerciseSwap({
      userId: user.id,
      programSlug: program.slug,
      dayNumber: day!.dayNumber,
      originalName: splitName!,
      currentName: splitName!,
      replacementName: "Back squat",
      scope: "session",
      workoutSessionId: session.id,
      blockKey: trainingBlockKey(new Date(), APP_TIMEZONE),
      source: {
        sets: session.sets.filter((set) => set.exerciseName === splitName).length,
        reps: "8",
        loadText: "2 RIR",
        restSeconds: 90,
        logMode: isLogMode(split.logMode) ? split.logMode : "load_reps",
      },
      currentSets: session.sets.map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.reps,
        loadValue: set.loadValue,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : undefined,
        durationSeconds: set.durationSeconds,
        completed: set.completed,
        notes: set.notes,
        prescriptionKey: set.prescriptionKey,
        rir: set.rir,
      })),
    });
    expect(swapped.sets?.some((set) => set.exerciseName === "Back squat")).toBe(true);
    expect(swapped.sets?.some((set) => set.exerciseName === splitName)).toBe(false);
    const saved = await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: session.id,
      title: session.title,
      performedAt: new Date(),
      notes: "",
      status: "complete",
      sets: (swapped.sets ?? []).map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.exerciseName === "Back squat" && set.setNumber === 1 ? 8 : set.reps,
        loadValue: set.exerciseName === "Back squat" && set.setNumber === 1 ? 135 : set.loadValue,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : "load_reps",
        durationSeconds: set.durationSeconds,
        completed: set.exerciseName === "Back squat" && set.setNumber === 1,
        notes: set.notes,
        prescriptionKey: set.prescriptionKey,
        rir: set.rir,
      })),
    });
    const back = saved.sets.find((set) => set.exerciseName === "Back squat" && set.reps === 8);
    expect(back?.loadValue).toBe(135);
    expect(saved.sets.some((set) => /nordic/i.test(set.exerciseName) && set.loadValue === 135)).toBe(
      false,
    );
    const prs = await detectNewPrsForSession(user.id, session.id, "lb");
    const heavy = prs.find((row) => row.kind === "heaviest" && row.value === 135);
    expect(heavy?.exerciseName).toBe("Back squat");
    expect(heavy?.headline).toBe("135 lb × 8");
    expect(prs.some((row) => /nordic/i.test(row.exerciseName))).toBe(false);

    const swaps = await listSwapsForDay({
      userId: user.id,
      programSlug: program.slug,
      dayNumber: day!.dayNumber,
    });
    const visible = visibleFinishDose({
      exercises: day!.exercises.map((exercise) => ({ name: exercise.name, sets: exercise.sets })),
      swaps,
      removals: [],
      sessionId: session.id,
      blockKey: trainingBlockKey(new Date(), APP_TIMEZONE),
      loggedSets: saved.sets,
    });
    const progress = sessionProgress(saved, {
      dose: visible.dose,
      names: visible.names,
      exercises: visible.exercises,
    });
    const nordicRow = progress.rows.find((row) => /nordic/i.test(row.name));
    const squatRow = progress.rows.find((row) => row.name === "Back squat");
    expect(nordicRow?.ticked ?? 0).toBe(0);
    expect(squatRow?.ticked).toBeGreaterThan(0);
    const credits = creditsByExerciseName({
      prs,
      badgeTitle: "135 lb lift",
      badgeExerciseName: liftBadgeExerciseName(saved.sets, "lb"),
    });
    expect(credits.get(gymExerciseKey("Back squat"))?.pr).toBe("135 lb × 8");
    expect(credits.get(gymExerciseKey(nordicName!))?.pr ?? "").toBe("");
    expect(credits.get(gymExerciseKey("Back squat"))?.badge).toBe("135 lb lift");
  });
});
