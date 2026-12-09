import { describe, expect, it } from "vitest";
import { formatRecentTraining } from "@/lib/coach/member-context";
import {
  buildCampSnapshot,
  campPlanWeekIndex,
  daysBetweenKeys,
  selectTemplateWeeks,
} from "@/lib/fight-camp";
import { sessionCountDay } from "@/lib/performed-at";
import {
  buildPeriodReport,
  buildWeekArchive,
  type ReportHistory,
  type ReportSession,
} from "@/lib/report-history";
import { isTestingWeekIndex } from "@/lib/training-cycle";
import {
  addZonedDays,
  dayKey,
  localDayRelation,
  mondayOfZoned,
  zonedDateTimeToUtc,
} from "@/lib/timezone";
import { planWeekIndex } from "@/lib/week-plan";
import { daySessionIds, sessionOrdinal } from "@/lib/workout-complete";

const DENVER = "America/Denver";
const SYDNEY = "Australia/Sydney";

function at(zone: string, year: number, month: number, day: number, hour: number, minute: number) {
  return zonedDateTimeToUtc(year, month, day, hour, minute, zone);
}

function lift(id: string, performedAt: Date, status = "complete", createdAt = performedAt): ReportSession {
  return {
    id,
    performedAt,
    createdAt,
    updatedAt: performedAt,
    status,
    title: "Lift",
    difficultyRating: "",
    sessionRpe: null,
    elapsedSeconds: 1800,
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
}

function history(zone: string, sessions: ReportSession[], now: Date): ReportHistory {
  return {
    userId: "user-1",
    timeZone: zone,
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
    sessions,
    outside: [],
    now,
  };
}

function sessionsIn(zone: string, sessions: ReportSession[], now: Date, week: string) {
  return buildWeekArchive(history(zone, sessions, now)).find((row) => row.weekStartKey === week)?.sessions ?? 0;
}

describe("local calendar buckets", () => {
  it("keeps a 9:54 PM Sunday and a month-end night in that week and month", () => {
    for (const zone of [DENVER, SYDNEY]) {
      const sundayNight = at(zone, 2026, 12, 13, 21, 54);
      const mondayEarly = at(zone, 2026, 12, 14, 0, 30);
      const startedSunday = at(zone, 2026, 12, 13, 21, 0);
      const monthEnd = at(zone, 2026, 12, 31, 21, 54);
      const now = at(zone, 2026, 12, 31, 22, 0);

      expect(sessionCountDay({ performedAt: sundayNight }, zone)).toBe("2026-12-13");
      expect(sessionCountDay({ performedAt: mondayEarly }, zone)).toBe("2026-12-14");
      expect(dayKey(mondayOfZoned(sundayNight, zone), zone)).toBe("2026-12-07");
      expect(dayKey(mondayOfZoned(mondayEarly, zone), zone)).toBe("2026-12-14");

      const rows = history(zone, [
        lift("sunday", sundayNight, "partial", startedSunday),
        lift("monday", mondayEarly, "complete", startedSunday),
        lift("month", monthEnd),
      ], now);
      expect(sessionsIn(zone, rows.sessions, now, "2026-12-07")).toBe(1);
      expect(sessionsIn(zone, rows.sessions, now, "2026-12-14")).toBe(1);
      expect(sessionsIn(zone, rows.sessions, now, "2026-12-28")).toBe(1);

      const week = buildPeriodReport(rows, "week", "2026-12-07", null, "all");
      expect(week?.quiet).toBe(false);
      expect(week?.cards.find((card) => card.id === "sessions")?.current).toBe(1);

      const month = buildPeriodReport(rows, "month", "2026-12", null, "all");
      expect(month?.quiet).toBe(false);
      expect(month?.cards.find((card) => card.id === "sessions")?.current).toBe(3);

      const nextWeek = buildPeriodReport(rows, "week", "2026-12-14", null, "all");
      expect(nextWeek?.cards.find((card) => card.id === "sessions")?.current).toBe(1);
    }
  });

  it("numbers two saves on the same local evening in the order they were performed", () => {
    for (const zone of [DENVER, SYDNEY]) {
      const first = at(zone, 2026, 12, 8, 21, 54);
      const second = at(zone, 2026, 12, 8, 21, 57);
      const sessions = [
        {
          id: "partial",
          status: "partial",
          performedAt: first,
          programDayId: "lift",
          dayPlanId: null,
          sets: [
            {
              exerciseName: "Goblet squat",
              completed: true,
              skipped: false,
              reps: 5,
              loadValue: 100,
              durationSeconds: null,
              notes: "",
              prescriptionKey: "",
              logMode: "load_reps",
            },
          ],
        },
        {
          id: "later",
          status: "complete",
          performedAt: second,
          programDayId: "bike",
          dayPlanId: null,
          sets: [
            {
              exerciseName: "Assault bike intervals",
              completed: true,
              skipped: false,
              reps: null,
              loadValue: null,
              durationSeconds: 600,
              notes: "",
              prescriptionKey: "",
              logMode: "timed",
            },
          ],
        },
      ];
      const day = sessionCountDay({ performedAt: first }, zone);
      expect(day).toBe("2026-12-08");
      const asPartial = daySessionIds(sessions, day, zone, {
        id: "partial",
        programDayId: "lift",
        dayPlanId: null,
      });
      const asLater = daySessionIds(sessions, day, zone, {
        id: "later",
        programDayId: "bike",
        dayPlanId: null,
      });
      expect(asPartial).toEqual(["partial", "later"]);
      expect(asLater).toEqual(["partial", "later"]);
      expect(sessionOrdinal("partial", asPartial)).toBe(1);
      expect(sessionOrdinal("later", asLater)).toBe(2);
    }
  });

  it("tells the coach the local day, and calls the previous calendar day Yesterday", () => {
    const sundayNight = at(DENVER, 2026, 12, 13, 21, 54);
    expect(formatRecentTraining([{ performedAt: sundayNight, title: "Lift", status: "complete" }], DENVER)).toContain(
      "2026-12-13",
    );
    expect(formatRecentTraining([{ performedAt: sundayNight, title: "Lift", status: "complete" }], DENVER)).not.toContain(
      "2026-12-14",
    );
    const mondayEarly = at(DENVER, 2026, 12, 14, 0, 30);
    expect(localDayRelation(sundayNight, mondayEarly, DENVER)).toBe("yesterday");
    expect(localDayRelation(mondayEarly, mondayEarly, DENVER)).toBe("today");
    const sydneyMonday = at(SYDNEY, 2026, 12, 14, 0, 30);
    const sydneySunday = at(SYDNEY, 2026, 12, 13, 21, 54);
    expect(localDayRelation(sydneySunday, sydneyMonday, SYDNEY)).toBe("yesterday");
  });
});

describe("test weeks", () => {
  const anchor = at(DENVER, 2026, 12, 7, 12, 0);

  function weekKey(date: Date) {
    return dayKey(mondayOfZoned(date, DENVER), DENVER);
  }

  it("marks every 8th member week, including the week the plan starts", () => {
    const keys: string[] = [];
    let cursor = mondayOfZoned(anchor, DENVER);
    for (let i = 0; i < 12; i += 1) {
      const index = planWeekIndex(cursor, DENVER, anchor);
      if (isTestingWeekIndex(index)) keys.push(weekKey(cursor));
      cursor = addZonedDays(cursor, 7, DENVER);
    }
    expect(keys).toEqual(["2026-12-07", "2027-02-01"]);
    expect(isTestingWeekIndex(planWeekIndex(at(DENVER, 2027, 1, 4, 12, 0), DENVER, anchor))).toBe(false);
  });

  it("has no camp test week on or after Dec 7 when the fight is Jan 23, 2027", () => {
    const start = "2026-12-07";
    const fight = "2027-01-23";
    const template = selectTemplateWeeks(daysBetweenKeys(start, fight));
    expect(template).toBe(8);
    const testing: string[] = [];
    let cursor = at(DENVER, 2026, 11, 23, 12, 0);
    for (let i = 0; i < 70; i += 1) {
      const key = dayKey(cursor, DENVER);
      if (key > fight) break;
      const snap = buildCampSnapshot({
        fightDateKey: fight,
        templateWeeks: template,
        todayKey: key,
        discipline: "",
        weightClass: "155",
      });
      const index = campPlanWeekIndex(snap);
      if (
        key >= start &&
        index != null &&
        isTestingWeekIndex(index) &&
        snap.phase !== "pre-camp" &&
        snap.phase !== "complete" &&
        snap.phase !== "taper"
      ) {
        testing.push(key);
      }
      cursor = addZonedDays(cursor, 1, DENVER);
    }
    expect(testing).toEqual([]);

    const campWeekOne: string[] = [];
    cursor = at(DENVER, 2026, 11, 23, 12, 0);
    for (let i = 0; i < 20; i += 1) {
      const key = dayKey(cursor, DENVER);
      const snap = buildCampSnapshot({
        fightDateKey: fight,
        templateWeeks: template,
        todayKey: key,
        discipline: "",
        weightClass: "155",
      });
      if (campPlanWeekIndex(snap) === 0 && snap.phase !== "pre-camp") campWeekOne.push(key);
      cursor = addZonedDays(cursor, 1, DENVER);
    }
    expect(campWeekOne[0]).toBe("2026-11-29");
    expect(campWeekOne[campWeekOne.length - 1]).toBe("2026-12-05");
  });
});
