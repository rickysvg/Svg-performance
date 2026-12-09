import { estimateSessionMinutes } from "@/lib/exercise-media";

/** Every printed session stays inside an hour. Same exercises; extra carry sets go first. */
export const SESSION_CAP_MINUTES = 60;

type CappedExercise = {
  name: string;
  sets: number;
  restSeconds: number;
  reps?: string;
  logMode?: string;
  planSlot?: string | null;
  planMain?: boolean;
};

function isPower(exercise: CappedExercise) {
  if (
    exercise.planSlot === "power" ||
    exercise.planSlot === "contrast" ||
    exercise.planSlot === "french" ||
    exercise.planSlot === "warmup"
  ) {
    return true;
  }
  return /\b(jump|bound|throw|plyo|med-ball|medicine ball)\b/i.test(exercise.name);
}

function canDropSet(exercise: CappedExercise) {
  return exercise.sets > 1 && !exercise.planMain && !isPower(exercise);
}

/**
 * Drop accessory sets, then long rests, until the estimate fits.
 * Does not remove an exercise or change its name.
 */
export function fitSessionToCap<T extends CappedExercise>(
  exercises: T[],
  capMinutes = SESSION_CAP_MINUTES,
): T[] {
  if (estimateSessionMinutes(exercises) <= capMinutes) return exercises;
  const next = exercises.map((exercise) => ({ ...exercise }));
  let guard = 0;
  while (estimateSessionMinutes(next) > capMinutes && guard < 80) {
    guard += 1;
    const drop = next
      .map((exercise, index) => ({ exercise, index }))
      .filter(({ exercise }) => canDropSet(exercise))
      .sort(
        (a, b) =>
          b.exercise.sets - a.exercise.sets || b.exercise.restSeconds - a.exercise.restSeconds,
      )[0];
    if (drop) {
      next[drop.index] = { ...next[drop.index]!, sets: next[drop.index]!.sets - 1 };
      continue;
    }
    const rest = next
      .map((exercise, index) => ({ exercise, index }))
      .filter(({ exercise }) => exercise.restSeconds > 60)
      .sort((a, b) => b.exercise.restSeconds - a.exercise.restSeconds)[0];
    if (!rest) break;
    const shaved = Math.max(60, rest.exercise.restSeconds - 15);
    next[rest.index] = { ...next[rest.index]!, restSeconds: shaved };
  }
  return next;
}
