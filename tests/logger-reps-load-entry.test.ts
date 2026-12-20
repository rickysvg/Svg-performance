/** @vitest-environment jsdom */
import { act, createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { LoadRepsEntry } from "@/components/training/LoggerEntryFields";
import { evaluateBadges } from "@/lib/badges";
import {
  nextLoadEntry,
  prepareSetsForPersist,
  setQualifiesForCredit,
  withEntryTick,
} from "@/lib/logged-work";
import { detectNewPrs, newPrExerciseCount, type DatedSetLike } from "@/lib/personal-bests";
import { workoutCompleteTiles } from "@/lib/workout-complete";

function read(rel: string) {
  return readFileSync(rel, "utf8");
}

function setNativeValue(input: HTMLInputElement, value: string) {
  const prototype = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  prototype?.set?.call(input, value);
}

/** Keydown, then the input event a real keyboard produces for that character. */
async function typeChars(input: HTMLInputElement, text: string) {
  input.focus();
  let built = input.value;
  for (const char of text) {
    built += char;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: char, bubbles: true }));
      setNativeValue(input, built);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, data: char, inputType: "insertText" }),
      );
      input.dispatchEvent(new KeyboardEvent("keyup", { key: char, bubbles: true }));
    });
  }
}

/** jsdom does not move focus on Tab. This is the sequence the browser runs. */
async function tabTo(from: HTMLInputElement, to: HTMLInputElement) {
  await act(async () => {
    from.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    from.blur();
    to.focus();
  });
}

describe("logger reps then lbs keyboard entry", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
  });

  function renderEntry() {
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(createElement(LoadRepsEntry));
    });
    const reps = mount.querySelector<HTMLInputElement>('[data-testid="logger-reps"]');
    const lbs = mount.querySelector<HTMLInputElement>('[data-testid="logger-lbs"]');
    const committed = mount.querySelector('[data-testid="logger-committed"]');
    if (!reps || !lbs || !committed) throw new Error("logger fields did not render");
    return { reps, lbs, committed };
  }

  it("keeps 12 in reps and 45 in lbs when typed on a keyboard then tabbed", async () => {
    const { reps, lbs, committed } = renderEntry();
    await typeChars(reps, "12");
    await tabTo(reps, lbs);
    await typeChars(lbs, "45");

    expect(reps.value).toBe("12");
    expect(lbs.value).toBe("45");
    expect(committed.textContent).toBe("12|45|0");
    expect(lbs.value).not.toBe("1245");
    expect(reps.value).not.toBe("");
  });

  it("keeps a focused rep count when a stale snapshot says 100", async () => {
    const { reps } = renderEntry();
    await typeChars(reps, "5");
    await act(async () => {
      root?.render(
        createElement(LoadRepsEntry, {
          forced: { reps: 100, loadValue: 5 },
        }),
      );
    });
    const repsInput = mount.querySelector<HTMLInputElement>('[data-testid="logger-reps"]');
    expect(document.activeElement).toBe(repsInput);
    expect(repsInput?.value).toBe("5");
    expect(repsInput?.value).not.toBe("100");
  });

  it("does not check the set or start rest when Tab leaves the reps field", async () => {
    const { reps, lbs, committed } = renderEntry();
    await typeChars(reps, "6");
    await tabTo(reps, lbs);
    expect(reps.value).toBe("6");
    expect(document.activeElement).toBe(lbs);
    expect(committed.textContent).toBe("6||0");
    expect(mount.querySelector<HTMLInputElement>('[data-testid="logger-done"]')?.checked).toBe(false);
  });

  it("does not auto-check a load when reps are empty", async () => {
    const { reps, lbs, committed } = renderEntry();
    await typeChars(lbs, "45");
    expect(reps.value).toBe("");
    expect(lbs.value).toBe("45");
    expect(committed.textContent).toBe("|45|0");
    expect(mount.querySelector<HTMLInputElement>('[data-testid="logger-done"]')?.checked).toBe(false);
  });

  it("does not commit an implausible load", async () => {
    const { lbs, committed } = renderEntry();
    await typeChars(lbs, "1245");
    expect(lbs.value).toBe("1245");
    expect(committed.textContent).toBe("||0");
    expect(nextLoadEntry("1245").load).toBeNull();
  });

  it("unchecks an over-max load and clears the error when the field is emptied", async () => {
    const { reps, lbs, committed } = renderEntry();
    await typeChars(reps, "8");
    await typeChars(lbs, "135200");
    expect(lbs.value).toBe("135200");
    expect(mount.querySelector("[data-testid='logger-lbs-error']")?.textContent).toBe("Lbs max is 1000.");
    expect(committed.textContent).toBe("8||0");
    expect(mount.querySelector<HTMLInputElement>('[data-testid="logger-done"]')?.checked).toBe(false);
    await act(async () => {
      setNativeValue(lbs, "");
      lbs.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    });
    expect(lbs.value).toBe("");
    expect(mount.querySelector("[data-testid='logger-lbs-error']")).toBeNull();
  });
});

