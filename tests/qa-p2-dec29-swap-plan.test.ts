import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { DEMO_PROGRAM_SLUG, getDemoProgram } from "@/lib/programs";
import { applyExerciseSwap, listSwapsForDay } from "@/lib/exercise-swap-store";
import { listRemovalsForDay, removeSessionExercise, undoExerciseRemoval } from "@/lib/exercise-removal-store";
import { applySwapsToExercises, trainingBlockKey } from "@/lib/exercise-swap";
import { loadMemberExerciseEdits } from "@/lib/member-exercise-edits";
import {
  exerciseEditKey,
  visibleFinishDose,
  visibleSessionDose,
  withVisiblePlanExercises,
} from "@/lib/finish-plan";
import { planStructureGroups } from "@/lib/plan-structure";
import { isLogMode, plannedSetLine } from "@/lib/exercise-log-mode";
import { scaleProgramDay } from "@/lib/training-scale";
import { startWorkoutFromDay, updateWorkoutSessionForUser } from "@/lib/workouts";
import { APP_TIMEZONE } from "@/lib/timezone";

const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);

function setInput(set: {
  exerciseName: string;
  setNumber: number;
  reps: number | null;
  loadValue: number | null;
  logMode: string;
  durationSeconds: number | null;
  completed: boolean;
  notes: string;
  prescriptionKey: string;
  rir: string;
}) {
  return {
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
  };
}

