import { estimateSessionMinutes } from "@/lib/exercise-media";
import { exerciseSetRole, isConditioningIntervalName } from "@/lib/set-budget";
import { isDeloadWeekIndex, isTestingWeekIndex } from "@/lib/training-cycle";

/**
 * Opt-in heavier targets for the written plan.
 * The logger, saved workouts, and stored sessions are not rewritten here.
 * Fight week, deload, and test weeks stay as written. Power work stays fast.
 */

export const INTENSITY_SESSION_CAP_MIN = 60;

const BAR_STEP_LB = 5;
const BELT_STEP_LB = 10;

export type LiftLog = {
  name: string;
  reps: number;
  loadLb: number;
};

export type MoreIntensityPrefs = {
  enabled?: boolean | null;
  sessionLengthMin?: number | null;
  logs?: readonly LiftLog[] | null;
};

export type IntensityExercise = {
  name: string;
  sets: number;
  reps: string;
  loadText: string;
  restSeconds: number;
  logMode?: string;
  notes?: string;
  planSlot?: string | null;
  planMain?: boolean;
  planLift3?: boolean;
};

export type IntensityBeatSet = {
  exerciseName: string;
  reps: number | null;
  loadLb: number | null;
  writtenReps: number | null;
  writtenLoadLb: number | null;
};

export type IntensitySession = {
  id: string;
  status: string;
  difficultyRating: string;
  performedAt?: Date | null;
  sets: readonly IntensityBeatSet[];
};

const HARD_RATINGS = new Set(["hard", "very_hard", "extremely_difficult"]);

const BELT_NAME = /\b(pull-?ups?|chin-?ups?|dips?|belt squats?|muscle-?ups?)\b/i;
const FAST_NAME = /\b(jump|bound|throw|plyo|explosive|med-ball|medicine ball|shadow)\b/i;

export function moreIntensityVisible(input: {
  experienceLevel?: string | null;
  competitionStatus?: string | null;
}) {
  if ((input.competitionStatus ?? "").trim() === "pro") return true;
  return (input.experienceLevel ?? "").trim() === "advanced";
}

export function moreIntensityOn(input: {
  moreIntensity?: boolean | null;
  experienceLevel?: string | null;
  competitionStatus?: string | null;
}) {
  return Boolean(input.moreIntensity) && moreIntensityVisible(input);
}

/** Hard cap 60. A missing typical length uses that cap. 30 and 45 stay as chosen. */
export function intensitySessionBudget(sessionLengthMin?: number | null) {
  if (sessionLengthMin == null || !Number.isFinite(sessionLengthMin) || sessionLengthMin <= 0) {
    return INTENSITY_SESSION_CAP_MIN;
  }
  return Math.min(INTENSITY_SESSION_CAP_MIN, Math.round(sessionLengthMin));
}

export function intensityWeekPaused(input: {
  weekIndex?: number | null;
  campPhase?: string | null;
}) {
  if (input.campPhase === "taper") return true;
  if (input.weekIndex == null || !Number.isFinite(input.weekIndex)) return false;
  if (isTestingWeekIndex(input.weekIndex)) return true;
  const campOwnsWeek =
    input.campPhase === "base" || input.campPhase === "build" || input.campPhase === "peak";
  if (!campOwnsWeek && isDeloadWeekIndex(input.weekIndex)) return true;
  return false;
}

export function writtenRepCeiling(reps: string | null | undefined) {
  const nums = (reps ?? "").match(/\d+/g)?.map(Number) ?? [];
  if (nums.length === 0) return null;
  return Math.max(...nums);
}

/** Rep scheme lives after the last "::" on a prescription key. */
export function writtenRepsFromKey(key: string | null | undefined) {
  const text = key ?? "";
  const marker = text.lastIndexOf("::");
  if (marker < 0) return null;
  return writtenRepCeiling(text.slice(marker + 2));
}

export function setBeatWritten(set: IntensityBeatSet) {
  const beatReps =
    set.writtenReps != null && set.reps != null && set.reps > set.writtenReps;
  const beatLoad =
    set.writtenLoadLb != null && set.loadLb != null && set.loadLb > set.writtenLoadLb;
  return beatReps || beatLoad;
}

/**
 * Suggest the toggle. Never turns it on.
 * The same lift has to beat its written reps or load on two completed sessions.
 * A hard or very hard rating on the newest completed session, or a go-lighter
 * readiness note, keeps the note hidden.
 */
