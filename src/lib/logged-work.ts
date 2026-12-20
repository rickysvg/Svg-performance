import { isBikeIntervalName } from "@/lib/bike-sessions";
import { historySessionText } from "@/lib/session-progress";
import { isDurationMode, parseDurationSeconds, resolveLogMode } from "@/lib/exercise-log-mode";
import { gymExerciseKey, loggedExerciseName } from "@/lib/gym-exercise";
import { defaultLoggedReps, parseAddedPlan } from "@/lib/logger-insert";
import { convertLoad, isLoadUnit } from "@/lib/units";

/**
 * Entered numbers mean the member did some work. They do not finish the day.
 * Done is sessionCountsAsPlannedCompletion: saved complete, with every
 * prescribed set ticked. One checked set stays partial.
 */

export type LoggedWorkSet = {
  reps?: number | null;
  loadValue?: number | null;
  durationSeconds?: number | null;
};

export function setHasLoggedWork(set: LoggedWorkSet) {
  if (typeof set.reps === "number" && Number.isFinite(set.reps)) return true;
  if (typeof set.loadValue === "number" && Number.isFinite(set.loadValue)) return true;
  if (
    typeof set.durationSeconds === "number" &&
    Number.isFinite(set.durationSeconds) &&
    set.durationSeconds > 0
  ) {
    return true;
  }
  return false;
}

/** Any entered set. Not a Done check — one logged set is still a partial day. */
export function sessionHasLoggedWork(sets: LoggedWorkSet[]) {
  return sets.some(setHasLoggedWork);
}

export type TickedSet = LoggedWorkSet & {
  completed?: boolean | null;
  exerciseName?: string | null;
};

/** A named carry, or a loaded walk whose dose is distance. Zercher stays a lift. */
export function isCarrySet(set: {
  exerciseName?: string | null;
  logMode?: string | null;
  prescriptionKey?: string | null;
}) {
  const name = set.exerciseName ?? "";
  if (/\bzercher\b/i.test(name)) return false;
  if (/\b(carry|farmer)\b/i.test(name)) return true;
  return (
    set.logMode === "load_timed" && isDistanceDose(prescriptionTextForSet(set.prescriptionKey))
  );
}

/** Distance in the meters field, or time in seconds. Weight is not required. */
export function carryHasDistanceOrTime(set: LoggedWorkSet & {
  exerciseName?: string | null;
  logMode?: string | null;
  prescriptionKey?: string | null;
}) {
  if (!isCarrySet(set)) return false;
  const meters =
    typeof set.reps === "number" &&
    Number.isFinite(set.reps) &&
    set.reps > 0 &&
    set.reps <= MAX_DISTANCE_METERS;
  const seconds =
    typeof set.durationSeconds === "number" &&
    Number.isFinite(set.durationSeconds) &&
    set.durationSeconds > 0;
  return meters || seconds;
}

/**
 * A ticked set counts on the finish header.
 * A carry counts once distance or time is entered, with or without weight.
 * A checked set the member confirmed with empty boxes counts too.
 * A checked lift still needs a real rep or time entry. Load alone does not.
 */
export function setIsTicked(set: TickedSet & { skipped?: boolean | null }) {
  if (set.skipped) return false;
  if (!set.completed) return false;
  if (isCarrySet(set)) {
    // Distance or time finishes the carry. Weight alone does not.
    // A confirmed empty check still counts.
    return carryHasDistanceOrTime(set) || !setHasLoggedWork(set);
  }
  return true;
}

/** Checked, and every number box is still empty. */
export function isEmptyCheckedSet(set: TickedSet & { skipped?: boolean | null }) {
  if (set.skipped || !set.completed) return false;
  return !setHasLoggedWork(set);
}

export function emptyCheckConfirmCopy(count: number) {
  if (count === 1) return "1 checked set has no numbers. Save it as done?";
  return `${count} checked sets have no numbers. Save them as done?`;
}

export type CountedSet = TickedSet & {
  /**
   * The member turned the check off on purpose. Distinct from an old finished
   * session whose checkboxes were simply never used.
   */
  skipped?: boolean | null;
};

/**
 * One rule for volume, load, charts, PRs, history lines, reports, and the finish total.
 *
 * - No reps, weight, time, or distance: never counts. Empty inputs are not work.
 * - Deliberately unticked (`skipped`): never counts, even on a finished session.
 * - Checked off, or a value the member typed: counts.
 * - Deliberately left matching the template, never edited and never ticked: does not count.
 * - A session saved complete: a value the member actually entered still counts
 *   when the checkbox was left off. That is the read-path backfill. A template
 *   default is not an entered value.
 * - A draft or partial save: only a checked set counts.
 */
