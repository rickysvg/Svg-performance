import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { daySessionIds, sessionOrdinal } from "@/lib/workout-complete";
import { finishedProgramDayIds, shortProgramSaves } from "@/lib/today-start";
import { isActiveProSubscription } from "@/lib/subscription-access";

const zone = "America/Denver";
const today = new Date("2026-12-05T18:00:00.000Z");
const earlier = new Date("2026-12-03T18:00:00.000Z");

function set(partial: {
  exerciseName: string;
  completed?: boolean;
  reps?: number | null;
  loadValue?: number | null;
  durationSeconds?: number | null;
}) {
  return {
    exerciseName: partial.exerciseName,
    completed: partial.completed ?? false,
    skipped: false,
    reps: partial.reps ?? null,
    loadValue: partial.loadValue ?? null,
    durationSeconds: partial.durationSeconds ?? null,
    notes: "",
    prescriptionKey: "",
    logMode: partial.durationSeconds ? "timed" : "load_reps",
  };
}

describe("partial day and session number", () => {
  it("calls a short save partial and not finished", () => {
    const sessions = [
      {
        id: "short",
        status: "complete",
        performedAt: today,
        programDayId: "thursday-lift",
        plannedSetCount: 29,
        sets: [
          set({ exerciseName: "Back squat", completed: true, reps: 5, loadValue: 135 }),
          set({ exerciseName: "Side plank", completed: true, durationSeconds: 20 }),
        ],
        programDay: {
          dayNumber: 3,
          program: { slug: "demo" },
          exercises: [
            { name: "Back squat", sets: 4 },
            { name: "Side plank", sets: 3 },
          ],
        },
      },
    ];
    expect([...finishedProgramDayIds(sessions, "2026-12-05", zone).values()]).toEqual([]);
    expect(shortProgramSaves(sessions, "2026-12-05", zone).get("thursday-lift")).toMatchObject({
      id: "short",
      ticked: 2,
    });
  });

  it("numbers the only real session that day as 1", () => {
    const sessions = [
      {
        id: "yesterday",
        status: "complete",
        performedAt: earlier,
        programDayId: "other",
        sets: [set({ exerciseName: "Back squat", completed: true, reps: 5, loadValue: 95 })],
      },
      {
        id: "plan-shell",
        status: "complete",
        performedAt: new Date("2026-12-05T17:00:00.000Z"),
        programDayId: null,
        dayPlanId: "day-plan",
        sets: [set({ exerciseName: "Back squat", completed: true, reps: 8, loadValue: 45 })],
      },
      {
        id: "today",
        status: "complete",
        performedAt: today,
        programDayId: "thursday-lift",
        dayPlanId: null,
        sets: [
          set({ exerciseName: "Back squat", completed: true, reps: 5, loadValue: 135 }),
          set({ exerciseName: "Side plank", completed: true, durationSeconds: 20 }),
        ],
      },
    ];
    const ids = daySessionIds(sessions, "2026-12-05", zone, {
      id: "today",
      programDayId: "thursday-lift",
      dayPlanId: null,
    });
    expect(ids).toEqual(["today"]);
    expect(sessionOrdinal("today", ids)).toBe(1);
  });

  it("numbers a partial lift and a later bike by the order they were saved", () => {
    const sessions = [
      {
        id: "lift",
        status: "partial",
        performedAt: new Date("2026-12-06T15:00:00.000Z"),
        programDayId: "lift-1",
        dayPlanId: null,
        sets: [set({ exerciseName: "Back squat", completed: true, reps: 5, loadValue: 135 })],
      },
      {
        id: "bike",
        status: "complete",
        performedAt: new Date("2026-12-06T18:00:00.000Z"),
        programDayId: "bike-1",
        dayPlanId: null,
        sets: [set({ exerciseName: "Assault bike intervals", completed: false, durationSeconds: 600 })],
      },
    ];
    const viewed = { programDayId: "lift-1", dayPlanId: null };
    const asLift = daySessionIds(sessions, "2026-12-06", zone, { id: "lift", ...viewed });
    const asBike = daySessionIds(sessions, "2026-12-06", zone, {
      id: "bike",
      programDayId: "bike-1",
      dayPlanId: null,
    });
    expect(asLift).toEqual(["lift", "bike"]);
    expect(asBike).toEqual(["lift", "bike"]);
    expect(sessionOrdinal("lift", asLift)).toBe(1);
    expect(sessionOrdinal("bike", asBike)).toBe(2);
  });

  it("shows Current plan only for an active Pro subscription", () => {
    expect(
      isActiveProSubscription({
        status: "active",
        plan: "performance_monthly",
        periodEnd: new Date("2027-01-01T00:00:00.000Z"),
      }),
    ).toBe(true);
    expect(isActiveProSubscription({ status: "active", plan: "coaching" })).toBe(false);
    expect(isActiveProSubscription({ status: "canceled", plan: "performance" })).toBe(false);
    expect(isActiveProSubscription({ status: null, plan: null })).toBe(false);
  });

  it("paints the flexibility card with the dark card color", () => {
    const page = fs.readFileSync(
      path.join(process.cwd(), "src/app/(member)/mobility/page.tsx"),
      "utf8",
    );
    const card = page.slice(page.indexOf('href="/mobility/progression"'));
    expect(card.startsWith('href="/mobility/progression" className="rounded-[1.5rem] border border-line bg-card')).toBe(
      true,
    );
    expect(page).not.toContain("bg-white");
  });
});
