/**
 * Weekday overlay for a session move.
 * Lives outside React so a calendar refresh can remount the page without
 * putting the card back on the day the server has not caught up to yet.
 */
export type SessionPull = {
  sessionKey: string;
  title: string;
  heavy: boolean;
  toWeekStart: string;
  toWeekday: string;
};

let placements: Record<string, string> = {};
let pulls: SessionPull[] = [];
const listeners = new Set<() => void>();
const EMPTY: Record<string, string> = {};
const EMPTY_PULLS: SessionPull[] = [];

export function getPlanPlacements() {
  return placements;
}

export function getServerPlanPlacements() {
  return EMPTY;
}

export function subscribePlanPlacements(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(next: Record<string, string>) {
  if (next === placements) return;
  placements = next;
  for (const listener of listeners) listener();
}

export function replacePlanPlacements(next: Record<string, string>) {
  publish(next);
  return placements;
}

export function getSessionPulls() {
  return pulls;
}

export function getServerSessionPulls() {
  return EMPTY_PULLS;
}

export function replaceSessionPulls(next: SessionPull[]) {
  pulls = next;
  for (const listener of listeners) listener();
  return pulls;
}

export function upsertSessionPull(pull: SessionPull) {
  pulls = [...pulls.filter((row) => row.sessionKey !== pull.sessionKey), pull];
  for (const listener of listeners) listener();
}

export function clearSessionPull(sessionKey: string) {
  if (!pulls.some((row) => row.sessionKey === sessionKey)) return;
  pulls = pulls.filter((row) => row.sessionKey !== sessionKey);
  for (const listener of listeners) listener();
}

export function resetPlanPlacementsForTests() {
  placements = {};
  pulls = [];
  for (const listener of listeners) listener();
}