export function setCountsForTotals(set: CountedSet, sessionStatus?: string | null) {
  if (set.skipped) return false;
  // Confirmed empty check, and a carry with distance or time. Same sets the header counts.
  if (set.completed && !setHasLoggedWork(set)) return true;
  if (set.completed && carryHasDistanceOrTime(set)) return true;
  if (!setHasLoggedWork(set)) return false;
  if (!setQualifiesForCredit(set)) return false;
  if (setIsUntickedPrefill(set)) return false;
  if (set.completed) return true;
  return sessionStatus === "complete";
}

/** Drop a template number the member never edited or ticked. A deliberate untick keeps its numbers. */
export function withoutUntouchedTemplate<T extends CountedSet>(set: T): T {
  if (set.skipped) return set;
  if (!setIsUntickedPrefill(set)) return set;
  return { ...set, reps: null, durationSeconds: null, completed: false };
}

/**
 * Typing a value marks the set done. Clearing every value unticks it.
 * A deliberate untick stays off until the member ticks the box again.
 * The live logger uses `withLoggedEntry` so Tab and typing never check the box.
 */
export function withEntryTick<T extends CountedSet>(set: T): T {
  if (set.skipped) return { ...set, completed: false };
  if (!setQualifiesForCredit(set)) return { ...set, completed: false };
  if (set.completed) return set;
  return { ...set, completed: true };
}

/**
 * Logger field commit. Typing or tabbing out of Reps, Lbs, or Sec keeps the
 * numbers and leaves the checkbox alone. Clearing every value still unticks.
 */
export function withLoggedEntry<T extends CountedSet>(set: T): T {
  if (set.skipped) return { ...set, completed: false };
  if (!setQualifiesForCredit(set)) return { ...set, completed: false };
  return set;
}

/**
 * Finish save. A value the member entered or ticked is done.
 * A deliberate untick stays out. An untouched template prefill is cleared
 * so it cannot become volume or a PR. An empty set stays empty.
 */
export function withFinishTick<T extends CountedSet>(set: T): T {
  if (set.skipped) return { ...set, completed: false };
  const plain = withoutUntouchedTemplate(set);
  if (plain !== set) return plain;
  if (setBlockedFromFinish(set) || !setHasLoggedWork(set)) return { ...set, completed: false };
  return { ...set, completed: true, skipped: false };
}

export function tickedSetCount(sets: TickedSet[]) {
  return sets.filter(setIsTicked).length;
}

export function tickedExerciseKeys(sets: TickedSet[]) {
  return sets.filter(setIsTicked).map((set) => gymExerciseKey(set.exerciseName ?? ""));
}

/** Catalog or saved-template dose. Missing rows count as zero. */
export function prescribedSetTotal(exercises: { sets?: number | null }[] | null | undefined) {
  return (exercises ?? []).reduce(
    (sum, exercise) => sum + Math.max(0, Math.round(exercise.sets ?? 0)),
    0,
  );
}

/**
 * Stored count wins. Otherwise the prescribed dose, then the set rows still
 * on the session. A null count must not treat one ticked row as the whole day.
 */
export function resolvedPlannedSetCount(
  session: { plannedSetCount?: number | null; sets: readonly unknown[] },
  prescribedCount?: number | null,
) {
  if (typeof session.plannedSetCount === "number" && session.plannedSetCount > 0) {
    return session.plannedSetCount;
  }
  if (typeof prescribedCount === "number" && prescribedCount > 0) return prescribedCount;
  return session.sets.length;
}

/**
 * A planned session is done only when it was saved complete, every planned
 * exercise has a ticked set, and the ticked count covers the sets prescribed
 * at start. One checked set, a draft, and status "partial" do not finish the day.
 * A push-up logged on a bike day does not finish the bike.
 */
export function sessionCountsAsPlannedCompletion(
  session: { status: string; sets: TickedSet[]; plannedSetCount?: number | null },
  plannedExerciseNames: string[],
  prescribedCount?: number | null,
) {
  if (session.status !== "complete") return false;
  const tickedCount = tickedSetCount(session.sets);
  if (tickedCount === 0) return false;
  // Null plannedSetCount falls through stored count, then dose, then rows.
  const plannedCount = resolvedPlannedSetCount(session, prescribedCount);
  if (plannedCount > 0 && tickedCount < plannedCount) return false;
  const ticked = tickedExerciseKeysForPlan(session.sets);
  if (plannedExerciseNames.length === 0) return true;
  const planned = plannedExerciseNames.map((name) => exerciseCompletionKey(name));
  // "Assault bike intervals" (the timer log) satisfies a card that says "Assault bike".
  if (planned.every((name) => ticked.includes(name))) return true;
  // Scaling can drop a catalog exercise the started session never contained.
  // A full prescription still finishes the day. A different exercise on that
  // day does not: the session has to share a planned name.
  const filled = plannedCount > 0 && tickedCount >= plannedCount;
  if (!filled) return false;
  const present = new Set(session.sets.map((set) => exerciseCompletionKey(set.exerciseName ?? "")));
  const missing = planned.filter((name) => !ticked.includes(name));
  return missing.every((name) => !present.has(name)) && planned.some((name) => ticked.includes(name));
}

