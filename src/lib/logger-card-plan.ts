/**
 * The logger card reads the programmed slot first, then a swap or undo overlay,
 * then an exercise the member added. After Remove, the programmed row is gone
 * until reload, so Undo has to put the overlay back immediately.
 */
export type LoggerCardPlan = {
  name?: string;
  sets: number;
  reps: string;
  loadText?: string;
  restSeconds: number;
  logMode?: string;
  notes?: string;
};

export function loggerPlanForCard<T extends LoggerCardPlan>(input: {
  planned?: T | null;
  overlay?: T | null;
  added?: T | null;
}): T | null {
  return input.planned ?? input.overlay ?? input.added ?? null;
}

/** Overlay written back when Undo restores a removed programmed exercise. */
export function overlayFromRemovedPlan(plan: LoggerCardPlan): LoggerCardPlan {
  return {
    name: plan.name,
    sets: plan.sets,
    reps: plan.reps,
    loadText: plan.loadText ?? "",
    restSeconds: plan.restSeconds,
    logMode: plan.logMode ?? "",
    notes: plan.notes ?? "",
  };
}
