import { beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bagworkTrainingLoad } from "@/lib/bagwork";
import { LoadSessionBreakdown } from "@/components/home/LoadCard";
import {
  buildWeekTelemetry,
  formatTelemetryNumber,
  formatTelemetrySessionDate,
  getHomeTelemetry,
  loggedSetVolume,
  trainingLoadForDay,
} from "@/lib/home-telemetry";
import { prisma } from "@/lib/prisma";
import { zonedCivilToUtc } from "@/lib/timezone";
import { makeUser, resetDatabase } from "./helpers";

describe("home telemetry buckets", () => {
  const weekKeys = [
    "2026-10-12",
    "2026-10-13",
    "2026-10-14",
    "2026-10-15",
    "2026-10-16",
    "2026-10-17",
    "2026-10-18",
  ];

  it("sums load and rounds onto Monday-first days and ignores other weeks", () => {
    const result = buildWeekTelemetry({
      weekKeys,
      sessions: [
        { dayKey: "2026-10-12", volume: 1000 },
        { dayKey: "2026-10-12", volume: 250.4 },
        { dayKey: "2026-10-14", volume: 400 },
        { dayKey: "2026-10-05", volume: 9999 },
      ],
      rounds: [
        { dayKey: "2026-10-14", rounds: 5 },
        { dayKey: "2026-10-14", rounds: 3 },
        { dayKey: "2026-10-18", rounds: 4 },
      ],
      streakCurrent: 3,
      streakLongest: 9,
    });

    expect(result.days.map((day) => day.label)).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
    expect(result.days[0]).toMatchObject({ load: 1250, bagLoad: 0, sessions: 2, rounds: 0, name: "Monday" });
    expect(result.days[2]).toMatchObject({ load: 400, rounds: 8, sessions: 1 });
    expect(result.days[6]).toMatchObject({ rounds: 4, sessions: 0 });
    expect(result.weekLoad).toBe(1650);
    expect(result.weekRounds).toBe(12);
    expect(result.weekSessions).toBe(3);
    expect(result.streakCurrent).toBe(3);
    expect(result.streakLongest).toBe(9);
  });

  it("adds bagwork load beside lifting volume without folding it into weekLoad", () => {
    const result = buildWeekTelemetry({
      weekKeys,
      sessions: [
        { dayKey: "2026-10-12", volume: 1000 },
        { dayKey: "2026-10-12", volume: 0, bagLoad: 84 },
      ],
      rounds: [],
      streakCurrent: 1,
      streakLongest: 1,
    });
    expect(result.days[0]?.load).toBe(1000);
    expect(result.days[0]?.bagLoad).toBe(84);
    expect(result.weekLoad).toBe(1000);
    expect(trainingLoadForDay(result.days[0]!)).toBe(1084);
  });

  it("compacts large loads for the dash readout", () => {
    expect(formatTelemetryNumber(850)).toBe("850");
    expect(formatTelemetryNumber(1500)).toBe("1.5k");
    expect(formatTelemetryNumber(0)).toBe("0");
  });

  it("counts rep sets as reps times load and timed sets with no reps as zero", () => {
    const sets = [
      { reps: 8, loadValue: 50, loadUnit: "lb", completed: true, logMode: "load_reps" },
      {
        reps: null,
        loadValue: 50,
        loadUnit: "lb",
        durationSeconds: 20,
        completed: true,
        logMode: "load_timed",
      },
      {
        reps: 5,
        loadValue: 185,
        loadUnit: "lb",
        completed: true,
        logMode: "load_reps",
      },
    ];
    expect(loggedSetVolume(sets, "lb", "complete")).toBe(8 * 50 + 5 * 185);
  });

  it("does not treat a missing rep count on a timed set as one rep", () => {
    expect(
      loggedSetVolume(
        [
          {
            reps: null,
            loadValue: 50,
            loadUnit: "lb",
            durationSeconds: 20,
            completed: true,
          },
        ],
        "lb",
        "complete",
      ),
    ).toBe(0);
    expect(
      loggedSetVolume(
        [
          {
            reps: 20,
            loadValue: 50,
            loadUnit: "lb",
            durationSeconds: 20,
            completed: true,
            logMode: "load_timed",
          },
        ],
        "lb",
        "complete",
      ),
    ).toBe(0);
  });

  it("keeps bagwork as rounds times minutes times RPE beside lifting", () => {
    expect(bagworkTrainingLoad(4, 180, 7)).toBe(84);
    const result = buildWeekTelemetry({
      weekKeys,
      sessions: [
        { dayKey: "2026-10-12", volume: 400, bagLoad: 0, id: "lift", name: "Strength" },
        { dayKey: "2026-10-14", volume: 0, bagLoad: 84, id: "bag", name: "All hooks" },
        { dayKey: "2026-10-05", volume: 999, bagLoad: 10, id: "old", name: "Last week" },
      ],
      rounds: [],
      streakCurrent: 1,
      streakLongest: 1,
    });
    expect(trainingLoadForDay(result.days[0]!)).toBe(400);
    expect(trainingLoadForDay(result.days[2]!)).toBe(84);
    expect(result.sessionLoads).toEqual([
      { id: "lift", name: "Strength", dayKey: "2026-10-12", lifting: 400, bagwork: 0 },
      { id: "bag", name: "All hooks", dayKey: "2026-10-14", lifting: 0, bagwork: 84 },
    ]);
    expect(formatTelemetrySessionDate("2026-10-12")).toBe("Mon Oct 12");
    const html = renderToStaticMarkup(createElement(LoadSessionBreakdown, { sessions: result.sessionLoads }));
    expect(html).toContain("Strength");
    expect(html).toContain("All hooks");
    expect(html).toContain("Mon Oct 12");
    expect(html).toContain("400 lb");
    expect(html).toContain("Lifting");
    expect(html).toContain("Bagwork");
    expect(html).toContain(">84<");
  });
});

