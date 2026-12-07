import { describe, expect, it } from "vitest";
import {
  emptyCheckConfirmCopy,
  isEmptyCheckedSet,
  prepareSetsForPersist,
  setCountsForTotals,
  setIsTicked,
  withEntryTick,
} from "@/lib/logged-work";
import { prescriptionSlotKey } from "@/lib/prescription-slot";
import { summarizePeriod } from "@/lib/report-history";
import { sessionProgress } from "@/lib/session-progress";
import { sessionSetCount } from "@/lib/share-card";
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
