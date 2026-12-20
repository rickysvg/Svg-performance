/** @vitest-environment jsdom */
import { act, createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { DEMO_PROGRAM_SLUG, getDemoProgram } from "@/lib/programs";
import { libraryExercise } from "@/lib/exercise-library";
import { sensiblePrescription, trainingBlockKey } from "@/lib/exercise-swap";
import { applyExerciseSwap } from "@/lib/exercise-swap-store";
import { loggerCardLine, modeHint } from "@/lib/exercise-log-mode";
import { loggerPlanForCard, overlayFromRemovedPlan } from "@/lib/logger-card-plan";
import { withLoggedEntry } from "@/lib/logged-work";
import { restToStartAfterCheck } from "@/lib/logger-prefill";
import { DEFAULT_SET_REST_SECONDS } from "@/lib/set-rest";
import { omitRemovedSlots } from "@/lib/exercise-removal";
import { removeSessionExercise, undoExerciseRemoval } from "@/lib/exercise-removal-store";
import { startWorkoutFromDay } from "@/lib/workouts";
import { scaleProgramDay } from "@/lib/training-scale";
import { APP_TIMEZONE } from "@/lib/timezone";
import { LoadRepsEntry } from "@/components/training/LoggerEntryFields";
import { rirFromLoadText } from "@/lib/rir";

function read(rel: string) {
  return readFileSync(rel, "utf8");
}

function setNativeValue(input: HTMLInputElement, value: string) {
  const prototype = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  prototype?.set?.call(input, value);
}

async function typeChars(input: HTMLInputElement, text: string) {
  input.focus();
  let built = input.value;
  for (const char of text) {
    built += char;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: char, bubbles: true }));
      setNativeValue(input, built);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, data: char, inputType: "insertText" }),
      );
      input.dispatchEvent(new KeyboardEvent("keyup", { key: char, bubbles: true }));
    });
  }
}

async function tabTo(from: HTMLInputElement, to: HTMLElement) {
  await act(async () => {
    from.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    from.blur();
    to.focus();
  });
}

const woodchop = {
  name: "Cable woodchop",
  sets: 4,
  reps: "8 / side",
  loadText: "2-3 RIR · Hips turn. Spine stays quiet.",
  restSeconds: 45,
  logMode: "load_reps",
};

const deadBug = {
  name: "Dead bug",
  sets: 4,
  reps: "8 / side",
  loadText: "2-3 RIR · Move slowly.",
  restSeconds: 30,
  logMode: "reps_only",
};

const suitcase = {
  name: "Suitcase carry",
  sets: 4,
  reps: "20 m / side",
  loadText: "2-3 RIR · One side loaded.",
  restSeconds: 45,
  logMode: "load_timed",
};

describe("conditioning swap keeps the slot dose", () => {
  it("keeps Cable woodchop's planned dose when swapping to Band woodchop", () => {
    const next = sensiblePrescription(woodchop, "Band woodchop");
    expect(libraryExercise("Band woodchop")?.sets).toBe(3);
    expect(next).toMatchObject({
      name: "Band woodchop",
      sets: 4,
      reps: "8 / side",
      restSeconds: 45,
      logMode: "reps_only",
    });
    expect(rirFromLoadText(next?.loadText)).toBe("2-3 RIR");
    expect(
      loggerCardLine({
        sets: next!.sets,
        reps: next!.reps,
        loadText: next!.loadText,
        name: next!.name,
        logMode: next!.logMode,
      }),
    ).toBe("4 sets × 8 / side @ 2-3 RIR");
  });

  it("keeps Dead bug sets and rest when the replacement is a hold", () => {
    const next = sensiblePrescription(deadBug, "Bear plank hold");
    expect(libraryExercise("Bear plank hold")?.sets).toBe(3);
    expect(next).toMatchObject({
      name: "Bear plank hold",
      sets: 4,
      restSeconds: 30,
      logMode: "timed",
    });
    expect(next?.reps).toMatch(/30/);
    expect(next?.reps).not.toMatch(/8/);
    expect(rirFromLoadText(next?.loadText)).toBe("2-3 RIR");
    expect(
      loggerCardLine({
        sets: next!.sets,
        reps: next!.reps,
        loadText: next!.loadText,
        name: next!.name,
        logMode: next!.logMode,
      }),
    ).toMatch(/^4 holds × /);
  });

  it("keeps Suitcase carry distance and / side on a Front-rack carry swap", () => {
    const next = sensiblePrescription(suitcase, "Front-rack kettlebell carry");
    expect(libraryExercise("Front-rack kettlebell carry")?.reps).toMatch(/30/);
    expect(next).toMatchObject({
      name: "Front-rack kettlebell carry",
      sets: 4,
      reps: "20 m / side",
      restSeconds: 45,
    });
    expect(rirFromLoadText(next?.loadText)).toBe("2-3 RIR");
    expect(
      loggerCardLine({
        sets: next!.sets,
        reps: next!.reps,
        loadText: next!.loadText,
        name: next!.name,
        logMode: next!.logMode,
      }),
    ).toBe("4 × 20 m / side @ 2-3 RIR");
  });
});

