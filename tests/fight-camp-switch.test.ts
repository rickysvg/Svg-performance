/** @vitest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
}));

import { FightCampOptIn } from "@/components/training/FightCampOptIn";

describe("fight camp switch", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
  });

  function renderSwitch(enabled: boolean) {
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(
        createElement(FightCampOptIn, {
          enabled,
          todayKey: "2026-12-07",
          fightDate: enabled ? "2027-01-23" : "",
          weightClass: enabled ? "170 lb class" : "",
          summary: enabled ? "Sat 23 Jan · 170 lb class" : "",
        }),
      );
    });
    const button = mount.querySelector<HTMLButtonElement>('[data-testid="training-fight-camp"]');
    const knob = button?.querySelector("span");
    if (!button || !knob) throw new Error("switch did not render");
    return { button, knob };
  }

  async function click(target: Element, detail = 1) {
    await act(async () => {
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
    });
  }

  it("toggles from a click on the visible knob, not only the row", async () => {
    const { button, knob } = renderSwitch(false);
    expect(button.getAttribute("role")).toBe("switch");
    expect(button.getAttribute("aria-checked")).toBe("false");
    expect(mount.querySelector('[data-testid="training-fight-date"]')).toBeNull();

    await click(knob);
    expect(button.getAttribute("aria-checked")).toBe("true");
    expect(mount.querySelector('[data-testid="training-fight-date"]')).toBeTruthy();

    await click(knob);
    expect(button.getAttribute("aria-checked")).toBe("false");
    expect(mount.querySelector('[data-testid="training-fight-date"]')).toBeNull();
  });

  it("toggles once from the keyboard and ignores the extra detail-0 click", async () => {
    const { button } = renderSwitch(false);
    await act(async () => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    });
    expect(button.getAttribute("aria-checked")).toBe("true");

    await click(button, 0);
    expect(button.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(button.getAttribute("aria-checked")).toBe("false");
  });

  it("submits cancel when the saved camp switch is clicked", async () => {
    const { knob } = renderSwitch(true);
    const form = mount.querySelector("form");
    if (!form) throw new Error("cancel form missing");
    const submit = vi.fn();
    form.requestSubmit = submit;

    await click(knob);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(mount.querySelector("[data-fight-camp-opt-in]")?.getAttribute("data-fight-camp-opt-in")).toBe(
      "on",
    );
  });
});
