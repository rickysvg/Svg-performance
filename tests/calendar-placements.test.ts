import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyPulledSessions, applySessionPlacements, placementAfterMoveBack } from "@/lib/calendar-placements";

describe("calendar placement overlay", () => {
  const days = [
    {
      weekday: "Sunday",
      activities: [
        { sessionKey: "cardio", title: "Cardio", weekday: "Sunday" },
        { sessionKey: "lift", title: "Lift", weekday: "Sunday" },
      ],
    },
    {
      weekday: "Monday",
      activities: [{ sessionKey: "bag", title: "Bag", weekday: "Monday" }],
    },
  ];

  it("moves a session onto the committed weekday and leaves the others", () => {
    const next = applySessionPlacements(days, { cardio: "Monday" });
    expect(next[0]?.activities.map((row) => row.sessionKey)).toEqual(["lift"]);
    expect(next[1]?.activities.map((row) => row.sessionKey)).toEqual(["cardio", "bag"]);
  });

  it("keeps the server list when the card is already on that weekday", () => {
    expect(applySessionPlacements(days, { cardio: "Sunday" })).toBe(days);
  });

  it("keeps a Do today card the server already moved off its home day", () => {
    const key = "Monday:demo-strength-base:12";
    const week = [
      {
        weekday: "Monday",
        activities: [{ sessionKey: key, title: "Lift 1", weekday: "Monday" }],
      },
      {
        weekday: "Sunday",
        activities: [{ sessionKey: key, title: "Lift 1", weekday: "Sunday" }],
      },
    ];
    const shown = applySessionPlacements(week, { [key]: "away" });
    expect(shown.find((day) => day.weekday === "Monday")?.activities).toEqual([]);
    expect(shown.find((day) => day.weekday === "Sunday")?.activities.map((row) => row.title)).toEqual(["Lift 1"]);
  });

  it("puts a moved card back on Friday while the server list still shows today", () => {
    const week = [
      { weekday: "Friday", activities: [] as { sessionKey: string; title: string; weekday: string }[] },
      {
        weekday: "Saturday",
        activities: [{ sessionKey: "mobility", title: "Mobility", weekday: "Saturday" }],
      },
      {
        weekday: "Sunday",
        activities: [{ sessionKey: "cardio", title: "Cardio", weekday: "Sunday" }],
      },
    ];
    const onToday = { mobility: "Saturday" };
    expect(applySessionPlacements(week, onToday)).toBe(week);

    const back = placementAfterMoveBack(onToday, "mobility", "Friday");
    const live = applySessionPlacements(week, back);
    expect(live.find((day) => day.weekday === "Friday")?.activities.map((row) => row.sessionKey)).toEqual([
      "mobility",
    ]);
    expect(live.find((day) => day.weekday === "Saturday")?.activities.map((row) => row.sessionKey)).toEqual([]);
    expect(live.find((day) => day.weekday === "Sunday")?.activities.map((row) => row.title)).toEqual(["Cardio"]);

    const refreshed = [
      {
        weekday: "Friday",
        activities: [{ sessionKey: "mobility", title: "Mobility", weekday: "Friday" }],
      },
      { weekday: "Saturday", activities: [] as { sessionKey: string; title: string; weekday: string }[] },
      {
        weekday: "Sunday",
        activities: [{ sessionKey: "cardio", title: "Cardio", weekday: "Sunday" }],
      },
    ];
    expect(applySessionPlacements(refreshed, back)).toBe(refreshed);
    expect(placementAfterMoveBack(back, "mobility", "Friday")).toBe(back);

    const pulled = applyPulledSessions(
      [
        { weekday: "Wednesday", activities: [{ sessionKey: "cardio", title: "Cardio", weekday: "Wednesday" }] },
        { weekday: "Monday", activities: [] as { sessionKey: string; title: string; weekday: string }[] },
      ],
      "2026-12-07",
      [
        {
          sessionKey: "cardio",
          title: "Cardio",
          heavy: false,
          toWeekStart: "2026-11-30",
          toWeekday: "Monday",
        },
      ],
    );
    expect(pulled.find((day) => day.weekday === "Wednesday")?.activities).toEqual([]);
    const home = applyPulledSessions(
      [
        { weekday: "Monday", activities: [] as { sessionKey: string; title: string; weekday: string }[] },
      ],
      "2026-11-30",
      [
        {
          sessionKey: "cardio",
          title: "Cardio",
          heavy: false,
          toWeekStart: "2026-11-30",
          toWeekday: "Monday",
        },
      ],
    );
    expect(home[0]?.activities.map((row) => row.title)).toEqual(["Cardio"]);

    const button = readFileSync("src/components/training/MoveBackButton.tsx", "utf8");
    const move = readFileSync("src/components/training/WorkoutMove.tsx", "utf8");
    expect(button).toContain("moveHome");
    expect(button).not.toContain("useTransition");
    expect(move).toContain("placementAfterMoveBack");
  });
});
