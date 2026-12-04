export type DraftSyncResult =
  | { ok: true; updatedAt: string }
  | { ok: false; stale?: boolean; updatedAt?: string | null };

/**
 * Keep the later instant. A late autosave response must not move the base
 * backward past a swap that already landed.
 */
export function laterUpdatedAt(current: string, incoming: string | null | undefined) {
  if (!incoming) return current;
  const next = new Date(incoming).getTime();
  const prev = new Date(current).getTime();
  if (!Number.isFinite(next)) return current;
  if (!Number.isFinite(prev) || next > prev) return new Date(next).toISOString();
  return current;
}

/**
 * What to do after one autosave round-trip.
 *
 * The payload that just finished may be the sets from before the last
 * keystroke, or from before a swap. Those sets are not applied back onto the
 * screen. When the screen moved, or the write was rejected because a newer
 * save landed, the next send uses the rows on screen now and the later base.
 * A stale write is retried once so a rejected base cannot drop the reps and
 * load the member just typed.
 */
export function nextDraftSyncStep(input: {
  result: DraftSyncResult;
  baseUpdatedAt: string;
  retried: boolean;
  screenChangedSinceSend: boolean;
}): { baseUpdatedAt: string; sendAgain: boolean } {
  if (input.result.ok) {
    return {
      baseUpdatedAt: laterUpdatedAt(input.baseUpdatedAt, input.result.updatedAt),
      sendAgain: input.screenChangedSinceSend,
    };
  }
  if (input.result.stale && !input.retried && input.result.updatedAt) {
    return {
      baseUpdatedAt: laterUpdatedAt(input.baseUpdatedAt, input.result.updatedAt),
      sendAgain: true,
    };
  }
  return { baseUpdatedAt: input.baseUpdatedAt, sendAgain: false };
}
