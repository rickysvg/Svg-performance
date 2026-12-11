import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { loggerCursor, loggerCursorFrom, loggerProgressDetail } from "@/lib/logger-progress";

const set = (id: string, completed = false) => ({ id, completed });

function workout() {
  return [
    { name: "Kettlebell swing", sets: [set("k1"), set("k2"), set("k3"), set("k4")] },
    { name: "Walking lunge", sets: [set("l1"), set("l2"), set("l3"), set("l4")] },
  ];
}

const detail = (cursor: ReturnType<typeof loggerCursorFrom>) =>
  loggerProgressDetail({ mode: "reps", setIndex: cursor.setIndex, setCount: cursor.setCount, checked: 0 });

describe("logger header follows the set just checked", () => {
  it("moves to set 4 after set 3 is checked first, instead of staying on set 1", () => {
    const groups = workout();
    groups[0]!.sets[2] = set("k3", true);
    // Old behavior: first open set, which is set 1.
    expect(detail(loggerCursor(groups))).toBe("Set 1 of 4");
    const cursor = loggerCursorFrom(groups, "k3");
    expect(cursor.exerciseIndex).toBe(1);
    expect(detail(cursor)).toBe("Set 4 of 4");
  });

  it("still counts up normally when sets are checked in order", () => {
    const groups = workout();
    groups[0]!.sets[0] = set("k1", true);
    expect(detail(loggerCursorFrom(groups, "k1"))).toBe("Set 2 of 4");
    groups[0]!.sets[1] = set("k2", true);
    expect(detail(loggerCursorFrom(groups, "k2"))).toBe("Set 3 of 4");
  });

  it("wraps back to an earlier open set once the later sets are done", () => {
    const groups = workout();
    groups[0]!.sets[2] = set("k3", true);
    groups[0]!.sets[3] = set("k4", true);
    expect(detail(loggerCursorFrom(groups, "k4"))).toBe("Set 1 of 4");
  });

  it("follows a later exercise the member just logged instead of an earlier unfinished one", () => {
    const groups = workout();
    groups[1]!.sets[0] = set("l1", true);
    const cursor = loggerCursorFrom(groups, "l1");
    expect(cursor.exerciseIndex).toBe(2);
    expect(cursor.exerciseName).toBe("Walking lunge");
    expect(detail(cursor)).toBe("Set 2 of 4");
  });

  it("moves on to the next exercise when the followed exercise is finished", () => {
    const groups = workout();
    groups[0]!.sets = [set("k1", true), set("k2"), set("k3", true), set("k4", true)];
    const cursor = loggerCursorFrom(groups, "k4");
    expect(cursor.exerciseIndex).toBe(1);
    expect(detail(cursor)).toBe("Set 2 of 4");
    groups[0]!.sets[1] = set("k2", true);
    const next = loggerCursorFrom(groups, "k2");
    expect(next.exerciseIndex).toBe(2);
    expect(detail(next)).toBe("Set 1 of 4");
  });

  it("points at a set the member just unchecked", () => {
    const groups = workout();
    groups[0]!.sets[0] = set("k1", true);
    const cursor = loggerCursorFrom(groups, "k3");
    expect(detail(cursor)).toBe("Set 3 of 4");
  });

  it("falls back to the first open set with no anchor or a removed anchor", () => {
    const groups = workout();
    groups[0]!.sets[0] = set("k1", true);
    expect(loggerCursorFrom(groups, null)).toEqual(loggerCursor(groups));
    expect(loggerCursorFrom(groups, "gone")).toEqual(loggerCursor(groups));
  });

  it("marks done when every set is checked", () => {
    const groups = workout().map((g) => ({ ...g, sets: g.sets.map((s) => set(s.id, true)) }));
    expect(loggerCursorFrom(groups, "l4").done).toBe(true);
  });

  it("is wired into the workout logger header", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../src/components/training/WorkoutLogForm.tsx"),
      "utf8",
    );
    expect(src).toContain("loggerCursorFrom(");
    expect(src).toContain("setHeaderAnchorId(setId)");
  });
});
