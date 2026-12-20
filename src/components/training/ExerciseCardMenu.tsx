"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { anchorPopover } from "@/lib/popover-anchor";
import { swapExerciseAction, undoExerciseSwapAction } from "@/app/actions/exercise-swap";
import { exerciseSlotHasLoggedSets } from "@/lib/exercise-swap-store";
import {
  removeExerciseAction,
  undoExerciseRemovalAction,
} from "@/app/actions/exercise-removal";
import type { LibraryExercise } from "@/lib/exercise-library";
import { bestSwapReplacements, cleanSwapName, swapAlreadyInWorkoutMessage } from "@/lib/exercise-swap";
import type { WorkoutSet } from "@prisma/client";
import type { WorkoutSetInput } from "@/lib/workouts";
import { ExerciseLibrarySheet } from "@/components/training/ExerciseLibrarySheet";
import { showRemoveToast } from "@/components/training/RemoveToast";

function removalSetInput(set: WorkoutSet): WorkoutSetInput {
  return {
    exerciseName: set.exerciseName,
    setNumber: set.setNumber,
    reps: set.reps,
    loadValue: set.loadValue,
    loadUnit: "lb",
    logMode: (set.logMode || undefined) as WorkoutSetInput["logMode"],
    durationSeconds: set.durationSeconds,
    completed: set.completed,
    notes: set.notes ?? "",
    prescriptionKey: set.prescriptionKey ?? "",
    rir: set.rir ?? "",
  };
}

type Source = {
  sets: number;
  reps: string;
  loadText: string;
  restSeconds: number;
  logMode?: string;
  notes?: string;
};

