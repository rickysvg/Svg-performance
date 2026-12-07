import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { plannedSetLine } from "@/lib/exercise-log-mode";
import { readinessSuggestion } from "@/lib/readiness";
import {
  applyMoreIntensity,
  intensityWeekPaused,
  moreIntensityOn,
  moreIntensitySuggestion,
  moreIntensityVisible,
  writtenRepsFromKey,
  type IntensityExercise,
  type IntensitySession,
} from "@/lib/more-intensity";
import { logsFromSessions, toIntensitySession } from "@/lib/more-intensity-plan";
import { estimateSessionMinutes } from "@/lib/exercise-media";
import { encodeWeekNotes, type WeekDose } from "@/lib/v2-lifts";
import { scaleProgramDay } from "@/lib/training-scale";
import { prisma } from "@/lib/prisma";
import {
  dismissMoreIntensityNoteForUser,
  getProfileForUser,
  setMoreIntensityForUser,
  updateProfileForUser,
} from "@/lib/profile";
import { makeUser, resetDatabase } from "./helpers";

function lift(partial: Partial<IntensityExercise> & Pick<IntensityExercise, "name">): IntensityExercise {
  return {
    sets: 4,
    reps: "5",
    loadText: "2-3 RIR · ~78% of a 5-rep max · Move the bar fast.",
    restSeconds: 90,
    logMode: "load_reps",
    planSlot: "strength",
    planMain: true,
    ...partial,
  };
}

const profileSave = {
  displayName: "Ada",
  equipment: [] as string[],
  weeklyAvailability: ["Monday"],
  hoursPerWeek: null,
  preferredUnits: "lb",
  claimsGymMembership: false,
  foodPreferences: "",
  allergies: "",
};

function beatSession(
  id: string,
  rating: string,
  exerciseName: string,
  reps: number,
  writtenReps: number,
): IntensitySession {
  return {
    id,
    status: "complete",
    difficultyRating: rating,
    sets: [
      {
        exerciseName,
        reps,
        loadLb: 185,
        writtenReps,
        writtenLoadLb: null,
      },
    ],
  };
}

describe("More intensity visibility", () => {
  it("shows for Advanced or Pro and hides Beginner and Intermediate", () => {
    expect(moreIntensityVisible({ experienceLevel: "advanced", competitionStatus: "none" })).toBe(true);
    expect(moreIntensityVisible({ experienceLevel: "advanced", competitionStatus: "amateur" })).toBe(true);
    expect(moreIntensityVisible({ experienceLevel: "beginner", competitionStatus: "pro" })).toBe(true);
    expect(moreIntensityVisible({ experienceLevel: "intermediate", competitionStatus: "pro" })).toBe(true);
    expect(moreIntensityVisible({ experienceLevel: "beginner", competitionStatus: "none" })).toBe(false);
    expect(moreIntensityVisible({ experienceLevel: "beginner", competitionStatus: "amateur" })).toBe(false);
    expect(moreIntensityVisible({ experienceLevel: "intermediate", competitionStatus: "amateur" })).toBe(false);
    expect(moreIntensityVisible({ experienceLevel: "intermediate", competitionStatus: "" })).toBe(false);
    expect(moreIntensityOn({ moreIntensity: true, experienceLevel: "beginner", competitionStatus: "none" })).toBe(
      false,
    );
    expect(moreIntensityOn({ moreIntensity: false, experienceLevel: "advanced" })).toBe(false);
    expect(moreIntensityOn({ moreIntensity: true, experienceLevel: "intermediate", competitionStatus: "pro" })).toBe(
      true,
    );
  });
});

