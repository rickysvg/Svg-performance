import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { DEMO_PROGRAM_SLUG, getDemoProgram } from "@/lib/programs";
import {
  EXERCISE_LIBRARY,
  canonicalExerciseName,
  libraryExercise,
} from "@/lib/exercise-library";
import {
  applySwapsToExercises,
  sensiblePrescription,
  trainingBlockKey,
} from "@/lib/exercise-swap";
import { applyExerciseSwap, undoExerciseSwap } from "@/lib/exercise-swap-store";
import { skipsFormVideo, formVideoFieldsFor } from "@/lib/form-videos";
import { figureForBlock } from "@/lib/mobility-poses";
import { scaleExercise, scaleProgramDay } from "@/lib/training-scale";
import {
  getPreviousLoadsForSlots,
  startWorkoutFromDay,
  updateWorkoutSessionForUser,
} from "@/lib/workouts";
import { buildProgressSummary } from "@/lib/progress";
import { isLogMode, loggerCardLine } from "@/lib/exercise-log-mode";
import { rirFromLoadText } from "@/lib/rir";
import { activePlanWeekIndex } from "@/lib/fight-camp";
import { bikeIntervalReps, bikeSessionForName } from "@/lib/bike-sessions";
import { APP_TIMEZONE } from "@/lib/timezone";

const lunge = {
  name: "Reverse lunge",
  sets: 3,
  reps: "8 / leg",
  loadText: "2-4 RIR · Front knee tracks over the toes.",
  restSeconds: 75,
  logMode: "load_reps",
};

