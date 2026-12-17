/** @vitest-environment jsdom */
import { act, createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));
import { ClipReviewList } from "@/components/admin/ClipReviewList";
import { COMBAT_LIBRARY, combatWatchUrl, memberSwappableWithDecision, needsReview } from "@/lib/combat-library";
import { getAdminDeskCounts, getContentDesk } from "@/lib/admin-dashboard";
import { openReviewRows, openTrimRows, reviewQueueCount, saveClipReviewDecision } from "@/lib/clip-review";
import { listCheckInsForCoach, markCheckInReviewed } from "@/lib/weekly-checkin";
import { makeUser, resetDatabase } from "./helpers";
import { prisma } from "@/lib/prisma";

const reviewSample = COMBAT_LIBRARY.find((row) => needsReview(row));

describe("admin desk: every red count has something to tap", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
    document.body.innerHTML = "";
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lists a waiting check-in from a member who is not on a coaching plan, and the red count matches", async () => {
    const member = await makeUser("tap-plain-member@example.com");
    await prisma.weeklyCheckIn.create({
      data: {
        userId: member.id,
        weekKey: "2026-10-18",
        sleepQuality: 2,
        energy: 2,
        stress: 4,
        aiFlagsJson: JSON.stringify([{ code: "injury", label: "Injury", detail: "Test flag" }]),
        aiSummary: "TEST DATA",
      },
    });
    const counts = await getAdminDeskCounts();
    const cards = await listCheckInsForCoach();
    const waiting = cards.filter((card) => card.coachStatus === "pending");
    expect(counts.checkIns).toBe(1);
    expect(counts.checkInFlags).toBe(1);
    expect(waiting).toHaveLength(counts.checkIns);
    expect(waiting.filter((card) => card.flagCount > 0)).toHaveLength(counts.checkInFlags);

    const coach = await makeUser("tap-coach@example.com", false, "admin");
    await markCheckInReviewed({
      actor: { id: coach.id, role: "admin", email: coach.email },
      checkInId: waiting[0]!.id,
    });
    expect((await getAdminDeskCounts()).checkIns).toBe(0);
  });

  it("opens a low-confidence clip from the review list and drops the count once it is held", async () => {
    expect(reviewSample, "a clip still needs review").toBeTruthy();
    const row = reviewSample!;
    const coach = await makeUser("tap-trim-coach@example.com", false, "admin");
    const before = await getContentDesk();
    expect(before.clipReview.needsTrim).toHaveLength(0);
    expect(before.clipReview.needsReview.some((item) => item.id === row.id)).toBe(true);
    const countBefore = before.clipReview.queueCount;

    await saveClipReviewDecision({ exerciseId: row.id, decision: "held", decidedById: coach.id });
    const after = await getContentDesk();
    expect(after.clipReview.needsReview.some((item) => item.id === row.id)).toBe(false);
    expect(after.clipReview.queueCount).toBe(countBefore - 1);
    expect((await getAdminDeskCounts()).clipReview).toBe(countBefore - 1);
  });

  it("counts exactly the clips the Content page lists", () => {
    const none = new Map<string, "cleared" | "held">();
    const listed = new Set([...openReviewRows(none), ...openTrimRows(none)].map((row) => row.id));
    expect(reviewQueueCount(none)).toBe(listed.size);
  });

  it("renders a trim row as a tappable button with a hold action", () => {
    expect(reviewSample).toBeTruthy();
    const row = reviewSample!;
    document.body.appendChild(mount);
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    root = createRoot(mount);
    act(() => {
      root?.render(
        createElement(ClipReviewList, {
          rows: [
            {
              id: row.id,
              name: row.name,
              watchUrl: combatWatchUrl(row),
              videoStart: row.videoStart,
              channel: row.channel,
              kind: "trim",
              durationSec: row.durationSec,
              canClear: memberSwappableWithDecision(row, "cleared"),
            },
          ],
        }),
      );
    });
    const button = mount.querySelector<HTMLButtonElement>(`[data-clip-review="${row.name}"]`);
    expect(button?.tagName).toBe("BUTTON");
    expect(button?.textContent).toContain("Needs trim");
    act(() => {
      button?.click();
    });
    expect(document.body.querySelector("[data-form-player]")).not.toBeNull();
    expect(document.body.querySelector("[data-clip-trim-note]")).not.toBeNull();
    expect(document.body.querySelector("[data-clip-hold]")).not.toBeNull();
    if (!memberSwappableWithDecision(row, "cleared")) {
      expect(document.body.querySelector("[data-clip-clear]")).toBeNull();
    }
  });

  it("keeps the Content page from rendering the trim list as dead rows", () => {
    const page = readFileSync("src/app/(member)/admin/content/page.tsx", "utf8");
    expect(page).toContain('kind: "trim"');
    expect(page).not.toMatch(/needsTrim\.map\(\(row\) => \(\s*<li/);
  });
});