/**
 * An off-plan log whose exercises were swapped is done when every logged
 * set is ticked and the count covers the dose. A stored planned count wins.
 * With no stored count, the swap still has to meet the scaled day dose:
 * two ticked sets on a 30-set day stay partial. A short log of the original
 * exercises stays partial too.
 */
export function offPlanSessionDone(
  session: { status: string; sets: TickedSet[]; plannedSetCount?: number | null },
  dose: number,
  planNames: readonly string[],
) {
  const stored =
    typeof session.plannedSetCount === "number" && session.plannedSetCount > 0
      ? session.plannedSetCount
      : null;
  const required = stored ?? (dose > 0 ? dose : null);
  const stamped = { ...session, plannedSetCount: required };
  if (sessionCountsAsPlannedCompletion(stamped, [...planNames])) return true;
  if (session.status !== "complete") return false;
  if (session.sets.length === 0 || !session.sets.every((set) => setIsTicked(set))) return false;
  const replaced = session.sets.some((set) => {
    const name = (set.exerciseName ?? "").trim();
    if (!name) return false;
    return !planNames.some((planned) => loggedNameMatchesPlanned(planned, name));
  });
  if (!replaced) return false;
  if (required != null && required > 0) return tickedSetCount(session.sets) >= required;
  return true;
}

/** Logger reps field. Above this is rejected on save. */
export const MAX_LOGGED_REPS = 100;
/**
 * A single logged load above this is not a lift. 1,245 lb is the reps/lbs
 * fields concatenated, not a bar. Real sets in this program stay under it.
 */
export const MAX_PLAUSIBLE_LOAD_LB = 1000;
/** Distance carries store meters in the reps column. A long walk is not a rep count. */
export const MAX_DISTANCE_METERS = 5000;

export const REPS_MAX_MESSAGE = "Reps max is 100.";

export type RepsField = {
  reps: number | null;
  error: string;
  /** What the input shows after this entry. A clamp displays 100, not the typed number. */
  display: string;
};

/** The note shows only while the typed integer is over the cap. 100 and below hide it. */
export function repsCapMessage(raw: string) {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return "";
  return Number(text) > MAX_LOGGED_REPS ? REPS_MAX_MESSAGE : "";
}

export function loggedRepsFromInput(raw: string): { value: number | null; error: string } {
  const text = raw.trim();
  if (!text) return { value: null, error: "" };
  if (!/^\d+$/.test(text)) return { value: null, error: "" };
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return { value: null, error: "" };
  if (value > MAX_LOGGED_REPS) return { value: MAX_LOGGED_REPS, error: repsCapMessage(text) };
  return { value, error: "" };
}

/** One keystroke. The result replaces the field; it does not wait for the previous clamp. */
export function nextRepsEntry(raw: string): RepsField {
  const parsed = loggedRepsFromInput(raw);
  return {
    reps: parsed.value,
    error: parsed.error,
    display: parsed.value == null ? "" : String(parsed.value),
  };
}

export type LoadField = {
  load: number | null;
  error: string;
  /** What the input shows. An implausible load stays visible so it can be edited, and is not stored. */
  display: string;
};

export type SecondsField = {
  seconds: number | null;
  error: string;
  display: string;
};

/** Seconds field. Digits stay in this field. Above 3600 is not stored. */
export function nextSecondsEntry(raw: string): SecondsField {
  const text = raw.trim();
  if (!text) return { seconds: null, error: "", display: "" };
  if (!/^\d+$/.test(text)) return { seconds: null, error: "", display: "" };
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return { seconds: null, error: "", display: "" };
  if (value > 3600) return { seconds: null, error: "Seconds max is 3600.", display: text };
  if (value === 0) return { seconds: null, error: "", display: "" };
  return { seconds: value, error: "", display: String(value) };
}

export function nextLoadEntry(raw: string): LoadField {
  const text = raw.trim();
  if (!text) return { load: null, error: "", display: "" };
  if (!/^\d*\.?\d*$/.test(text)) return { load: null, error: "", display: "" };
  if (text === ".") return { load: null, error: "", display: "." };
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return { load: null, error: "", display: "" };
  if (value > MAX_PLAUSIBLE_LOAD_LB) {
    return { load: null, error: `Lbs max is ${MAX_PLAUSIBLE_LOAD_LB}.`, display: text };
  }
  return { load: value, error: "", display: text };
}

/** Apply entries in order. Typing 99 after a clamp to 100 shows 99. */
export function applyRepsEntries(raws: readonly string[]): RepsField {
  let field: RepsField = { reps: null, error: "", display: "" };
  for (const raw of raws) field = nextRepsEntry(raw);
  return field;
}

