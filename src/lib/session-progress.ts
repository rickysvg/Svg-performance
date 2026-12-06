import { isBikeIntervalName } from "@/lib/bike-sessions";
import { bikeChoiceFromKey } from "@/lib/bike-chooser";
import { isShadowName, resolveLogMode } from "@/lib/exercise-log-mode";
import { configuredRoundTotal } from "@/lib/round-session";
import {
  exerciseSetProgress,
  loggedNameMatchesPlanned,
  prescribedSetTotal,
  progressTotals,
  setIsTicked,
  tickedSetCount,
  type ExerciseSetProgress,
  type TickedSet,
} from "@/lib/logged-work";

/**
 * One progress line for History, the Calendar card, and the finish screen.
 * A planned session is logged sets against the scaled dose from calendarPlanDoses.
 * A custom session uses its own planned rows. A round or bike session uses the
 * stored round plan, and a count that only echoes the logged rounds does not
 * hide a larger plan still on the day.
 */
export type ProgressSet = TickedSet & {
  prescriptionKey?: string | null;
  logMode?: string | null;
};

export type ProgressSession = {
  status: string;
  plannedSetCount?: number | null;
  programDayId?: string | null;
  sets: ProgressSet[];
  programDay?: { exercises?: { name?: string | null; sets?: number | null }[] } | null;
};

export type ProgressDose = {
  dose?: number | null;
  names?: readonly string[];
  exercises?: readonly { name?: string | null; sets?: number | null }[] | null;
};

export type SessionProgress = {
  ticked: number;
  planned: number;
  done: boolean;
  /** "1/26 sets · Partial" or "3/3 rounds · Done". The same string on every surface. */
  text: string;
  rows: ExerciseSetProgress[];
};

function planNames(dose: ProgressDose | null | undefined, exercises: { name?: string | null }[]) {
  const named = (dose?.names ?? []).map((name) => name.trim()).filter((name) => name.length > 0);
  if (named.length > 0) return named;
  return exercises.map((exercise) => (exercise.name ?? "").trim()).filter((name) => name.length > 0);
}

/** A push-up does not finish a bike day. A full swap that covers the dose still can. */
function namesAreCovered(session: ProgressSession, names: string[]) {
  const ticked = session.sets.filter((set) => setIsTicked(set));
  return names.every((planned) =>
    ticked.some((set) => loggedNameMatchesPlanned(planned, set.exerciseName ?? "")),
  );
}

/**
 * Every logged set is ticked, so a same-kind swap can finish the dose.
 * A push-up on a bike day stays open even when that dose is one set.
 */
function tickedSwapCoversDose(session: ProgressSession, names: string[]) {
  if (session.sets.length === 0 || !session.sets.every((set) => setIsTicked(set))) return false;
  const planIsBike = names.some((name) => isBikeIntervalName(name));
  const loggedIsBike = session.sets.some((set) => isBikeIntervalName(set.exerciseName ?? ""));
  if (planIsBike && !loggedIsBike) return false;
  return true;
}

function storedPlan(session: ProgressSession) {
  return typeof session.plannedSetCount === "number" && session.plannedSetCount > 0
    ? Math.round(session.plannedSetCount)
    : 0;
}

function isRoundOrBikeSet(set: ProgressSet) {
  const key = set.prescriptionKey ?? "";
  if (key.startsWith("round:") || key === "bagwork") return true;
  if (isBikeIntervalName(set.exerciseName ?? "")) return true;
  if (isShadowName(set.exerciseName ?? "")) return true;
  return false;
}

function roundOrBikeSession(session: ProgressSession) {
  return session.sets.length > 0 && session.sets.every((set) => isRoundOrBikeSet(set));
}

/** Sets on the round or bike exercise, not the rest of a mixed day. */
function roundPlanFromExercises(session: ProgressSession, exercises: { name?: string | null; sets?: number | null }[]) {
  const bike = session.sets.some((set) => isBikeIntervalName(set.exerciseName ?? ""));
  if (bike) {
    const rows = exercises.filter((exercise) => isBikeIntervalName(exercise.name ?? ""));
    const sum = prescribedSetTotal(rows);
    if (sum > 0) return sum;
  }
  const logged = new Set(
    session.sets
      .map((set) => (set.exerciseName ?? "").trim().toLowerCase())
      .filter((name) => name.length > 0),
  );
  const rows = exercises.filter((exercise) => logged.has((exercise.name ?? "").trim().toLowerCase()));
  return prescribedSetTotal(rows);
}

