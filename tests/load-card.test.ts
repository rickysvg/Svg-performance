/** @vitest-environment jsdom */
import { createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot } from "react-dom/client";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { LoadCard } from "@/components/home/LoadCard";

describe("load card breakdown", () => {
  it("opens lifting and bagwork for each session when the card is tapped", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(LoadCard, {
          value: "1.5k",
          unit: "lb + bag load",
          sessions: [
            { id: "lift", name: "Strength", dayKey: "2026-10-21", lifting: 1425, bagwork: 0 },
            { id: "bag", name: "All hooks", dayKey: "2026-10-21", lifting: 0, bagwork: 84 },
          ],
          children: createElement("p", null, "Rounds"),
        }),
      );
    });

    const button = host.querySelector("[data-load-card]");
    const panel = host.querySelector("[data-load-breakdown]");
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expect(panel).toBeInstanceOf(HTMLElement);
    if (!(button instanceof HTMLButtonElement) || !(panel instanceof HTMLElement)) return;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    expect(button.textContent).toContain("Load");
    expect(button.textContent).toContain("1.5k");

    await act(async () => {
      button.click();
    });

    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain("Strength");
    expect(panel.textContent).toContain("All hooks");
    expect(panel.textContent).toContain("Wed Oct 21");
    expect(panel.textContent).toContain("Lifting");
    expect(panel.textContent).toContain("1425 lb");
    expect(panel.textContent).toContain("Bagwork");
    expect(panel.textContent).toContain("84");
    expect(panel.className).toContain("bg-black/60");
    expect(panel.className).not.toContain("bg-white");
    expect(panel.querySelector("[data-load-session='lift'] .font-display")?.textContent).toBe("Strength");

    await act(async () => {
      button.click();
    });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);

    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});
