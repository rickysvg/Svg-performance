import { describe, expect, it } from "vitest";
import { catalogStrengthDays } from "@/lib/catalog-days";
import { estimateSessionMinutes } from "@/lib/exercise-media";
import { bikeWeekIndex } from "@/lib/bike-sessions";
import type { CampPhase } from "@/lib/fight-camp";
import { mesoBlockForWeekIndex, type MesoBlock } from "@/lib/mesocycle";
import { campPlanFromDate, previewPlanForDate } from "@/lib/plan-preview";
import { scaleProgramDay, type ScaleBand } from "@/lib/training-scale";
import { isDeloadWeekIndex, isTestingWeekIndex } from "@/lib/training-cycle";
import { planWeekIndex } from "@/lib/week-plan";
import { zonedCivilToUtc } from "@/lib/timezone";

const TZ = "America/Denver";

function at(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return zonedCivilToUtc(year!, month!, day!, TZ);
}

const strengthDays = catalogStrengthDays().map((day) => ({
  dayNumber: day.dayNumber,
  title: day.title,
  focus: day.focus,
  exercises: day.exercises.create,
}));

describe("session estimate stays within 60 minutes", () => {
  const bands: ScaleBand[] = ["beginner", "intermediate", "advanced"];
  const campPhases: Array<CampPhase | null> = [null, "base", "build", "peak", "taper"];
  // 0–17 covers every block, week-in-block, deload (3, 7, 11, 15), and test week (0, 8, 16).
  const weekIndexes = Array.from({ length: 18 }, (_, index) => index);

  it("holds for every level, block, deload, test week, camp phase, and More intensity state", () => {
    expect(weekIndexes.filter(isDeloadWeekIndex).length).toBeGreaterThan(0);
    expect(weekIndexes.filter(isTestingWeekIndex).length).toBeGreaterThan(0);
    for (const weekIndex of weekIndexes) {
      for (const band of bands) {
        for (const campPhase of campPhases) {
          for (const day of strengthDays) {
            const plain = scaleProgramDay(day, {
              band,
              programSlug: "demo-strength-base",
              weekIndex,
              campPhase,
            });
            const logs = plain.exercises.map((exercise) => ({
              name: exercise.name,
              reps: 20,
              loadLb: 185,
            }));
            const intensified = scaleProgramDay(day, {
              band,
              programSlug: "demo-strength-base",
              weekIndex,
              campPhase,
              moreIntensity: { enabled: true, sessionLengthMin: 60, logs },
            });
            const where = `${band} ${mesoBlockForWeekIndex(weekIndex)} week ${weekIndex} camp ${campPhase ?? "off"} ${day.title}`;
            expect(estimateSessionMinutes(plain.exercises), where).toBeLessThanOrEqual(60);
            expect(estimateSessionMinutes(intensified.exercises), `${where} intensity`).toBeLessThanOrEqual(
              60,
            );
            expect(intensified.exercises.map((exercise) => exercise.name)).toEqual(
              plain.exercises.map((exercise) => exercise.name),
            );
          }
        }
      }
    }
  });
});

describe("plan preview date", () => {
  it("gives Dec 10, Dec 28, and Jan 18 different blocks for the same opened lift", () => {
    const plans = ["2026-12-10", "2026-12-28", "2027-01-18"].map((key) =>
      previewPlanForDate({
        openedDayNumber: 12,
        date: at(key),
        timeZone: TZ,
      }),
    );
    expect(plans.map((plan) => plan.block)).toEqual(["B", "C", "A"] satisfies MesoBlock[]);
    expect(plans.map((plan) => plan.dayNumber)).toEqual([12, 17, 1]);
    expect(new Set(plans.map((plan) => plan.weekIndex)).size).toBe(3);
  });

  it("follows the calendar block for the date instead of the opened day", () => {
    const dec14 = at("2026-12-14");
    const memberWeek = 15;
    const anchorWeek = bikeWeekIndex(dec14, TZ) - memberWeek;
    const anchor = new Date(zonedCivilToUtc(2026, 1, 5, TZ).getTime() + anchorWeek * 7 * 86_400_000);
    expect(mesoBlockForWeekIndex(planWeekIndex(dec14, TZ, anchor))).toBe("C");
    const preview = previewPlanForDate({
      openedDayNumber: 12,
      date: dec14,
      timeZone: TZ,
      anchor,
    });
    expect(preview.block).toBe("C");
    expect(preview.dayNumber).toBe(17);
    expect(preview.dayNumber).not.toBe(12);
    expect(preview.weekIndex).toBe(planWeekIndex(dec14, TZ, anchor));
  });

  it("reaches fight week and a test week from the date while camp is on", () => {
    const fight = "2027-01-18";
    const fightWeek = campPlanFromDate({
      fightDateKey: fight,
      templateWeeks: 12,
      dateKey: fight,
    });
    expect(fightWeek.fightWeek).toBe(true);
    expect(fightWeek.phase).toBe("taper");
    expect(fightWeek.weekIndex).not.toBeNull();
    const opened = previewPlanForDate({
      openedDayNumber: 12,
      date: at(fight),
      timeZone: TZ,
      campWeekIndex: fightWeek.weekIndex,
      campPhase: fightWeek.phase,
    });
    expect(opened.fightWeek).toBe(true);
    expect(opened.campPhase).toBe("taper");

    let testWeekKey = "";
    for (let back = 1; back <= 100; back += 1) {
      const dateKey = shiftKey(fight, -back);
      const state = campPlanFromDate({
        fightDateKey: fight,
        templateWeeks: 12,
        dateKey,
      });
      if (state.testing && !state.fightWeek) {
        testWeekKey = dateKey;
        const preview = previewPlanForDate({
          openedDayNumber: 1,
          date: at(dateKey),
          timeZone: TZ,
          campWeekIndex: state.weekIndex,
          campPhase: state.phase,
        });
        expect(preview.testing).toBe(true);
        expect(preview.fightWeek).toBe(false);
        expect(preview.weekIndex).toBe(state.weekIndex);
        break;
      }
    }
    expect(testWeekKey).not.toBe("");
  });
});

function shiftKey(key: string, days: number) {
  const [year, month, day] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(year!, month! - 1, day!));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}
