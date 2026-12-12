import { describe, expect, it } from "vitest";
import {
  addRestSeconds,
  formatRestClock,
  formatRestPill,
  isRestActive,
  REST_ALARM,
  REST_GO_FADE_MS,
  REST_GO_HOLD_MS,
  REST_GO_SHOW_MS,
  REST_WARNING_VIBRATE,
  remainingRestSeconds,
  restCueForTick,
  startRestTimer,
} from "@/lib/rest-timer";

describe("between-set rest timer", () => {
  it("vibrates at the end and does not define a tone", () => {
    expect(REST_ALARM.vibrate.length).toBeGreaterThanOrEqual(3);
    expect(REST_ALARM.vibrate.some((pulse, index) => index % 2 === 1 && pulse > 0)).toBe(true);
    expect(REST_WARNING_VIBRATE[0]).toBeGreaterThan(0);
    expect("tones" in REST_ALARM).toBe(false);
    expect("gain" in REST_ALARM).toBe(false);
  });

  it("formats the pill and the header clock", () => {
    expect(formatRestPill(90)).toBe("90s");
    expect(formatRestPill(60)).toBe("60s");
    expect(formatRestClock(90)).toBe("01:30");
    expect(formatRestClock(5)).toBe("00:05");
    expect(formatRestClock(0)).toBe("00:00");
    expect(formatRestClock(-3)).toBe("00:00");
  });

  it("starts a countdown and clears after zero", () => {
    const now = 1_000_000;
    const timer = startRestTimer("Goblet squat", 90, now);
    expect(timer.exerciseName).toBe("Goblet squat");
    expect(timer.durationSeconds).toBe(90);
    expect(remainingRestSeconds(timer, now)).toBe(90);
    expect(remainingRestSeconds(timer, now + 30_000)).toBe(60);
    expect(isRestActive(timer, now + 89_000)).toBe(true);
    expect(remainingRestSeconds(timer, now + 90_000)).toBe(0);
    expect(isRestActive(timer, now + 90_000)).toBe(false);
    expect(isRestActive(null, now)).toBe(false);
  });

  it("adds 15 seconds without restarting the clock", () => {
    const now = 3_000_000;
    const timer = startRestTimer("Jab", 45, now);
    const longer = addRestSeconds(timer, 15);
    expect(longer.exerciseName).toBe("Jab");
    expect(remainingRestSeconds(longer, now + 20_000)).toBe(40);
    expect(longer.endsAtMs).toBe(timer.endsAtMs + 15_000);
  });

  it("subtracts 15 seconds from the same end time", () => {
    const now = 4_000_000;
    const timer = startRestTimer("Jab", 45, now);
    const shorter = addRestSeconds(timer, -15);
    expect(shorter.endsAtMs).toBe(timer.endsAtMs - 15_000);
    expect(remainingRestSeconds(shorter, now + 10_000)).toBe(20);
  });

  it("replaces the active rest when another exercise starts", () => {
    const now = 2_000_000;
    const first = startRestTimer("Goblet squat", 90, now);
    const second = startRestTimer("Romanian deadlift", 75, now + 5_000);
    expect(second.exerciseName).toBe("Romanian deadlift");
    expect(second.exerciseName).not.toBe(first.exerciseName);
    expect(remainingRestSeconds(second, now + 5_000)).toBe(75);
    expect(isRestActive(second, now + 5_000 + 74_000)).toBe(true);
    expect(isRestActive(second, now + 5_000 + 75_000)).toBe(false);
  });

  it("warns on 3, 2, and 1, then completes once at zero", () => {
    expect(restCueForTick(90, 89)).toBeNull();
    expect(restCueForTick(4, 3)).toBe("warning");
    expect(restCueForTick(3, 3)).toBeNull();
    expect(restCueForTick(3, 2)).toBe("warning");
    expect(restCueForTick(2, 1)).toBe("warning");
    expect(restCueForTick(1, 0)).toBe("complete");
    expect(restCueForTick(0, 0)).toBeNull();
    expect(restCueForTick(8, 0)).toBe("complete");
    expect(restCueForTick(6, 2)).toBe("warning");
    expect(restCueForTick(null, 90)).toBeNull();
    expect(restCueForTick(null, 3)).toBe("warning");
  });
});

import fs from "node:fs";
import path from "node:path";

describe("rest-over Go banner timing", () => {
  const root = path.resolve(__dirname, "..");
  const css = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
  const logger = fs.readFileSync(
    path.join(root, "src/components/training/WorkoutLogForm.tsx"),
    "utf8",
  );

  it("holds Go for 2 seconds, then fades over 400 ms", () => {
    expect(REST_GO_SHOW_MS).toBe(2000);
    expect(REST_GO_FADE_MS).toBeGreaterThanOrEqual(300);
    expect(REST_GO_FADE_MS).toBeLessThanOrEqual(500);
    expect(REST_GO_HOLD_MS).toBe(REST_GO_SHOW_MS + REST_GO_FADE_MS);
  });

  it("keeps the CSS hold and fade in step with the unmount timer", () => {
    const block = css.slice(css.indexOf("@keyframes rest-go-in {"));
    const keyframes = block.slice(0, block.indexOf("}"));
    const holdPct = (REST_GO_SHOW_MS / REST_GO_HOLD_MS) * 100;
    const match = keyframes.match(/([\d.]+)%\s*\{\s*opacity: 1/);
    expect(match).not.toBeNull();
    expect(Math.abs(Number(match![1]) - holdPct)).toBeLessThan(0.1);
    expect(css).toContain(`.rest-go-flash {\n  animation: rest-go-in ${REST_GO_HOLD_MS / 1000}s`);
    // Reduced motion must still fade, not freeze the banner at full opacity.
    expect(css).not.toMatch(/prefers-reduced-motion: reduce\) \{\s*\.rest-go-flash \{\s*animation: none/);
  });

  it("pulses a lime edge glow that does not pulse under reduced motion", () => {
    expect(logger).toContain("data-rest-go-glow");
    expect(css).toMatch(/\.rest-go-glow \{[^}]*var\(--accent\)/);
    expect(css).toMatch(/\.rest-go-glow \{[^}]*rest-go-glow-pulse/);
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.rest-go-glow \{\s*animation: none/,
    );
  });

  it("never blocks taps on the logger while Go is showing", () => {
    const start = logger.indexOf("data-rest-complete");
    const overlay = logger.slice(start, logger.indexOf("document.body", start));
    expect(overlay).toContain("pointer-events-none");
    expect(overlay).not.toContain("pointer-events-auto");
  });
});