describe("More intensity targets", () => {
  it("leaves the plan untouched when the toggle is off", () => {
    const rows = [lift({ name: "Trap-bar deadlift" })];
    expect(applyMoreIntensity(rows, { enabled: false, weekIndex: 1, logs: [{ name: "Trap-bar deadlift", reps: 8, loadLb: 225 }] })).toBe(
      rows,
    );
  });

  it("keeps fight week, deload, and test weeks as written", () => {
    const rows = [lift({ name: "Trap-bar deadlift" })];
    expect(intensityWeekPaused({ weekIndex: 3, campPhase: null })).toBe(true);
    expect(intensityWeekPaused({ weekIndex: 0, campPhase: null })).toBe(true);
    expect(intensityWeekPaused({ weekIndex: 8, campPhase: "build" })).toBe(true);
    expect(intensityWeekPaused({ weekIndex: 1, campPhase: "taper" })).toBe(true);
    expect(intensityWeekPaused({ weekIndex: 1, campPhase: "build" })).toBe(false);
    expect(applyMoreIntensity(rows, { enabled: true, weekIndex: 3, logs: [] })).toBe(rows);
    expect(applyMoreIntensity(rows, { enabled: true, weekIndex: 0, logs: [] })).toBe(rows);
    expect(applyMoreIntensity(rows, { enabled: true, weekIndex: 1, campPhase: "taper", logs: [] })).toBe(rows);
  });

  it("raises a 5- or 8-rep percent and tightens RIR when there are no logs", () => {
    const main = lift({ name: "Trap-bar deadlift" });
    const eight = lift({
      name: "Dumbbell bench press",
      planMain: false,
      reps: "8",
      sets: 3,
      restSeconds: 60,
      loadText: "2-3 RIR · ~70% of an 8-rep max · Press up and in.",
    });
    const six = lift({
      name: "Landmine press",
      reps: "6 / side",
      loadText: "2-3 RIR · ~80% of a 6-rep max · Reach through.",
    });
    const lightDay = lift({
      name: "Single-leg RDL",
      planLift3: true,
      reps: "6 / side",
      loadText: "3 RIR · ~70% of an 8-rep max · Stay at the RIR on the line.",
    });
    const before = [main, eight, six, lightDay].map((row) => row.loadText);
    const result = applyMoreIntensity([main, eight, six, lightDay], {
      enabled: true,
      weekIndex: 1,
      sessionLengthMin: 30,
      logs: [],
    });

    expect(main.loadText).toBe(before[0]);
    expect(result.map((row) => row.name)).toEqual([
      "Trap-bar deadlift",
      "Dumbbell bench press",
      "Landmine press",
      "Single-leg RDL",
    ]);
    expect(result.map((row) => row.reps)).toEqual(["5", "8", "6 / side", "6 / side"]);
    expect(result[0]?.loadText).toMatch(/1-2 RIR/);
    expect(result[0]?.loadText).toMatch(/~81% of a 5-rep max/);
    expect(result[0]?.loadText).not.toMatch(/Optional/);
    expect(result[1]?.loadText).toMatch(/~73% of an 8-rep max/);
    expect(result[1]?.loadText).toMatch(/Last set heavier|Extra last set/);
    expect(result[2]?.loadText).toMatch(/~80% of a 6-rep max/);
    expect(result[2]?.loadText).toMatch(/1-2 RIR/);
    expect(result[3]?.loadText).toMatch(/2 RIR/);
    expect(result[3]?.loadText).not.toMatch(/\b0 RIR\b|\b0-1 RIR\b/);
  });

  it("uses recent logs for heavier main-lift targets and a larger belt step", () => {
    const bar = lift({ name: "Trap-bar deadlift", reps: "5" });
    const opener = lift({ name: "Goblet squat", reps: "5", loadText: "2-3 RIR · ~78% of a 5-rep max · Sit tall." });
    const belt = lift({
      name: "Pull-up",
      planMain: false,
      reps: "6",
      sets: 3,
      restSeconds: 60,
      loadText: "2-3 RIR · ~70% of an 8-rep max · Chest to the bar.",
    });
    const result = applyMoreIntensity([bar, opener, belt], {
      enabled: true,
      weekIndex: 1,
      sessionLengthMin: 60,
      logs: [
        { name: "Trap-bar deadlift", reps: 8, loadLb: 200 },
        { name: "Goblet squat", reps: 5, loadLb: 100 },
        { name: "Pull-up", reps: 6, loadLb: 20 },
      ],
    });

    expect(result.map((row) => row.name)).toEqual(["Trap-bar deadlift", "Goblet squat", "Pull-up"]);
    expect(result.map((row) => row.reps)).toEqual(["5", "5", "6"]);
    expect(result[0]?.sets).toBe(4);
    expect(result[0]?.loadText).toMatch(/~205 lb/);
    expect(result[0]?.loadText).not.toMatch(/~200 lb/);
    expect(result[0]?.loadText).toMatch(/Optional top set/);
    expect(result[1]?.loadText).toMatch(/~105 lb/);
    expect(result[1]?.loadText).toMatch(/Optional higher-rep opener/);
    expect(result[2]?.loadText).toMatch(/~30 lb added/);
    expect(result[2]?.loadText).not.toMatch(/~25 lb/);
  });

  it("keeps power fast and does not add exercises", () => {
    const power = lift({
      name: "Squat jump",
      planSlot: "power",
      planMain: false,
      reps: "3",
      loadText: "3-5 RIR · Crisp reps. Stop when the landing gets loud.",
    });
    const french = lift({
      name: "Trap-bar jump",
      planSlot: "french",
      planMain: false,
      reps: "3",
      loadText: "3-5 RIR · ~30% of a 5-rep max · Speed, not a grind.",
    });
    const result = applyMoreIntensity([power, french], {
      enabled: true,
      weekIndex: 1,
      logs: [{ name: "Squat jump", reps: 6, loadLb: 40 }],
    });
    expect(result[0]).toBe(power);
    expect(result[1]).toBe(french);
    expect(result).toHaveLength(2);
  });

  it("adds one accessory set only when the estimate still fits, and caps the day at 60", () => {
    const packed = lift({
      name: "Face pull",
      planMain: false,
      sets: 8,
      reps: "12",
      restSeconds: 180,
      loadText: "2-3 RIR · Pull to the face.",
    });
    const held = applyMoreIntensity([packed], {
      enabled: true,
      weekIndex: 1,
      sessionLengthMin: 30,
      logs: [],
    });
    expect(held[0]?.sets).toBe(8);
    expect(held[0]?.loadText).toMatch(/Last set heavier/);
    expect(held[0]?.loadText).not.toMatch(/Extra last set/);
    expect(estimateSessionMinutes(held)).toBeLessThanOrEqual(60);

    const short = lift({
      name: "Face pull",
      planMain: false,
      sets: 2,
      reps: "12",
      restSeconds: 30,
      loadText: "2-3 RIR · Pull to the face.",
    });
    const added = applyMoreIntensity([short], {
      enabled: true,
      weekIndex: 1,
      sessionLengthMin: 45,
      logs: [{ name: "Face pull", reps: 12, loadLb: 40 }],
    });
    expect(added[0]?.sets).toBe(3);
    expect(added[0]?.reps).toBe("12");
    expect(added[0]?.loadText).toMatch(/Extra last set ~45 lb/);
    expect(estimateSessionMinutes(added)).toBeLessThanOrEqual(45);

    const longBudget = applyMoreIntensity(
      [lift({ name: "Farmer carry", planSlot: "density", planMain: false, sets: 10, restSeconds: 300, reps: "30 m", loadText: "2-3 RIR · Heavy." })],
      { enabled: true, weekIndex: 1, sessionLengthMin: 90, logs: [] },
    );
    expect(estimateSessionMinutes(longBudget)).toBeLessThanOrEqual(60);
    expect(longBudget[0]?.sets).toBe(10);
  });

  it("keeps the week 1–3 wave reps and the same exercise names on the scaled plan", () => {
    const wave: [WeekDose, WeekDose, WeekDose] = [
      { sets: 4, reps: "5", loadText: "2-3 RIR · ~78% of a 5-rep max · Move the bar fast.", restSeconds: 90 },
      { sets: 4, reps: "4", loadText: "1-2 RIR · ~83% of a 5-rep max · Move the bar fast.", restSeconds: 90 },
      { sets: 4, reps: "3", loadText: "0-1 RIR · ~88% of a 5-rep max · Move the bar fast.", restSeconds: 90 },
    ];
    const powerWave: [WeekDose, WeekDose, WeekDose] = [
      { sets: 4, reps: "3", loadText: "3-5 RIR · Crisp reps.", restSeconds: 60 },
      { sets: 4, reps: "3", loadText: "3-5 RIR · Crisp reps.", restSeconds: 60 },
      { sets: 4, reps: "3", loadText: "3-5 RIR · Crisp reps.", restSeconds: 60 },
    ];
    const day = {
      dayNumber: 1,
      focus: "Lower strength",
      title: "Lift 1",
      exercises: [
        {
          name: "Squat jump",
          sets: 4,
          reps: "3",
          loadText: powerWave[0].loadText,
          restSeconds: 60,
          notes: encodeWeekNotes("Power.", powerWave, { slot: "power" }),
        },
        {
          name: "Trap-bar deadlift",
          sets: 4,
          reps: "5",
          loadText: wave[0].loadText,
          restSeconds: 90,
          notes: encodeWeekNotes("Main lift. Week 3 is the heavy week.", wave, { slot: "strength", main: true }),
        },
      ],
    };
    const build = (weekIndex: number, enabled: boolean) =>
      scaleProgramDay(day, {
        band: "advanced",
        programSlug: "strength",
        weekIndex,
        moreIntensity: { enabled, sessionLengthMin: 60, logs: [] },
      });

    const weekTwo = build(1, true);
    const weekThree = build(2, true);
    const deload = build(3, true);
    const plainDeload = build(3, false);
    expect(weekTwo.exercises.map((row) => row.name)).toEqual(["Squat jump", "Trap-bar deadlift"]);
    expect(weekTwo.exercises.map((row) => row.reps)).toEqual(["3", "4"]);
    expect(weekTwo.exercises[1]?.loadText).toMatch(/~86% of a 5-rep max/);
    expect(weekTwo.exercises[0]?.loadText).toBe(build(1, false).exercises[0]?.loadText);
    expect(weekThree.exercises[1]?.reps).toBe("3");
    expect(weekThree.exercises[1]?.loadText).toMatch(/0-1 RIR/);
    expect(weekThree.exercises[1]?.loadText).toMatch(/~91% of a 5-rep max/);
    expect(deload.exercises.map((row) => row.loadText)).toEqual(plainDeload.exercises.map((row) => row.loadText));
    expect(deload.exercises.map((row) => row.reps)).toEqual(plainDeload.exercises.map((row) => row.reps));
  });

  it("prints the heavier target on the plan line", () => {
    expect(
      plannedSetLine({
        sets: 4,
        reps: "5",
        restSeconds: 90,
        logMode: "load_reps",
        name: "Trap-bar deadlift",
        loadText: "1-2 RIR · ~205 lb · Move the bar fast. · Optional top set: one heavier set if the working sets stay fast.",
      }),
    ).toBe("4 sets × 5 @ 1-2 RIR (~205 lb), 90s rest between sets · Optional top set");
    expect(
      plannedSetLine({
        sets: 4,
        reps: "5",
        restSeconds: 90,
        logMode: "load_reps",
        name: "Goblet squat",
        loadText: "0-2 RIR · ~80% of a 5-rep max · Own the bottom.",
      }),
    ).toBe("4 sets × 5 @ 0-2 RIR (~80% of a 5-rep max), 90s rest between sets");
  });
});