export function prescriptionTextForSet(key: string | null | undefined) {
  const added = parseAddedPlan(key);
  if (added?.reps) return added.reps;
  return repsTextFromPrescriptionKey(key);
}

/**
 * Meters logged on a distance carry, including a draft that is already over the rep cap.
 * A timed carry (seconds + weight) is not a distance walk, even when the printed
 * dose says "30 m". Those seconds are the work that was logged.
 */
export function isDistanceLoggedSet(set: {
  logMode?: string | null;
  prescriptionKey?: string | null;
  exerciseName?: string | null;
  durationSeconds?: number | null;
}) {
  if (typeof set.durationSeconds === "number" && set.durationSeconds > 0) return false;
  if (isDistanceDose(prescriptionTextForSet(set.prescriptionKey))) return true;
  if (set.logMode !== "load_timed") return false;
  const name = set.exerciseName ?? "";
  return /\b(carry|farmer)\b/i.test(name) && !/\bzercher\b/i.test(name);
}

export function loggedCountCap(set: {
  logMode?: string | null;
  prescriptionKey?: string | null;
  exerciseName?: string | null;
  durationSeconds?: number | null;
}) {
  return isDistanceLoggedSet(set) ? MAX_DISTANCE_METERS : MAX_LOGGED_REPS;
}

export function loggedCountMessage(set: {
  reps?: number | null;
  logMode?: string | null;
  prescriptionKey?: string | null;
  exerciseName?: string | null;
  durationSeconds?: number | null;
}) {
  if (set.reps == null || !Number.isFinite(set.reps)) return null;
  const cap = loggedCountCap(set);
  if (set.reps >= 0 && set.reps <= cap) return null;
  if (isDistanceLoggedSet(set)) return `Distance should be between 0 and ${MAX_DISTANCE_METERS} m.`;
  return `Reps should be between 0 and ${MAX_LOGGED_REPS}.`;
}

/** First positive integer in a plan rep string, capped at 200. */
export function leadingPlanCount(text: string | null | undefined) {
  const match = String(text ?? "").match(/\d+/);
  if (!match) return null;
  const value = Number(match[0]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.min(200, Math.round(value));
}

const PLAN_TIME_UNIT = "(minutes|minute|mins|min|seconds|second|secs|sec)";
/** A metre or yard walk is not a rep count. Empty timed logs use this hold. */
const DISTANCE_HOLD_SECONDS = 30;

export function isDistanceDose(text: string) {
  return /\b(meters?|metres?|yards?)\b|\d+\s*m\b|\d+\s*yd\b/i.test(text);
}

type CreditSet = LoggedWorkSet & {
  logMode?: string | null;
  exerciseName?: string | null;
  prescriptionKey?: string | null;
  loadUnit?: string | null;
};

/** Missing unit is treated as pounds. The logger stores lb. */
export function loadWithinSanity(
  loadValue: number | null | undefined,
  loadUnit?: string | null,
) {
  if (loadValue == null) return true;
  if (!Number.isFinite(loadValue) || loadValue < 0) return false;
  if (loadValue === 0) return true;
  const raw = loadUnit ?? "";
  const unit = isLoadUnit(raw) ? raw : "lb";
  return convertLoad(loadValue, unit, "lb") <= MAX_PLAUSIBLE_LOAD_LB + 0.05;
}

/**
 * A set can be checked, saved, and credited only when its mode has real work.
 * Load with no reps is not a lift. A load past the sanity cap is not a lift.
 * Distance walks store meters in the reps column. Holds and rounds need time.
 */
export function setQualifiesForCredit(set: CreditSet) {
  if (!loadWithinSanity(set.loadValue, set.loadUnit)) return false;
  const reps = set.reps;
  const repsOk =
    typeof reps === "number" && Number.isFinite(reps) && reps > 0 && reps <= loggedCountCap(set);
  const secondsOk =
    typeof set.durationSeconds === "number" &&
    Number.isFinite(set.durationSeconds) &&
    set.durationSeconds > 0;
  if (isCarrySet(set)) return carryHasDistanceOrTime(set);
  if (isDistanceLoggedSet(set)) return repsOk;
  const mode = set.logMode ?? "";
  if (mode === "reps_only" || mode === "load_reps") return repsOk;
  if (mode === "timed" || mode === "timed_round" || mode === "load_timed") {
    if (secondsOk) return true;
    // The distance box stores meters in the reps column. Weight is optional.
    // Zercher stays a timed hold: reps alone are not the walk.
    if (mode === "load_timed" && repsOk && !/\bzercher\b/i.test(set.exerciseName ?? "")) return true;
    return false;
  }
  return repsOk || secondsOk;
}

/** Finish save drops these. A timed row that also has a rep count is left alone. */
export function setBlockedFromFinish(set: CreditSet) {
  if (!loadWithinSanity(set.loadValue, set.loadUnit)) return true;
  const mode = set.logMode ?? "";
  if (mode !== "load_reps" && mode !== "reps_only") return false;
  const reps = set.reps;
  return !(typeof reps === "number" && Number.isFinite(reps) && reps > 0 && reps <= MAX_LOGGED_REPS);
}

function secondsForUnit(count: number, unit: string) {
  const safe = Math.min(200, count);
  const seconds = unit.toLowerCase().startsWith("min") ? safe * 60 : safe;
  return Math.max(1, Math.round(seconds));
}

/**
 * Reps or seconds from a plan string.
 * "6 / side" is 6 reps. "3x5" and "3×5" are 5 reps, not 3.
 * "3:00" is 180 seconds. "1.5 min" is 90. "2 x 30 sec" is 30 seconds per set.
 * "1 min" is 60 seconds. A range such as "30–40 sec" uses the low end.
 * "20m" is a distance walk, logged as 30 seconds rather than 20 reps.
 */
export function planWorkFromText(text: string | null | undefined): {
  reps: number | null;
  seconds: number | null;
} {
  const raw = String(text ?? "").trim();
  if (!raw) return { reps: null, seconds: null };
  const clock = raw.match(/(\d{1,3}):([0-5]\d)/);
  if (clock) {
    const total = Number(clock[1]) * 60 + Number(clock[2]);
    if (total > 0) return { reps: null, seconds: Math.min(200 * 60, total) };
  }
  const range = raw.match(
    new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[-–—]\\s*\\d+(?:\\.\\d+)?\\s*${PLAN_TIME_UNIT}\\b`, "i"),
  );
  if (range) {
    const count = Number(range[1]);
    if (Number.isFinite(count) && count > 0) {
      return { reps: null, seconds: secondsForUnit(count, range[2] ?? "") };
    }
  }
  const timed = raw.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${PLAN_TIME_UNIT}\\b`, "i"));
  if (timed) {
    const count = Number(timed[1]);
    if (Number.isFinite(count) && count > 0) {
      return { reps: null, seconds: secondsForUnit(count, timed[2] ?? "") };
    }
  }
  if (isDistanceDose(raw)) return { reps: null, seconds: DISTANCE_HOLD_SECONDS };
  const setsByReps = raw.match(/(\d+)\s*[x×]\s*(\d+)/i);
  if (setsByReps) {
    const reps = leadingPlanCount(setsByReps[2]);
    return { reps, seconds: null };
  }
  return { reps: leadingPlanCount(raw), seconds: null };
}