function unitWord(count: number, unit: "sets" | "rounds") {
  if (unit === "rounds") return count === 1 ? "round" : "rounds";
  return count === 1 ? "set" : "sets";
}

function progressCount(ticked: number, planned: number, unit: "sets" | "rounds") {
  if (planned > 0) return `${ticked}/${planned} ${unitWord(planned, unit)}`;
  const count = Math.max(0, ticked);
  return `${count} ${unitWord(count, unit)}`;
}

function progressText(ticked: number, planned: number, done: boolean, unit: "sets" | "rounds") {
  if (ticked <= 0 && planned <= 0) return "Partial";
  return `${progressCount(ticked, planned, unit)} · ${done ? "Done" : "Partial"}`;
}

function countsAsRoundSet(set: ProgressSet) {
  const mode = resolveLogMode({ logMode: set.logMode, name: set.exerciseName ?? "" });
  if (mode === "timed_round" || isBikeIntervalName(set.exerciseName ?? "") || isShadowName(set.exerciseName ?? "")) return true;
  const key = set.prescriptionKey ?? "";
  return key.startsWith("round:") || key === "bagwork";
}

function normName(name: string) {
  return name.trim().toLowerCase();
}

/** Lift sets and bag rounds on one log. "5/5 sets · 3/3 rounds · Done". */
function mixedProgressText(
  session: ProgressSession,
  exercises: { name?: string | null; sets?: number | null }[],
  done: boolean,
) {
  const roundNames = new Set(
    session.sets
      .filter((set) => countsAsRoundSet(set))
      .map((set) => normName(set.exerciseName ?? ""))
      .filter((name) => name.length > 0),
  );
  const liftLogged = session.sets.some((set) => setIsTicked(set) && !countsAsRoundSet(set));
  const roundsLogged = session.sets.some((set) => setIsTicked(set) && countsAsRoundSet(set));
  if (!liftLogged || !roundsLogged) return null;
  const rows = exerciseSetProgress(exercises, session.sets);
  const roundRow = (name: string) => {
    const key = normName(name);
    if (roundNames.has(key)) return true;
    if (isBikeIntervalName(name) || isShadowName(name)) return true;
    return resolveLogMode({ name }) === "timed_round";
  };
  let setsTicked = 0;
  let setsPlanned = 0;
  let roundsTicked = 0;
  let roundsPlanned = 0;
  for (const row of rows) {
    if (roundRow(row.name)) {
      roundsTicked += row.ticked;
      roundsPlanned += row.planned;
    } else {
      setsTicked += row.ticked;
      setsPlanned += row.planned;
    }
  }
  if (setsTicked <= 0 || roundsTicked <= 0) return null;
  const setsTarget = Math.max(setsPlanned, setsTicked);
  const roundsTarget = Math.max(roundsPlanned, roundsTicked);
  return `${setsTicked}/${setsTarget} ${unitWord(setsTarget, "sets")} · ${roundsTicked}/${roundsTarget} ${unitWord(roundsTarget, "rounds")} · ${done ? "Done" : "Partial"}`;
}

function completedIntervalCount(session: ProgressSession, configured: number, ticked: number) {
  if (configured <= 0 || ticked >= configured || session.status !== "complete") return ticked;
  const choice = session.sets.map((set) => bikeChoiceFromKey(set.prescriptionKey)).find((row) => row != null);
  const work = choice ? Math.max(1, Math.round(choice.spec.workSeconds)) : 0;
  const duration = session.sets.reduce((sum, set) => {
    if (!setIsTicked(set)) return sum;
    return sum + (typeof set.durationSeconds === "number" && set.durationSeconds > 0 ? set.durationSeconds : 0);
  }, 0);
  if (work > 0 && duration > 0) {
    const full = work * configured;
    if (duration + work / 2 >= full) return configured;
    return Math.min(configured, Math.max(ticked, Math.round(duration / work)));
  }
  // No clock and fewer ticked rows than the token: those rows are the intervals done.
  return ticked;
}