describe("More intensity suggestion", () => {
  const ready = {
    enabled: false,
    eligible: true,
    dismissed: false,
    readinessNote: null as string | null,
  };

  it("offers the toggle after the same lift beats the written reps on two completed sessions", () => {
    const sessions = [
      beatSession("newer", "just_right", "Trap-bar deadlift", 6, 5),
      beatSession("older", "too_easy", "Trap-bar deadlift", 7, 5),
    ];
    expect(moreIntensitySuggestion({ ...ready, sessions })).toEqual({ show: true });
    expect(moreIntensitySuggestion({ ...ready, sessions: [sessions[0]!] })).toEqual({ show: false });
    expect(
      moreIntensitySuggestion({
        ...ready,
        sessions: [
          beatSession("a", "just_right", "Trap-bar deadlift", 6, 5),
          beatSession("b", "just_right", "Goblet squat", 8, 5),
        ],
      }),
    ).toEqual({ show: false });
  });

  it("counts a heavier logged load against a written pound target", () => {
    const session = (id: string, loadLb: number): IntensitySession => ({
      id,
      status: "complete",
      difficultyRating: "just_right",
      sets: [
        {
          exerciseName: "Trap-bar deadlift",
          reps: 5,
          loadLb,
          writtenReps: 5,
          writtenLoadLb: 185,
        },
      ],
    });
    expect(moreIntensitySuggestion({ ...ready, sessions: [session("a", 190), session("b", 195)] })).toEqual({
      show: true,
    });
    expect(moreIntensitySuggestion({ ...ready, sessions: [session("a", 185), session("b", 180)] })).toEqual({
      show: false,
    });
  });

  it("stays quiet after a hard session, a go-lighter note, or when the toggle is already on", () => {
    const sessions = [
      beatSession("newer", "hard", "Trap-bar deadlift", 6, 5),
      beatSession("older", "too_easy", "Trap-bar deadlift", 7, 5),
    ];
    expect(moreIntensitySuggestion({ ...ready, sessions })).toEqual({ show: false });
    expect(
      moreIntensitySuggestion({
        ...ready,
        sessions: [beatSession("newer", "very_hard", "Trap-bar deadlift", 6, 5), sessions[1]!],
      }),
    ).toEqual({ show: false });
    expect(
      moreIntensitySuggestion({
        ...ready,
        sessions: [beatSession("newer", "just_right", "Trap-bar deadlift", 6, 5), sessions[1]!],
        readinessNote: readinessSuggestion({ sleep: 1, soreness: 1, energy: 1 }),
      }),
    ).toEqual({ show: false });
    expect(moreIntensitySuggestion({ ...ready, enabled: true, sessions })).toEqual({ show: false });
    expect(moreIntensitySuggestion({ ...ready, dismissed: true, sessions: [beatSession("newer", "just_right", "Trap-bar deadlift", 6, 5), sessions[1]!] })).toEqual({
      show: false,
    });
    expect(moreIntensitySuggestion({ ...ready, eligible: false, sessions })).toEqual({ show: false });
    const offer = moreIntensitySuggestion({
      ...ready,
      sessions: [beatSession("newer", "just_right", "Trap-bar deadlift", 6, 5), sessions[1]!],
    });
    expect(offer).toEqual({ show: true });
    expect(offer).not.toHaveProperty("enabled");
  });

  it("reads the written reps off the prescription key and ignores an empty logger field", () => {
    expect(writtenRepsFromKey("strength:1|trap-bar deadlift::5")).toBe(5);
    expect(writtenRepsFromKey("demo:2|one-arm row::8/side")).toBe(8);
    const row = toIntensitySession({
      id: "s1",
      status: "complete",
      difficultyRating: "just_right",
      performedAt: new Date("2026-12-01T12:00:00.000Z"),
      sets: [
        {
          exerciseName: "Trap-bar deadlift",
          reps: null,
          loadValue: null,
          loadUnit: "lb",
          completed: true,
          skipped: false,
          prescriptionKey: "strength:1|trap-bar deadlift::5",
        },
        {
          exerciseName: "Trap-bar deadlift",
          reps: 6,
          loadValue: 100,
          loadUnit: "kg",
          completed: true,
          skipped: false,
          prescriptionKey: "strength:1|trap-bar deadlift::5",
        },
      ],
    });
    expect(row.sets[0]?.reps).toBeNull();
    expect(row.sets[1]?.writtenReps).toBe(5);
    expect(row.sets[1]?.loadLb).toBeGreaterThan(200);
    const logs = logsFromSessions([
      {
        id: "s1",
        status: "complete",
        difficultyRating: "",
        performedAt: new Date(),
        sets: [
          {
            exerciseName: "Trap-bar deadlift",
            reps: null,
            loadValue: 225,
            loadUnit: "lb",
            completed: true,
            skipped: false,
            prescriptionKey: "",
          },
        ],
      },
    ]);
    expect(logs).toEqual([]);
  });
});