describe("Preview Start Now conditioning swaps", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("keeps the Friday Conditioning slot dose after Start Now swaps", async () => {
    const user = await makeUser("conditioning-swap-dose@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const program = await getDemoProgram();
    const day = program.days.find((row) =>
      row.exercises.some((exercise) => exercise.name === "Cable woodchop"),
    );
    expect(day).toBeTruthy();
    const scaled = scaleProgramDay(day!, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
    });
    const chop = scaled.exercises.find((exercise) => exercise.name === "Cable woodchop");
    const bug = scaled.exercises.find((exercise) => exercise.name === "Dead bug");
    expect(chop?.sets).toBe(4);
    expect(bug?.sets).toBe(4);
    const session = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day!.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      scale: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    expect(session.sets.filter((set) => set.exerciseName === "Cable woodchop")).toHaveLength(4);
    const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);
    const swapped = await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: "Cable woodchop",
      currentName: "Cable woodchop",
      replacementName: "Band woodchop",
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      source: {
        sets: chop!.sets,
        reps: chop!.reps,
        loadText: chop!.loadText,
        restSeconds: chop!.restSeconds,
        logMode: chop!.logMode,
        notes: chop!.notes,
      },
    });
    expect(swapped.prescription).toMatchObject({
      name: "Band woodchop",
      sets: 4,
      reps: chop!.reps,
      restSeconds: chop!.restSeconds,
    });
    expect(rirFromLoadText(swapped.prescription.loadText)).toBe(rirFromLoadText(chop!.loadText));
    expect(swapped.sets?.filter((set) => set.exerciseName === "Band woodchop")).toHaveLength(4);

    const plank = await applyExerciseSwap({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      originalName: "Dead bug",
      currentName: "Dead bug",
      replacementName: "Bear plank hold",
      scope: "session",
      workoutSessionId: session.id,
      blockKey,
      source: {
        sets: bug!.sets,
        reps: bug!.reps,
        loadText: bug!.loadText,
        restSeconds: bug!.restSeconds,
        logMode: bug!.logMode,
        notes: bug!.notes,
      },
    });
    expect(plank.prescription.sets).toBe(4);
    expect(plank.prescription.restSeconds).toBe(bug!.restSeconds);
    expect(plank.sets?.filter((set) => set.exerciseName === "Bear plank hold")).toHaveLength(4);
  });
});

