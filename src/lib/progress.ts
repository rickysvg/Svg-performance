import { BAGWORK_PRESCRIPTION, bagworkTrainingLoadFromSession } from "@/lib/bagwork";
import { isBikeIntervalName } from "@/lib/bike-sessions";
import { sessionHasLoggedWork, setCountsForTotals } from "@/lib/logged-work";
import { volumeInUnit, type LoadUnit } from "@/lib/units";
import type { WorkoutSession, WorkoutSet } from "@prisma/client";

type SessionWithSets = WorkoutSession & { sets: WorkoutSet[] };

export type ProgressPoint = {
  id: string;
  label: string;
  performedAt: string;
  volume: number;
  setCount: number;
};

export type ExerciseBest = {
  exerciseName: string;
  bestLoad: number;
  unit: LoadUnit;
  date: string;
};

export function sessionAppearsOnProgress(session: {
  status: string;
  sets: {
    prescriptionKey?: string | null;
    exerciseName?: string | null;
    reps?: number | null;
    loadValue?: number | null;
    durationSeconds?: number | null;
    completed?: boolean | null;
    skipped?: boolean | null;
    notes?: string | null;
    logMode?: string | null;
  }[];
}) {
  if (session.status === "complete") return sessionHasLoggedWork(session.sets);
  if (session.status !== "partial") return false;
  // A partial lift used to vanish from the week. History still listed it.
  // Count it when a set was actually logged, same as a partial round or bike.
  return session.sets.some((set) => {
    if (setCountsForTotals(set, session.status)) return true;
    const key = set.prescriptionKey ?? "";
    return (
      key.startsWith("round:") ||
      key === BAGWORK_PRESCRIPTION ||
      isBikeIntervalName(set.exerciseName ?? "")
    );
  });
}

export function buildProgressSummary(
  sessions: SessionWithSets[],
  displayUnit: LoadUnit,
) {
  const completed = sessions.filter((session) => sessionAppearsOnProgress(session));
  const points: ProgressPoint[] = [...completed]
    .sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime())
    .map((session) => {
      const lifting = session.sets.reduce((sum, set) => {
        if (!setCountsForTotals(set, session.status)) return sum;
        if (set.logMode === "load_timed") return sum;
        return sum + volumeInUnit(set.reps, set.loadValue, set.loadUnit, displayUnit);
      }, 0);
      const volume = lifting + bagworkTrainingLoadFromSession(session);
      return {
        id: session.id,
        label: session.title,
        performedAt: session.performedAt.toISOString(),
        volume: Math.round(volume),
        setCount: session.sets.filter((set) => setCountsForTotals(set, session.status)).length,
      };
    });

  const bestByExercise = new Map<string, ExerciseBest>();
  for (const session of completed) {
    for (const set of session.sets) {
      if (!setCountsForTotals(set, session.status) || set.loadValue == null) {
        continue;
      }
      const load = volumeInUnit(1, set.loadValue, set.loadUnit, displayUnit);
      const current = bestByExercise.get(set.exerciseName);
      if (!current || load > current.bestLoad) {
        bestByExercise.set(set.exerciseName, {
          exerciseName: set.exerciseName,
          bestLoad: Math.round(load * 10) / 10,
          unit: displayUnit,
          date: session.performedAt.toISOString(),
        });
      }
    }
  }

  const last = completed[0];
  return {
    sessionCount: completed.length,
    lastSessionTitle: last?.title ?? null,
    lastSessionAt: last?.performedAt.toISOString() ?? null,
    points,
    exerciseBests: [...bestByExercise.values()].sort((a, b) =>
      a.exerciseName.localeCompare(b.exerciseName),
    ),
  };
}
