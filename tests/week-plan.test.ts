import { afterAll, beforeEach, describe, expect, it } from "vitest";

async function startedWithProgram(userId: string) {
  await prisma.profile.update({
    where: { userId },
    data: { onboardingCompletedAt: new Date("2026-01-05T12:00:00.000Z") },
  });
}
import { prisma } from "@/lib/prisma";
import { completeOnboardingForUser } from "@/lib/onboarding";
import { formatDayParam, getHomeToday, parseDayParam } from "@/lib/home";
import { findDemoTrainingCatalog } from "@/lib/programs";
import { bikeWeekIndex } from "@/lib/bike-sessions";
import { mesoBlockForWeekIndex, mesoBlockLabel } from "@/lib/mesocycle";
import { APP_TIMEZONE } from "@/lib/timezone";
import {
  buildCoreWeekPlan,
  coreSkeletonSessions,
  planForDate,
  resolvePlanSessions,
  resolveTrainingDays,
  weekdayInAppZone,
  weekStrip,
} from "@/lib/week-plan";
import {
  futureWorkoutPulledBack,
  moveSessionOnPlan,
  movedWorkoutPhrase,
  pullSessionOntoWeek,
  restorePulledSession,
  revealHiddenSessions,
  sessionPullOrigin,
  suppressSession,
  parseWeekPlanSwaps,
  pruneAutoRolledSwaps,
  pruneWeekPlanSwaps,
  sessionHomeWeekday,
  sessionMoveCaution,
  swapSessionsOnPlan,
  swapWeekdays,
  weekStartKey,
} from "@/lib/week-plan-swaps";
import {
  clearCurrentWeekPlanForUser,
  commitSessionIntentIfNewer,
  moveWorkoutForUser,
  moveWorkoutHomeForUser,
  placeSessionIntentForUser,
  restoreWeekPlanForUser,
  swapWeekPlanForUser,
  swapWorkoutForUser,
} from "@/lib/week-plan-swap-store";
import { getCalendarSchedule, keepEachSessionOnce } from "@/lib/calendar";
import { startWorkoutFromDay, updateWorkoutSessionForUser } from "@/lib/workouts";
import { makeUser, resetDatabase } from "./helpers";

const monday = new Date(2026, 8, 21, 10, 0, 0);
const thursday = new Date(2026, 8, 24, 10, 0, 0);
const tuesday = new Date(2026, 8, 22, 10, 0, 0);
const wednesday = new Date(2026, 8, 23, 10, 0, 0);