export function sessionProgress(session: ProgressSession, dose?: ProgressDose | null): SessionProgress {
  const ticked = tickedSetCount(session.sets);
  const programExercises = [...(dose?.exercises ?? session.programDay?.exercises ?? [])];
  const scaledDose = dose && typeof dose.dose === "number" && dose.dose > 0 ? Math.round(dose.dose) : 0;
  const catalogDose = prescribedSetTotal(programExercises);
  const hasProgram = Boolean(session.programDayId) || programExercises.length > 0 || scaledDose > 0;
  const stored = storedPlan(session);

  let planned = 0;
  let rows: ExerciseSetProgress[] = [];
  let counted = ticked;

  if (roundOrBikeSession(session)) {
    const fromPlan = roundPlanFromExercises(session, programExercises) || (catalogDose > 0 && programExercises.length === 1 ? catalogDose : 0);
    const configured = configuredRoundTotal(session.sets);
    // A finished ride whose clock covers the structure still counts every round.
    // One ticked interval (Work 0:30 of a 10-round bike) stays that one interval.
    counted = completedIntervalCount(session, configured, ticked);
    // The interval token is the round count. A newer structure (6 sets) replaces
    // a stale plan total. A plan set-count of 1 must not paint 16 finished
    // rounds as 16/1, so logged rounds still count.
    planned =
      configured > 0
        ? Math.max(configured, counted)
        : Math.max(fromPlan, stored > counted ? stored : 0, counted);
    const name =
      session.sets.find((set) => set.completed && (set.exerciseName ?? "").trim())?.exerciseName?.trim() ||
      session.sets[0]?.exerciseName?.trim() ||
      "Rounds";
    const rowPlanned = planned > 0 ? planned : counted;
    rows = [
      {
        name,
        ticked: counted,
        planned: rowPlanned,
        state: counted <= 0 ? "open" : planned > 0 && counted >= planned ? "complete" : "partial",
      },
    ];
  } else if (hasProgram) {
    planned = scaledDose > 0 ? scaledDose : catalogDose > 0 ? catalogDose : Math.max(ticked, session.sets.length);
    rows = exerciseSetProgress(programExercises, session.sets);
  } else {
    const rowCount = Math.max(session.sets.length, ticked);
    planned = stored > 0 ? stored : rowCount;
    rows = exerciseSetProgress([], session.sets);
  }

  const names = planNames(dose, programExercises);
  const totals = progressTotals(rows);
  // Exercises the member added are not on the template dose. A leftover 1-set
  // bike target must not stay the headline after those rows are the session.
  // A same-size swap still finishes the dose, so it does not take this path.
  const extraPlanned = rows.reduce((sum, row) => {
    const listed = programExercises.some((exercise) =>
      loggedNameMatchesPlanned(exercise.name ?? "", row.name),
    );
    return listed ? sum : sum + row.planned;
  }, 0);
  const followRows = extraPlanned > planned;
  const headlinePlanned = followRows ? totals.planned : planned;
  const headlineTicked = followRows ? totals.ticked : counted;
  const shownTicked = headlinePlanned > 0 ? Math.min(headlineTicked, headlinePlanned) : headlineTicked;
  const rowsComplete =
    rows.length > 0 && rows.every((row) => row.planned <= 0 || row.state === "complete");
  const covered =
    names.length === 0 || namesAreCovered(session, names) || tickedSwapCoversDose(session, names);
  const done = followRows
    ? shownTicked > 0 && headlinePlanned > 0 && rowsComplete
    : counted > 0 && planned > 0 && counted >= planned && covered;
  const unit = roundOrBikeSession(session) ? "rounds" : "sets";
  const mixed = mixedProgressText(session, programExercises, done);
  return {
    ticked: shownTicked,
    planned: headlinePlanned,
    done,
    text: mixed ?? progressText(shownTicked, headlinePlanned, done, unit),
    rows,
  };
}

/** Bike history status. The same line History and Calendar already show. */
export function bikeHistoryStatusLine(session: ProgressSession, dose?: ProgressDose | null) {
  const progress = sessionProgress(session, dose);
  return { text: progress.text, done: progress.done };
}

/** History row. */
export function historySessionText(session: ProgressSession, dose?: ProgressDose | null) {
  return sessionProgress(session, dose).text;
}

/** Calendar card count and status. */
export function calendarSessionText(session: ProgressSession, dose?: ProgressDose | null) {
  return sessionProgress(session, dose).text;
}

/** Finish-screen label. */
export function finishSessionText(session: ProgressSession, dose?: ProgressDose | null) {
  return sessionProgress(session, dose).text;
}
