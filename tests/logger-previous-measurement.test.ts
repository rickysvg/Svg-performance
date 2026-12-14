import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { previousForMeasurement, previousSetLabel } from "@/lib/exercise-media";

const base = { loadUnit: "lb", loadValue: null as number | null };

describe("Previous matches the exercise's current measurement", () => {
  it("drops an old timed 90/90 hip switch entry (240 s) on a reps row", () => {
    const old = { ...base, reps: null, logMode: "timed", durationSeconds: 240 };
    expect(previousSetLabel(old)).toBe("4:00");
    const match = previousForMeasurement(old, "reps");
    expect(match).toBeNull();
    expect(previousSetLabel(match)).toBe("—");
  });

  it("keeps reps previous on a reps row", () => {
    const prev = { ...base, reps: 6, logMode: "reps_only", durationSeconds: null };
    expect(previousSetLabel(previousForMeasurement(prev, "reps"))).toBe("6 reps");
    const loaded = { ...base, reps: 5, loadValue: 135, logMode: "load_reps", durationSeconds: null };
    expect(previousSetLabel(previousForMeasurement(loaded, "reps"))).toBe("5 × 135 lbs");
  });

  it("keeps a load-only previous on a reps row, but not a timed one", () => {
    const loadOnly = { ...base, reps: null, loadValue: 95, logMode: "load_reps", durationSeconds: null };
    expect(previousForMeasurement(loadOnly, "reps")).not.toBeNull();
  });

  it("shows reps, not the clock, when an old reps entry also carries seconds", () => {
    const mixed = { ...base, reps: 8, logMode: "reps_only", durationSeconds: 60 };
    expect(previousSetLabel(previousForMeasurement(mixed, "reps"))).toBe("8 reps");
  });

  it("on a timed row keeps time and drops a reps-only previous", () => {
    const timed = { ...base, reps: null, logMode: "timed", durationSeconds: 45 };
    expect(previousSetLabel(previousForMeasurement(timed, "time"))).toBe("0:45");
    const reps = { ...base, reps: 10, logMode: "reps_only", durationSeconds: null };
    expect(previousForMeasurement(reps, "time")).toBeNull();
  });

  it("on a distance row keeps meters and drops a bare duration", () => {
    const meters = { ...base, reps: 30, loadValue: 50, logMode: "load_timed", durationSeconds: null };
    expect(previousSetLabel(previousForMeasurement(meters, "distance"))).toBe("30 m × 50 lbs");
    const timed = { ...base, reps: null, logMode: "timed", durationSeconds: 240 };
    expect(previousForMeasurement(timed, "distance")).toBeNull();
  });

  it("returns null for no previous", () => {
    expect(previousForMeasurement(null, "reps")).toBeNull();
  });
});

describe("logger set rows are compact", () => {
  const form = fs.readFileSync(path.join(process.cwd(), "src/components/training/WorkoutLogForm.tsx"), "utf8");
  const fields = fs.readFileSync(path.join(process.cwd(), "src/components/training/LoggerEntryFields.tsx"), "utf8");

  it("uses 36px Previous pills and inputs, with 16px input text", () => {
    expect(form).toContain("inline-flex h-[30px] w-max max-w-none items-center justify-center rounded-md bg-accent");
    expect(fields).toContain("h-[30px] w-full min-w-0 scroll-mt-52 rounded-md");
    expect(fields).toContain("text-center text-base");
    expect(fields).not.toContain("h-11 w-full");
    expect(form).toContain('className="h-[30px] w-full min-w-0 scroll-mt-52 rounded-md');
  });

  it("spreads equal gaps between content-sized columns with fixed-width boxes", () => {
    expect(form).toContain("grid-cols-[auto_auto_auto_auto]");
    expect(form).toContain("grid-cols-[auto_auto_auto_auto_auto]");
    expect(form).toContain("grid-cols-[auto_auto_auto]");
    expect(form).toContain("[&>*:first-child]:justify-self-start [&>*:last-child]:justify-self-end");
    expect(form).toContain('const spread = bike ? "" : "justify-between gap-x-2";');
    expect(form).toContain("grid-cols-subgrid");
    expect(fields).toContain('className="block w-[60px] max-w-full"');
  });

  it("filters Previous by the current measurement before showing or copying it", () => {
    expect(form).toContain("previousMatchingMeasurement(previousLoads[name], measurement)");
    expect(form).toContain("const previous = previousForExercise?.[set.setNumber] ?? null;");
  });
});