describe("More intensity does not rewrite the logger or saved work", () => {
  it("leaves logger fields, Previous, and Same as last alone", () => {
    const logPage = readFileSync("src/app/(member)/training/log/[sessionId]/page.tsx", "utf8");
    const form = readFileSync("src/components/training/WorkoutLogForm.tsx", "utf8");
    const completion = readFileSync("src/lib/logger-sets.ts", "utf8");
    const workouts = readFileSync("src/lib/workouts.ts", "utf8");
    expect(logPage).not.toContain("more-intensity");
    expect(logPage).not.toContain("moreIntensity");
    expect(form).not.toContain("moreIntensity");
    expect(form).toContain("Same as last");
    expect(form).toContain('placeholder={pounds ?? "lbs"}');
    expect(form).toContain('value={set.reps ?? ""}');
    expect(completion).not.toContain("moreIntensity");
    expect(workouts).not.toContain("moreIntensity");
    const copy = `${readFileSync("src/lib/more-intensity.ts", "utf8")}\n${readFileSync("src/components/training/MoreIntensityOffer.tsx", "utf8")}`;
    expect(copy.toLowerCase()).not.toMatch(/\bbout\b/);
    expect(copy).not.toMatch(/\$\d|\bprice\b/i);
  });
});

describe("More intensity profile persistence", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("stays off until an eligible member turns it on, and does not rewrite a saved set", async () => {
    const user = await makeUser("intensity@example.com");
    const created = await getProfileForUser(user.id);
    expect(created?.moreIntensity).toBe(false);
    expect(created?.moreIntensityNoteDismissedAt).toBeNull();

    const blocked = await updateProfileForUser(user.id, {
      ...profileSave,
      experienceLevel: "intermediate",
      competitionStatus: "amateur",
      moreIntensity: true,
    });
    expect(blocked.moreIntensity).toBe(false);

    const enabled = await updateProfileForUser(user.id, {
      ...profileSave,
      experienceLevel: "advanced",
      competitionStatus: "none",
      moreIntensity: true,
      sessionLengthMin: 45,
    });
    expect(enabled.moreIntensity).toBe(true);
    expect(enabled.sessionLengthMin).toBe(45);

    const session = await prisma.workoutSession.create({
      data: {
        userId: user.id,
        title: "Lift",
        performedAt: new Date("2026-12-01T15:00:00.000Z"),
        status: "complete",
        sets: {
          create: [
            {
              exerciseName: "Trap-bar deadlift",
              setNumber: 1,
              sortOrder: 0,
              reps: 5,
              loadValue: 225,
              loadUnit: "lb",
            },
          ],
        },
      },
      include: { sets: true },
    });

    const restored = await updateProfileForUser(user.id, {
      ...profileSave,
      experienceLevel: "advanced",
      moreIntensity: false,
    });
    expect(restored.moreIntensity).toBe(false);
    const savedSet = await prisma.workoutSet.findUniqueOrThrow({ where: { id: session.sets[0]!.id } });
    expect(savedSet.reps).toBe(5);
    expect(savedSet.loadValue).toBe(225);

    await setMoreIntensityForUser(user.id, true);
    expect((await getProfileForUser(user.id))?.moreIntensity).toBe(true);
    const beginner = await updateProfileForUser(user.id, {
      ...profileSave,
      experienceLevel: "beginner",
      competitionStatus: "none",
      moreIntensity: true,
    });
    expect(beginner.moreIntensity).toBe(false);
    expect((await setMoreIntensityForUser(user.id, true)).moreIntensity).toBe(false);

    const pro = await updateProfileForUser(user.id, {
      ...profileSave,
      experienceLevel: "intermediate",
      competitionStatus: "pro",
      moreIntensity: true,
    });
    expect(pro.moreIntensity).toBe(true);
    const dismissed = await dismissMoreIntensityNoteForUser(user.id);
    expect(dismissed.moreIntensity).toBe(true);
    expect(dismissed.moreIntensityNoteDismissedAt).toBeTruthy();
  });
});
