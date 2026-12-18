/** @vitest-environment jsdom */
import { act } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobilityChecklist, type ChecklistDrill } from "@/components/mobility/MobilityChecklist";
import { youtubeThumbSrcs } from "@/lib/form-videos";
import { resetFormEmbedBlocked } from "@/lib/form-player";

vi.mock("@/app/actions/mobility", () => ({
  saveMobilityLogAction: async () => ({}),
}));

const STRADDLE_URL = "https://youtu.be/uKg1rqo9YrE";

function drill(overrides: Partial<ChecklistDrill> & Pick<ChecklistDrill, "key" | "name">): ChecklistDrill {
  return {
    prescription: "1 hold × 60 s",
    cues: "Long spine. Stay on the knees, not the neck.",
    advanced: false,
    sides: "none",
    holdSeconds: 60,
    reps: null,
    sets: 1,
    seconds: 60,
    ...overrides,
  };
}

/**
 * jsdom does not hit-test. A real browser sends the rest of a tap to whatever
 * node is still under the finger. If the sheet unmounts on pointerdown, that
 * click lands on Mark done.
 */
function gesture(control: Element, covered: HTMLElement, pointerType: "mouse" | "touch") {
  const sequence =
    pointerType === "touch"
      ? ["pointerdown", "touchstart", "pointerup", "touchend", "mousedown", "mouseup", "click"]
      : ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];

  for (const type of sequence) {
    const hit = control.isConnected ? control : covered;
    act(() => {
      hit.dispatchEvent(eventFor(type, pointerType));
    });
  }
}

function eventFor(type: string, pointerType: "mouse" | "touch") {
  if (type.startsWith("pointer")) {
    return new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType });
  }
  if (type.startsWith("touch")) {
    try {
      return new TouchEvent(type, { bubbles: true, cancelable: true });
    } catch {
      return new Event(type, { bubbles: true, cancelable: true });
    }
  }
  return new MouseEvent(type, { bubbles: true, cancelable: true });
}

function installYoutubePlayer() {
  const host = window as unknown as { YT?: { Player?: unknown } };
  host.YT = {
    Player: class {
      constructor(_element: unknown, options: { events?: { onReady?: () => void } }) {
        options.events?.onReady?.();
      }
    },
  };
}

