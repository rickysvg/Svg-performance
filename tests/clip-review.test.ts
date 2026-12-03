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
import {
  COMBAT_LIBRARY,
  combatWatchUrl,
  memberSwappable,
  memberSwappableWithDecision,
  needsReview,
  needsReviewWithDecision,
} from "@/lib/combat-library";
import { listClipReviewDecisions, openReviewRows, saveClipReviewDecision } from "@/lib/clip-review";
import { makeUser, resetDatabase } from "./helpers";
import { prisma } from "@/lib/prisma";

function read(rel: string) {
  return readFileSync(rel, "utf8");
}

const sample = COMBAT_LIBRARY.find((row) => needsReview(row));

describe("clip review decisions", () => {
  it("keeps a low-confidence clip in review until a coach clears or holds it", () => {
    expect(sample, "a clip still needs review").toBeTruthy();
    const row = sample!;
    expect(needsReviewWithDecision(row, null)).toBe(true);
    expect(needsReviewWithDecision(row, "cleared")).toBe(false);
    expect(needsReviewWithDecision(row, "held")).toBe(false);
    expect(memberSwappableWithDecision(row, null)).toBe(memberSwappable(row));
    expect(memberSwappableWithDecision(row, "held")).toBe(false);
    expect(memberSwappable(row)).toBe(false);
  });

  it("opens the reference clip at its timestamp", () => {
    const timed = COMBAT_LIBRARY.find((row) => needsReview(row) && row.videoStart > 0) ?? sample!;
    const url = combatWatchUrl(timed);
    if (timed.videoStart > 0) expect(url).toContain(`t=${timed.videoStart}`);
    const page = read("src/app/(member)/admin/content/page.tsx");
    const list = read("src/components/admin/ClipReviewList.tsx");
    const player = read("src/components/training/FormClipPlayer.tsx");
    expect(page).toContain("<ClipReviewList");
    expect(page).not.toContain("content.clipReview.needsReview.map");
    expect(list).toContain("FormClipPlayer");
    expect(player).toContain('type="button"');
    expect(list).toContain("data-clip-review");
    expect(list).toContain("data-clip-clear");
    expect(list).toContain("data-clip-hold");
    expect(list).toContain("w-full min-h-11");
    expect(player).toContain("data-clip-fallback");
    expect(player).toContain("items-end");
    expect(player).toContain("max-h-[85dvh]");
    expect(player).toContain("Open the clip");
  });
});

describe("clip review on a phone", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
    document.body.innerHTML = "";
  });

  it("opens the player from the row instead of a dead list item", () => {
    expect(sample).toBeTruthy();
    const row = sample!;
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
            },
          ],
        }),
      );
    });
    const button = mount.querySelector<HTMLButtonElement>(`[data-clip-review="${row.name}"]`);
    expect(button?.tagName).toBe("BUTTON");
    expect(button?.className).toContain("w-full");
    expect(mount.querySelector("[data-form-player]")).toBeNull();
    act(() => {
      button?.click();
    });
    const sheet = document.body.querySelector("[data-form-player]");
    expect(sheet).not.toBeNull();
    expect(sheet?.className).toContain("items-end");
    expect(sheet?.textContent).toContain(row.name);
    expect(document.body.querySelector("[data-clip-clear]")?.textContent).toBe("Clear");
    expect(document.body.querySelector("[data-clip-hold]")?.textContent).toBe("Hold");
  });

  it("shows a fallback link when the embed cannot start", () => {
    expect(sample).toBeTruthy();
    const row = sample!;
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(
        createElement(ClipReviewList, {
          rows: [
            {
              id: row.id,
              name: row.name,
              watchUrl: "https://example.com/not-a-clip",
              videoStart: row.videoStart,
              channel: row.channel,
            },
          ],
        }),
      );
    });
    act(() => {
      mount.querySelector<HTMLButtonElement>(`[data-clip-review="${row.name}"]`)?.click();
    });
    const link = document.body.querySelector<HTMLAnchorElement>("[data-clip-fallback]");
    expect(link?.textContent).toBe("Open the clip");
    expect(link?.getAttribute("href")).toBe("https://example.com/not-a-clip");
  });
});

describe("saving a clip decision", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("drops a cleared or held clip from the review list and keeps a hold out of swaps", async () => {
    expect(sample).toBeTruthy();
    const row = sample!;
    const user = await makeUser("clip-review@example.com", false, "admin");
    await saveClipReviewDecision({
      exerciseId: row.id,
      decision: "cleared",
      decidedById: user.id,
    });
    const cleared = new Map([[row.id, "cleared" as const]]);
    expect(openReviewRows(cleared).some((item) => item.id === row.id)).toBe(false);

    await saveClipReviewDecision({
      exerciseId: row.id,
      decision: "held",
      decidedById: user.id,
    });
    const stored = await listClipReviewDecisions();
    expect(stored.get(row.id)).toBe("held");
    expect(openReviewRows(stored).some((item) => item.id === row.id)).toBe(false);
    expect(memberSwappableWithDecision(row, "held")).toBe(false);
  });
});
