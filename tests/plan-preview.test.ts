import { describe, expect, it } from "vitest";
import { catalogStrengthDays } from "@/lib/catalog-days";
import { estimateSessionMinutes } from "@/lib/exercise-media";
import { bikeWeekIndex } from "@/lib/bike-sessions";
import { mesoBlockForWeekIndex, type MesoBlock } from "@/lib/mesocycle";
import { previewPlanForDate } from "@/lib/plan-preview";
import { scaleProgramDay, type ScaleBand } from "@/lib/training-scale";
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

  it("holds for every level, block, week, and More intensity state", () => {
    for (const weekIndex of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const band of bands) {
        for (const day of strengthDays) {
          const plain = scaleProgramDay(day, {
            band,
            programSlug: "demo-strength-base",
            weekIndex,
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
            moreIntensity: { enabled: true, sessionLengthMin: 60, logs },
          });
          const where = `${band} ${mesoBlockForWeekIndex(weekIndex)} week ${weekIndex} ${day.title}`;
          expect(estimateSessionMinutes(plain.exercises), where).toBeLessThanOrEqual(60);
          expect(estimateSessionMinutes(intensified.exercises), `${where} intensity`).toBeLessThanOrEqual(60);
          expect(intensified.exercises.map((exercise) => exercise.name)).toEqual(
            plain.exercises.map((exercise) => exercise.name),
          );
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
});