describe("weekly load from logged sessions", () => {
  const now = new Date("2026-10-21T18:00:00.000Z");
  const zone = "America/Denver";

  beforeEach(async () => {
    await resetDatabase();
  });

  it("leaves timed sets out of lifting load and lists lifting beside bagwork", async () => {
    const user = await makeUser("load-card@example.com");
    const day = zonedCivilToUtc(2026, 10, 21, zone);
    await prisma.workoutSession.create({
      data: {
        userId: user.id,
        title: "Day 2 — Strength",
        performedAt: day,
        status: "complete",
        sets: {
          create: [
            {
              exerciseName: "Back squat",
              setNumber: 1,
              reps: 5,
              loadValue: 100,
              loadUnit: "lb",
              logMode: "load_reps",
              completed: true,
            },
            {
              exerciseName: "Suitcase carry",
              setNumber: 1,
              reps: null,
              loadValue: 50,
              loadUnit: "lb",
              durationSeconds: 20,
              logMode: "load_timed",
              completed: true,
            },
            {
              exerciseName: "Farmer carry",
              setNumber: 1,
              reps: 20,
              loadValue: 50,
              loadUnit: "lb",
              logMode: "load_timed",
              completed: true,
            },
            {
              exerciseName: "Pull-up",
              setNumber: 1,
              reps: 5,
              loadValue: 185,
              loadUnit: "lb",
              logMode: "load_reps",
              completed: true,
            },
          ],
        },
      },
    });
    await prisma.workoutSession.create({
      data: {
        userId: user.id,
        title: "All hooks",
        performedAt: new Date(day.getTime() + 60 * 60 * 1000),
        status: "complete",
        sessionRpe: 7,
        sets: {
          create: [1, 2, 3, 4].map((setNumber) => ({
            exerciseName: "All hooks",
            setNumber,
            reps: null,
            loadValue: null,
            durationSeconds: 180,
            logMode: "timed_round",
            prescriptionKey: "bagwork",
            completed: true,
          })),
        },
      },
    });

    const telemetry = await getHomeTelemetry({ userId: user.id, now, timeZone: zone, displayUnit: "lb" });
    const wednesday = telemetry.days.find((row) => row.key === "2026-10-21");
    expect(wednesday?.load).toBe(5 * 100 + 5 * 185);
    expect(wednesday?.bagLoad).toBe(84);
    expect(trainingLoadForDay(wednesday!)).toBe(5 * 100 + 5 * 185 + 84);
    expect(telemetry.sessionLoads.map((row) => ({ name: row.name, lifting: row.lifting, bagwork: row.bagwork }))).toEqual([
      { name: "Strength", lifting: 1425, bagwork: 0 },
      { name: "All hooks", lifting: 0, bagwork: 84 },
    ]);
  });
});