describe("exercise swap prescriptions", () => {
  it("caps a swapped rest that was written above 90 seconds", () => {
    const capped = sensiblePrescription(
      { ...lunge, restSeconds: 120 },
      "Walking lunge",
    );
    expect(capped?.restSeconds).toBe(90);
    const library = sensiblePrescription(
      { ...lunge, name: "Air squat", logMode: "reps_only", restSeconds: 120 },
      "Trap-bar deadlift",
    );
    expect(library?.restSeconds).toBeLessThanOrEqual(90);
    expect(libraryExercise("Single-arm dumbbell bench press")?.restSeconds).toBeLessThanOrEqual(90);
    const shown = applySwapsToExercises(
      [{ ...lunge, name: "Reverse lunge" }],
      [
        {
          originalName: "Reverse lunge",
          replacementName: "Walking lunge",
          scope: "block",
          workoutSessionId: "",
          blockKey: "2026-10-12:A",
          sets: 3,
          reps: "8 / leg",
          loadText: lunge.loadText,
          restSeconds: 180,
          logMode: "load_reps",
          notes: "",
          retiredNames: [],
        },
      ],
      { blockKey: "2026-10-12:A" },
    );
    expect(shown[0]?.restSeconds).toBe(90);
  });

  it("keeps sets, RIR, and rest for the same kind of work", () => {
    const same = sensiblePrescription(lunge, "Walking lunge");
    expect(same).toMatchObject({
      name: "Walking lunge",
      sets: 3,
      reps: "8 / leg",
      restSeconds: 75,
      logMode: "load_reps",
    });
    expect(same?.loadText).toMatch(/2-4 RIR/);

    const scheme = sensiblePrescription(lunge, "Goblet squat");
    expect(scheme).toMatchObject({
      name: "Goblet squat",
      sets: 3,
      reps: "6",
      restSeconds: 75,
      logMode: "load_reps",
    });
    expect(scheme?.loadText).toMatch(/2-4 RIR/);
  });

  it("keeps the day's RIR when the replacement library line has none", () => {
    const ankle = {
      name: "Ankle circles",
      sets: 2,
      reps: "6 / side",
      loadText: "3-5 RIR · Easy. This is not the workout.",
      restSeconds: 20,
      logMode: "reps_only" as const,
    };
    const swapped = sensiblePrescription(ankle, "90/90 hip switches");
    expect(swapped).toMatchObject({
      name: "90/90 hip switches",
      sets: 2,
      reps: "6 / side",
      restSeconds: 20,
      logMode: "reps_only",
    });
    expect(swapped?.loadText).toBe("3-5 RIR · Easy range. Stop if a joint pinches.");
    expect(
      loggerCardLine({
        sets: swapped!.sets,
        reps: swapped!.reps,
        loadText: swapped!.loadText,
        name: swapped!.name,
        logMode: swapped!.logMode,
      }),
    ).toBe("2 sets × 6 / side @ 3-5 RIR");
  });

  it("keeps the slot dose when the replacement logs a different unit", () => {
    const plank = sensiblePrescription(lunge, "Front plank");
    expect(plank).toMatchObject({
      name: "Front plank",
      sets: 3,
      reps: "30 sec",
      restSeconds: 75,
      logMode: "timed",
    });
    expect(plank?.loadText).toMatch(/2-4 RIR/);
    const pulldown = sensiblePrescription(
      {
        name: "Chin-up",
        sets: 4,
        reps: "5",
        loadText: "1-3 RIR · Full hang.",
        restSeconds: 90,
        logMode: "reps_only",
      },
      "Lat pulldown",
    );
    const target = libraryExercise("Lat pulldown");
    expect(pulldown).toMatchObject({
      name: "Lat pulldown",
      sets: 4,
      reps: "5",
      restSeconds: 90,
      logMode: target?.logMode,
      notes: target?.notes,
    });
    expect(pulldown?.loadText).toMatch(/1-3 RIR/);
  });

  it("lists one name per library exercise and gives mobility a figure", () => {
    const names = EXERCISE_LIBRARY.map((exercise) => exercise.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((name) => / or /i.test(name))).toBe(false);
    expect(libraryExercise("Shadowboxing")).toBeNull();
    expect(skipsFormVideo("Shadowboxing")).toBe(true);
    for (const exercise of EXERCISE_LIBRARY.filter((row) => row.category === "mobility")) {
      expect(exercise.figureKey, exercise.name).toBeTruthy();
      expect(figureForBlock(exercise.figureKey ?? ""), exercise.name).toBeTruthy();
    }
    for (const exercise of EXERCISE_LIBRARY) {
      if (skipsFormVideo(exercise.name)) continue;
      const video = formVideoFieldsFor(exercise.name);
      if (!video.formVideoUrl) continue;
      expect(video.formVideoPending, exercise.name).toBe(false);
    }
  });

  it("shows one exercise name on a scaled strength day", () => {
    const scaled = scaleExercise(
      {
        name: "Band pull-apart or face pull",
        sets: 3,
        reps: "15",
        loadText: "2-4 RIR",
        restSeconds: 45,
        logMode: "reps_only",
      },
      { band: "intermediate", programSlug: DEMO_PROGRAM_SLUG, dayNumber: 2 },
    );
    expect(canonicalExerciseName("Chin-up, band-assist, or lat pulldown")).toBe("Chin-up");
    expect(scaled.name).toBe("Face pull");
    expect(scaled.name).not.toMatch(/ or /i);
  });
});