/** Seconds to show in a timed set row before the member edits it. A logged hold stays. */
export function withPrescribedHold<
  T extends {
    exerciseName: string;
    durationSeconds?: number | null;
    logMode?: string | null;
    prescriptionKey?: string | null;
  },
>(set: T, plannedReps?: string | null): T {
  if (set.durationSeconds != null && set.durationSeconds > 0) return set;
  const reps = plannedReps || repsTextFromPrescriptionKey(set.prescriptionKey);
  const mode = resolveLogMode({ logMode: set.logMode, name: set.exerciseName, reps });
  if (mode !== "timed" && mode !== "load_timed") return set;
  const hold = prescribedHoldSeconds(reps, mode);
  if (hold == null) return set;
  return { ...set, durationSeconds: hold };
}

/** Seconds to show in a timed set row before the member edits it. */
export function prescribedHoldSeconds(reps: string | null | undefined, logMode?: string | null) {
  if (logMode !== "timed" && logMode !== "load_timed" && logMode !== "timed_round") return null;
  if (isDistanceDose(String(reps ?? ""))) return null;
  const seconds = planWorkFromText(reps).seconds;
  if (seconds == null || seconds <= 0) return null;
  return seconds;
}

/** Rep scheme stored on a programmed set, after the exercise name. */
export function repsTextFromPrescriptionKey(key: string | null | undefined) {
  const raw = String(key ?? "").trim();
  if (!raw || raw.startsWith("added|")) return "";
  const scheme = raw.includes("|") ? (raw.split("|").pop() ?? "") : raw;
  const parts = scheme.split("::");
  return parts.length > 1 ? parts.slice(1).join("::") : "";
}

/**
 * A checked set with an empty load still counts when the plan already
 * named the reps. Bodyweight and "no pounds typed" stay savable.
 */
export function withTickedPlanWork<T extends PersistSet>(set: T): T {
  if (!set.completed || setHasLoggedWork(set)) return set;
  const repsText = repsTextFromPrescriptionKey(set.prescriptionKey);
  if (isDistanceDose(repsText)) return set;
  const work = planWorkFromText(repsText);
  const timed = set.logMode === "timed" || set.logMode === "timed_round" || set.logMode === "load_timed";
  if (timed) {
    const seconds = work.seconds ?? work.reps;
    if (seconds == null) return set;
    return { ...set, durationSeconds: seconds };
  }
  if (work.reps == null) return set;
  return { ...set, reps: work.reps };
}