describe("mobility routine video thumbnails", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  function render(drills: ChecklistDrill[]) {
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(<MobilityChecklist routineId="split-builder" drills={drills} />);
    });
  }

  function card(key: string) {
    const node = mount.querySelector<HTMLElement>(`[data-testid="mobility-drill-${key}"]`);
    if (!node) throw new Error(`missing drill card ${key}`);
    return node;
  }

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
    document.body.innerHTML = "";
    delete (window as unknown as { YT?: unknown }).YT;
    resetFormEmbedBlocked();
    document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]').forEach((node) => node.remove());
  });

  it("replaces the stick figure with the YouTube still and a play button", () => {
    render([
      drill({
        key: "straddle-lean",
        name: "Straddle lean",
        videoUrl: STRADDLE_URL,
      }),
    ]);
    const row = card("straddle-lean");
    const img = row.querySelector<HTMLImageElement>("[data-testid='mobility-video-thumb-img']");
    expect(img?.getAttribute("src")).toBe(youtubeThumbSrcs(STRADDLE_URL)[0]);
    expect(img?.getAttribute("src")).toContain("/vi/uKg1rqo9YrE/hqdefault.jpg");
    expect(row.querySelector("[data-testid='mobility-video-play']")).not.toBeNull();
    expect(row.querySelector("[data-mobility-video-thumb='straddle-lean']")).toBeInstanceOf(HTMLButtonElement);
    expect(row.querySelector("[data-mobility-figure]")).toBeNull();
    expect(row.textContent).toContain("Watch form");
  });

  it("opens the form clip sheet from the thumbnail and from Watch form", async () => {
    installYoutubePlayer();
    render([
      drill({
        key: "straddle-lean",
        name: "Straddle lean",
        videoUrl: STRADDLE_URL,
      }),
    ]);
    const row = card("straddle-lean");
    const thumb = row.querySelector<HTMLButtonElement>("[data-mobility-video-thumb='straddle-lean']");
    const watch = [...row.querySelectorAll<HTMLButtonElement>("[data-testid='chrome-watch-form']")].find((button) =>
      button.textContent?.includes("Watch form"),
    );
    expect(thumb).toBeInstanceOf(HTMLButtonElement);
    expect(watch).toBeInstanceOf(HTMLButtonElement);
    expect(thumb).not.toBe(watch);

    await act(async () => {
      thumb?.click();
      await Promise.resolve();
    });
    const fromThumb = document.body.querySelector("[data-form-player]");
    expect(fromThumb).not.toBeNull();
    expect(document.body.querySelector("[role='dialog']")?.getAttribute("aria-label")).toBe(
      "Watch form: Straddle lean",
    );
    act(() => {
      document.body.querySelector<HTMLButtonElement>("[data-testid='chrome-form-clip-close']")?.click();
    });
    expect(document.body.querySelector("[data-form-player]")).toBeNull();

    await act(async () => {
      watch?.click();
      await Promise.resolve();
    });
    expect(document.body.querySelector("[data-form-player]")).not.toBeNull();
    expect(document.body.querySelector("[role='dialog']")?.getAttribute("aria-label")).toBe(
      "Watch form: Straddle lean",
    );
  });

  it.each(["mouse", "touch"] as const)(
    "closing the sheet from the thumbnail on %s does not mark the drill done",
    async (pointerType) => {
      installYoutubePlayer();
      render([
        drill({
          key: "pails-rails",
          name: "Straddle push and pull",
          videoUrl: "https://youtu.be/LfU_CurKPQs",
        }),
      ]);
      const row = card("pails-rails");
      const mark = row.querySelector<HTMLButtonElement>("[data-testid='mobility-drill-toggle-pails-rails']");
      expect(mark).not.toBeNull();
      await act(async () => {
        row.querySelector<HTMLButtonElement>("[data-mobility-video-thumb='pails-rails']")?.click();
        await Promise.resolve();
      });
      const close = document.body.querySelector<HTMLButtonElement>("[data-testid='chrome-form-clip-close']");
      const sheet = document.body.querySelector<HTMLElement>("[data-form-player]");
      expect(close).not.toBeNull();
      expect(sheet).not.toBeNull();
      gesture(close!, mark!, pointerType);
      expect(document.body.querySelector("[data-form-player]")).toBeNull();
      expect(row.getAttribute("data-done")).toBe("false");
      expect(mark?.textContent).toContain("Mark done");

      await act(async () => {
        row.querySelector<HTMLButtonElement>("[data-mobility-video-thumb='pails-rails']")?.click();
        await Promise.resolve();
      });
      const backdrop = document.body.querySelector<HTMLElement>("[data-form-player]");
      expect(backdrop).not.toBeNull();
      gesture(backdrop!, mark!, pointerType);
      expect(document.body.querySelector("[data-form-player]")).toBeNull();
      expect(row.getAttribute("data-done")).toBe("false");
      expect(mark?.textContent).toContain("Mark done");
    },
  );

  it("keeps the stick figure when no clip is configured", () => {
    render([
      drill({
        key: "straddle-lean",
        name: "Straddle lean",
      }),
    ]);
    const row = card("straddle-lean");
    expect(row.querySelector("[data-mobility-figure='straddle-lean']")).not.toBeNull();
    expect(row.querySelector("[data-testid='mobility-video-thumb-img']")).toBeNull();
    expect(row.querySelector("[data-testid='mobility-video-play']")).toBeNull();
    expect(row.querySelector("[data-testid='chrome-watch-form']")).toBeNull();
    expect(row.textContent).not.toContain("Watch form");
  });

  it("keeps the stick figure for a non-YouTube clip and still offers Watch form", () => {
    render([
      drill({
        key: "frog-rocks",
        name: "Frog rocks",
        videoUrl: "https://example.com/not-a-clip",
      }),
    ]);
    const row = card("frog-rocks");
    expect(row.querySelector("[data-mobility-figure='frog-rocks']")).not.toBeNull();
    expect(row.querySelector("[data-mobility-video-thumb]")).toBeNull();
    expect(row.textContent).toContain("Watch form");
  });

  it("falls back to the stick figure after every thumbnail source fails", () => {
    render([
      drill({
        key: "straddle-lean",
        name: "Straddle lean",
        videoUrl: STRADDLE_URL,
      }),
    ]);
    const row = card("straddle-lean");
    const stills = youtubeThumbSrcs(STRADDLE_URL);
    expect(stills.length).toBeGreaterThan(0);
    for (const still of stills) {
      const img = row.querySelector<HTMLImageElement>("[data-testid='mobility-video-thumb-img']");
      expect(img?.getAttribute("src")).toBe(still);
      act(() => {
        img?.dispatchEvent(new Event("error"));
      });
    }
    expect(row.querySelector("[data-mobility-figure='straddle-lean']")).not.toBeNull();
    expect(row.querySelector("[data-testid='mobility-video-thumb-img']")).toBeNull();
    expect(row.querySelector("[data-mobility-video-thumb]")).toBeNull();
    expect(row.textContent).toContain("Watch form");
  });
});
