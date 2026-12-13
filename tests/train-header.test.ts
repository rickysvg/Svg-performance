import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { civilWeekdayName, trainHeaderDay, trainSessionSubtitle } from "@/lib/train-header";

const strip = ["2026-12-07", "2026-12-08", "2026-12-13", "2026-12-14", "2026-12-20"];

describe("Train header follows the shown day", () => {
  it("uses the requested day when it is on the strip", () => {
    expect(trainHeaderDay("2026-12-14", strip, "2026-12-13")).toBe("2026-12-14");
  });

  it("falls back to today when the requested day is out of range", () => {
    expect(trainHeaderDay("2027-02-02", strip, "2026-12-13")).toBe("2026-12-13");
  });

  it("uses the server's shown day when the URL has no day", () => {
    expect(trainHeaderDay(null, strip, "2026-12-13")).toBe("2026-12-13");
    expect(trainHeaderDay("", strip, "2026-12-13")).toBe("2026-12-13");
  });

  it("says Today's session only when today is shown", () => {
    expect(trainSessionSubtitle("2026-12-13", "2026-12-13")).toBe("Today’s session.");
    expect(trainSessionSubtitle("2026-12-14", "2026-12-13")).toBe("Monday’s session.");
    expect(trainSessionSubtitle("2026-12-12", "2026-12-13")).toBe("Saturday’s session.");
  });

  it("names civil weekdays without time zone drift", () => {
    expect(civilWeekdayName("2026-12-13")).toBe("Sunday");
    expect(civilWeekdayName("2027-02-02")).toBe("Tuesday");
    expect(civilWeekdayName("bad")).toBe("");
  });

  it("wires the header to the shown day, not the raw requested date", () => {
    const page = fs.readFileSync(path.join(process.cwd(), "src/app/(member)/training/page.tsx"), "utf8");
    expect(page).toContain("headerKnownDays.includes(dayParam) ? dayParam : headerTodayKey");
    expect(page).toContain("<TrainBlockWeekLabel");
    expect(page).toContain("<TrainHeaderSubtitle");
    expect(page).not.toContain(': "Today’s session."}');
    const client = fs.readFileSync(
      path.join(process.cwd(), "src/components/training/TrainHeaderFollow.tsx"),
      "utf8",
    );
    expect(client).toContain("useSearchParams");
  });
});
