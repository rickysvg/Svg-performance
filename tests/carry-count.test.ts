import { describe, expect, it } from "vitest";
import {
  doneScreenDecision,
  emptyCheckConfirmCopy,
  isEmptyCheckedSet,
  prepareSetsForPersist,
  setCountsForTotals,
  setIsTicked,
  withEntryTick,
} from "@/lib/logged-work";
import { prescriptionSlotKey } from "@/lib/prescription-slot";
import { buildPeriodReport, summarizePeriod, type ReportHistory, type ReportSession } from "@/lib/report-history";
import { sessionProgress } from "@/lib/session-progress";
import { sessionSetCount } from "@/lib/share-card";
import { zonedCivilToUtc } from "@/lib/timezone";
import { workoutCompleteTiles } from "@/lib/workout-complete";

const key = prescriptionSlotKey({
  exerciseName: "Farmer carry",
  reps: "30 m",
  programSlug: "demo-strength-base",
  dayNumber: 1,
});

function carry(patch: { reps?: number | null; loadValue?: number | null; durationSeconds?: number | null; completed?: boolean }) {
  return {
    exerciseName: "Farmer carry",
    setNumber: 1,
    reps: patch.reps ?? null,
    loadValue: patch.loadValue ?? null,
    loadUnit: "lb" as const,
    logMode: "load_timed" as const,
    durationSeconds: patch.durationSeconds ?? null,
    completed: patch.completed ?? false,
    skipped: false,
    prescriptionKey: key,
  };
}