/** Timer logs use a different bike label than the day card. Other names stay on their gym key. */
export function loggedNameMatchesPlanned(plannedName: string, loggedName: string) {
  if (gymExerciseKey(plannedName) === gymExerciseKey(loggedName)) return true;
  return isBikeIntervalName(plannedName) && isBikeIntervalName(loggedName);
}

function exerciseCompletionKey(name: string) {
  if (isBikeIntervalName(name)) return "\0bike-interval";
  return gymExerciseKey(name);
}

function tickedExerciseKeysForPlan(sets: readonly TickedSet[]) {
  return sets.filter(setIsTicked).map((set) => exerciseCompletionKey(set.exerciseName ?? ""));
}

/**
 * The finish screen opens for a full save and for a partial that still has
 * work. A past log and a short round save both need that screen. A short
 * custom ride stays partial; it does not become a finished plan.
 */
export function sessionOpensFinishScreen(session: { status: string; backfilled?: boolean | null }) {
  return session.status === "complete" || session.status === "partial";
}

/** Logged numbers, or a check the member confirmed with the boxes left empty. */
export function sessionHasFinishWork(sets: TickedSet[]) {
  return sessionHasLoggedWork(sets) || sets.some((set) => setIsTicked(set));
}

/**
 * What /done should show. A session that exists is never missing.
 * A draft goes back to the logger. A confirmed finish, including carry
 * sets checked with no numbers, opens the finish screen.
 */
export function doneScreenDecision(session: {
  status: string;
  sets: TickedSet[];
} | null): "missing" | "open-logger" | "empty-partial" | "finish" {
  if (!session) return "missing";
  if (session.status === "partial" && !sessionHasLoggedWork(session.sets)) return "empty-partial";
  if (!sessionOpensFinishScreen(session)) return "open-logger";
  if (sessionHasFinishWork(session.sets)) return "finish";
  return "open-logger";
}

/**
 * The member tapped Finish. That write stores `complete` whether or not every
 * set was logged. A `partial` row is still an open mixed day (bag rounds with
 * Shadowbox left to tick). A Save draft stays `draft`. Set count is not the seal.
 */
export function sessionFinishSealed(session: { status?: string | null }) {
  return session.status === "complete";
}

/** History label. A short save reads partial, never complete. */
export function completionListLabel(session: {
  status: string;
  sets: TickedSet[];
  plannedSetCount?: number | null;
  programDay?: { exercises?: { name?: string | null; sets?: number | null }[] } | null;
}) {
  const dose = prescribedSetTotal(session.programDay?.exercises);
  const stored =
    sessionCountsAsPlannedCompletion(session, [], dose)
      ? "complete"
      : session.status === "complete"
        ? "partial"
        : session.status;
  const planned = session.programDay?.exercises ?? [];
  if (stored === "complete" && planned.length > 0) {
    const progress = sessionProgressLabel(exerciseSetProgress(planned, session.sets));
    if (progress?.endsWith("partial")) return "partial";
  }
  return stored;
}

/**
 * History count. Same line Calendar and the finish screen render.
 * Pass the scaled dose from calendarPlanDoses when the session is planned.
 */
export function historyCountLine(
  session: {
    status: string;
    sets: TickedSet[];
    plannedSetCount?: number | null;
    programDayId?: string | null;
    programDay?: { exercises?: { name?: string | null; sets?: number | null }[] } | null;
  },
  dose?: { dose?: number | null; exercises?: { name?: string | null; sets?: number | null }[] | null } | null,
) {
  return historySessionText(session, dose);
}

export type ExerciseProgressState = "complete" | "partial" | "open";

export type ExerciseSetProgress = {
  name: string;
  ticked: number;
  planned: number;
  state: ExerciseProgressState;
};

/** Per exercise: ticked sets against the prescription. */
export function exerciseSetProgress(
  planned: { name?: string | null; sets?: number | null }[],
  logged: TickedSet[],
): ExerciseSetProgress[] {
  const byKey = new Map<string, { name: string; ticked: number; rows: number }>();
  for (const set of logged) {
    const name = (set.exerciseName ?? "").trim();
    if (!name) continue;
    const key = exerciseCompletionKey(name);
    const row = byKey.get(key) ?? { name, ticked: 0, rows: 0 };
    row.rows += 1;
    if (setIsTicked(set)) row.ticked += 1;
    byKey.set(key, row);
  }
  const used = new Set<string>();
  const rows: ExerciseSetProgress[] = [];
  for (const exercise of planned) {
    const name = (exercise.name ?? "").trim();
    if (!name) continue;
    const key = exerciseCompletionKey(name);
    used.add(key);
    const loggedRow = byKey.get(key);
    const plannedCount = Math.max(0, Math.round(exercise.sets ?? loggedRow?.rows ?? 0));
    const ticked = loggedRow?.ticked ?? 0;
    rows.push({
      name,
      ticked,
      planned: plannedCount,
      state:
        ticked <= 0 ? "open" : plannedCount > 0 && ticked >= plannedCount ? "complete" : "partial",
    });
  }
  for (const [key, row] of byKey) {
    if (used.has(key)) continue;
    rows.push({
      name: row.name,
      ticked: row.ticked,
      planned: Math.max(row.rows, row.ticked),
      state: row.ticked <= 0 ? "open" : row.ticked >= row.rows ? "complete" : "partial",
    });
  }
  return rows;
}

