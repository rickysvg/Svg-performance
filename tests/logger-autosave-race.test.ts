import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextDraftSyncStep, type DraftSyncResult } from "@/lib/logger-sync";
import { nextRepsEntry } from "@/lib/logged-work";

type Screen = { exerciseName: string; reps: number | null; load: number | null };

/**
 * The server accepts a write only when the base matches, then moves updatedAt.
 * This is the same rule as updateWorkoutSessionForUser's draft guard.
 */
function commit(server: { updatedAt: string; screen: Screen }, snapshot: Screen, base: string): DraftSyncResult {
  if (base !== server.updatedAt) return { ok: false, stale: true, updatedAt: server.updatedAt };
  const updatedAt = new Date(new Date(server.updatedAt).getTime() + 1000).toISOString();
  server.updatedAt = updatedAt;
  server.screen = { ...snapshot };
  return { ok: true, updatedAt };
}

describe("logger typing during autosave", () => {
  it("stores 5 reps and 135 lb after a swap, not the in-flight snapshot", () => {
    const swapAt = "2026-12-04T18:00:01.000Z";
    const server = {
      updatedAt: swapAt,
      screen: { exerciseName: "Back squat", reps: null as number | null, load: null as number | null },
    };
    // The save already in flight still names kettlebell and was built before the swap.
    const inflight: DraftSyncResult = { ok: false, stale: true, updatedAt: swapAt };
    const screen: Screen = { exerciseName: "Back squat", reps: 5, load: 135 };
    const step = nextDraftSyncStep({
      result: inflight,
      baseUpdatedAt: "2026-12-04T17:59:00.000Z",
      retried: false,
      screenChangedSinceSend: true,
    });
    expect(step.sendAgain).toBe(true);
    expect(step.baseUpdatedAt).toBe(swapAt);

    const saved = commit(server, screen, step.baseUpdatedAt);
    expect(saved.ok).toBe(true);
    expect(server.screen).toEqual(screen);
  });

  it("sends the reps and load typed while the previous save was in flight", () => {
    const server = {
      updatedAt: "2026-12-04T18:00:00.000Z",
      screen: { exerciseName: "Back squat", reps: null, load: null },
    };
    const base = server.updatedAt;
    const first = commit(server, { exerciseName: "Back squat", reps: 5, load: null }, base);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const step = nextDraftSyncStep({
      result: first,
      baseUpdatedAt: base,
      retried: false,
      screenChangedSinceSend: true,
    });
    expect(step.baseUpdatedAt).toBe(first.updatedAt);
    expect(step.sendAgain).toBe(true);
    const second = commit(
      server,
      { exerciseName: "Back squat", reps: 5, load: 135 },
      step.baseUpdatedAt,
    );
    expect(second.ok).toBe(true);
    expect(server.screen).toEqual({ exerciseName: "Back squat", reps: 5, load: 135 });
  });

  it("does not retry a stale save forever", () => {
    const again = nextDraftSyncStep({
      result: { ok: false, stale: true, updatedAt: "2026-12-04T18:00:02.000Z" },
      baseUpdatedAt: "2026-12-04T18:00:02.000Z",
      retried: true,
      screenChangedSinceSend: false,
    });
    expect(again.sendAgain).toBe(false);
  });

  it("does not let a late success move the base backward past the swap", () => {
    const step = nextDraftSyncStep({
      result: { ok: true, updatedAt: "2026-12-04T18:00:00.000Z" },
      baseUpdatedAt: "2026-12-04T18:00:05.000Z",
      retried: false,
      screenChangedSinceSend: false,
    });
    expect(step.baseUpdatedAt).toBe("2026-12-04T18:00:05.000Z");
    expect(step.sendAgain).toBe(false);
  });

  it("clamps a weight typed into reps, which is the snap the logger was showing", () => {
    expect(nextRepsEntry("135")).toEqual({ reps: 100, error: "Reps max is 100.", display: "100" });
    expect(nextRepsEntry("5")).toEqual({ reps: 5, error: "", display: "5" });
  });

  it("does not refresh the open logger from the draft autosave", () => {
    const source = readFileSync("src/app/actions/workouts.ts", "utf8");
    const start = source.indexOf("export async function syncWorkoutDraftAction");
    const end = source.indexOf("export async function rateWorkoutAction");
    const body = source.slice(start, end);
    expect(body).not.toContain("revalidatePath");
  });
});
