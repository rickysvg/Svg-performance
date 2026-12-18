/** @vitest-environment jsdom */
import { act } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { FormClipPlayer } from "@/components/training/FormClipPlayer";

/**
 * jsdom does not hit-test. A real browser dispatches each event after
 * pointerdown to whatever node is still under the finger. If the sheet
 * unmounts early, the rest of the gesture — including click — goes to the
 * logger control that was covered (Finish / SAVE, or Cancel).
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

describe("form clip sheet close does not click the logger", () => {
  let root: Root | null = null;
  const mount = document.createElement("div");
  const calls = { finish: 0, cancel: 0 };

  function renderLogger() {
    act(() => {
      root?.unmount();
    });
    root = null;
    calls.finish = 0;
    calls.cancel = 0;
    document.body.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(
        <div>
          <button
            type="submit"
            data-save-workout=""
            onClick={() => {
              calls.finish += 1;
            }}
          >
            SAVE
          </button>
          <button
            type="button"
            data-logger-cancel="open"
            onClick={() => {
              calls.cancel += 1;
            }}
          >
            Cancel
          </button>
          <FormClipPlayer name="Back squat" url="https://example.com/not-a-clip">
            Watch form
          </FormClipPlayer>
        </div>,
      );
    });
  }

  function openSheet() {
    act(() => {
      mount.querySelector<HTMLButtonElement>("[data-testid='chrome-watch-form']")?.click();
    });
    const sheet = document.body.querySelector<HTMLElement>("[data-form-player]");
    const close = document.body.querySelector<HTMLButtonElement>("[data-testid='chrome-form-clip-close']");
    expect(sheet).not.toBeNull();
    expect(close).not.toBeNull();
    return {
      sheet: sheet!,
      close: close!,
      finish: mount.querySelector<HTMLButtonElement>("[data-save-workout]")!,
      cancel: mount.querySelector<HTMLButtonElement>("[data-logger-cancel]")!,
    };
  }

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    mount.remove();
    document.body.innerHTML = "";
  });

  it.each(["mouse", "touch"] as const)(
    "Close on %s closes the sheet and does not activate Finish or Cancel",
    (pointerType) => {
      renderLogger();
      const { close, finish } = openSheet();
      gesture(close, finish, pointerType);
      expect(calls.finish).toBe(0);
      expect(calls.cancel).toBe(0);
      expect(document.body.querySelector("[data-form-player]")).toBeNull();

      renderLogger();
      const again = openSheet();
      gesture(again.close, again.cancel, pointerType);
      expect(calls.finish).toBe(0);
      expect(calls.cancel).toBe(0);
      expect(document.body.querySelector("[data-form-player]")).toBeNull();
    },
  );

  it.each(["mouse", "touch"] as const)(
    "backdrop on %s closes the sheet and does not activate Finish or Cancel",
    (pointerType) => {
      renderLogger();
      const { sheet, finish } = openSheet();
      gesture(sheet, finish, pointerType);
      expect(calls.finish).toBe(0);
      expect(calls.cancel).toBe(0);
      expect(document.body.querySelector("[data-form-player]")).toBeNull();

      renderLogger();
      const again = openSheet();
      gesture(again.sheet, again.cancel, pointerType);
      expect(calls.finish).toBe(0);
      expect(calls.cancel).toBe(0);
      expect(document.body.querySelector("[data-form-player]")).toBeNull();
    },
  );

  it("keeps the sheet up through pointerdown and pointerup, then closes on click", () => {
    renderLogger();
    const { close, finish } = openSheet();
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"] as const) {
      act(() => {
        close.dispatchEvent(eventFor(type, "touch"));
      });
      expect(close.isConnected).toBe(true);
      expect(calls.finish).toBe(0);
    }
    act(() => {
      close.dispatchEvent(eventFor("click", "touch"));
    });
    expect(close.isConnected).toBe(false);
    expect(calls.finish).toBe(0);
    expect(document.body.querySelector("[data-form-player]")).toBeNull();
    act(() => {
      finish.click();
    });
    expect(calls.finish).toBe(1);
  });

  it("does not close when the tap lands on the panel, and Escape does not press Finish or Cancel", () => {
    renderLogger();
    const { finish, cancel } = openSheet();
    const dialog = document.body.querySelector("[role='dialog']");
    expect(dialog).not.toBeNull();
    gesture(dialog!, finish, "mouse");
    expect(document.body.querySelector("[data-form-player]")).not.toBeNull();
    expect(calls.finish).toBe(0);
    expect(calls.cancel).toBe(0);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.body.querySelector("[data-form-player]")).toBeNull();
    expect(calls.finish).toBe(0);
    expect(calls.cancel).toBe(0);
    act(() => {
      cancel.click();
    });
    expect(calls.cancel).toBe(1);
    expect(calls.finish).toBe(0);
  });
});