describe("carry sets count without weight", () => {
  it("counts 30 m alone, and seconds alone, and not weight alone", () => {
    const meters = withEntryTick(carry({ reps: 30 }));
    expect(meters.completed).toBe(true);
    expect(setIsTicked(meters)).toBe(true);
    expect(setCountsForTotals(meters, "complete")).toBe(true);

    const timed = withEntryTick(carry({ durationSeconds: 40 }));
    expect(timed.completed).toBe(true);
    expect(setIsTicked(timed)).toBe(true);
    expect(setCountsForTotals(timed, "complete")).toBe(true);

    const weightOnly = carry({ loadValue: 50, completed: true });
    expect(setIsTicked(weightOnly)).toBe(false);
    expect(setCountsForTotals(weightOnly, "complete")).toBe(false);

    const zercherReps = {
      exerciseName: "Zercher carry",
      reps: 8,
      loadValue: null,
      logMode: "load_timed" as const,
      durationSeconds: null,
      completed: true,
    };
    expect(setCountsForTotals(zercherReps, "complete")).toBe(false);
  });

  it("uses the same set total on the header, the Sets tile, and the report", () => {
    const lifts = Array.from({ length: 22 }, (_, index) => ({
      exerciseName: "Goblet squat",
      setNumber: index + 1,
      reps: 5,
      loadValue: 100,
      loadUnit: "lb" as const,
      logMode: "load_reps" as const,
      durationSeconds: null,
      completed: true,
      skipped: false,
      prescriptionKey: "",
    }));
    const carries = Array.from({ length: 6 }, (_, index) => ({
      ...withEntryTick(carry({ reps: 30 })),
      setNumber: index + 1,
    }));
    const sets = [...lifts, ...carries];
    const when = new Date("2026-12-07T18:00:00Z");
    const progress = sessionProgress({
      status: "complete",
      plannedSetCount: 28,
      programDayId: "day",
      sets,
      programDay: {
        exercises: [
          { name: "Goblet squat", sets: 22 },
          { name: "Farmer carry", sets: 6 },
        ],
      },
    });
    expect(progress.text).toBe("28/28 sets · Done");
    expect(progress.rows.find((row) => row.name === "Farmer carry")).toMatchObject({
      ticked: 6,
      planned: 6,
      state: "complete",
    });
    expect(sessionSetCount(sets, "complete")).toBe(28);
    const tiles = workoutCompleteTiles({
      session: {
        title: "Lift 1",
        status: "complete",
        performedAt: when,
        createdAt: when,
        updatedAt: when,
        elapsedSeconds: 60,
        sets,
      },
      displayUnit: "lb",
      newPrCount: 0,
    });
    expect(tiles.find((tile) => tile.label === "Sets")?.value).toBe("28");
    const report = summarizePeriod({
      sessions: [
        {
          id: "s",
          performedAt: when,
          createdAt: when,
          updatedAt: when,
          status: "complete",
          title: "Lift 1",
          difficultyRating: "",
          sessionRpe: null,
          elapsedSeconds: 60,
          backfilled: false,
          sets,
        },
      ],
      outside: [],
      focus: "all",
      displayUnit: "lb",
    });
    expect(report.sets).toBe(28);
  });

  it("counts distance-only carries on the week and month reports, with or without the carry name", () => {
    const lifts = Array.from({ length: 26 }, (_, index) => ({
      exerciseName: "Goblet squat",
      setNumber: index + 1,
      reps: 5,
      loadValue: 100,
      loadUnit: "lb" as const,
      logMode: "load_reps" as const,
      durationSeconds: null,
      completed: true,
      skipped: false,
      prescriptionKey: "",
    }));
    const named = Array.from({ length: 4 }, (_, index) => ({
      ...withEntryTick(carry({ reps: 30 })),
      setNumber: index + 1,
    }));
    const unnamed = Array.from({ length: 2 }, (_, index) => ({
      exerciseName: "Suitcase march",
      setNumber: index + 1,
      reps: 30,
      loadValue: null,
      loadUnit: "lb" as const,
      logMode: "load_timed" as const,
      durationSeconds: null,
      completed: true,
      skipped: false,
      prescriptionKey: "demo:1|suitcase march::20sec/side",
    }));
    const sets = [...lifts, ...named, ...unnamed];
    expect(setIsTicked(unnamed[0]!)).toBe(true);
    expect(setCountsForTotals(unnamed[0]!, "complete")).toBe(true);
    const when = new Date("2026-12-07T18:00:00Z");
    const progress = sessionProgress({
      status: "complete",
      plannedSetCount: 32,
      programDayId: "day",
      sets,
    });
    expect(progress.text).toBe("32/32 sets · Done");
    expect(sessionSetCount(sets, "complete")).toBe(32);
    const tiles = workoutCompleteTiles({
      session: {
        title: "Lift 1",
        status: "complete",
        performedAt: when,
        createdAt: when,
        updatedAt: when,
        elapsedSeconds: 60,
        sets,
      },
      displayUnit: "lb",
      newPrCount: 0,
    });
    expect(tiles.find((tile) => tile.label === "Sets")?.value).toBe("32");
    const reportSets = (kind: "week" | "month", key: string) => {
      const model = buildPeriodReport(reportHistory(when, sets), kind, key, null, "all");
      return model?.cards.find((card) => card.id === "sets")?.value;
    };
    expect(summarizePeriod({
      sessions: [reportSession(when, sets)],
      outside: [],
      focus: "all",
      displayUnit: "lb",
    }).sets).toBe(32);
    expect(reportSets("week", "2026-12-07")).toBe("32");
    expect(reportSets("month", "2026-12")).toBe("32");
  });

  it("counts confirmed empty carry checks on the week and month reports", () => {
    const lifts = Array.from({ length: 26 }, (_, index) => ({
      exerciseName: "Goblet squat",
      setNumber: index + 1,
      reps: 5,
      loadValue: 100,
      loadUnit: "lb" as const,
      logMode: "load_reps" as const,
      durationSeconds: null,
      completed: true,
      skipped: false,
      prescriptionKey: "",
    }));
    const emptyCarries = Array.from({ length: 6 }, (_, index) => ({
      ...carry({ completed: true }),
      setNumber: index + 1,
    }));
    const sets = [...lifts, ...emptyCarries];
    expect(setIsTicked(emptyCarries[0]!)).toBe(true);
    expect(setCountsForTotals(emptyCarries[0]!, "complete")).toBe(true);
    const when = new Date("2026-12-07T18:00:00Z");
    expect(sessionProgress({
      status: "complete",
      plannedSetCount: 32,
      programDayId: "day",
      sets,
    }).text).toBe("32/32 sets · Done");
    expect(sessionSetCount(sets, "complete")).toBe(32);
    expect(summarizePeriod({
      sessions: [reportSession(when, sets)],
      outside: [],
      focus: "all",
      displayUnit: "lb",
    }).sets).toBe(32);
    const week = buildPeriodReport(reportHistory(when, sets), "week", "2026-12-07", null, "all");
    const month = buildPeriodReport(reportHistory(when, sets), "month", "2026-12", null, "all");
    expect(week?.cards.find((card) => card.id === "sets")?.value).toBe("32");
    expect(month?.cards.find((card) => card.id === "sets")?.value).toBe("32");
  });
});