describe("swapped logging and progress", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("keeps previous goblet numbers and progress after a lunge swap", async () => {
    const user = await makeUser("swap-logger@example.com");
    const program = await getDemoProgram();
    const day = program.days.find((row) => row.dayNumber === 1)!;
    const scaled = scaleProgramDay(day, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
    });
    expect(scaled.exercises.some((exercise) => / or /i.test(exercise.name))).toBe(false);
    const source = scaled.exercises.find((exercise) => exercise.name === "One-arm row")!;
    const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);

    const first = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
    });
    const gobletKey = first.sets.find((set) => set.exerciseName === "Dumbbell bench press")?.prescriptionKey;
    expect(gobletKey).toBeTruthy();
    await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: first.id,
      title: first.title,
      performedAt: new Date("2026-09-01T18:00:00.000Z"),
      notes: "",
      status: "complete",
      sets: first.sets.map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.exerciseName === "Dumbbell bench press" ? 6 : null,
        loadValue: set.exerciseName === "Dumbbell bench press" ? 50 : null,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : undefined,
        durationSeconds: set.durationSeconds,
        completed: set.exerciseName === "Dumbbell bench press",
        notes: "",
        prescriptionKey: set.prescriptionKey,
        rir: set.rir,
      })),
    });

    const second = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
    });
    expect(second.sets.some((set) => set.exerciseName === "One-arm row")).toBe(true);
    await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day.dayNumber,
      originalName: "One-arm row",
      currentName: "One-arm row",
      replacementName: "Dumbbell bench press",
      scope: "session",
      workoutSessionId: second.id,
      blockKey,
      source: {
        sets: source.sets,
        reps: source.reps,
        loadText: source.loadText,
        restSeconds: source.restSeconds,
        logMode: source.logMode,
      },
    });
    const swapped = await prisma.workoutSession.findUniqueOrThrow({
      where: { id: second.id },
      include: { sets: true },
    });
    expect(swapped.sets.some((set) => set.exerciseName === "One-arm row")).toBe(false);
    const replacement = swapped.sets.filter(
      (set) => set.exerciseName === "Dumbbell bench press" && set.prescriptionKey === gobletKey,
    );
    expect(replacement.length).toBeGreaterThan(0);
    const previous = await getPreviousLoadsForSlots(
      user.id,
      replacement.map((set) => ({
        exerciseName: set.exerciseName,
        prescriptionKey: set.prescriptionKey,
      })),
      swapped.id,
    );
    expect(previous["Dumbbell bench press"]?.[1]?.loadValue).toBe(50);

    const finished = await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: swapped.id,
      title: swapped.title,
      performedAt: new Date(),
      notes: "",
      status: "complete",
      sets: swapped.sets.map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.exerciseName === "Dumbbell bench press" ? 6 : null,
        loadValue: set.exerciseName === "Dumbbell bench press" ? 95 : null,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : undefined,
        durationSeconds: set.durationSeconds,
        completed: set.exerciseName === "Dumbbell bench press",
        notes: "",
        prescriptionKey: set.prescriptionKey,
        rir: set.rir,
      })),
    });
    const summary = buildProgressSummary([finished], "lb");
    expect(summary.exerciseBests.map((best) => best.exerciseName)).toContain("Dumbbell bench press");
    expect(summary.exerciseBests.map((best) => best.exerciseName)).not.toContain("One-arm row");
    expect(summary.exerciseBests.find((best) => best.exerciseName === "Dumbbell bench press")?.bestLoad).toBe(95);
  });

  it("applies a block swap to the next session in that block only", async () => {
    const user = await makeUser("swap-block@example.com");
    const program = await getDemoProgram();
    const day = program.days.find((row) => row.dayNumber === 1)!;
    const scaled = scaleProgramDay(day, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
    });
    const source = scaled.exercises.find((exercise) => exercise.name === "One-arm row")!;
    const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);

    const earlier = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
    });
    await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: earlier.id,
      title: earlier.title,
      performedAt: new Date("2026-09-08T18:00:00.000Z"),
      notes: "",
      status: "complete",
      sets: earlier.sets.map((set) => ({
        exerciseName: set.exerciseName,
        setNumber: set.setNumber,
        reps: set.exerciseName === "Dumbbell bench press" ? 6 : null,
        loadValue: set.exerciseName === "Dumbbell bench press" ? 40 : null,
        loadUnit: "lb" as const,
        logMode: isLogMode(set.logMode) ? set.logMode : undefined,
        completed: set.exerciseName === "Dumbbell bench press",
        prescriptionKey: set.prescriptionKey,
        rir: set.rir,
      })),
    });

    await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day.dayNumber,
      originalName: "One-arm row",
      currentName: "One-arm row",
      replacementName: "Dumbbell bench press",
      scope: "block",
      blockKey,
      source: {
        sets: source.sets,
        reps: source.reps,
        loadText: source.loadText,
        restSeconds: source.restSeconds,
        logMode: source.logMode,
      },
    });

    const next = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
    });
    expect(next.sets.some((set) => set.exerciseName === "One-arm row")).toBe(false);
    const previous = await getPreviousLoadsForSlots(
      user.id,
      next.sets
        .filter((set) => set.exerciseName === "Dumbbell bench press")
        .map((set) => ({
          exerciseName: set.exerciseName,
          prescriptionKey: set.prescriptionKey,
        })),
      next.id,
    );
    expect(previous["Dumbbell bench press"]?.[1]?.loadValue).toBe(40);

    const other = applySwapsToExercises(scaled.exercises, [
      {
        originalName: "One-arm row",
        replacementName: "Dumbbell bench press",
        scope: "block",
        workoutSessionId: "",
        blockKey: "1999-01-04:Z",
        sets: source.sets,
        reps: "6",
        loadText: source.loadText,
        restSeconds: source.restSeconds,
        logMode: "load_reps",
        notes: "",
        retiredNames: ["One-arm row"],
      },
    ], { blockKey, includePending: false });
    expect(other.find((exercise) => exercise.name === "One-arm row")).toBeTruthy();
  });

  it("keeps a warmup slot's dose through a swap, a swap back, and undo", async () => {
    const user = await makeUser("swap-dose@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const program = await getDemoProgram();
    const day = program.days.find((row) => /Light full body/i.test(row.title));
    expect(day).toBeTruthy();
    const profile = await prisma.profile.findUnique({ where: { userId: user.id } });
    const plan = await activePlanWeekIndex(
      user.id,
      new Date(),
      APP_TIMEZONE,
      profile?.onboardingCompletedAt ?? null,
    );
    const scaled = scaleProgramDay(day!, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
      weekIndex: plan.weekIndex,
      campPhase: plan.camp?.phase ?? null,
    });
    const ankle = scaled.exercises.find((exercise) => exercise.name === "Ankle circles");
    expect(ankle?.reps).toBe("6 / side");
    expect(ankle?.loadText).toMatch(/3-5 RIR/);
    const session = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day!.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      scale: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);
    const source = {
      sets: ankle!.sets,
      reps: ankle!.reps,
      loadText: ankle!.loadText,
      restSeconds: ankle!.restSeconds,
      logMode: ankle!.logMode,
      notes: ankle!.notes,
    };
    const currentSets = session.sets.map(setInput);
    const swapped = await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: "Ankle circles",
      currentName: "Ankle circles",
      replacementName: "90/90 hip switches",
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      source,
      currentSets,
    });
    expect(swapped.prescription).toMatchObject({
      name: "90/90 hip switches",
      sets: ankle!.sets,
      reps: ankle!.reps,
      restSeconds: ankle!.restSeconds,
    });
    expect(swapped.prescription.loadText).toMatch(/3-5 RIR/);
    expect(
      loggerCardLine({
        sets: swapped.prescription.sets,
        reps: swapped.prescription.reps,
        loadText: swapped.prescription.loadText,
        name: swapped.prescription.name,
        logMode: swapped.prescription.logMode,
      }),
    ).toBe(`2 sets × ${ankle!.reps} @ 3-5 RIR`);

    const back = await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: "Ankle circles",
      currentName: "90/90 hip switches",
      replacementName: "Ankle circles",
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      source: {
        sets: swapped.prescription.sets,
        reps: swapped.prescription.reps,
        loadText: swapped.prescription.loadText,
        restSeconds: swapped.prescription.restSeconds,
        logMode: swapped.prescription.logMode,
        notes: swapped.prescription.notes,
      },
      currentSets: (swapped.sets ?? []).map(setInput),
    });
    expect(back.prescription).toMatchObject({
      name: ankle!.name,
      sets: ankle!.sets,
      reps: ankle!.reps,
      loadText: ankle!.loadText,
      restSeconds: ankle!.restSeconds,
      notes: ankle!.notes ?? "",
    });
    expect(rirFromLoadText(back.prescription.loadText)).toBe("3-5 RIR");

    const undone = await undoExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: "Ankle circles",
      restoredName: "90/90 hip switches",
      undoneName: back.prescription.name,
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      currentSets: (swapped.sets ?? []).map(setInput),
      setDelta: back.prescription.sets - swapped.prescription.sets,
      prescription: {
        sets: swapped.prescription.sets,
        reps: swapped.prescription.reps,
        loadText: swapped.prescription.loadText,
        restSeconds: swapped.prescription.restSeconds,
        logMode: swapped.prescription.logMode,
        notes: swapped.prescription.notes,
      },
    });
    expect(undone.reverted).toBe(true);
    expect(undone.sets?.some((set) => set.exerciseName === "90/90 hip switches")).toBe(true);
    const row = await prisma.exerciseSwap.findFirst({
      where: { userId: user.id, workoutSessionId: session.id, originalName: "Ankle circles" },
    });
    expect(row?.replacementName).toBe("90/90 hip switches");
    expect(row?.sets).toBe(ankle!.sets);
    expect(row?.reps).toBe(ankle!.reps);
    expect(row?.restSeconds).toBe(ankle!.restSeconds);
    expect(row?.loadText).toMatch(/3-5 RIR/);
    const shown = applySwapsToExercises(
      scaled.exercises,
      [
        {
          originalName: "Ankle circles",
          replacementName: row!.replacementName,
          scope: "session",
          workoutSessionId: session.id,
          blockKey: "",
          sets: row!.sets,
          reps: row!.reps,
          loadText: row!.loadText,
          restSeconds: row!.restSeconds,
          logMode: row!.logMode,
          notes: row!.notes,
          retiredNames: [],
        },
      ],
      { sessionId: session.id, blockKey },
    );
    const card = shown.find((exercise) => exercise.name === "90/90 hip switches");
    expect(
      loggerCardLine({
        sets: card!.sets,
        reps: card!.reps,
        loadText: card!.loadText,
        name: card!.name,
        logMode: card!.logMode,
      }),
    ).toBe(`2 sets × ${ankle!.reps} @ 3-5 RIR`);
    expect(card?.restSeconds).toBe(ankle!.restSeconds);
  });

  it("undo of a bike swap restores the week's dose, not the stock × 3 and 1 min rest", async () => {
    const user = await makeUser("swap-bike-dose@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const program = await getDemoProgram();
    const day = program.days.find((row) =>
      row.exercises.some((exercise) => exercise.name === "Daru alactic power bike"),
    );
    expect(day).toBeTruthy();
    const scaled = scaleProgramDay(day!, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
      weekIndex: 0,
    });
    const bike = scaled.exercises.find((exercise) => exercise.name === "Daru alactic power bike");
    expect(bike?.reps).toMatch(/× 6/);
    expect(bike?.restSeconds).toBe(0);
    const stock = bikeSessionForName("Daru alactic power bike");
    expect(bikeIntervalReps(stock!)).toMatch(/× 3/);
    const session = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day!.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      scale: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);
    const source = {
      sets: bike!.sets,
      reps: bike!.reps,
      loadText: bike!.loadText,
      restSeconds: bike!.restSeconds,
      logMode: bike!.logMode,
      notes: bike!.notes,
    };
    const swapped = await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: bike!.name,
      currentName: bike!.name,
      replacementName: "Front plank",
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      source,
      currentSets: session.sets.map(setInput),
    });
    expect(swapped.prescription.name).toBe("Front plank");
    expect(swapped.prescription.sets).toBe(bike!.sets);
    expect(swapped.prescription.reps).toBe(libraryExercise("Front plank")?.reps);
    expect(swapped.prescription.reps).not.toMatch(/work/);
    const undone = await undoExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: bike!.name,
      restoredName: bike!.name,
      undoneName: "Front plank",
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      currentSets: session.sets.map(setInput),
      setDelta: swapped.prescription.sets - bike!.sets,
      prescription: source,
    });
    expect(undone.reverted).toBe(true);
    expect(undone.sets?.some((set) => set.exerciseName === bike!.name)).toBe(true);
    expect(undone.sets?.some((set) => set.exerciseName === "Front plank")).toBe(false);
    const row = await prisma.exerciseSwap.findFirst({
      where: { userId: user.id, workoutSessionId: session.id, originalName: bike!.name },
    });
    expect(row).toBeNull();
    const shown = applySwapsToExercises(scaled.exercises, [], { sessionId: session.id, blockKey });
    const card = shown.find((exercise) => exercise.name === bike!.name);
    expect(card?.reps).toMatch(/× 6/);
    expect(card?.restSeconds).toBe(0);
  });
});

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