export function progressTotals(rows: ExerciseSetProgress[]) {
  return {
    ticked: rows.reduce((sum, row) => sum + row.ticked, 0),
    planned: rows.reduce((sum, row) => sum + row.planned, 0),
  };
}

export function sessionProgressLabel(
  rows: ExerciseSetProgress[],
  options?: { forcePartial?: boolean },
) {
  const { ticked, planned } = progressTotals(rows);
  if (ticked <= 0) return null;
  const done =
    !options?.forcePartial &&
    planned > 0 &&
    ticked >= planned &&
    rows.every((row) => row.state === "complete" || row.planned === 0);
  return `${formatSetProgress(ticked, planned)} · ${done ? "complete" : "partial"}`;
}

/** Card and Today copy for a short save. Same order as sessionProgress. */
export function partialSetsLine(ticked: number, planned: number) {
  return `${ticked}/${planned} sets · Partial`;
}

/** Finish and calendar rows. A finished exercise reads done, even on a partial day. */
export function exerciseProgressStateWord(state: string) {
  return state === "complete" ? "done" : state;
}

export function formatSetProgress(ticked: number, planned: number) {
  if (planned > 0) return `${ticked}/${planned} sets`;
  const count = Math.max(0, ticked);
  return `${count} set${count === 1 ? "" : "s"}`;
}

/** Prisma filter: a saved set with a number the member entered. */
export const loggedSetSome = {
  some: {
    OR: [
      { reps: { not: null } },
      { loadValue: { not: null } },
      { durationSeconds: { gt: 0 } },
    ],
  },
};

type ResumeSet = TickedSet & {
  notes?: string | null;
  prescriptionKey?: string | null;
  logMode?: string | null;
};

/**
 * A library add writes the prescription into the row before the member touches it.
 * Those numbers are not a resume. A tick, a different number, a load, or a note is.
 */
export function setIsUntickedPrefill(set: ResumeSet) {
  if (set.completed) return false;
  if (set.loadValue != null) return false;
  if ((set.notes ?? "").trim().length > 0) return false;
  const added = parseAddedPlan(set.prescriptionKey);
  const repsText = added?.reps || repsTextFromPrescriptionKey(set.prescriptionKey);
  if (!repsText) return false;
  const mode = resolveLogMode({
    logMode: set.logMode,
    name: set.exerciseName ?? "",
    reps: repsText,
  });
  const timed = isDurationMode(mode);
  if (!added && !timed) return false;
  const reps = timed ? null : defaultLoggedReps(repsText);
  const planned = prescribedHoldSeconds(repsText, timed ? mode : null);
  const parsed = timed ? parseDurationSeconds(repsText) : null;
  const duration = set.durationSeconds ?? null;
  const durationMatches =
    !timed || duration == null
      ? duration == null
      : duration === planned || duration === parsed;
  return (set.reps ?? null) === reps && durationMatches && (timed ? duration != null : true);
}

/** A draft can Resume when a set was ticked or the member changed one. */
export function draftHasResumeWork(sets: ResumeSet[]) {
  return sets.some((set) => {
    if (setIsTicked(set)) return true;
    if (setIsUntickedPrefill(set)) return false;
    return setHasLoggedWork(set) || (set.notes ?? "").trim().length > 0;
  });
}

type PersistSet = {
  exerciseName: string;
  setNumber: number;
  reps: number | null;
  loadValue: number | null;
  loadUnit: string;
  logMode?: string;
  durationSeconds?: number | null;
  completed: boolean;
  skipped?: boolean | null;
  notes?: string;
  prescriptionKey?: string;
  rir?: string;
};