export function ExerciseCardMenu({
  programSlug,
  dayNumber,
  programDayId,
  originalName,
  currentName,
  source,
  weightAccess,
  workoutSessionId,
  canRemove,
  getCurrentSets,
  snapshotSets,
  onSetsReplaced,
  onSwapped,
  onRestored,
  loggedNames = [],
  releasedNames = [],
}: {
  programSlug: string;
  dayNumber: number;
  programDayId?: string;
  originalName: string;
  currentName: string;
  source: Source;
  weightAccess: "gym" | "none";
  workoutSessionId?: string;
  canRemove: boolean;
  getCurrentSets?: () => WorkoutSetInput[];
  snapshotSets?: () => WorkoutSet[];
  onSetsReplaced?: (sets: WorkoutSet[], focusName?: string, updatedAt?: string | null) => void;
  onSwapped?: (
    name: string,
    prescription: {
      sets: number;
      reps: string;
      loadText: string;
      restSeconds: number;
      logMode: string;
      notes: string;
    },
  ) => void;
  /** Undo after Remove puts the card's prescription back before the page reloads. */
  onRestored?: (
    name: string,
    prescription: {
      sets: number;
      reps: string;
      loadText: string;
      restSeconds: number;
      logMode: string;
      notes: string;
    },
  ) => void;
  /** Names this member has logged, most recent first. Best replacements prefer them. */
  loggedNames?: string[];
  releasedNames?: readonly string[];
}) {
  const router = useRouter();
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"session" | "block">("session");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [clearPrompt, setClearPrompt] = useState<{
    scope: "session" | "block";
    choice: LibraryExercise;
  } | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    function place() {
      const button = buttonRef.current;
      const panel = panelRef.current;
      if (!button || !panel) return;
      const next = anchorPopover(
        button.getBoundingClientRect(),
        { width: panel.offsetWidth || 176, height: panel.offsetHeight || 96 },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setMenuPos((current) =>
        current && current.left === next.left && current.top === next.top ? current : next,
      );
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [menuOpen]);

  function closeSheet() {
    setOpen(false);
    setError("");
  }

  function applySets(sets: WorkoutSet[] | null, focusName?: string, updatedAt?: string | null) {
    if (sets && onSetsReplaced) onSetsReplaced(sets, focusName, updatedAt);
    else router.refresh();
  }

  const suggestions = bestSwapReplacements({
    name: currentName,
    equipment: weightAccess,
    loggedNames,
    releasedNames,
  });

  function requestSwap(nextScope: "session" | "block", choice: LibraryExercise) {
    const currentSets = getCurrentSets?.() ?? [];
    if (exerciseSlotHasLoggedSets(currentSets, currentName)) {
      setOpen(false);
      setClearPrompt({ scope: nextScope, choice });
      return;
    }
    confirm(nextScope, choice);
  }

  function confirm(nextScope: "session" | "block", choice: LibraryExercise) {
    const replacementName = choice.name;
    const currentSets = getCurrentSets?.() ?? [];
    const before = snapshotSets?.().map((set) => ({ ...set })) ?? null;
    const previousName = currentName;
    const already = currentSets.some(
      (set) =>
        cleanSwapName(set.exerciseName) === cleanSwapName(replacementName) &&
        cleanSwapName(set.exerciseName) !== cleanSwapName(currentName),
    );
    setError("");
    startTransition(async () => {
      const result = await swapExerciseAction({
        programSlug,
        dayNumber,
        programDayId,
        originalName,
        currentName,
        replacementName,
        scope: nextScope,
        workoutSessionId,
        source,
        currentSets,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      closeSheet();
      onSwapped?.(result.replacementName, result.prescription);
      applySets(result.sets, result.replacementName, result.updatedAt);
      const setDelta = result.prescription.sets - source.sets;
      const previousPrescription = {
        sets: source.sets,
        reps: source.reps,
        loadText: source.loadText,
        restSeconds: source.restSeconds,
        logMode: source.logMode ?? "",
        notes: source.notes ?? "",
      };
      showRemoveToast({
        message: already
          ? swapAlreadyInWorkoutMessage(result.replacementName)
          : `Swapped to ${result.replacementName}.`,
        undo: async () => {
          onSwapped?.(previousName, previousPrescription);
          if (before) applySets(before);
          const restored = await undoExerciseSwapAction({
            programSlug,
            dayNumber,
            programDayId,
            originalName,
            restoredName: previousName,
            undoneName: result.replacementName,
            scope: nextScope,
            workoutSessionId,
            currentSets: before ? before.map(removalSetInput) : undefined,
            setDelta,
            prescription: previousPrescription,
          });
          if (!restored.ok) {
            onSwapped?.(result.replacementName, result.prescription);
            applySets(result.sets);
            showRemoveToast({ message: restored.error });
            return;
          }
          applySets(restored.sets ?? before);
        },
      });
    });
  }

  function remove() {
    if (!canRemove || pending) return;
    setError("");
    const before = snapshotSets?.().map((set) => ({ ...set })) ?? null;
    startTransition(async () => {
      const result = await removeExerciseAction({
        programSlug,
        dayNumber,
        programDayId,
        originalName,
        exerciseName: currentName,
        workoutSessionId,
        currentSets: getCurrentSets?.(),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMenuOpen(false);
      applySets(result.sets);
      const removalId = result.removalId;
      const removedSets = result.sets?.map(removalSetInput);
      const removedPlan = {
        sets: source.sets,
        reps: source.reps,
        loadText: source.loadText,
        restSeconds: source.restSeconds,
        logMode: source.logMode ?? "",
        notes: source.notes ?? "",
      };
      showRemoveToast({
        message: `Removed ${currentName}.`,
        undo: async () => {
          onRestored?.(currentName, removedPlan);
          if (before) applySets(before);
          const restored = await undoExerciseRemovalAction({
            removalId,
            programDayId,
            workoutSessionId,
            currentSets: removedSets ?? getCurrentSets?.(),
          });
          if (!restored.ok) {
            applySets(result.sets);
            showRemoveToast({ message: restored.error });
            return;
          }
          applySets(restored.sets);
        },
      });
    });
  }

  return (
    <>
      <div ref={menuRef} className="relative shrink-0">
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`Options for ${currentName}`}
          data-exercise-menu={currentName}
          disabled={pending}
          onClick={() => {
            setError("");
            setMenuPos(null);
            setMenuOpen((value) => !value);
          }}
          className="inline-flex h-[30px] min-w-8 shrink-0 items-center justify-center rounded-full border border-line px-2.5 text-xs font-semibold disabled:opacity-60"
        >
          ···
        </button>
        {menuOpen && typeof document !== "undefined"
          ? createPortal(
          <div
            ref={panelRef}
            role="menu"
            aria-label={`Options for ${currentName}`}
            data-exercise-menu-panel
            style={{
              position: "fixed",
              top: menuPos?.top ?? 0,
              left: menuPos?.left ?? 0,
              visibility: menuPos ? "visible" : "hidden",
              width: "11rem",
            }}
            className="pointer-events-auto z-[90] w-44 max-w-[calc(100vw-1rem)] overflow-hidden rounded-2xl border border-line bg-card shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              data-swap={currentName}
              onClick={() => {
                setMenuOpen(false);
                setScope("session");
                setOpen(true);
              }}
              className="flex min-h-11 w-full items-center px-3 text-left text-sm font-semibold"
            >
              Swap
            </button>
            <button
              type="button"
              role="menuitem"
              data-remove-exercise={currentName}
              disabled={!canRemove || pending}
              onClick={remove}
              className="flex min-h-11 w-full items-center border-t border-line px-3 text-left text-sm font-semibold disabled:text-muted"
            >
              Remove
            </button>
            {!canRemove ? (
              <p className="border-t border-line px-3 py-2 text-xs text-muted">
                Keep at least one exercise.
              </p>
            ) : null}
            {error ? <p className="px-3 pb-2 text-xs text-red-600">{error}</p> : null}
          </div>,
          document.body,
        )
          : null}
      </div>
      {open && typeof document !== "undefined" ? (
        <ExerciseLibrarySheet
          variant="swap"
          sheetName={currentName}
          title="Swap"
          subtitle={currentName}
          weightAccess={weightAccess}
          excludeName={currentName}
          nearName={currentName}
          pending={pending}
          error={error}
          suggestions={suggestions}
          scope={scope}
          allowBlock={Boolean(programSlug)}
          onScope={setScope}
          onQuickPick={(choice) => requestSwap(scope, choice)}
          onClose={closeSheet}
          footer={(choice) => (
            <>
              <p className="text-sm">
                <span className="font-semibold">{choice.name}</span>
                <span className="text-muted">
                  {" "}
                  keeps a prescription that fits it. Logged sets on this exercise start over.
                </span>
              </p>
              <div className="flex min-w-0 flex-row gap-2" data-swap-confirm>
                <button
                  type="button"
                  disabled={pending}
                  data-swap-scope="session"
                  onClick={() => requestSwap("session", choice)}
                  className="touch-target flex-1 rounded-full bg-accent text-sm font-semibold text-black disabled:opacity-60"
                >
                  This session
                </button>
                <button
                  type="button"
                  disabled={pending || !programSlug}
                  data-swap-scope="block"
                  onClick={() => requestSwap("block", choice)}
                  className="touch-target flex-1 rounded-full border border-line text-sm font-semibold disabled:opacity-60"
                >
                  Rest of the block
                </button>
              </div>
            </>
          )}
        />
      ) : null}
      {clearPrompt && typeof document !== "undefined"
        ? createPortal(
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70 px-4 pb-6 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="swap-clear-title"
            data-swap-clear
            className="w-full max-w-sm rounded-3xl bg-card px-5 py-5"
          >
            <p id="swap-clear-title" className="font-display text-lg uppercase tracking-wide">
              Swap and clear logged sets?
            </p>
            <p className="mt-2 text-sm text-muted">
              {currentName} already has logged sets. {clearPrompt.choice.name} starts empty.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                data-swap-clear-confirm
                disabled={pending}
                onClick={() => {
                  const next = clearPrompt;
                  setClearPrompt(null);
                  confirm(next.scope, next.choice);
                }}
                className="touch-target w-full rounded-full bg-accent text-base font-semibold text-black disabled:opacity-60"
              >
                Swap and clear logged sets
              </button>
              <button
                type="button"
                data-swap-clear-cancel
                onClick={() => setClearPrompt(null)}
                className="touch-target w-full rounded-full border border-line text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
