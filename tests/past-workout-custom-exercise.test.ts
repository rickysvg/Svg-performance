/** @vitest-environment jsdom */
import { act, createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { createBackfillWorkout, type BackfillPreview } from "@/lib/backfill-workout";
import { loggedExerciseNamesInOrder } from "@/lib/logger-insert";
import { setCountsForTotals } from "@/lib/logged-work";
import { listWorkoutSessionsForUser } from "@/lib/workouts";
import { LogPastWorkoutButton } from "@/components/training/LogPastWorkoutSheet";

const capturedSaves: FormData[] = [];

vi.mock("@/app/actions/backfill", () => ({
  deleteBackfillAction: async () => ({}),
  loadBackfillEdit: async () => {
    throw new Error("edit preview is unused in this test");
  },
  loadBackfillPreview: async () => {
    throw new Error("day preview is unused when initialPreview is set");
  },
  saveBackfillAction: async (_prev: unknown, formData: FormData) => {
    capturedSaves.push(formData);
    return {};
  },
  updateBackfillAction: async () => ({}),
}));

const TZ = "America/Denver";
const NOW = new Date("2026-10-22T18:00:00.000Z");

const preview: BackfillPreview = {
  dayKey: "2026-10-21",
  programs: [],
  saved: [],
  existing: [],
  days: [
    { key: "2026-10-22", label: "Wed, Oct 22" },
    { key: "2026-10-21", label: "Tue, Oct 21" },
  ],
  roundTargets: {},
  lastUsed: {},
  bagRounds: 5,
  units: "lb",
  weightAccess: "gym",
  shadowWeight: null,
};

function setNativeValue(input: HTMLInputElement, value: string) {
  const prototype = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  prototype?.set?.call(input, value);
}

/** Type into the focused field the way a keyboard does, without re-clicking after each letter. */
async function typeWithoutRefocus(text: string) {
  for (const char of text) {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLInputElement) || focused.name !== "exerciseName_0") {
      return;
    }
    const next = `${focused.value}${char}`;
    await act(async () => {
      focused.dispatchEvent(new KeyboardEvent("keydown", { key: char, bubbles: true }));
      setNativeValue(focused, next);
      focused.dispatchEvent(new InputEvent("input", { bubbles: true, data: char, inputType: "insertText" }));
      focused.dispatchEvent(new KeyboardEvent("keyup", { key: char, bubbles: true }));
    });
  }
}

describe("custom past workout exercise typing", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  beforeEach(async () => {
    capturedSaves.length = 0;
    await resetDatabase();
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
    document.body.replaceChildren();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function renderSheet() {
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(
        createElement(LogPastWorkoutButton, {
          entry: "history",
          label: "+ Log past workout",
          timeZone: TZ,
          defaultOpen: true,
          initialPreview: preview,
        }),
      );
    });
  }

  function exerciseInput() {
    const input = document.querySelector<HTMLInputElement>('[data-testid="log-past-workout-exercise-0"]');
    if (!input) throw new Error("custom exercise input did not render");
    return input;
  }

  async function openCustomTab() {
    const custom = document.querySelector<HTMLButtonElement>('[data-testid="log-past-workout-kind-custom"]');
    if (!custom) throw new Error("Custom tab did not render");
    await act(async () => {
      custom.click();
    });
  }

  it("keeps every typed character in a custom exercise name and saves the full name", async () => {
    renderSheet();
    await openCustomTab();

    const input = exerciseInput();
    input.focus();
    await typeWithoutRefocus("Goblet squat");

    const live = exerciseInput();
    expect(live.value).toBe("Goblet squat");
    expect(document.activeElement).toBe(live);

    const save = document.querySelector<HTMLButtonElement>('[data-testid="log-past-workout-save"]');
    if (!save) throw new Error("Save workout did not render");
    await act(async () => {
      save.click();
    });

    expect(capturedSaves).toHaveLength(1);
    const posted = capturedSaves[0]!;
    expect(posted.get("kind")).toBe("custom");
    expect(posted.get("exerciseName_0")).toBe("Goblet squat");
    expect(posted.get("exerciseName_0")).not.toBe("G");

    const user = await makeUser("past-custom-goblet@example.com");
    await prisma.profile.update({
      where: { userId: user.id },
      data: {
        timeZone: TZ,
        primaryFocus: "mma",
        experienceLevel: "intermediate",
        sessionsPerWeek: 3,
        weeklyAvailabilityJson: JSON.stringify(["Monday", "Wednesday", "Friday"]),
        onboardingCompletedAt: new Date("2026-01-05T12:00:00.000Z"),
      },
    });
    const saved = await createBackfillWorkout({
      userId: user.id,
      dayKey: String(posted.get("dayKey") ?? "2026-10-21"),
      kind: "custom",
      resolution: "",
      now: NOW,
      title: "",
      notes: "",
      rpe: null,
      exercises: [
        {
          name: String(posted.get("exerciseName_0") ?? ""),
          sets: Number(posted.get("exerciseSets_0") ?? 3),
          done: Number(posted.get("exerciseDone_0") ?? 3),
          reps: String(posted.get("exerciseReps_0") ?? "8"),
          logMode: String(posted.get("exerciseMode_0") ?? "load_reps"),
        },
      ],
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const history = await listWorkoutSessionsForUser(user.id);
    const session = history.find((row) => row.id === saved.sessionId);
    expect(session).toBeTruthy();
    const names = loggedExerciseNamesInOrder(
      (session?.sets ?? []).map((set) => ({
        ...set,
        completed: setCountsForTotals(set, session!.status),
      })),
    );
    expect(names).toEqual(["Goblet squat"]);
    expect(names).not.toEqual(["G"]);
  });

  it("keeps a custom name that is not in the exercise library", async () => {
    renderSheet();
    await openCustomTab();
    exerciseInput().focus();
    await typeWithoutRefocus("Landmine rainbow");
    expect(exerciseInput().value).toBe("Landmine rainbow");
    expect(document.activeElement).toBe(exerciseInput());
  });
});