export function moreIntensitySuggestion(input: {
  enabled: boolean;
  eligible: boolean;
  dismissed: boolean;
  readinessNote?: string | null;
  sessions: readonly IntensitySession[];
}): { show: boolean } {
  if (input.enabled || !input.eligible || input.dismissed) return { show: false };
  if (input.readinessNote && /go(?:ing)? lighter/i.test(input.readinessNote)) {
    return { show: false };
  }
  const completed = newestFirst(
    input.sessions.filter((session) => session.status === "complete"),
  );
  if (completed.length === 0) return { show: false };
  if (HARD_RATINGS.has(completed[0]?.difficultyRating ?? "")) return { show: false };

  const beats = new Map<string, Set<string>>();
  for (const session of completed) {
    for (const set of session.sets) {
      if (!setBeatWritten(set)) continue;
      const name = set.exerciseName.trim().toLowerCase();
      if (!name) continue;
      const ids = beats.get(name) ?? new Set<string>();
      ids.add(session.id);
      beats.set(name, ids);
    }
  }
  for (const ids of beats.values()) {
    if (ids.size >= 2) return { show: true };
  }
  return { show: false };
}

export function applyMoreIntensity<T extends IntensityExercise>(
  exercises: T[],
  input: MoreIntensityPrefs & { weekIndex?: number | null; campPhase?: string | null },
): T[] {
  if (!input.enabled || intensityWeekPaused(input)) return exercises;

  const logs = input.logs ?? [];
  let next = exercises.map((exercise) => intensifyOne(exercise, logs));
  const budget = intensitySessionBudget(input.sessionLengthMin);
  if (estimateSessionMinutes(next) > budget) return next;

  for (let index = 0; index < next.length; index += 1) {
    const exercise = next[index];
    if (!exercise || !isAccessory(exercise)) continue;
    const trial = next.map((row, rowIndex) =>
      rowIndex === index ? { ...row, sets: row.sets + 1, loadText: asExtraSet(row.loadText) } : row,
    );
    if (estimateSessionMinutes(trial) > budget) continue;
    next = trial;
  }
  return next;
}

function newestFirst<T extends { performedAt?: Date | null }>(sessions: readonly T[]) {
  if (!sessions.some((session) => session.performedAt)) return [...sessions];
  return [...sessions].sort((a, b) => (b.performedAt?.getTime() ?? 0) - (a.performedAt?.getTime() ?? 0));
}

