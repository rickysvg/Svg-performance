import { describe, expect, it } from "vitest";
import { memberWeekIndex } from "@/lib/bike-sessions";
import {
  buildCampSnapshot,
  campPlanWeekIndex,
  campWeekLine,
  selectTemplateWeeks,
  daysBetweenKeys,
} from "@/lib/fight-camp";
import { previewPlanForDate } from "@/lib/plan-preview";
import { isTestingWeekIndex } from "@/lib/training-cycle";
import { zonedCivilToUtc, zonedDateTimeToUtc } from "@/lib/timezone";
import { planForDate, planWeekIndex, type PlannerPrefs } from "@/lib/week-plan";

const TZ = "America/Denver";

/**
 * Prod shape from Dec 9, 2026 QA.
 * Intermediate, not competing, three lift days, no fight date.
 * The plan start is stored as UTC midnight of Monday Dec 7. In Denver that
 * instant is Sunday evening, so the join week used to be the previous Monday.
 */
const utcMidnightMonday = new Date("2026-12-07T00:00:00.000Z");
const qaNow = zonedDateTimeToUtc(2026, 12, 9, 0, 55, TZ);
const dec9 = zonedCivilToUtc(2026, 12, 9, TZ);
const feb2 = zonedCivilToUtc(2027, 2, 2, TZ);
const feb9 = zonedCivilToUtc(2027, 2, 9, TZ);

const prefs: PlannerPrefs = {
  experienceLevel: "intermediate",
  weeklyAvailability: ["Monday", "Tuesday", "Thursday"],
  liftDaysPerWeek: 3,
  sessionsPerWeek: 3,
  trainingFocus: "sc_only",
  planAnchor: utcMidnightMonday,
  primaryFocus: null,
  outsideTraining: [],
  email: null,
};

describe("test week label for a real account", () => {
  it("keeps a UTC-midnight Monday start on that Monday, so the join week is a test week", () => {
    expect(memberWeekIndex(dec9, utcMidnightMonday, TZ)).toBe(0);
    expect(memberWeekIndex(qaNow, utcMidnightMonday, TZ)).toBe(0);
    expect(planWeekIndex(dec9, TZ, utcMidnightMonday)).toBe(0);
    expect(isTestingWeekIndex(planWeekIndex(dec9, TZ, utcMidnightMonday))).toBe(true);
    expect(planForDate(prefs, dec9, TZ).testingWeek).toBe(true);
    expect(
      previewPlanForDate({
        openedDayNumber: 1,
        date: dec9,
        timeZone: TZ,
        anchor: utcMidnightMonday,
      }).testing,
    ).toBe(true);

    expect(planWeekIndex(feb2, TZ, utcMidnightMonday)).toBe(8);
    expect(
      previewPlanForDate({
        openedDayNumber: 1,
        date: feb2,
        timeZone: TZ,
        anchor: utcMidnightMonday,
      }).testing,
    ).toBe(true);
    expect(
      previewPlanForDate({
        openedDayNumber: 1,
        date: feb9,
        timeZone: TZ,
        anchor: utcMidnightMonday,
      }).testing,
    ).toBe(false);
  });

  it("labels Dec 9 when onboarding is 12:55 AM Denver and when there is no plan start", () => {
    expect(isTestingWeekIndex(planWeekIndex(qaNow, TZ, qaNow))).toBe(true);
    expect(isTestingWeekIndex(planWeekIndex(qaNow, TZ, null))).toBe(true);
    expect(isTestingWeekIndex(planWeekIndex(feb2, TZ, null))).toBe(true);
    expect(isTestingWeekIndex(planWeekIndex(feb9, TZ, null))).toBe(false);
  });

  it("names camp week 2 on the preview and does not call it a test week", () => {
    const fight = "2027-01-23";
    const template = selectTemplateWeeks(daysBetweenKeys("2026-12-09", fight));
    expect(template).toBe(8);
    const dec = buildCampSnapshot({
      fightDateKey: fight,
      templateWeeks: template,
      todayKey: "2026-12-09",
      discipline: "",
      weightClass: "155",
    });
    expect(campWeekLine(dec)).toBe("Week 2 of 8 · Base");
    expect(campPlanWeekIndex(dec)).toBe(1);
    expect(isTestingWeekIndex(campPlanWeekIndex(dec) ?? -1)).toBe(false);
    expect(
      previewPlanForDate({
        openedDayNumber: 1,
        date: dec9,
        timeZone: TZ,
        anchor: utcMidnightMonday,
        campWeekIndex: campPlanWeekIndex(dec),
        campPhase: dec.phase,
      }).testing,
    ).toBe(false);

    const jan11 = buildCampSnapshot({
      fightDateKey: fight,
      templateWeeks: template,
      todayKey: "2027-01-11",
      discipline: "",
      weightClass: "155",
    });
    expect(campWeekLine(jan11)).toMatch(/^Week \d+ of 8 · /);
    expect(campWeekLine(jan11)).not.toBe("");

    const afterFight = buildCampSnapshot({
      fightDateKey: fight,
      templateWeeks: template,
      todayKey: "2027-02-02",
      discipline: "",
      weightClass: "155",
    });
    expect(campWeekLine(afterFight)).toBe("");
    expect(campPlanWeekIndex(afterFight)).toBeNull();
  });
});
