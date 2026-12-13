import { describe, expect, it } from "vitest";
import {
  weekChipCardClass,
  weekChipDateClass,
  weekChipWeekdayClass,
} from "@/components/training/WeekStrip";

const GLOW = "shadow-[0_0_16px_rgba(203,248,5,0.35)]";

describe("Train day chips: today vs selected", () => {
  it("puts the glowing lime outline on the selected card only", () => {
    expect(weekChipCardClass(true)).toContain("border-2 border-accent");
    expect(weekChipCardClass(true)).toContain(GLOW);
    expect(weekChipCardClass(false)).not.toContain("border-accent");
    expect(weekChipCardClass(false)).not.toContain(GLOW);
  });

  it("does not give today the outline just because it is today", () => {
    // The card look depends only on whether the day is selected.
    expect(weekChipCardClass.length).toBe(1);
  });

  it("highlights today's date number with a filled lime badge", () => {
    const today = weekChipDateClass(true, "12", "12");
    expect(today).toContain("bg-accent");
    expect(today).toContain("rounded-full");
    expect(today).toContain("text-accent-ink");
    const other = weekChipDateClass(false, "13", "13");
    expect(other).not.toContain("bg-accent");
  });

  it("keeps the smaller size when the chip shows a month with the date", () => {
    expect(weekChipDateClass(true, "Dec 1", "1")).toContain("text-[10px]");
    expect(weekChipDateClass(false, "Dec 1", "1")).toContain("text-[10px]");
    expect(weekChipDateClass(true, "12", "12")).toContain("text-base");
  });

  it("keeps weekday names readable", () => {
    expect(weekChipWeekdayClass(true, false)).toBe("text-foreground");
    expect(weekChipWeekdayClass(false, true)).toBe("text-foreground");
    expect(weekChipWeekdayClass(false, false)).toBe("text-muted");
  });
});
