"use client";

import { useActionState, useMemo, useState } from "react";
import { saveMobilityLogAction, type MobilityActionState } from "@/app/actions/mobility";
import { StatusBanner } from "@/components/StatusBanner";
import { MobilityClipThumb } from "@/components/mobility/MobilityClipThumb";
import { FormClipPlayer } from "@/components/training/FormClipPlayer";

export type ChecklistDrill = {
  key: string;
  name: string;
  prescription: string;
  cues: string;
  advanced: boolean;
  videoUrl?: string;
  sides: "none" | "each";
  holdSeconds: number | null;
  reps: number | null;
  sets: number;
  /** Prescribed seconds for this drill, repeats included, for one side. */
  seconds: number;
};

type DrillState = { done: boolean; value: string };

/**
 * The drill cards on a routine page. Each card can be checked off, and the hold
 * (or reps) can be typed. One button saves everything as a logged mobility session,
 * which Progress counts.
 */
export function MobilityChecklist({
  routineId,
  drills,
}: {
  routineId: string;
  drills: ChecklistDrill[];
}) {
  const [state, action, pending] = useActionState(saveMobilityLogAction, {} as MobilityActionState);
  const [items, setItems] = useState<DrillState[]>(() =>
    drills.map((drill) => ({
      done: false,
      value: String(drill.holdSeconds ?? drill.reps ?? ""),
    })),
  );
  const [minutes, setMinutes] = useState("");

  const doneCount = items.filter((item) => item.done).length;
  const estimate = useMemo(() => {
    let seconds = 0;
    drills.forEach((drill, index) => {
      if (items[index]?.done) seconds += drill.seconds * (drill.sides === "each" ? 2 : 1);
    });
    return Math.max(0, Math.round(seconds / 60));
  }, [drills, items]);

  function update(index: number, patch: Partial<DrillState>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  let rowIndex = 0;
  const rowCount = drills.reduce((sum, drill) => sum + (drill.sides === "each" ? 2 : 1), 0);

  return (
    <form action={action} className="space-y-3" data-mobility-checklist>
      <StatusBanner error={state.error} success={state.success} />
      <input type="hidden" name="routineId" value={routineId} />
      <input type="hidden" name="rowCount" value={rowCount} />
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold" data-testid="mobility-checklist-count">
          {doneCount} of {drills.length} done
        </p>
        <button
          type="button"
          onClick={() => setItems((current) => current.map((item) => ({ ...item, done: true })))}
          className="text-sm font-semibold text-accent underline"
        >
          Check all
        </button>
      </div>
      <ol className="space-y-3">
        {drills.map((drill, index) => {
          const item = items[index] ?? { done: false, value: "" };
          const sides = drill.sides === "each" ? (["left", "right"] as const) : ([""] as const);
          const unitLabel = drill.holdSeconds != null ? "Hold (s)" : drill.reps != null ? "Reps" : "";
          const rows = sides.map((side) => {
            const current = rowIndex;
            rowIndex += 1;
            return { side, index: current };
          });
          return (
            <li
              key={drill.key}
              data-testid={`mobility-drill-${drill.key}`}
              data-done={item.done ? "true" : "false"}
              className={`rounded-2xl border px-4 py-3 ${
                item.done ? "border-accent bg-accent/10" : "border-line bg-card"
              }`}
            >
              <div className="flex items-start gap-3">
                <MobilityClipThumb blockKey={drill.key} title={drill.name} videoUrl={drill.videoUrl} />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {drill.name}
                    {drill.advanced ? " · advanced" : ""}
                  </p>
                  <p className="text-sm text-muted">{drill.prescription}</p>
                  <p className="mt-1 text-sm">{drill.cues}</p>
                  {drill.videoUrl ? (
                    <FormClipPlayer
                      name={drill.name}
                      url={drill.videoUrl}
                      className="mt-2 text-sm font-semibold text-accent"
                    >
                      Watch form
                    </FormClipPlayer>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 flex items-end gap-3">
                <button
                  type="button"
                  aria-pressed={item.done}
                  data-testid={`mobility-drill-toggle-${drill.key}`}
                  onClick={() => update(index, { done: !item.done })}
                  className={`touch-target flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border text-sm font-semibold ${
                    item.done ? "border-accent bg-accent text-black" : "border-line text-foreground"
                  }`}
                >
                  <span aria-hidden>{item.done ? "✓" : "○"}</span>
                  {item.done ? "Done" : "Mark done"}
                </button>
                {unitLabel ? (
                  <label className="block w-24 shrink-0 text-xs font-medium">
                    {unitLabel}
                    <input
                      inputMode="numeric"
                      value={item.value}
                      aria-label={`${drill.name} ${unitLabel}`}
                      data-testid={`mobility-drill-value-${drill.key}`}
                      onChange={(event) =>
                        update(index, { value: event.target.value.replace(/[^0-9]/g, ""), done: true })
                      }
                      className="mt-1 w-full rounded-xl border border-line bg-background px-2 py-2.5 text-base text-foreground"
                    />
                  </label>
                ) : null}
              </div>
              {rows.map((row) => (
                <span key={row.index}>
                  <input type="hidden" name={`rows.${row.index}.exerciseKey`} value={drill.key} />
                  <input type="hidden" name={`rows.${row.index}.side`} value={row.side} />
                  {item.done ? (
                    <>
                      <input type="hidden" name={`rows.${row.index}.done`} value="on" />
                      <input
                        type="hidden"
                        name={`rows.${row.index}.holdSeconds`}
                        value={drill.holdSeconds != null ? item.value : ""}
                      />
                      <input
                        type="hidden"
                        name={`rows.${row.index}.reps`}
                        value={drill.holdSeconds == null && drill.reps != null ? item.value : ""}
                      />
                      <input type="hidden" name={`rows.${row.index}.sets`} value={drill.sets} />
                    </>
                  ) : null}
                </span>
              ))}
            </li>
          );
        })}
      </ol>
      <label className="block text-sm font-medium">
        Minutes (optional)
        <input
          name="minutes"
          inputMode="numeric"
          value={minutes}
          onChange={(event) => setMinutes(event.target.value.replace(/[^0-9]/g, ""))}
          placeholder={doneCount > 0 ? `About ${estimate} from the drills you checked` : "Check drills, or type minutes"}
          data-testid="mobility-checklist-minutes"
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3 text-foreground"
        />
      </label>
      <button
        type="submit"
        data-testid="mobility-checklist-save"
        disabled={pending || (doneCount === 0 && minutes === "")}
        className="touch-target w-full rounded-full bg-accent text-base text-black disabled:opacity-50"
      >
        {pending ? "Saving…" : doneCount > 0 ? `Save session (${doneCount} of ${drills.length} done)` : "Save session"}
      </button>
      <p className="text-xs text-muted">Saved sessions show up on Progress.</p>
    </form>
  );
}