describe("Core weekday planner", () => {
  it("uses local civil weekdays", () => {
    expect(weekdayInAppZone(monday)).toBe("Monday");
    expect(weekdayInAppZone(thursday)).toBe("Thursday");
  });

  it("uses the athlete zone, not the host clock, around UTC midnight", () => {
    const fridayEveningUtc = new Date("2026-09-25T16:00:00.000Z");
    expect(weekdayInAppZone(fridayEveningUtc, "Australia/Sydney")).toBe("Saturday");
    expect(weekdayInAppZone(fridayEveningUtc, "America/Denver")).toBe("Friday");
    expect(weekdayInAppZone(fridayEveningUtc, "Europe/London")).toBe("Friday");
    expect(
      planForDate(
        { primaryFocus: "mma", weeklyAvailability: ["Monday", "Wednesday", "Friday"] },
        fridayEveningUtc,
        "Australia/Sydney",
      ).weekday,
    ).toBe("Saturday");
  });

  it("gives Monday a lift and Wednesday the bike, and does not lift every day", () => {
    const mon = coreSkeletonSessions("Monday", "mma");
    expect(mon).toHaveLength(1);
    expect(mon[0]).toMatchObject({
      kind: "strength",
      programSlug: "demo-strength-base",
      dayNumber: 1,
    });
    expect(mon.some((session) => session.kind === "skill")).toBe(false);

    const wed = coreSkeletonSessions("Wednesday", "mma");
    expect(wed.map((session) => session.kind)).toEqual(["conditioning", "mobility"]);
    expect(wed[0]?.dayNumber).not.toBe(mon[0]?.dayNumber);
    expect(wed.some((session) => session.kind === "strength")).toBe(false);

    const boxingMon = coreSkeletonSessions("Monday", "boxing");
    expect(boxingMon[0]?.kind).toBe("strength");
    expect(boxingMon[0]?.dayNumber).toBe(1);
    expect(boxingMon.some((session) => session.kind === "skill")).toBe(false);
  });

  it("keeps general-fitness training days on the lift, with no bag session", () => {
    const sessions = coreSkeletonSessions("Monday", "general-fitness");
    expect(sessions.some((session) => session.kind === "skill")).toBe(false);
    expect(sessions.some((session) => session.kind === "strength")).toBe(true);
  });

  it("keeps Tuesday as a lift and Friday as the circuit plus mobility, not a daily lift", () => {
    const tue = coreSkeletonSessions("Tuesday", "mma");
    expect(tue.map((session) => session.kind)).toEqual(["strength"]);
    expect(tue[0]).toMatchObject({ kind: "strength", dayNumber: 2 });

    const fri = coreSkeletonSessions("Friday", "mma");
    expect(fri[0]?.label).toBe("Conditioning");
    expect(fri[0]?.dayNumber).toBe(10);
    expect(fri.map((session) => session.kind)).toEqual(["conditioning", "mobility"]);
    expect(fri.some((session) => session.kind === "strength")).toBe(false);
    expect(fri.some((session) => session.kind === "skill")).toBe(false);

    const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
    const liftDays = week.filter((day) =>
      coreSkeletonSessions(day, "mma").some((session) => session.kind === "strength"),
    );
    expect(liftDays).toEqual(["Monday", "Tuesday", "Thursday"]);
  });

  it("keeps the v2 week even when the member only marked Mon/Wed/Fri", () => {
    const tue = planForDate(
      {
        primaryFocus: "mma",
        weeklyAvailability: ["Monday", "Wednesday", "Friday"],
        sessionsPerWeek: 3,
        experienceLevel: "beginner",
        liftDaysPerWeek: 2,
      },
      tuesday,
    );
    expect(tue.active).toBe(true);
    expect(tue.summary).toBe("Lift");

    const wed = planForDate(
      {
        primaryFocus: "mma",
        weeklyAvailability: ["Monday", "Wednesday", "Friday"],
        sessionsPerWeek: 3,
      },
      wednesday,
    );
    expect(wed.active).toBe(true);
    expect(wed.summary).toBe("Cardio+Mobility");

    const days = resolveTrainingDays({
      weeklyAvailability: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      sessionsPerWeek: 3,
      primaryFocus: "mma",
    });
    expect(days.has("Tuesday")).toBe(true);
    expect(days.has("Thursday")).toBe(true);
    expect(days.has("Sunday")).toBe(true);
    expect(days.has("Saturday")).toBe(true);
  });

  it("builds a dual-day Monday plan for MMA with clickable week-strip dates", () => {
    const week = buildCoreWeekPlan({
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
    });
    expect(week.Monday.active).toBe(true);
    expect(week.Monday.summary).toBe("Lift");
    expect(week.Monday.sessions).toHaveLength(1);
    expect(week.Wednesday.summary).toBe("Cardio+Mobility");
    expect(week.Wednesday.sessions[0]?.kind).toBe("conditioning");
    expect(week.Wednesday.sessions[0]?.dayNumber).not.toBe(week.Monday.sessions[0]?.dayNumber);
    expect(week.Sunday.active).toBe(true);
    expect(week.Sunday.summary).toBe("Cardio+Mobility");

    const strip = weekStrip(
      { primaryFocus: "mma", weeklyAvailability: ["Monday", "Wednesday", "Friday"] },
      monday,
      undefined,
      wednesday,
    );
    expect(strip.find((day) => day.weekday === "Wednesday")?.isSelected).toBe(true);
    expect(strip.find((day) => day.weekday === "Monday")?.isToday).toBe(true);
    expect(strip.every((day) => Boolean(day.dayParam))).toBe(true);
  });

  it("marks today in America/Denver, not UTC, and does not select another week's Thursday", () => {
    const prefs = { primaryFocus: "mma" as const };
    const zone = "America/Denver";
    // 12:24 AM Mountain on Tue Oct 20. UTC is already 06:24 the same morning.
    const justAfterMidnight = new Date("2026-10-20T06:24:00.000Z");
    const strip = weekStrip(prefs, justAfterMidnight, zone);
    expect(formatDayParam(parseDayParam(undefined, justAfterMidnight, zone), zone)).toBe("2026-10-20");
    expect(strip.find((day) => day.isToday)?.dayParam).toBe("2026-10-20");
    expect(strip.find((day) => day.isToday)?.weekday).toBe("Tuesday");
    expect(strip.find((day) => day.isToday)?.isSelected).toBe(true);
    expect(strip.find((day) => day.weekday === "Thursday")?.isToday).toBe(false);
    expect(strip.find((day) => day.weekday === "Thursday")?.isSelected).toBe(false);

    // 11:30 PM Mountain on Tue Oct 20. UTC has already rolled to Wednesday.
    const lateEvening = new Date("2026-10-21T05:30:00.000Z");
    const late = weekStrip(prefs, lateEvening, zone);
    expect(late.find((day) => day.isToday)?.dayParam).toBe("2026-10-20");
    expect(late.find((day) => day.weekday === "Wednesday")?.isToday).toBe(false);

    // 11:30 PM Mountain on Mon Oct 19. A UTC date would already say Tuesday.
    const stillMonday = weekStrip(prefs, new Date("2026-10-20T05:30:00.000Z"), zone);
    expect(stillMonday.find((day) => day.isToday)?.dayParam).toBe("2026-10-19");
    expect(stillMonday.find((day) => day.weekday === "Tuesday")?.isToday).toBe(false);

    const nextThursday = new Date("2026-10-29T18:00:00.000Z");
    const stale = weekStrip(prefs, justAfterMidnight, zone, nextThursday);
    expect(stale.find((day) => day.weekday === "Thursday")?.dayParam).toBe("2026-10-22");
    expect(stale.find((day) => day.weekday === "Thursday")?.isSelected).toBe(false);
    expect(stale.find((day) => day.isSelected)).toBeUndefined();
    expect(stale.find((day) => day.isToday)?.weekday).toBe("Tuesday");

    const thisThursday = new Date("2026-10-22T18:00:00.000Z");
    const preview = weekStrip(prefs, justAfterMidnight, zone, thisThursday);
    expect(preview.find((day) => day.weekday === "Thursday")?.isSelected).toBe(true);
    expect(preview.find((day) => day.weekday === "Thursday")?.isToday).toBe(false);
    expect(preview.find((day) => day.weekday === "Tuesday")?.isToday).toBe(true);
    expect(preview.find((day) => day.weekday === "Tuesday")?.isSelected).toBe(false);
  });

  it("swaps one week’s workouts and leaves the default plan for every other week", () => {
    const prefs = {
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
    };
    const start = weekStartKey(monday, APP_TIMEZONE);
    expect(parseWeekPlanSwaps("nope")).toEqual([]);
    expect(swapWeekdays([], start, "Monday", "Monday")).toEqual([]);

    const once = swapWeekdays([], start, "Monday", "Wednesday");
    expect(once).toEqual([
      {
        weekStart: start,
        sourceByDay: { Monday: "Wednesday", Wednesday: "Monday" },
      },
    ]);
    expect(swapWeekdays(once, start, "Monday", "Wednesday")).toEqual([]);
    expect(pruneWeekPlanSwaps(once, "2026-09-28")).toEqual(once);
    expect(pruneWeekPlanSwaps(once, "2027-02-01")).toEqual([]);

    const plainMonday = planForDate(prefs, monday, APP_TIMEZONE);
    const plainWednesday = planForDate(prefs, wednesday, APP_TIMEZONE);
    const wed = planForDate(prefs, wednesday, APP_TIMEZONE, once);
    expect(wed.weekday).toBe("Wednesday");
    expect(wed.movedFrom).toBe("Monday");
    expect(wed.sessions.map((session) => session.dayNumber)).toEqual(
      plainMonday.sessions.map((session) => session.dayNumber),
    );

    const mon = planForDate(prefs, monday, APP_TIMEZONE, once);
    expect(mon.weekday).toBe("Monday");
    expect(mon.movedFrom).toBe("Wednesday");
    expect(mon.sessions.map((session) => session.dayNumber)).toEqual(
      plainWednesday.sessions.map((session) => session.dayNumber),
    );
    expect(plainMonday.movedFrom).toBeUndefined();

    const nextMonday = new Date(2026, 8, 28, 10, 0, 0);
    const next = planForDate(prefs, nextMonday, APP_TIMEZONE, once);
    expect(next.movedFrom).toBeUndefined();
    expect(next.sessions.map((session) => session.dayNumber)).toEqual(
      planForDate(prefs, nextMonday).sessions.map((session) => session.dayNumber),
    );

    const strip = weekStrip(prefs, monday, APP_TIMEZONE, monday, once);
    expect(strip.find((day) => day.weekday === "Monday")?.movedFrom).toBe("Wednesday");
    expect(strip.find((day) => day.weekday === "Wednesday")?.movedFrom).toBe("Monday");
    expect(strip.find((day) => day.weekday === "Friday")?.movedFrom).toBeUndefined();

    const laterMonday = new Date(2026, 8, 28, 10, 0, 0);
    const pastStrip = weekStrip(prefs, laterMonday, APP_TIMEZONE, monday, [], monday);
    expect(pastStrip.find((day) => day.weekday === "Monday")?.isSelected).toBe(true);
    expect(pastStrip.find((day) => day.weekday === "Monday")?.isToday).toBe(false);
    expect(pastStrip.find((day) => day.weekday === "Monday")?.isPast).toBe(true);
    expect(pastStrip.find((day) => day.weekday === "Wednesday")?.isSelected).toBe(false);

    const ontoSunday = swapWeekdays([], start, "Monday", "Sunday");
    const sunday = new Date(2026, 8, 27, 10, 0, 0);
    expect(planForDate(prefs, monday, APP_TIMEZONE, ontoSunday).summary).toBe("Cardio+Mobility");
    expect(planForDate(prefs, sunday, APP_TIMEZONE, ontoSunday).summary).toBe("Lift");
    expect(planForDate(prefs, monday, APP_TIMEZONE, ontoSunday).active).toBe(true);
    expect(planForDate(prefs, sunday, APP_TIMEZONE, ontoSunday).active).toBe(true);
  });

  it("keeps a one-way moved day off its original weekday", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      weeklyAvailability: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    };
    const friday = new Date(2026, 8, 25, 10, 0, 0);
    const sunday = new Date(2026, 8, 27, 10, 0, 0);
    const start = weekStartKey(friday, APP_TIMEZONE);
    const swaps = [{ weekStart: start, sourceByDay: { Friday: "Sunday" as const } }];
    const onFriday = planForDate(prefs, friday, APP_TIMEZONE, swaps);
    const onSunday = planForDate(prefs, sunday, APP_TIMEZONE, swaps);
    const fridayTitles = onFriday.sessions.map((session) => session.title ?? session.label);
    const sundayTitles = onSunday.sessions.map((session) => session.title ?? session.label);
    expect(fridayTitles).toContain("Cardio — bike");
    expect(fridayTitles).toContain("Mobility — easy hips");
    expect(sundayTitles).not.toContain("Cardio — bike");
    expect(sundayTitles).not.toContain("Mobility — easy hips");
    expect(onSunday.active).toBe(false);
  });

  it("shows the QA week's moved bike on Friday only and keeps Sunday's own ride", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      trainingFocus: "martial_arts_sc" as const,
      experienceLevel: "intermediate" as const,
      outsideTraining: [],
      planAnchor: new Date("2026-11-07T22:20:07.617Z"),
    };
    const friday = new Date(2026, 11, 4, 12, 0, 0);
    const sunday = new Date(2026, 11, 6, 12, 0, 0);
    const wednesday = new Date(2026, 11, 2, 12, 0, 0);
    const start = weekStartKey(friday, APP_TIMEZONE);
    const swaps = [
      {
        weekStart: start,
        sourceByDay: {},
        sessionDays: { "Wednesday:demo-strength-base:5": "Friday" as const },
        manualSessions: ["Wednesday:demo-strength-base:5"],
      },
    ];
    const keys = (date: Date) =>
      planForDate(prefs, date, APP_TIMEZONE, swaps)
        .sessions.map((session) => session.sessionKey)
        .filter((key): key is string => Boolean(key));
    const fridayKeys = keys(friday);
    const sundayKeys = keys(sunday);
    const wednesdayKeys = keys(wednesday);
    expect(fridayKeys).toContain("Wednesday:demo-strength-base:5");
    expect(wednesdayKeys).not.toContain("Wednesday:demo-strength-base:5");
    expect(sundayKeys).not.toContain("Wednesday:demo-strength-base:5");
    expect(new Set([...fridayKeys, ...sundayKeys, ...wednesdayKeys]).size).toBe(
      fridayKeys.length + sundayKeys.length + wednesdayKeys.length,
    );
  });

  it("pulls next week's lift onto this Sunday and hides it next Monday", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      trainingFocus: "martial_arts_sc" as const,
      experienceLevel: "intermediate" as const,
      outsideTraining: [],
      planAnchor: new Date("2026-11-07T22:20:07.617Z"),
    };
    const thisSunday = new Date(2026, 11, 6, 12, 0, 0);
    const nextMonday = new Date(2026, 11, 7, 12, 0, 0);
    const thisWeek = weekStartKey(thisSunday, APP_TIMEZONE);
    const nextWeek = weekStartKey(nextMonday, APP_TIMEZONE);
    const liftKey =
      planForDate(prefs, nextMonday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    expect(liftKey.startsWith("Monday:")).toBe(true);
    const swaps = pullSessionOntoWeek([], nextWeek, thisWeek, liftKey, "Sunday");
    const onSunday = planForDate(prefs, thisSunday, APP_TIMEZONE, swaps);
    const onNextMonday = planForDate(prefs, nextMonday, APP_TIMEZONE, swaps);
    expect(onSunday.sessions.map((session) => session.sessionKey)).toContain(liftKey);
    expect(onNextMonday.sessions.map((session) => session.sessionKey)).not.toContain(liftKey);
  });

  it("sends a cross-week Move back to the original week, not the past weekday", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      trainingFocus: "martial_arts_sc" as const,
      experienceLevel: "intermediate" as const,
      outsideTraining: [],
      planAnchor: new Date("2026-11-07T22:20:07.617Z"),
    };
    const thisMonday = new Date(2026, 10, 30, 12, 0, 0);
    const thisTuesday = new Date(2026, 11, 1, 12, 0, 0);
    const thisSunday = new Date(2026, 11, 6, 12, 0, 0);
    const nextMonday = new Date(2026, 11, 7, 12, 0, 0);
    const nextTuesday = new Date(2026, 11, 8, 12, 0, 0);
    const nextThursday = new Date(2026, 11, 10, 12, 0, 0);
    const thisWeek = weekStartKey(thisSunday, APP_TIMEZONE);
    const nextWeek = weekStartKey(nextMonday, APP_TIMEZONE);
    const keysOn = (date: Date, swaps: ReturnType<typeof pullSessionOntoWeek>) =>
      planForDate(prefs, date, APP_TIMEZONE, swaps)
        .sessions.map((session) => session.sessionKey)
        .filter((key): key is string => Boolean(key));
    const lift1 =
      planForDate(prefs, nextMonday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    const lift2 =
      planForDate(prefs, nextTuesday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    const lift3 =
      planForDate(prefs, nextThursday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    expect(lift1.startsWith("Monday:")).toBe(true);
    expect(lift2.startsWith("Tuesday:")).toBe(true);
    expect(lift3.startsWith("Thursday:")).toBe(true);

    // Do today on next week's lifts uses the shared key: hide next week and pin this week to Sunday.
    let pulled = suppressSession([], nextWeek, lift1);
    pulled = moveSessionOnPlan(pulled, thisWeek, lift1, "Sunday");
    pulled = suppressSession(pulled, nextWeek, lift2);
    pulled = moveSessionOnPlan(pulled, thisWeek, lift2, "Sunday");
    expect(keysOn(thisSunday, pulled)).toEqual(expect.arrayContaining([lift1, lift2]));
    expect(keysOn(nextMonday, pulled)).not.toContain(lift1);
    expect(keysOn(nextTuesday, pulled)).not.toContain(lift2);
    expect(sessionPullOrigin(pulled, lift1, thisWeek)?.weekStart).toBe(nextWeek);
    expect(
      movedWorkoutPhrase({
        sourceWeekday: "Monday",
        calendarWeekday: "Sunday",
        originWeekStart: nextWeek,
        shownWeekStart: thisWeek,
      }),
    ).toBe("Monday’s workout, next week");
    expect(
      movedWorkoutPhrase({
        sourceWeekday: "Thursday",
        calendarWeekday: "Thursday",
        originWeekStart: sessionPullOrigin(pulled, lift3, nextWeek)?.weekStart ?? null,
        shownWeekStart: nextWeek,
      }),
    ).toBeNull();

    const restored = restorePulledSession(restorePulledSession(pulled, lift1, thisWeek, "Monday"), lift2, thisWeek, "Tuesday");
    expect(keysOn(nextMonday, restored)).toContain(lift1);
    expect(keysOn(nextTuesday, restored)).toContain(lift2);
    expect(keysOn(thisSunday, restored)).not.toContain(lift1);
    expect(keysOn(thisSunday, restored)).not.toContain(lift2);
    expect(keysOn(thisMonday, restored)).not.toContain(lift1);
    expect(keysOn(thisTuesday, restored)).not.toContain(lift2);
    expect(planForDate(prefs, nextMonday, APP_TIMEZONE, restored).summary).not.toBe("Off");
    expect(planForDate(prefs, nextThursday, APP_TIMEZONE, restored).movedFrom).toBeUndefined();
    expect(keysOn(nextThursday, restored)).toContain(lift3);
    expect(
      movedWorkoutPhrase({
        sourceWeekday: "Thursday",
        calendarWeekday: "Thursday",
        originWeekStart: sessionPullOrigin(restored, lift3, nextWeek)?.weekStart ?? null,
        shownWeekStart: nextWeek,
      }),
    ).toBeNull();
    expect(
      movedWorkoutPhrase({
        sourceWeekday: "Monday",
        calendarWeekday: "Wednesday",
        originWeekStart: null,
        shownWeekStart: thisWeek,
      }),
    ).toBe("Monday’s workout, this week");
  });

  it("recovers a past-day override by sending it back to the original week", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      trainingFocus: "martial_arts_sc" as const,
      experienceLevel: "intermediate" as const,
      outsideTraining: [],
      planAnchor: new Date("2026-11-07T22:20:07.617Z"),
    };
    const thisMonday = new Date(2026, 10, 30, 12, 0, 0);
    const nextMonday = new Date(2026, 11, 7, 12, 0, 0);
    const thisWeek = weekStartKey(thisMonday, APP_TIMEZONE);
    const nextWeek = weekStartKey(nextMonday, APP_TIMEZONE);
    const liftKey =
      planForDate(prefs, nextMonday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    // Move back already cleared the pin, so the lift sits on this past Monday and next Monday is Off.
    const broken = suppressSession([], nextWeek, liftKey);
    expect(
      planForDate(prefs, thisMonday, APP_TIMEZONE, broken).sessions.map((session) => session.sessionKey),
    ).toContain(liftKey);
    expect(
      planForDate(prefs, nextMonday, APP_TIMEZONE, broken).sessions.map((session) => session.sessionKey),
    ).not.toContain(liftKey);
    const origin = sessionPullOrigin(broken, liftKey, thisWeek);
    expect(origin).toEqual({ weekStart: nextWeek, weekday: "Monday" });
    const recovered = restorePulledSession(broken, liftKey, thisWeek, "Monday");
    expect(
      planForDate(prefs, nextMonday, APP_TIMEZONE, recovered).sessions.map((session) => session.sessionKey),
    ).toContain(liftKey);
    expect(
      planForDate(prefs, thisMonday, APP_TIMEZONE, recovered).sessions.map((session) => session.sessionKey),
    ).not.toContain(liftKey);
    expect(planForDate(prefs, nextMonday, APP_TIMEZONE, recovered).summary).not.toBe("Off");
  });

  it("keeps one copy of a session key when a move leaves it on two days", () => {
    const key = "Monday:demo-strength-base:1";
    const days = keepEachSessionOnce([
      {
        weekday: "Monday",
        activities: [{ kind: "workout", sessionKey: key, weekday: "Monday" }],
      },
      {
        weekday: "Wednesday",
        activities: [{ kind: "workout", sessionKey: key, weekday: "Wednesday" }],
      },
    ]);
    expect(days[0]?.activities).toEqual([]);
    expect(days[1]?.activities.map((activity) => activity.sessionKey)).toEqual([key]);
  });

  it("puts a cross-week Do today on this Sunday and Move back on the original Monday", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      trainingFocus: "martial_arts_sc" as const,
      experienceLevel: "intermediate" as const,
      outsideTraining: [],
      planAnchor: new Date("2026-11-07T22:20:07.617Z"),
    };
    const thisSunday = new Date(2026, 11, 6, 12, 0, 0);
    const nextMonday = new Date(2026, 11, 7, 12, 0, 0);
    const thisWeek = weekStartKey(thisSunday, APP_TIMEZONE);
    const nextWeek = weekStartKey(nextMonday, APP_TIMEZONE);
    const liftKey =
      planForDate(prefs, nextMonday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    const keysOn = (date: Date, swaps: ReturnType<typeof suppressSession>) =>
      planForDate(prefs, date, APP_TIMEZONE, swaps)
        .sessions.map((session) => session.sessionKey)
        .filter((key): key is string => Boolean(key));
    const pulled = moveSessionOnPlan(suppressSession([], nextWeek, liftKey), thisWeek, liftKey, "Sunday");
    expect(keysOn(thisSunday, pulled)).toContain(liftKey);
    expect(keysOn(nextMonday, pulled)).not.toContain(liftKey);
    const back = restorePulledSession(pulled, liftKey, thisWeek, "Monday");
    expect(keysOn(nextMonday, back)).toContain(liftKey);
    expect(keysOn(thisSunday, back)).not.toContain(liftKey);
  });

  it("shows a session again when every recorded week hides its move override", () => {
    const prefs = {
      primaryFocus: "mma" as const,
      trainingFocus: "martial_arts_sc" as const,
      experienceLevel: "intermediate" as const,
      outsideTraining: [],
      planAnchor: new Date("2026-11-07T22:20:07.617Z"),
    };
    const thisSunday = new Date(2026, 11, 6, 12, 0, 0);
    const thisMonday = new Date(2026, 10, 30, 12, 0, 0);
    const nextMonday = new Date(2026, 11, 7, 12, 0, 0);
    const thisWeek = weekStartKey(thisSunday, APP_TIMEZONE);
    const nextWeek = weekStartKey(nextMonday, APP_TIMEZONE);
    const liftKey =
      planForDate(prefs, nextMonday, APP_TIMEZONE).sessions.find((session) => session.kind === "strength")
        ?.sessionKey ?? "";
    const buried = suppressSession(
      suppressSession(moveSessionOnPlan([], thisWeek, liftKey, "Sunday"), thisWeek, liftKey),
      nextWeek,
      liftKey,
    );
    const keysOn = (date: Date) =>
      planForDate(prefs, date, APP_TIMEZONE, buried)
        .sessions.map((session) => session.sessionKey)
        .filter((key): key is string => Boolean(key));
    expect(keysOn(thisSunday)).toContain(liftKey);
    expect(keysOn(nextMonday)).not.toContain(liftKey);
    const hidden = suppressSession(suppressSession([], thisWeek, liftKey), nextWeek, liftKey);
    expect(revealHiddenSessions(hidden).find((row) => row.weekStart === nextWeek)?.suppressed ?? []).not.toContain(
      liftKey,
    );
    expect(
      planForDate(prefs, nextMonday, APP_TIMEZONE, hidden).sessions.map((session) => session.sessionKey),
    ).toContain(liftKey);
    expect(
      planForDate(prefs, thisMonday, APP_TIMEZONE, hidden).sessions.map((session) => session.sessionKey),
    ).not.toContain(liftKey);
  });

  it("moves one workout onto another day and leaves the rest of that day", () => {
    const prefs = {
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
    };
    const start = weekStartKey(monday, APP_TIMEZONE);
    const plainMonday = planForDate(prefs, monday, APP_TIMEZONE);
    const plainWednesday = planForDate(prefs, wednesday, APP_TIMEZONE);
    const bagKey = plainMonday.sessions[0]?.sessionKey ?? "";
    expect(bagKey.startsWith("Monday:")).toBe(true);

    const moved = moveSessionOnPlan([], start, bagKey, "Wednesday");
    const mondayAfter = planForDate(prefs, monday, APP_TIMEZONE, moved);
    const wednesdayAfter = planForDate(prefs, wednesday, APP_TIMEZONE, moved);
    expect(mondayAfter.sessions.map((session) => session.sessionKey)).not.toContain(bagKey);
    expect(mondayAfter.sessions.map((session) => session.kind)).toEqual(["rest"]);
    expect(mondayAfter.summary).toBe("Off");
    expect(wednesdayAfter.sessions.map((session) => session.sessionKey)).toContain(bagKey);
    expect(wednesdayAfter.sessions).toHaveLength(plainWednesday.sessions.length + 1);
    expect(parseWeekPlanSwaps(JSON.stringify(moved))).toEqual(moved);

    const undone = parseWeekPlanSwaps("[]");
    expect(planForDate(prefs, monday, APP_TIMEZONE, undone).sessions.map((session) => session.sessionKey)).toContain(
      bagKey,
    );

    const friday = new Date(2026, 8, 25, 10, 0, 0);
    const swapped = swapWeekdays(moved, start, "Wednesday", "Friday");
    expect(planForDate(prefs, friday, APP_TIMEZONE, swapped).sessions.map((session) => session.sessionKey)).toContain(
      bagKey,
    );
  });

  it("swaps one session with a session on another day and leaves the rest", () => {
    const prefs = {
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
    };
    const start = weekStartKey(monday, APP_TIMEZONE);
    const friday = new Date(2026, 8, 25, 10, 0, 0);
    const plainFriday = planForDate(prefs, friday, APP_TIMEZONE);
    const plainWednesday = planForDate(prefs, wednesday, APP_TIMEZONE);
    const fridayCircuit = plainFriday.sessions.find((session) => session.kind === "conditioning")?.sessionKey ?? "";
    const fridayMobility = plainFriday.sessions.find((session) => session.kind === "mobility")?.sessionKey ?? "";
    const wednesdayBike = plainWednesday.sessions.find((session) => session.kind === "conditioning")?.sessionKey ?? "";
    const wednesdayMobility = plainWednesday.sessions.find((session) => session.kind === "mobility")?.sessionKey ?? "";
    expect(fridayCircuit).not.toBe(wednesdayBike);
    expect(fridayMobility.startsWith("Friday:")).toBe(true);
    expect(wednesdayBike.startsWith("Wednesday:")).toBe(true);

    const swapped = swapSessionsOnPlan([], start, fridayCircuit, wednesdayBike);
    const fridayAfter = planForDate(prefs, friday, APP_TIMEZONE, swapped);
    const wednesdayAfter = planForDate(prefs, wednesday, APP_TIMEZONE, swapped);
    expect(fridayAfter.sessions.map((session) => session.sessionKey)).toContain(wednesdayBike);
    expect(fridayAfter.sessions.map((session) => session.sessionKey)).toContain(fridayMobility);
    expect(fridayAfter.sessions.map((session) => session.sessionKey)).not.toContain(fridayCircuit);
    expect(wednesdayAfter.sessions.map((session) => session.sessionKey)).toContain(fridayCircuit);
    expect(wednesdayAfter.sessions.map((session) => session.sessionKey)).toContain(wednesdayMobility);
    expect(wednesdayAfter.sessions.map((session) => session.sessionKey)).not.toContain(wednesdayBike);
    expect(swapSessionsOnPlan(swapped, start, fridayCircuit, wednesdayBike)).toEqual([]);
    expect(swapSessionsOnPlan([], start, fridayCircuit, fridayCircuit)).toEqual([]);
  });

  it("warns gently for a heavy session on class, sparring, or the day before sparring", () => {
    expect(
      sessionMoveCaution({ heavy: true, outside: "sparring", dayName: "Saturday" }),
    ).toMatch(/sparring/i);
    expect(
      sessionMoveCaution({ heavy: false, outside: "sparring", dayName: "Saturday" }),
    ).toMatch(/You can still/);
    expect(
      sessionMoveCaution({ heavy: true, outside: "class", dayName: "Wednesday" }),
    ).toMatch(/class/i);
    expect(
      sessionMoveCaution({ heavy: true, beforeSparring: true, dayName: "Friday" }),
    ).toMatch(/before sparring/i);
    expect(sessionMoveCaution({ heavy: false, outside: "class", dayName: "Wednesday" })).toBeNull();
    expect(sessionMoveCaution({ heavy: true, dayName: "Monday" })).toBeNull();

    const prefs = {
      primaryFocus: "mma",
      trainingFocus: "martial_arts_sc",
      liftDaysPerWeek: 3,
      experienceLevel: "intermediate",
      weeklyAvailability: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      outsideTraining: [
        { weekday: "Wednesday" as const, kind: "class" as const, time: "18:00" },
        { weekday: "Saturday" as const, kind: "sparring" as const, time: "11:00" },
      ],
    };
    const week = buildCoreWeekPlan(prefs);
    expect(week.Monday.sessions.find((session) => session.kind === "strength")?.heavy).toBe(true);
    expect(week.Monday.sessions.find((session) => session.kind === "skill")).toBeUndefined();
    expect(week.Friday.sessions.find((session) => session.kind === "skill")).toBeUndefined();
    expect(week.Friday.sessions.find((session) => session.label === "Conditioning")?.heavy).toBe(false);
    expect(week.Wednesday.sessions.every((session) => session.heavy !== true)).toBe(true);

    const start = weekStartKey(monday, APP_TIMEZONE);
    const mondayPlan = planForDate(prefs, monday, APP_TIMEZONE);
    const liftKey = mondayPlan.sessions.find((session) => session.kind === "strength")?.sessionKey ?? "";
    expect(liftKey.startsWith("Monday:")).toBe(true);
    const moved = moveSessionOnPlan([], start, liftKey, "Saturday");
    const saturday = new Date(2026, 8, 26, 10, 0, 0);
    const sat = planForDate(prefs, saturday, APP_TIMEZONE, moved);
    expect(sat.outside?.kind).toBe("sparring");
    expect(sat.summary.split("+")).toContain("Sparring");
    expect(sat.sessions.map((session) => session.sessionKey)).toContain(liftKey);
    const wednesdayMobility = new Date(2026, 8, 23, 10, 0, 0);
    const mobilityKey =
      planForDate(prefs, wednesdayMobility, APP_TIMEZONE).sessions.find(
        (session) => session.kind === "mobility",
      )?.sessionKey ?? "";
    expect(mobilityKey.startsWith("Wednesday:")).toBe(true);
    const mobilityMoved = moveSessionOnPlan([], start, mobilityKey, "Saturday");
    const satMobility = planForDate(prefs, saturday, APP_TIMEZONE, mobilityMoved);
    expect(satMobility.outside?.kind).toBe("sparring");
    expect(satMobility.summary.split("+")).toEqual(expect.arrayContaining(["Mobility", "Sparring"]));
    expect(futureWorkoutPulledBack(liftKey, "Tuesday", "Tuesday")).toBe(false);
    const fridayPlan = planForDate(prefs, new Date(2026, 8, 25, 10, 0, 0));
    const fridayBag =
      fridayPlan.sessions.find((session) => session.label === "Conditioning")?.sessionKey ?? "";
    expect(fridayBag.startsWith("Friday:")).toBe(true);
    expect(futureWorkoutPulledBack(fridayBag, "Tuesday", "Tuesday")).toBe(false);
    expect(futureWorkoutPulledBack(fridayBag, "Monday", "Tuesday")).toBe(true);
    const auto = moveSessionOnPlan([], start, fridayBag, "Tuesday").map((row) => ({
      ...row,
      manualSessions: undefined,
    }));
    expect(pruneAutoRolledSwaps(parseWeekPlanSwaps(JSON.stringify(auto)))).toEqual([]);
    expect(pruneAutoRolledSwaps(moveSessionOnPlan([], start, liftKey, "Wednesday"))).toEqual(
      moveSessionOnPlan([], start, liftKey, "Wednesday"),
    );
    expect(
      planForDate(prefs, monday, APP_TIMEZONE, moved).sessions.map((session) => session.sessionKey),
    ).not.toContain(liftKey);
  });
});

