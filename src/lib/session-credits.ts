import { gymExerciseKey } from "@/lib/gym-exercise";
import { setQualifiesForCredit } from "@/lib/logged-work";
import { convertLoad, isLoadUnit, type LoadUnit } from "@/lib/units";

export type ExerciseCredit = {
  pr: string;
  badge: string;
};

type CreditSet = {
  exerciseName?: string | null;
  loadValue?: number | null;
  loadUnit?: string | null;
  reps?: number | null;
  durationSeconds?: number | null;
  logMode?: string | null;
  completed?: boolean | null;
  skipped?: boolean | null;
  prescriptionKey?: string | null;
};

/**
 * The exercise that actually moved the bar. Lift badges follow that set,
 * not the card that happens to sit next to it on the plan.
 */
export function liftBadgeExerciseName(sets: readonly CreditSet[], unit: LoadUnit) {
  let best = 0;
  let name: string | null = null;
  for (const set of sets) {
    const exerciseName = (set.exerciseName ?? "").trim();
    const loadUnit = set.loadUnit ?? "";
    if (!exerciseName || set.loadValue == null || !isLoadUnit(loadUnit)) continue;
    if (!setQualifiesForCredit(set)) continue;
    const value = convertLoad(set.loadValue, loadUnit, unit);
    if (value > best) {
      best = value;
      name = exerciseName;
    }
  }
  return name;
}

/**
 * PRs and a lift badge land on the exercise named on the set.
 * The first headline for an exercise wins, so the heaviest mark stays when
 * the list is already sorted heaviest-first.
 */
export function creditsByExerciseName(input: {
  prs: ReadonlyArray<{ exerciseName: string; kind?: string; headline: string }>;
  badgeTitle?: string | null;
  badgeExerciseName?: string | null;
}) {
  const map = new Map<string, ExerciseCredit>();
  const slot = (name: string) => {
    const key = gymExerciseKey(name);
    const current = map.get(key) ?? { pr: "", badge: "" };
    map.set(key, current);
    return current;
  };
  for (const pr of input.prs) {
    if (pr.kind === "most_rounds") continue;
    const name = pr.exerciseName.trim();
    if (!name || !pr.headline) continue;
    const row = slot(name);
    if (!row.pr) row.pr = pr.headline;
  }
  const badgeName = input.badgeExerciseName?.trim() ?? "";
  const badge = input.badgeTitle?.trim() ?? "";
  if (badgeName && badge) slot(badgeName).badge = badge;
  return map;
}