function finiteOrNull(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

function logScore(set: PersistSet) {
  let score = 0;
  if (setHasLoggedWork(set)) score += 4;
  if (set.completed) score += 2;
  if (set.reps != null) score += 1;
  if (set.loadValue != null) score += 1;
  if (set.durationSeconds != null) score += 1;
  return score;
}

/** Keep every number the member typed. Empty duplicate rows do not replace them. */
function mergePersist<T extends PersistSet>(current: T, incoming: T): T {
  const incomingBetter = logScore(incoming) > logScore(current);
  const primary = incomingBetter ? incoming : current;
  const fallback = incomingBetter ? current : incoming;
  return {
    ...primary,
    exerciseName: primary.exerciseName.trim() || fallback.exerciseName.trim(),
    reps: primary.reps ?? fallback.reps,
    loadValue: primary.loadValue ?? fallback.loadValue,
    durationSeconds: primary.durationSeconds ?? fallback.durationSeconds,
    skipped: Boolean(primary.skipped || fallback.skipped),
    completed:
      primary.skipped || fallback.skipped ? false : primary.completed || fallback.completed,
    notes: primary.notes?.trim() ? primary.notes : fallback.notes ?? "",
    rir: primary.rir || fallback.rir || "",
    prescriptionKey: primary.prescriptionKey || fallback.prescriptionKey || "",
    logMode: primary.logMode || fallback.logMode,
    loadUnit: primary.loadUnit || fallback.loadUnit,
  };
}

/**
 * Collapse duplicate set rows before save.
 * Finish (complete) drops empty unchecked rows so a bloated 8/16-row logger
 * can still save. Draft sync keeps the plan's empty rows unless the payload
 * is already over the save cap, and never drops a row that has numbers.
 */
export function prepareSetsForPersist<T extends PersistSet>(
  sets: T[],
  status: "draft" | "complete" | "partial",
  options?: { retainEmptySets?: boolean; keepEmptyCompleted?: boolean },
): T[] {
  const order: string[] = [];
  const slots = new Map<string, T>();
  for (const set of sets) {
    const exerciseName = loggedExerciseName(set.exerciseName);
    if (!exerciseName) continue;
    const setNumber = Number.isFinite(set.setNumber) ? Math.max(1, Math.round(set.setNumber)) : 1;
    const key = `${exerciseName.toLowerCase()}\u0000${setNumber}`;
    const loadValue = finiteOrNull(set.loadValue);
    const normalized = {
      ...set,
      exerciseName,
      setNumber,
      reps: finiteOrNull(set.reps),
      loadValue: loadWithinSanity(loadValue, set.loadUnit) ? loadValue : null,
      durationSeconds: finiteOrNull(set.durationSeconds),
    };
    const existing = slots.get(key);
    if (!existing) {
      slots.set(key, normalized);
      order.push(key);
    } else {
      slots.set(key, mergePersist(existing, normalized));
    }
  }

  let rows = order.map((key) => slots.get(key)!);
  rows = rows.map((row) => withoutUntouchedTemplate(row));
  if (status === "complete") {
    rows = rows.map((row) => {
      if (options?.keepEmptyCompleted && row.completed && !setHasLoggedWork(row)) {
        return { ...row, completed: true, skipped: false };
      }
      return withFinishTick(row);
    });
  }
  // A round save on a mixed day keeps the other exercises' rows, including
  // ones the member has not ticked yet. Lift finishes still drop empty rows.
  // A confirmed empty check stays, with no invented reps or seconds.
  if (status !== "draft" && !options?.retainEmptySets) {
    rows = rows.filter(
      (row) => setHasLoggedWork(row) || Boolean(options?.keepEmptyCompleted && row.completed),
    );
  } else if (rows.length > 80) {
    const logged = rows.filter(setHasLoggedWork);
    const empty = rows.filter((row) => !setHasLoggedWork(row));
    rows = [...logged, ...empty.slice(0, Math.max(0, 80 - logged.length))];
  }

  // A rep-mode set with no reps, or a load past the sanity cap, is not saved.
  // Empty plan rows kept for a mixed-day round save stay. Timed rows stay.
  if (status !== "draft") {
    rows = rows.filter(
      (row) =>
        Boolean(options?.keepEmptyCompleted && row.completed && !setHasLoggedWork(row)) ||
        !setBlockedFromFinish(row),
    );
  }

  return renumberOutOfRange(rows).slice(0, 200);
}

function renumberOutOfRange<T extends PersistSet>(rows: T[]): T[] {
  const groups = new Map<string, T[]>();
  const order: string[] = [];
  for (const row of rows) {
    const key = loggedExerciseName(row.exerciseName).toLowerCase();
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)!.push(row);
  }
  const out: T[] = [];
  for (const key of order) {
    const group = groups.get(key)!;
    const numbers = group.map((row) => row.setNumber);
    const needsRenumber =
      new Set(numbers).size !== numbers.length ||
      numbers.some((number) => number < 1 || number > 20);
    const sorted = [...group].sort((a, b) => a.setNumber - b.setNumber);
    sorted.forEach((row, index) => {
      out.push(needsRenumber ? { ...row, setNumber: index + 1 } : row);
    });
  }
  return out;
}
