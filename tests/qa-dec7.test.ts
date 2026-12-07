import { describe, expect, it } from "vitest";
import { chartAxis } from "@/lib/chart-axis";
import {
  punctuateSummarySentences,
  summaryDayLabel,
  templateDaySummary,
  withLoggedExerciseChips,
  type DaySummaryFacts,
} from "@/lib/coach/day-summary";
import { prescriptionSlotKey } from "@/lib/prescription-slot";
import { buildPeriodReport, monthKeyForWeek, type ReportHistory, type ReportSession } from "@/lib/report-history";
import { setCountsForTotals } from "@/lib/logged-work";
import { sessionSetCount } from "@/lib/share-card";
import { workoutCompleteTiles } from "@/lib/workout-complete";
import { zonedCivilToUtc } from "@/lib/timezone";

describe("Dec 7 summary and charts", () => {
  it("joins a coach sentence before Keep the pace honest", () => {
    expect(punctuateSummarySentences("Stay clean Keep the pace honest.")).toBe(
      "Stay clean. Keep the pace honest.",
    );
    expect(punctuateSummarySentences("the SVG Coach stays.")).toBe("the SVG Coach stays.");
  });

  it("counts a finished day from the edited dose and the logged names", () => {
    expect(summaryDayLabel(28, 28, true)).toBe("28/28 · done");
    expect(summaryDayLabel(28, 38, false)).toBe("28/38 · partial");
    const facts: DaySummaryFacts = {
      coachId: "skye",
      coachName: "Skye",
      coachingStyle: "Direct",
      weekday: "Monday",
      dayKind: "train",
      sessions: [
        {
          kind: "lift",
          title: "Strength",
          lines: ["Squat jump", "Broad jump", "Main lifts: 4 sets max. Accessories: 3 sets max."],
          cues: ["Squat jump.", "Broad jump.", "Main lifts stop at four sets. Accessories stop at three."],
        },
      ],
    };
    const next = withLoggedExerciseChips(facts, ["Goblet squat", "Box jump"]);
    const lift = next.sessions[0]!;
    expect(lift.lines.join(" ")).not.toMatch(/Squat jump|Broad jump/);
    expect(lift.lines.join(" ")).toMatch(/Goblet squat/);
    expect(lift.lines.join(" ")).toMatch(/Box jump/);
    expect(lift.lines.join(" ")).toMatch(/Main lifts/);
    const script = templateDaySummary(next);
    expect(script).not.toMatch(/Squat jump|Broad jump/);
    expect(script).toMatch(/Box jump/);
    expect(script).toMatch(/three\. Keep the pace honest/);
  });

  it("aligns a Monday bar with the first day column", () => {
    const axis = chartAxis(7);
    for (let index = 0; index < 7; index += 1) {
      const center = (axis.barX(index) + axis.barWidth / 2) / axis.width;
      expect(center).toBeCloseTo(axis.centerFraction(index), 5);
    }
    expect(axis.centerFraction(0)).toBeCloseTo(0.5 / 7, 5);
    expect(axis.centerFraction(0)).toBeLessThan(1 / 7);
    expect(axis.centerFraction(1)).toBeCloseTo(1.5 / 7, 5);
  });

  it("opens December from the Nov 30 week when December holds the days or the log", () => {
    expect(monthKeyForWeek("2026-11-30", "UTC")).toBe("2026-12");
    expect(monthKeyForWeek("2026-11-30", "UTC", ["2026-11-30"])).toBe("2026-11");
    expect(monthKeyForWeek("2026-11-30", "UTC", ["2026-11-30", "2026-12-02"])).toBe("2026-12");
    const performedAt = zonedCivilToUtc(2026, 12, 2, "UTC");
    const row: ReportSession = {
      id: "dec",
      performedAt,
      createdAt: performedAt,
      updatedAt: performedAt,
      status: "complete",
      title: "Lift",
      difficultyRating: "",
      sessionRpe: null,
      elapsedSeconds: 60,
      backfilled: false,
      sets: [
        {
          exerciseName: "Goblet squat",
          reps: 5,
          loadValue: 100,
          loadUnit: "lb",
          logMode: "load_reps",
          durationSeconds: null,
          completed: true,
          prescriptionKey: "",
        },
      ],
    };
    const history: ReportHistory = {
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
      sessions: [row],
      outside: [],
      now: zonedCivilToUtc(2026, 12, 7, "UTC"),
    };
    const report = buildPeriodReport(history, "week", "2026-11-30", null, "all");
    expect(report?.monthHref).toBe("/report/month");
    expect(report?.monthHref).not.toContain("2026-11");
    expect(report?.charts[0]?.points.map((point) => point.label)).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
  });
});

describe("carry sets in the finish total", () => {
  it("counts timed farmer carries that were prescribed as meters", () => {
    const key = prescriptionSlotKey({
      exerciseName: "Farmer carry",
      reps: "30 m",
      programSlug: "demo-strength-base",
      dayNumber: 1,
    });
    const carry = {
      exerciseName: "Farmer carry",
      reps: null as number | null,
      loadValue: 50,
      loadUnit: "lb",
      logMode: "load_timed",
      durationSeconds: 40,
      completed: true,
      skipped: false,
      prescriptionKey: key,
    };
    expect(setCountsForTotals(carry, "complete")).toBe(true);
    const meters = { ...carry, reps: 30, durationSeconds: null };
    expect(setCountsForTotals(meters, "complete")).toBe(true);
    const lifts = Array.from({ length: 22 }, (_, index) => ({
      exerciseName: "Goblet squat",
      reps: 5,
      loadValue: 100,
      loadUnit: "lb" as const,
      logMode: "load_reps",
      durationSeconds: null,
      completed: true,
      prescriptionKey: "",
    }));
    const carries = Array.from({ length: 6 }, () => carry);
    const sets = [...lifts, ...carries];
    expect(sessionSetCount(sets, "complete")).toBe(28);
    const when = new Date("2026-12-07T18:00:00Z");
    const tiles = workoutCompleteTiles({
      session: {
        title: "Lift",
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
  });
});
