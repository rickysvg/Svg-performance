// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareOrDownloadCard } from "@/lib/share-card-render";

const blob = new Blob(["png"], { type: "image/png" });

function setNavigator(extra: Record<string, unknown>, userAgent = "Mozilla/5.0 Test") {
  vi.stubGlobal("navigator", { userAgent, ...extra });
}

beforeEach(() => {
  document.body.innerHTML = "";
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shareOrDownloadCard", () => {
  it("opens the share sheet with the picture when files can be shared", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator({ canShare: () => true, share });
    await expect(shareOrDownloadCard(blob, "a.png")).resolves.toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0].files[0].name).toBe("a.png");
  });

  it("treats a closed share sheet as a cancel, not an error", async () => {
    const abort = Object.assign(new Error("closed"), { name: "AbortError" });
    setNavigator({ canShare: () => true, share: vi.fn().mockRejectedValue(abort) });
    await expect(shareOrDownloadCard(blob, "a.png")).resolves.toBe("cancelled");
    expect(document.querySelector("[data-share-preview]")).toBeNull();
  });

  it("downloads in a browser when the share is refused", async () => {
    const denied = Object.assign(new Error("gesture"), { name: "NotAllowedError" });
    setNavigator({ canShare: () => true, share: vi.fn().mockRejectedValue(denied) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await expect(shareOrDownloadCard(blob, "a.png")).resolves.toBe("downloaded");
    expect(click).toHaveBeenCalled();
  });

  it("shows the press-and-hold picture in the iPhone app when the share is refused", async () => {
    const denied = Object.assign(new Error("gesture"), { name: "NotAllowedError" });
    setNavigator(
      { canShare: () => true, share: vi.fn().mockRejectedValue(denied) },
      "Mozilla/5.0 (iPhone) SVGPerformanceApp/1 (ios)",
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await expect(shareOrDownloadCard(blob, "a.png")).resolves.toBe("preview");
    expect(click).not.toHaveBeenCalled();
    const sheet = document.querySelector("[data-share-preview]");
    expect(sheet?.querySelector("img")?.getAttribute("src")).toMatch(/^data:/);
    expect(sheet?.textContent).toContain("Press and hold");
    sheet?.querySelector("button")?.dispatchEvent(new Event("click"));
    expect(document.querySelector("[data-share-preview]")).toBeNull();
  });

  it("shows the picture in the app when the web view has no file share at all", async () => {
    setNavigator({}, "Mozilla/5.0 (iPhone) SVGPerformanceApp/1 (ios)");
    await expect(shareOrDownloadCard(blob, "a.png")).resolves.toBe("preview");
  });
});