describe("Core planner on Home", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("resolves Monday MMA into the lift on Home", async () => {
    const user = await makeUser("mma-monday@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "MMA",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const catalog = await findDemoTrainingCatalog();
    const today = await getHomeToday(user.id, monday);
    expect(today.plannedSessions.filter((session) => session.href)).toHaveLength(1);
    expect(today.plannedSessions.some((session) => session.kind === "skill")).toBe(false);
    const block = mesoBlockForWeekIndex(bikeWeekIndex(monday, APP_TIMEZONE));
    expect(today.mesoLabel).toBe(mesoBlockLabel(block));
    expect(today.plannedSessions[0]?.title).toMatch(/Full body/i);
    expect(today.suggestedDay?.title).toMatch(/Full body/i);
    expect(today.planSummary).toBe("Lift");
    expect(today.weekStrip).toHaveLength(7);

    const resolved = resolvePlanSessions(
      planForDate({ primaryFocus: "mma", weeklyAvailability: ["Monday"] }, monday),
      catalog,
    );
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.kind).toBe("strength");
    expect(resolved[0]?.dayId).toBeTruthy();

    const wedResolved = resolvePlanSessions(
      planForDate({ primaryFocus: "mma", weeklyAvailability: ["Wednesday"] }, wednesday),
      catalog,
    );
    expect(wedResolved[0]?.title).toBe("Cardio — bike");
    expect(wedResolved[0]?.day?.title).toMatch(/Alactic|Daru/i);
    expect(wedResolved[0]?.kind).not.toBe("skill");
    expect(wedResolved[0]?.dayId).not.toBe(resolved[0]?.dayId);
  });

  it("keeps a saved week swap on Home, Train’s plan, and Calendar", async () => {
    const user = await makeUser("swap-week@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "Swap",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const start = weekStartKey(monday, APP_TIMEZONE);
    await swapWeekPlanForUser(user.id, start, "Monday", "Wednesday");

    const today = await getHomeToday(user.id, monday);
    expect(today.plannedSessions[0]?.title).toBe("Cardio — bike");
    expect(today.plannedSessions[1]?.title).toMatch(/Mobility/i);
    expect(today.weekStrip.find((day) => day.weekday === "Monday")?.movedFrom).toBe("Wednesday");

    const schedule = await getCalendarSchedule(user.id, tuesday);
    const wed = schedule.days.find((day) => day.heading.startsWith("Tomorrow"));
    const wedWorkouts = wed?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(wedWorkouts.some((row) => row.kind === "workout" && /bag/i.test(row.title))).toBe(false);
    expect(wedWorkouts.some((row) => /Full body/i.test(row.title))).toBe(true);
    expect(wedWorkouts.some((row) => row.subtitle.includes("Monday’s workout"))).toBe(true);

    const nextMonday = new Date(2026, 8, 28, 10, 0, 0);
    const nextWeek = await getHomeToday(user.id, nextMonday);
    expect(nextWeek.plannedSessions[0]?.title).toMatch(/Full body/i);
    expect(nextWeek.plannedSessions.some((session) => session.kind === "skill")).toBe(false);

    await clearCurrentWeekPlanForUser(user.id, monday);
    const restored = await getHomeToday(user.id, monday);
    expect(restored.plannedSessions[0]?.title).toMatch(/Full body/i);
    expect(restored.weekStrip.find((day) => day.weekday === "Monday")?.movedFrom).toBeUndefined();
  });

  it("moves one missed workout onto today and restores it", async () => {
    const user = await makeUser("move-one@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "Move",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const start = weekStartKey(monday, APP_TIMEZONE);
    const prefs = {
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
    };
    const plainMonday = planForDate(prefs, monday);
    const liftKey = plainMonday.sessions[0]?.sessionKey ?? "";
    expect(plainMonday.sessions).toHaveLength(1);

    const before = await getCalendarSchedule(user.id, wednesday, monday);
    const mondayBefore = before.days[0]?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(mondayBefore.some((row) => row.sessionKey === liftKey)).toBe(true);
    expect(mondayBefore[0]?.subtitle).toBe("Lift · Missed");

    await expect(moveWorkoutForUser(user.id, liftKey, "Monday", start, wednesday)).rejects.toThrow(
      /today or a later day/,
    );

    await moveWorkoutForUser(user.id, liftKey, "Wednesday", start, wednesday);
    const schedule = await getCalendarSchedule(user.id, wednesday, monday);
    const mondayWork = schedule.days[0]?.activities.filter((row) => row.kind === "workout") ?? [];
    const wednesdayWork = schedule.days[2]?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(mondayWork.some((row) => row.sessionKey === liftKey)).toBe(false);
    expect(mondayWork).toHaveLength(0);
    expect(wednesdayWork.some((row) => row.sessionKey === liftKey)).toBe(true);

    const today = await getHomeToday(user.id, wednesday);
    expect(today.plannedSessions.some((session) => session.sessionKey === liftKey)).toBe(true);

    await moveWorkoutHomeForUser(user.id, liftKey, start, wednesday);
    const homed = await getCalendarSchedule(user.id, wednesday, monday);
    const mondayHome = homed.days[0]?.activities.filter((row) => row.kind === "workout") ?? [];
    const wednesdayHome = homed.days[2]?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(mondayHome.some((row) => row.sessionKey === liftKey)).toBe(true);
    expect(wednesdayHome.some((row) => row.sessionKey === liftKey)).toBe(false);
    await expect(moveWorkoutHomeForUser(user.id, liftKey, start, wednesday)).rejects.toThrow(
      /already on its original day/,
    );

    await restoreWeekPlanForUser(user.id, JSON.stringify([]), wednesday);
    const back = await getCalendarSchedule(user.id, wednesday, monday);
    const mondayAgain = back.days[0]?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(mondayAgain.some((row) => row.sessionKey === liftKey)).toBe(true);
  });

  it("keeps a finished session in place and still moves the other session that day", async () => {
    const user = await makeUser("move-session@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "Session",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const prefs = {
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      experienceLevel: "intermediate",
    };
    const catalog = await findDemoTrainingCatalog();
    const resolved = resolvePlanSessions(planForDate(prefs, wednesday), catalog);
    const bike = resolved.find((session) => session.kind === "conditioning");
    const mobility = resolved.find((session) => session.kind === "mobility");
    expect(bike?.dayId).toBeTruthy();
    expect(bike?.sessionKey).toBeTruthy();
    expect(mobility?.sessionKey).toBeTruthy();

    const logged = await startWorkoutFromDay({
      userId: user.id,
      programDayId: bike?.dayId ?? "",
      preferredUnits: "lb",
    });
    await updateWorkoutSessionForUser({
      userId: user.id,
      workoutId: logged.id,
      title: logged.title,
      performedAt: wednesday,
      notes: "",
      status: "complete",
      sets: [
        {
          exerciseName: "Assault bike intervals",
          setNumber: 1,
          reps: null,
          loadValue: null,
          loadUnit: "lb",
          durationSeconds: 180,
          completed: true,
        },
      ],
    });

    const friday = new Date(2026, 8, 25, 10, 0, 0);
    const start = weekStartKey(monday, APP_TIMEZONE);
    await expect(
      moveWorkoutForUser(user.id, bike?.sessionKey ?? "", "Friday", start, wednesday),
    ).rejects.toThrow(/already done/);

    await moveWorkoutForUser(user.id, mobility?.sessionKey ?? "", "Friday", start, wednesday);
    const fridayHome = await getHomeToday(user.id, friday);
    expect(fridayHome.plannedSessions.some((session) => session.sessionKey === mobility?.sessionKey)).toBe(true);
    expect(fridayHome.plannedSessions.some((session) => session.sessionKey === bike?.sessionKey)).toBe(false);

    const wednesdayHome = await getHomeToday(user.id, wednesday);
    expect(wednesdayHome.plannedSessions.some((session) => session.sessionKey === bike?.sessionKey)).toBe(true);

    const fridayConditioning = resolvePlanSessions(planForDate(prefs, friday), catalog).find(
      (session) => session.label === "Conditioning",
    );
    await restoreWeekPlanForUser(user.id, JSON.stringify([]), wednesday);
    await swapWorkoutForUser(
      user.id,
      mobility?.sessionKey ?? "",
      fridayConditioning?.sessionKey ?? "",
      start,
      wednesday,
    );
    const afterSwap = await getHomeToday(user.id, wednesday);
    expect(afterSwap.plannedSessions.some((session) => session.sessionKey === fridayConditioning?.sessionKey)).toBe(
      true,
    );
    expect(afterSwap.plannedSessions.some((session) => session.sessionKey === mobility?.sessionKey)).toBe(false);
    const fridayAfter = await getHomeToday(user.id, friday);
    expect(fridayAfter.plannedSessions.some((session) => session.sessionKey === mobility?.sessionKey)).toBe(true);
  });

  it("sends an auto-moved future workout home and still lets today take a later workout", async () => {
    const user = await makeUser("no-autoroll@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "Roll",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      sessionsPerWeek: 5,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const tuesday = new Date(2026, 8, 22, 10, 0, 0);
    const friday = new Date(2026, 8, 25, 10, 0, 0);
    const start = weekStartKey(monday, APP_TIMEZONE);
    const prefs = {
      primaryFocus: "mma",
      weeklyAvailability: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      sessionsPerWeek: 5,
      experienceLevel: "intermediate" as const,
    };
    const fridayPlan = planForDate(prefs, friday, APP_TIMEZONE);
    const fridayBag =
      fridayPlan.sessions.find((session) => session.label === "Conditioning")?.sessionKey ?? "";
    const mondayPlan = planForDate(prefs, monday, APP_TIMEZONE);
    const mondayLift = mondayPlan.sessions.find((session) => session.kind === "strength")?.sessionKey ?? "";
    expect(fridayBag.startsWith("Friday:")).toBe(true);
    expect(mondayLift.startsWith("Monday:")).toBe(true);

    const piled = [
      ...moveSessionOnPlan(moveSessionOnPlan([], start, mondayLift, "Tuesday"), start, fridayBag, "Tuesday"),
    ].map((row) => ({ weekStart: row.weekStart, sourceByDay: row.sourceByDay, sessionDays: row.sessionDays }));
    await prisma.profile.update({
      where: { userId: user.id },
      data: { weekPlanSwapsJson: JSON.stringify(piled) },
    });

    const pruned = await getCalendarSchedule(user.id, tuesday, monday);
    const tuesdayBefore = pruned.days[1]?.activities.filter((row) => row.kind === "workout") ?? [];
    const fridayBefore = pruned.days[4]?.activities.filter((row) => row.kind === "workout") ?? [];
    const mondayBefore = pruned.days[0]?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(tuesdayBefore.some((row) => row.sessionKey === fridayBag)).toBe(false);
    expect(tuesdayBefore.some((row) => row.sessionKey === mondayLift)).toBe(false);
    expect(fridayBefore.some((row) => row.sessionKey === fridayBag)).toBe(true);
    expect(mondayBefore.some((row) => row.sessionKey === mondayLift)).toBe(true);
    expect(tuesdayBefore.some((row) => /Monday’s workout/.test(row.subtitle))).toBe(false);
    expect(tuesdayBefore.some((row) => /Friday’s workout/.test(row.subtitle))).toBe(false);

    await moveWorkoutForUser(user.id, fridayBag, "Tuesday", start, tuesday);
    const schedule = await getCalendarSchedule(user.id, tuesday, monday);
    const tuesdayWork = schedule.days[1]?.activities.filter((row) => row.kind === "workout") ?? [];
    const fridayWork = schedule.days[4]?.activities.filter((row) => row.kind === "workout") ?? [];
    expect(tuesdayWork.some((row) => row.sessionKey === fridayBag)).toBe(true);
    expect(fridayWork.some((row) => row.sessionKey === fridayBag)).toBe(false);
    expect(tuesdayWork.some((row) => row.sessionKey === mondayLift)).toBe(false);
  });

  it("keeps the last of three rapid move and undo runs on Cardio — bike", async () => {
    const user = await makeUser("move-undo-race@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "Race",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const saturday = new Date(2026, 9, 24, 12, 0, 0);
    const bikeDay = new Date(2026, 9, 21, 12, 0, 0);
    const weekOf = new Date(2026, 9, 19, 12, 0, 0);
    const start = weekStartKey(saturday, APP_TIMEZONE);
    const prefs = {
      primaryFocus: "mma" as const,
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      experienceLevel: "intermediate" as const,
    };
    const catalog = await findDemoTrainingCatalog();
    const bike = resolvePlanSessions(planForDate(prefs, bikeDay, APP_TIMEZONE), catalog).find(
      (session) => session.title === "Cardio — bike",
    );
    const sessionKey = bike?.sessionKey ?? "";
    expect(sessionKey).not.toBe("");
    const homeDay = sessionHomeWeekday(sessionKey) ?? "";
    expect(homeDay).toBe("Wednesday");

    function sessionsOn(schedule: Awaited<ReturnType<typeof getCalendarSchedule>>, weekday: string) {
      const day = schedule.days.find((row) => row.weekday === weekday);
      return day?.activities.filter((row) => row.kind === "workout") ?? [];
    }

    let seq = 0;
    for (let run = 0; run < 3; run += 1) {
      const cycle: Promise<unknown>[] = [];
      for (let turn = 0; turn < 12; turn += 1) {
        const moveSeq = ++seq;
        const undoSeq = ++seq;
        cycle.push(
          placeSessionIntentForUser({
            userId: user.id,
            sessionKey,
            weekStart: start,
            toDay: "Saturday",
            intentSeq: moveSeq,
            now: saturday,
            intent: "move",
          }),
        );
        cycle.push(
          placeSessionIntentForUser({
            userId: user.id,
            sessionKey,
            weekStart: start,
            toDay: homeDay,
            intentSeq: undoSeq,
            now: saturday,
            intent: "restore",
          }),
        );
      }
      await Promise.all(cycle);
      const restored = await getCalendarSchedule(user.id, saturday, weekOf);
      expect(sessionsOn(restored, "Saturday").some((row) => row.sessionKey === sessionKey)).toBe(false);
      expect(sessionsOn(restored, "Wednesday").some((row) => row.title === "Cardio — bike")).toBe(true);
    }

    const stale = await placeSessionIntentForUser({
      userId: user.id,
      sessionKey,
      weekStart: start,
      toDay: "Saturday",
      intentSeq: 1,
      now: saturday,
      intent: "move",
    });
    expect(stale.applied).toBe(false);
    const afterStale = await getCalendarSchedule(user.id, saturday, weekOf);
    expect(sessionsOn(afterStale, "Saturday").some((row) => row.sessionKey === sessionKey)).toBe(false);
    expect(sessionsOn(afterStale, "Wednesday").some((row) => row.title === "Cardio — bike")).toBe(true);

    const lastMove = ++seq;
    const moved = await placeSessionIntentForUser({
      userId: user.id,
      sessionKey,
      weekStart: start,
      toDay: "Saturday",
      intentSeq: lastMove,
      now: saturday,
      intent: "move",
    });
    expect(moved.applied).toBe(true);
    const afterMove = await getCalendarSchedule(user.id, saturday, weekOf);
    expect(sessionsOn(afterMove, "Saturday").some((row) => row.sessionKey === sessionKey)).toBe(true);
    expect(sessionsOn(afterMove, "Wednesday").some((row) => row.sessionKey === sessionKey)).toBe(false);
  }, 30_000);

  it("keeps a higher sequence when an older write finishes after it", async () => {
    const user = await makeUser("move-seq-order@example.com");
    await completeOnboardingForUser(user.id, {
      displayName: "Order",
      goalKey: "stronger-for-class",
      goalNote: "",
      experienceLevel: "intermediate",
      primaryFocus: "mma",
      equipment: ["Heavy bag"],
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      preferredUnits: "lb",
      trainingLimitations: "",
      foodPreferences: "",
      allergies: "",
    });
    await startedWithProgram(user.id);
    const saturday = new Date(2026, 9, 24, 12, 0, 0);
    const bikeDay = new Date(2026, 9, 21, 12, 0, 0);
    const weekOf = new Date(2026, 9, 19, 12, 0, 0);
    const start = weekStartKey(saturday, APP_TIMEZONE);
    const prefs = {
      primaryFocus: "mma" as const,
      weeklyAvailability: ["Monday", "Wednesday", "Friday"],
      sessionsPerWeek: 4,
      experienceLevel: "intermediate" as const,
    };
    const catalog = await findDemoTrainingCatalog();
    const bike = resolvePlanSessions(planForDate(prefs, bikeDay, APP_TIMEZONE), catalog).find(
      (session) => session.title === "Cardio — bike",
    );
    const sessionKey = bike?.sessionKey ?? "";
    expect(sessionKey).not.toBe("");
    const homeDay = sessionHomeWeekday(sessionKey);
    expect(homeDay).toBe("Wednesday");
    if (homeDay !== "Wednesday") throw new Error("Cardio — bike is not on Wednesday.");

    await placeSessionIntentForUser({
      userId: user.id,
      sessionKey,
      weekStart: start,
      toDay: "Saturday",
      intentSeq: 22,
      now: saturday,
      intent: "move",
    });
    const observed = await prisma.profile.findUnique({
      where: { userId: user.id },
      select: { weekPlanSwapsJson: true, weekPlanIntentSeqJson: true },
    });
    const homeSwaps = JSON.stringify(
      moveSessionOnPlan(parseWeekPlanSwaps(observed?.weekPlanSwapsJson), start, sessionKey, homeDay),
    );
    const saturdaySwaps = observed?.weekPlanSwapsJson ?? "[]";
    const seqJson = (seq: number) => JSON.stringify({ [sessionKey]: seq });

    const higherFirst = await commitSessionIntentIfNewer({
      userId: user.id,
      sessionKey,
      intentSeq: 24,
      swapsJson: homeSwaps,
      seqJson: seqJson(24),
    });
    const olderAfter = await commitSessionIntentIfNewer({
      userId: user.id,
      sessionKey,
      intentSeq: 23,
      swapsJson: saturdaySwaps,
      seqJson: seqJson(23),
    });
    expect(higherFirst).toBe(true);
    expect(olderAfter).toBe(false);

    const sameSeq = await commitSessionIntentIfNewer({
      userId: user.id,
      sessionKey,
      intentSeq: 24,
      swapsJson: saturdaySwaps,
      seqJson: seqJson(24),
    });
    expect(sameSeq).toBe(false);

    await prisma.profile.update({
      where: { userId: user.id },
      data: { weekPlanSwapsJson: saturdaySwaps, weekPlanIntentSeqJson: seqJson(22) },
    });
    const [lower, higher] = await Promise.all([
      commitSessionIntentIfNewer({
        userId: user.id,
        sessionKey,
        intentSeq: 23,
        swapsJson: saturdaySwaps,
        seqJson: seqJson(23),
      }),
      commitSessionIntentIfNewer({
        userId: user.id,
        sessionKey,
        intentSeq: 24,
        swapsJson: homeSwaps,
        seqJson: seqJson(24),
      }),
    ]);
    expect(higher).toBe(true);
    expect(lower || higher).toBe(true);
    const row = await prisma.profile.findUnique({
      where: { userId: user.id },
      select: { weekPlanIntentSeqJson: true },
    });
    expect(JSON.parse(row?.weekPlanIntentSeqJson ?? "{}")[sessionKey]).toBe(24);
    const schedule = await getCalendarSchedule(user.id, saturday, weekOf);
    const saturdayRows =
      schedule.days.find((day) => day.weekday === "Saturday")?.activities.filter((item) => item.kind === "workout") ??
      [];
    const wednesdayRows =
      schedule.days.find((day) => day.weekday === "Wednesday")?.activities.filter((item) => item.kind === "workout") ??
      [];
    expect(saturdayRows.some((item) => item.sessionKey === sessionKey)).toBe(false);
    expect(wednesdayRows.some((item) => item.title === "Cardio — bike")).toBe(true);

    const replayed = await placeSessionIntentForUser({
      userId: user.id,
      sessionKey,
      weekStart: start,
      toDay: "Saturday",
      intentSeq: 23,
      now: saturday,
      intent: "move",
    });
    expect(replayed.applied).toBe(false);
    expect(replayed.seq).toBe(24);
  });
});
