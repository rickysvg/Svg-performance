/** @vitest-environment jsdom */
import { createElement, type ReactNode } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkInNoteHref } from "@/lib/weekly-checkin-shared";
import type { CheckInHomeState } from "@/lib/weekly-checkin";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...props
  }: {
    href: string;
    children?: ReactNode;
    prefetch?: boolean;
  }) => {
    void prefetch;
    return createElement("a", { href, ...props }, children);
  },
}));

vi.mock("@/lib/weekly-checkin", () => ({
  getCheckInHomeState: vi.fn(),
}));

import { CheckInHomeBanner } from "@/components/checkin/CheckInHomeBanner";
import { getCheckInHomeState } from "@/lib/weekly-checkin";

const getState = vi.mocked(getCheckInHomeState);

function homeState(overrides: Partial<CheckInHomeState> = {}): CheckInHomeState {
  return {
    allowed: true,
    due: false,
    weekKey: "2026-10-18",
    submitted: false,
    unseenReply: false,
    unseenReplyId: null,
    ...overrides,
  };
}

describe("home coach-note notice", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  beforeEach(() => {
    getState.mockReset();
    document.body.innerHTML = "";
    document.body.appendChild(mount);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
  });

  async function render() {
    const view = await CheckInHomeBanner({
      userId: "member",
      now: new Date("2026-10-19T02:30:00.000Z"),
      timeZone: "America/Denver",
    });
    root = createRoot(mount);
    await act(async () => {
      root?.render(view);
    });
  }

  it("opens the sent note, even when a check-in is also due", async () => {
    getState.mockResolvedValue(
      homeState({ due: true, unseenReply: true, unseenReplyId: "ck_flagged" }),
    );
    await render();
    const link = mount.querySelector("[data-testid=home-coach-note]");
    expect(link).toBeInstanceOf(HTMLAnchorElement);
    expect(link?.getAttribute("href")).toBe(checkInNoteHref("ck_flagged"));
    expect(link?.getAttribute("href")).not.toBe("/checkin");
    expect(mount.textContent).toContain("Open it and read the note.");
    expect(mount.querySelector("[data-testid=home-checkin-due]")).toBeNull();
  });

  it("keeps a due check-in on the check-in form when there is no note", async () => {
    getState.mockResolvedValue(homeState({ due: true }));
    await render();
    const link = mount.querySelector("[data-testid=home-checkin-due]");
    expect(link?.getAttribute("href")).toBe("/checkin");
    expect(mount.querySelector("[data-testid=home-coach-note]")).toBeNull();
  });
});