describe("sets without reps do not earn credit", () => {
  const when = new Date("2026-12-01T18:00:00Z");

  function dated(patch: Partial<DatedSetLike> & Pick<DatedSetLike, "loadValue" | "reps">): DatedSetLike {
    return {
      exerciseName: "Trap bar deadlift",
      loadUnit: "lb",
      logMode: "load_reps",
      completed: true,
      sessionStatus: "complete",
      performedAt: when,
      ...patch,
    };
  }

  it("drops a 1245 lb set with no reps from the finish screen, PRs, and lift levels", () => {
    const bare = dated({ reps: null, loadValue: 1245 });
    expect(setQualifiesForCredit(bare)).toBe(false);
    expect(withEntryTick({ ...bare, skipped: false }).completed).toBe(false);
    expect(
      prepareSetsForPersist(
        [
          {
            exerciseName: bare.exerciseName,
            setNumber: 1,
            reps: null,
            loadValue: 1245,
            loadUnit: "lb",
            logMode: "load_reps",
            durationSeconds: null,
            completed: true,
            skipped: false,
          },
        ],
        "complete",
      ),
    ).toEqual([]);

    const prs = detectNewPrs([], [bare], "lb");
    expect(prs).toEqual([]);
    expect(newPrExerciseCount(prs)).toBe(0);
    const badges = evaluateBadges({
      workoutCount: 1,
      currentStreak: 1,
      longestStreak: 1,
      displayUnit: "lb",
      sets: [{ ...bare, performedAt: when }],
      firstWorkoutAt: when,
    });
    expect(badges.filter((badge) => badge.id.startsWith("lift_")).every((badge) => !badge.earned)).toBe(
      true,
    );

    const tiles = workoutCompleteTiles({
      session: {
        title: "Lift",
        performedAt: when,
        createdAt: new Date("2026-12-01T17:00:00Z"),
        updatedAt: when,
        status: "complete",
        elapsedSeconds: 60,
        sets: [
          {
            exerciseName: bare.exerciseName,
            reps: null,
            loadValue: 1245,
            loadUnit: "lb",
            logMode: "load_reps",
            durationSeconds: null,
            completed: true,
          },
        ],
      },
      displayUnit: "lb",
      newPrCount: newPrExerciseCount(prs),
    });
    expect(tiles.find((tile) => tile.key === "volume")).toMatchObject({ label: "Total lbs", value: "0" });
    expect(tiles.find((tile) => tile.key === "prs")).toMatchObject({ value: "0" });
  });

  it("still credits a real set and refuses an implausible load even with reps", () => {
    const real = dated({ reps: 5, loadValue: 185 });
    const absurd = dated({ reps: 5, loadValue: 1245 });
    expect(setQualifiesForCredit(real)).toBe(true);
    expect(setQualifiesForCredit(absurd)).toBe(false);
    expect(detectNewPrs([], [real], "lb").some((row) => row.kind === "heaviest")).toBe(true);
    expect(detectNewPrs([], [absurd], "lb")).toEqual([]);
    const earned = evaluateBadges({
      workoutCount: 1,
      currentStreak: 1,
      longestStreak: 1,
      displayUnit: "lb",
      sets: [{ ...real, performedAt: when }],
      firstWorkoutAt: when,
    });
    expect(earned.find((badge) => badge.id === "lift_l2")?.earned).toBe(true);
    const blocked = evaluateBadges({
      workoutCount: 1,
      currentStreak: 1,
      longestStreak: 1,
      displayUnit: "lb",
      sets: [{ ...absurd, performedAt: when }],
      firstWorkoutAt: when,
    });
    expect(blocked.find((badge) => badge.id === "lift_l2")?.earned).toBe(false);
  });
});

describe("logger chrome from the QA pass", () => {
  it("labels rest with a clock in a text face, and does not put delete under the live banner", () => {
    const form = read("src/components/training/WorkoutLogForm.tsx");
    const log = read("src/app/(member)/training/log/[sessionId]/page.tsx");
    const css = read("src/app/globals.css");
    expect(form).toContain("Start rest {formatRestClock(currentRestSeconds)}");
    expect(form).toContain("logger-rest-start");
    expect(form).not.toContain("formatRestPill");
    expect(css).toContain(".logger-rest-start");
    expect(log).not.toMatch(/\) : \(\s*<DeleteWorkoutButton/);
    expect(log).toContain(') : null}');
    expect(form).toContain("<DeleteWorkoutButton");
  });

  it("gives history one delete control and keeps the confirm button above the dock", () => {
    const history = read("src/app/(member)/training/history/page.tsx");
    const button = read("src/components/training/DeleteWorkoutButton.tsx");
    const sheet = read("src/components/training/LogPastWorkoutSheet.tsx");
    expect(history).toContain("pastSeed ? null : <DeleteWorkoutButton");
    expect(button).toContain('z-[100]');
    expect(button).toContain("pb-[calc(6.5rem+env(safe-area-inset-bottom))]");
    expect(button).toContain("Delete workout");
    expect(sheet).toContain('z-[100]');
    expect(sheet).toContain("pb-[calc(6.5rem+env(safe-area-inset-bottom))]");
  });
});
