"use client";

import { useState } from "react";
import { useWorkoutMove } from "@/components/training/WorkoutMove";
import { nextIntentSeq } from "@/lib/plan-intent";
import { submitPlanIntent } from "@/lib/plan-intent-outbox";
import { moveBackDayLabel } from "@/lib/week-plan-swaps";

export function MoveBackButton({
  sessionKey,
  weekStart,
  home,
  originWeekStart,
  title,
}: {
  sessionKey: string;
  weekStart: string;
  home: string;
  /** Set when Move back must return the session to a different week than the one on screen. */
  originWeekStart?: string;
  title?: string;
}) {
  const move = useWorkoutMove();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const crossWeek = Boolean(originWeekStart && originWeekStart !== weekStart);
  const homeLabel = crossWeek && originWeekStart ? moveBackDayLabel(home, originWeekStart) : home;

  return (
    <div data-move-back-row={sessionKey}>
      <button
        type="button"
        data-move-back={home}
        disabled={pending}
        onClick={() => {
          setError("");
          setPending(true);
          const run = move
            ? move.moveHome(sessionKey, weekStart, home, title)
              : submitPlanIntent({
                sessionKey,
                weekStart,
                toDay: home,
                ...(crossWeek && originWeekStart ? { fromWeekStart: originWeekStart } : {}),
                intentSeq: nextIntentSeq(sessionKey),
                intent: "restore",
              });
          void run
            .then((result) => {
              if (result.error) setError(result.error);
            })
            .finally(() => setPending(false));
        }}
        className="text-sm font-semibold text-[#CBF805] underline-offset-4 hover:underline disabled:opacity-60"
      >
        {pending ? "Moving…" : `Move back to ${homeLabel}`}
      </button>
      {error ? (
        <p className="mt-1 text-sm text-[#FF3B3B]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