function reportSession(
  when: Date,
  sets: ReportSession["sets"],
): ReportSession {
  return {
    id: "s",
    performedAt: when,
    createdAt: when,
    updatedAt: when,
    status: "complete",
    title: "Lift 1",
    difficultyRating: "",
    sessionRpe: null,
    elapsedSeconds: 60,
    backfilled: false,
    sets,
  };
}

function reportHistory(when: Date, sets: ReportSession["sets"]): ReportHistory {
  return {
    userId: "user-1",
    timeZone: "UTC",
    displayUnit: "lb",
    prefs: {
      primaryFocus: null,
      weeklyAvailability: [],
      sessionsPerWeek: null,
      trainingFocus: null,
      liftDaysPerWeek: null,
      experienceLevel: null,
      email: null,
      outsideTraining: [],
    },
    sessions: [reportSession(when, sets)],
    outside: [],
    now: zonedCivilToUtc(2026, 12, 7, "UTC"),
  };
}

describe("finish screen after an empty-set confirm", () => {
  it("opens the recap for a confirmed finish and sends a draft back to the logger", () => {
    expect(doneScreenDecision(null)).toBe("missing");
    expect(doneScreenDecision({ status: "draft", sets: [] })).toBe("open-logger");
    expect(doneScreenDecision({ status: "partial", sets: [] })).toBe("empty-partial");
    expect(
      doneScreenDecision({
        status: "complete",
        sets: [{ exerciseName: "Farmer carry", completed: true, reps: null, loadValue: null, durationSeconds: null }],
      }),
    ).toBe("finish");
    expect(
      doneScreenDecision({
        status: "complete",
        sets: [{ exerciseName: "Goblet squat", completed: false, reps: null, loadValue: null }],
      }),
    ).toBe("open-logger");
  });
});

describe("checked sets with no numbers", () => {
  it("asks before saving them, then keeps them done with empty boxes", () => {
    expect(emptyCheckConfirmCopy(6)).toBe("6 checked sets have no numbers. Save them as done?");
    expect(emptyCheckConfirmCopy(1)).toBe("1 checked set has no numbers. Save it as done?");
    const empty = {
      exerciseName: "Goblet squat",
      setNumber: 1,
      reps: null,
      loadValue: null,
      loadUnit: "lb" as const,
      logMode: "load_reps" as const,
      durationSeconds: null,
      completed: true,
      skipped: false,
      notes: "",
      prescriptionKey: "demo:1|goblet squat::8",
      rir: "",
    };
    expect(isEmptyCheckedSet(empty)).toBe(true);
    const kept = prepareSetsForPersist([empty], "complete", { keepEmptyCompleted: true });
    expect(kept).toEqual([expect.objectContaining({ completed: true, reps: null, loadValue: null })]);
    expect(setIsTicked(kept[0]!)).toBe(true);
    expect(setCountsForTotals(kept[0]!, "complete")).toBe(true);
    expect(prepareSetsForPersist([empty], "complete")).toEqual([]);
  });
});