describe("Remove then Undo restores the card immediately", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("puts prescription, rest, and coaching back without waiting for reload", async () => {
    const user = await makeUser("remove-undo-plan@example.com");
    const program = await getDemoProgram();
    const day = program.days.find((row) =>
      row.exercises.some((exercise) => exercise.name === "Dead bug"),
    );
    expect(day).toBeTruthy();
    const scaled = scaleProgramDay(day!, {
      band: "intermediate",
      programSlug: DEMO_PROGRAM_SLUG,
      weightAccess: "gym",
    });
    const bug = scaled.exercises.find((exercise) => exercise.name === "Dead bug")!;
    expect(bug.sets).toBe(4);
    expect(bug.restSeconds).toBe(30);
    expect(bug.notes.length).toBeGreaterThan(0);
    const session = await startWorkoutFromDay({
      userId: user.id,
      programDayId: day!.id,
      preferredUnits: "lb",
      timeZone: APP_TIMEZONE,
      scale: { experienceLevel: "intermediate", weightAccess: "gym" },
    });
    const blockKey = trainingBlockKey(new Date(), APP_TIMEZONE);
    const removed = await removeSessionExercise({
      userId: user.id,
      programSlug: DEMO_PROGRAM_SLUG,
      dayNumber: day!.dayNumber,
      programDayId: day!.id,
      originalName: "Dead bug",
      exerciseName: "Dead bug",
      workoutSessionId: session.id,
      blockKey,
    });
    const omitted = omitRemovedSlots(
      scaled.exercises,
      scaled.exercises,
      [{ originalName: "Dead bug", exerciseName: "Dead bug", workoutSessionId: session.id }],
      { sessionId: session.id },
    );
    expect(omitted.shown.some((row) => row.name === "Dead bug")).toBe(false);

    const bare = loggerPlanForCard({
      planned: omitted.shown.find((row) => row.name === "Dead bug") ?? null,
      overlay: null,
      added: null,
    });
    expect(bare).toBeNull();
    expect(DEFAULT_SET_REST_SECONDS).toBe(45);
    expect(modeHint("reps_only", "Dead bug")).toBe("Bodyweight — log reps only. No lbs.");

    const restored = await undoExerciseRemoval({
      userId: user.id,
      removalId: removed.id,
    });
    expect(restored.sets?.filter((set) => set.exerciseName === "Dead bug")).toHaveLength(4);

    const overlay = overlayFromRemovedPlan({
      name: bug.name,
      sets: bug.sets,
      reps: bug.reps,
      loadText: bug.loadText,
      restSeconds: bug.restSeconds,
      logMode: bug.logMode,
      notes: bug.notes,
    });
    const card = loggerPlanForCard({
      planned: omitted.shown.find((row) => row.name === "Dead bug") ?? null,
      overlay,
      added: null,
    });
    expect(card).toMatchObject({
      sets: 4,
      reps: bug.reps,
      restSeconds: 30,
      notes: bug.notes,
    });
    expect(
      loggerCardLine({
        sets: card!.sets,
        reps: card!.reps,
        loadText: card!.loadText,
        name: "Dead bug",
        logMode: card!.logMode,
      }),
    ).toBe(`4 sets × ${bug.reps} @ ${rirFromLoadText(bug.loadText)}`);
    expect(card?.notes).not.toBe("");
    expect(card?.restSeconds).not.toBe(DEFAULT_SET_REST_SECONDS);

    const menu = read("src/components/training/ExerciseCardMenu.tsx");
    const form = read("src/components/training/WorkoutLogForm.tsx");
    expect(menu).toContain("onRestored?.(currentName, removedPlan)");
    expect(form).toContain("overlayFromRemovedPlan");
    expect(form).toContain("onRestored=");
  });
});

describe("Tab out of logger fields does not check the set", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
  });

  it("leaves the checkbox off and does not start rest after typing reps and tabbing", async () => {
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(createElement(LoadRepsEntry));
    });
    const reps = mount.querySelector<HTMLInputElement>('[data-testid="logger-reps"]');
    const lbs = mount.querySelector<HTMLInputElement>('[data-testid="logger-lbs"]');
    const done = mount.querySelector<HTMLInputElement>('[data-testid="logger-done"]');
    if (!reps || !lbs || !done) throw new Error("logger fields did not render");

    await typeChars(reps, "6");
    const typed = withLoggedEntry({
      exerciseName: "Kettlebell swing",
      reps: 6,
      loadValue: null,
      loadUnit: "lb",
      logMode: "load_reps",
      durationSeconds: null,
      completed: false,
      skipped: false,
    });
    expect(typed.completed).toBe(false);
    expect(
      restToStartAfterCheck({
        wasCompleted: false,
        nowCompleted: typed.completed,
        exerciseName: "Kettlebell swing",
        restSeconds: 60,
        nowMs: 1_000,
      }),
    ).toBeNull();

    await tabTo(reps, lbs);
    expect(reps.value).toBe("6");
    expect(document.activeElement).toBe(lbs);
    expect(done.checked).toBe(false);

    await typeChars(lbs, "24");
    const lbsField = mount.querySelector<HTMLInputElement>('[data-testid="logger-lbs"]');
    await tabTo(lbsField!, done);
    expect(done.checked).toBe(false);
    expect(mount.querySelector('[data-testid="logger-committed"]')?.textContent).toBe("6|24|0");

    const form = read("src/components/training/WorkoutLogForm.tsx");
    expect(form).toContain("withLoggedEntry(merged)");
    expect(form).not.toContain("withEntryTick(merged)");
    expect(form).toContain("markDone(set.id, name, restSeconds, event.target.checked)");
  });
});