describe("P2 swapped exercise stays in its plan slot after save", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("keeps Back squat in Goblet squat's strength slot after swap, remove/undo, and a partial save", async () => {
    const user = await makeUser("swap-plan-slot@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const program = await getDemoProgram();
    const day = program.days.find(
      (row) =>
        row.title.includes("Lift 2") &&
        row.exercises.some((exercise) => exercise.name === "Goblet squat") &&
        row.exercises.some((exercise) => /push press/i.test(exercise.name)),
    );
    expect(day).toBeTruthy();
    const scaled = scaleProgramDay(day!, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
      weekIndex: 8,
    });
    const goblet = scaled.exercises.find((exercise) => exercise.name === "Goblet squat") as
      | ((typeof scaled.exercises)[number] & { planSlot?: string | null })
      | undefined;
    const warmup = scaled.exercises.find(
      (exercise) => (exercise as { planSlot?: string | null }).planSlot === "warmup",
    );
    const press = scaled.exercises.find((exercise) => /push press/i.test(exercise.name));
    const chestPass = scaled.exercises.find((exercise) => exercise.name === "Med-ball chest pass");
    expect(goblet).toMatchObject({ sets: 4, reps: "8", restSeconds: 90, planSlot: "strength" });
    expect(warmup?.name).toBe("Shoulder circles");
    expect(press).toBeTruthy();
    expect(chestPass).toBeTruthy();

    const started = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day!.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      scale: { experienceLevel: "intermediate", weightAccess: "gym" },
    });

    const logged = await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: started.id,
      title: started.title,
      performedAt: started.performedAt,
      notes: "",
      status: "draft",
      sets: started.sets.map((set) => {
        const tick = set.exerciseName === press!.name && set.setNumber === 1;
        return {
          ...setInput(set),
          reps: tick ? 5 : set.reps,
          loadValue: tick ? 100 : set.loadValue,
          completed: tick,
        };
      }),
    });

    const swapped = await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: "Goblet squat",
      currentName: "Goblet squat",
      replacementName: "Back squat",
      scope: "session",
      workoutSessionId: started.id,
      blockKey,
      source: {
        sets: goblet!.sets,
        reps: goblet!.reps,
        loadText: goblet!.loadText,
        restSeconds: goblet!.restSeconds,
        logMode: goblet!.logMode,
        notes: goblet!.notes,
      },
      currentSets: logged.sets.map(setInput),
    });
    expect(swapped.prescription).toMatchObject({
      name: "Back squat",
      sets: 4,
      reps: "8",
      restSeconds: 90,
    });

    const afterSwap = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: started.id },
      include: { sets: { orderBy: [{ sortOrder: "asc" }, { setNumber: "asc" }] } },
    });
    const removed = await removeSessionExercise({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      programDayId: day!.id,
      originalName: "Med-ball chest pass",
      exerciseName: "Med-ball chest pass",
      workoutSessionId: started.id,
      blockKey,
      currentSets: afterSwap.sets.map(setInput),
    });
    await undoExerciseRemoval({
      userId: user.id,
      removalId: removed.id,
      currentSets: (removed.sets ?? []).map(setInput),
    });

    const restored = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: started.id },
      include: { sets: { orderBy: [{ sortOrder: "asc" }, { setNumber: "asc" }] } },
    });
    const saved = await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: started.id,
      title: restored.title,
      performedAt: restored.performedAt,
      notes: "",
      status: "complete",
      sets: restored.sets.map(setInput),
    });
    expect(saved.status).toBe("complete");
    expect(saved.sets.some((set) => set.exerciseName === "Back squat")).toBe(true);
    expect(saved.sets.some((set) => set.exerciseName === "Med-ball chest pass")).toBe(true);

    const [swaps, removals, edits] = await Promise.all([
      listSwapsForDay({ userId: user.id, programSlug: DEMO_PROGRAM_SLUG, dayNumber: day!.dayNumber }),
      listRemovalsForDay({ userId: user.id, programSlug: DEMO_PROGRAM_SLUG, dayNumber: day!.dayNumber }),
      loadMemberExerciseEdits(user.id),
    ]);
    expect(removals).toEqual([]);
    expect(swaps.some((swap) => swap.originalName === "Goblet squat" && swap.replacementName === "Back squat")).toBe(
      true,
    );

    const session = {
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      day: { exercises: scaled.exercises },
    };
    const shown = withVisiblePlanExercises(session, {
      edits,
      blockKey,
      sessionId: saved.id,
      includePending: true,
    });
    const cards = shown.day?.exercises ?? [];
    const backSquat = cards.find((exercise) => exercise.name === "Back squat");
    expect(backSquat).toMatchObject({
      name: "Back squat",
      sets: 4,
      reps: "8",
      restSeconds: 90,
      planSlot: "strength",
    });
    expect(backSquat?.reps).not.toBe(warmup!.reps);
    expect(cards.some((exercise) => exercise.name === "Goblet squat")).toBe(false);
    expect(cards.map((exercise) => exercise.name)).toContain("Med-ball chest pass");
    expect(cards.findIndex((exercise) => exercise.name === "Back squat")).toBe(
      scaled.exercises.findIndex((exercise) => exercise.name === "Goblet squat"),
    );

    const groups = planStructureGroups(cards as Array<{ planSlot?: string | null; name: string }>);
    const strength = groups.find((group) => group.label === "Strength");
    const warmupGroup = groups.find((group) => group.label === "Warm-up");
    expect(warmupGroup?.exercises.map((exercise) => exercise.name)).toEqual(["Shoulder circles"]);
    expect(strength?.exercises.map((exercise) => exercise.name)).toContain("Back squat");
    expect(strength?.exercises.map((exercise) => exercise.name)).not.toContain("Goblet squat");
    expect(
      plannedSetLine({
        sets: backSquat!.sets,
        reps: backSquat!.reps ?? "",
        restSeconds: backSquat!.restSeconds ?? 0,
        logMode: backSquat!.logMode,
        name: backSquat!.name,
        loadText: backSquat!.loadText,
      }),
    ).toMatch(/4 sets × 8/);
    expect(
      plannedSetLine({
        sets: backSquat!.sets,
        reps: backSquat!.reps ?? "",
        restSeconds: backSquat!.restSeconds ?? 0,
        logMode: backSquat!.logMode,
        name: backSquat!.name,
        loadText: backSquat!.loadText,
      }),
    ).toMatch(/90s rest/);

    const preview = applySwapsToExercises(scaled.exercises, swaps, {
      sessionId: saved.id,
      blockKey,
      includePending: false,
    });
    const previewSquat = preview.find((exercise) => exercise.name === "Back squat") as
      | ((typeof preview)[number] & { planSlot?: string | null })
      | undefined;
    expect(previewSquat).toMatchObject({
      name: "Back squat",
      sets: 4,
      reps: "8",
      restSeconds: 90,
      planSlot: "strength",
    });
    expect(preview.some((exercise) => exercise.name === "Goblet squat")).toBe(false);

    const visible = visibleSessionDose({
      exercises: scaled.exercises.map((exercise) => ({ name: exercise.name, sets: exercise.sets })),
      swaps,
      removals,
      sessionId: saved.id,
      blockKey,
    });
    expect(visible.names).toContain("Back squat");
    expect(visible.names).not.toContain("Goblet squat");
    const finish = visibleFinishDose({
      exercises: scaled.exercises.map((exercise) => ({ name: exercise.name, sets: exercise.sets })),
      swaps,
      removals,
      sessionId: saved.id,
      blockKey,
      loggedSets: saved.sets,
    });
    expect(finish.names).toContain("Back squat");
    expect(edits.get(exerciseEditKey(DEMO_PROGRAM_SLUG, day!.dayNumber))?.swaps.length).toBeGreaterThan(0);
  });
});
