import type { SessionPull } from "@/lib/plan-placement-store";

export type PlacementActivity = {
  sessionKey?: string;
  weekday?: string;
  title?: string;
  heavy?: boolean;
};

export type PlacementDay<T extends PlacementActivity> = {
  weekday?: string;
  activities: T[];
};

/**
 * Move workout cards onto the weekday a move or undo just committed.
 * The server list can lag. Cards already sitting on the target day stay put.
 */
/** Pull a moved card back onto its home weekday while the server list is still on today. */
export function placementAfterMoveBack(
  placements: Record<string, string>,
  sessionKey: string,
  home: string,
) {
  if (placements[sessionKey] === home) return placements;
  return { ...placements, [sessionKey]: home };
}

export function applySessionPlacements<T extends PlacementActivity>(
  days: PlacementDay<T>[],
  placements: Record<string, string>,
): PlacementDay<T>[] {
  const keys = Object.keys(placements);
  if (keys.length === 0) return days;
  const moved = new Map<string, T>();
  let hid = false;
  const stripped = days.map((day) => ({
    ...day,
    activities: day.activities.filter((activity) => {
      const target = activity.sessionKey ? placements[activity.sessionKey] : undefined;
      if (!target || !activity.sessionKey) return true;
      const home = day.weekday ?? activity.weekday;
      if (!home || target === home) return true;
      const namedDay = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(target);
      if (!namedDay) {
        // "away" hides the copy still on its home weekday while a cross-week move saves.
        // A card the server already moved off that weekday stays, so Do today cannot vanish.
        const originDay = activity.sessionKey.split(":")[0] ?? "";
        if (originDay && home !== originDay) return true;
        hid = true;
        return false;
      }
      moved.set(activity.sessionKey, { ...activity, weekday: target });
      return false;
    }),
  }));
  if (moved.size === 0) return hid ? stripped : days;
  return stripped.map((day) => {
    const extras = [...moved.values()].filter((activity) => activity.weekday === day.weekday);
    if (extras.length === 0) return day;
    return { ...day, activities: [...extras, ...day.activities] };
  });
}

/**
 * A cross-week Do today or Move back leaves the source week immediately
 * and shows a card on the destination week before the save returns.
 */
export function applyPulledSessions<T extends PlacementActivity>(
  days: PlacementDay<T>[],
  weekStart: string,
  pulls: readonly SessionPull[],
): PlacementDay<T>[] {
  if (pulls.length === 0) return days;
  const incoming = pulls.filter((pull) => pull.toWeekStart === weekStart);
  const leaving = new Set(
    pulls.filter((pull) => pull.toWeekStart !== weekStart).map((pull) => pull.sessionKey),
  );
  let next = days;
  if (leaving.size > 0) {
    next = days.map((day) => {
      const activities = day.activities.filter(
        (activity) => !activity.sessionKey || !leaving.has(activity.sessionKey),
      );
      return activities.length === day.activities.length ? day : { ...day, activities };
    });
  }
  for (const pull of incoming) {
    const present = next.some((day) =>
      day.activities.some((activity) => activity.sessionKey === pull.sessionKey),
    );
    if (present) continue;
    const stub = {
      kind: "workout",
      title: pull.title,
      subtitle: "",
      href: "/training",
      status: "scheduled",
      sessionKey: pull.sessionKey,
      weekday: pull.toWeekday,
      heavy: pull.heavy,
    } as unknown as T;
    const host = next.some((day) => day.weekday === pull.toWeekday);
    if (!host) continue;
    next = next.map((day) =>
      day.weekday === pull.toWeekday ? { ...day, activities: [stub, ...day.activities] } : day,
    );
  }
  return next;
}
