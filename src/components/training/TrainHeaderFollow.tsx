"use client";

import { useSearchParams } from "next/navigation";
import { trainHeaderDay, trainSessionSubtitle } from "@/lib/train-header";

function useShownDay(knownDays: readonly string[], fallbackDay: string) {
  const searchParams = useSearchParams();
  return trainHeaderDay(searchParams.get("day"), knownDays, fallbackDay);
}

/** Header subtitle under "Training". */
export function TrainHeaderSubtitle({
  knownDays,
  fallbackDay,
  todayDay,
  campText,
}: {
  knownDays: readonly string[];
  fallbackDay: string;
  todayDay: string;
  /** Fight camp keeps its own subtitle. */
  campText?: string | null;
}) {
  const shown = useShownDay(knownDays, fallbackDay);
  return (
    <p className="mt-1 text-sm text-muted" data-train-subtitle>
      {campText || trainSessionSubtitle(shown, todayDay)}
    </p>
  );
}

/** Block and week label, taken from the shown day's plan week. */
export function TrainBlockWeekLabel({
  knownDays,
  fallbackDay,
  labels,
}: {
  knownDays: readonly string[];
  fallbackDay: string;
  labels: Record<string, string>;
}) {
  const shown = useShownDay(knownDays, fallbackDay);
  return (
    <p className="font-display mt-2 text-xs uppercase tracking-wide text-accent" data-block-week>
      {labels[shown] ?? labels[fallbackDay] ?? ""}
    </p>
  );
}