function sameLift(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function isBeltLoad(name: string) {
  return BELT_NAME.test(name);
}

function staysFast(exercise: IntensityExercise) {
  if (
    exercise.planSlot === "power" ||
    exercise.planSlot === "contrast" ||
    exercise.planSlot === "french" ||
    exercise.planSlot === "warmup"
  ) {
    return true;
  }
  if (FAST_NAME.test(exercise.name)) return true;
  if (/\bbag rounds?\b/i.test(exercise.name)) return true;
  if (exercise.logMode === "timed_round" || isConditioningIntervalName(exercise.name, exercise.reps)) {
    return true;
  }
  if (exercise.planMain) return false;
  const blob = `${exercise.name} ${exercise.loadText} ${exercise.notes ?? ""}`;
  return /\b(fast|speed|crisp|floats)\b/i.test(blob);
}

function leaveAsWritten(exercise: IntensityExercise) {
  if (staysFast(exercise)) return true;
  const blob = `${exercise.name} ${exercise.loadText} ${exercise.notes ?? ""}`;
  if (/\bneck\b/i.test(exercise.name)) return true;
  if (/\bno weight\b|\bgentle\b|\bnever a max\b/i.test(blob)) return true;
  return false;
}

function isMainLift(exercise: IntensityExercise) {
  if (leaveAsWritten(exercise)) return false;
  if (exercise.planSlot) return exercise.planSlot === "strength" && exercise.planMain === true;
  return (exercise.logMode ?? "load_reps") === "load_reps" && exerciseSetRole(exercise) === "main";
}

function isAccessory(exercise: IntensityExercise) {
  if (leaveAsWritten(exercise) || isMainLift(exercise)) return false;
  return (
    exercise.planSlot === "strength" ||
    exercise.planSlot === "density" ||
    exercise.planSlot === "gpp"
  );
}

function withNote(loadText: string, note: string) {
  if (loadText.includes(note)) return loadText;
  const body = loadText.trim();
  return body ? `${body} · ${note}` : note;
}

function tightenRir(loadText: string, floor: number) {
  return loadText.replace(/\b(\d+)(?:\s*-\s*(\d+))?\s*RIR\b/i, (full, lowText, highText) => {
    const low = Number(lowText);
    if (low <= floor) return full;
    const nextLow = Math.max(floor, low - 1);
    if (highText == null) return `${nextLow} RIR`;
    const nextHigh = Math.max(nextLow, Number(highText) - 1);
    return nextLow === nextHigh ? `${nextLow} RIR` : `${nextLow}-${nextHigh} RIR`;
  });
}

function raiseMaxPercent(loadText: string, points: number) {
  return loadText.replace(/~(\d+)%\s+of\s+(a|an)\s+(\d+)-rep max/gi, (full, pctText, article, repText) => {
    const kind = Number(repText);
    if (kind !== 5 && kind !== 8) return full;
    const cap = kind === 5 ? 92 : 85;
    const next = Math.min(cap, Number(pctText) + points);
    return `~${next}% of ${article} ${kind}-rep max`;
  });
}

function roundUpTo5(value: number) {
  return Math.ceil(value / 5) * 5;
}

function bestWorkingLoad(name: string, reps: string, logs: readonly LiftLog[]) {
  const ceiling = writtenRepCeiling(reps);
  const mine = logs.filter((log) => sameLift(log.name, name) && log.loadLb > 0 && log.reps > 0);
  if (mine.length === 0) return null;
  const near =
    ceiling == null
      ? mine
      : mine.filter((log) => log.reps >= Math.max(1, ceiling - 2) && log.reps <= ceiling + 2);
  const pool = near.length > 0 ? near : mine;
  return pool.reduce((best, log) => (log.loadLb > best.loadLb ? log : best));
}

function writePoundTarget(loadText: string, pounds: number, belt: boolean) {
  const phrase = belt ? `~${pounds} lb added` : `~${pounds} lb`;
  if (/~\d+%\s+of\s+(?:a|an)\s+\d+-rep max/i.test(loadText)) {
    return loadText.replace(/~\d+%\s+of\s+(?:a|an)\s+\d+-rep max/i, phrase);
  }
  if (/\bRIR\b/i.test(loadText)) return loadText.replace(/\bRIR\b/i, `RIR · ${phrase}`);
  return `${phrase} · ${loadText}`;
}

function accessoryCue(exercise: IntensityExercise, logs: readonly LiftLog[]) {
  const best = bestWorkingLoad(exercise.name, exercise.reps, logs);
  if (!best) return "Last set heavier.";
  const target = roundUpTo5(best.loadLb + (isBeltLoad(exercise.name) ? BELT_STEP_LB : BAR_STEP_LB));
  return isBeltLoad(exercise.name) ? `Last set ~${target} lb added.` : `Last set ~${target} lb.`;
}

function asExtraSet(loadText: string) {
  if (/Extra last set/i.test(loadText)) return loadText;
  const weighed = loadText.match(/Last set (~[\d.]+ lb(?: added)?)\./i);
  if (weighed) return loadText.replace(weighed[0], `Extra last set ${weighed[1]}.`);
  if (/Last set heavier\./i.test(loadText)) return loadText.replace(/Last set heavier\./i, "Extra last set.");
  return withNote(loadText, "Extra last set.");
}

function intensifyOne<T extends IntensityExercise>(exercise: T, logs: readonly LiftLog[]): T {
  if (isMainLift(exercise)) return intensifyMain(exercise, logs);
  if (isAccessory(exercise)) return intensifyAccessory(exercise, logs);
  return exercise;
}

function intensifyMain<T extends IntensityExercise>(exercise: T, logs: readonly LiftLog[]): T {
  const floor = exercise.planLift3 ? 2 : 0;
  const belt = isBeltLoad(exercise.name);
  const best = bestWorkingLoad(exercise.name, exercise.reps, logs);
  if (!best) {
    let loadText = tightenRir(raiseMaxPercent(exercise.loadText, belt ? 5 : 3), floor);
    if (belt) loadText = withNote(loadText, "Added belt load.");
    return { ...exercise, loadText };
  }
  const target = roundUpTo5(best.loadLb + (belt ? BELT_STEP_LB : BAR_STEP_LB));
  let loadText = tightenRir(writePoundTarget(exercise.loadText, target, belt), floor);
  const ceiling = writtenRepCeiling(exercise.reps);
  const beatReps =
    ceiling != null && logs.some((log) => sameLift(log.name, exercise.name) && log.reps > ceiling);
  loadText = withNote(
    loadText,
    beatReps
      ? "Optional top set: one heavier set if the working sets stay fast."
      : "Optional higher-rep opener before the working sets.",
  );
  return { ...exercise, loadText };
}

function intensifyAccessory<T extends IntensityExercise>(exercise: T, logs: readonly LiftLog[]): T {
  const belt = isBeltLoad(exercise.name);
  const best = bestWorkingLoad(exercise.name, exercise.reps, logs);
  let loadText = exercise.loadText;
  if (!best) {
    loadText = tightenRir(raiseMaxPercent(loadText, belt ? 5 : 3), exercise.planLift3 ? 2 : 0);
    if (belt) loadText = withNote(loadText, "Added belt load.");
  }
  loadText = withNote(loadText, accessoryCue(exercise, logs));
  return { ...exercise, loadText };
}
