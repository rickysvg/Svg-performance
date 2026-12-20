"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useActionState, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { recordWorkoutActivityAction, resumeHeldSessionClockAction, saveWorkoutAction, type WorkoutActionState } from "@/app/actions/workouts";
import { syncWorkoutDraftAction } from "@/app/actions/workouts";
import { StatusBanner } from "@/components/StatusBanner";
import { UpgradePreviewSheet } from "@/components/upgrade/UpgradePreviewSheet";
import { RoundTimerButton } from "@/components/timer/RoundTimerButton";
import { memberFacingTitle } from "@/lib/member-copy";
import { ExerciseThumb } from "@/components/training/ExerciseThumb";
import { BikeSetTimer } from "@/components/training/BikeSetTimer";
import { BikeWorkoutChooser } from "@/components/training/BikeWorkoutSheet";
import {
  bikeIntervalReps,
  bikeSessionForLogger,
  DEFAULT_BIKE_SESSION,
  isBikeIntervalName,
} from "@/lib/bike-sessions";
import { catalogRestSeconds, clampSetRestSeconds, DEFAULT_SET_REST_SECONDS, MAX_SET_REST_SECONDS } from "@/lib/set-rest";
import {
  bikeChoiceFromKey,
  choiceToken,
  formatBikeRecipe,
  nextGeneratedBikeTitle,
  parseBikeRecipe,
  rememberBikeChoice,
  retainBikeChoiceSets,
  sessionWithChoice,
  type BikeChoice,
} from "@/lib/bike-chooser";
import { bikeSetDurationSeconds } from "@/lib/bike-interval-timer";
import { liveBikeLoggedSeconds } from "@/lib/workout-complete";
import { CoachCredit } from "@/components/training/CoachCredit";
import { creditForExercise } from "@/lib/coach-credits";
import { BagFocusList } from "@/components/training/BagFocusList";
import { bagFocusLines } from "@/lib/bag-themes";
import { RirHint } from "@/components/training/RirHint";
import { firstRirCardName } from "@/lib/rir";
import { bikeIntervalCompletionEffects } from "@/lib/bike-interval-timer";
import { releaseSetWakeLock, requestSetWakeLock } from "@/lib/bike-interval-signals";
import { lookupFormVideo, showFormVideoPending } from "@/lib/form-videos";
import { plannedSetLine, prescribedRestSeconds, restBannerSeconds } from "@/lib/exercise-media";
import {
  countLabel,
  hidesLoad,
  isDurationMode,
  loggerCardLine,
  loggerRowLayout,
  modeColumnLabel,
  modeHint,
  prescribedLbLabel,
  resolveLogMode,
  resolveLoggedSetMode,
  type LogMode,
} from "@/lib/exercise-log-mode";
import {
  loggerCursorFrom,
  loggerProgressDetail,
  orderWorkoutSets,
  timedRoundMarkAllowed,
} from "@/lib/logger-progress";
import {
  addRestSeconds,
  clockNow,
  formatRestClock,
  isRestActive,
  REST_GO_HOLD_MS,
  readRestNow,
  remainingRestSeconds,
  restAfterExerciseChange,
  restCueForTick,
  signalRestComplete,
  signalRestWarning,
  startRestTimer,
  type RestTimerState,
} from "@/lib/rest-timer";
import { nextIncompleteSetId } from "@/lib/logger-progress";
import { nativeImpact } from "@/lib/native-app";
import { fieldEnterFinishesWorkout } from "@/lib/workout-form-submit";
import {
  ACTIVITY_HEARTBEAT_MS,
  activityClockAfterRefresh,
  resolveSessionElapsed,
  resumeStoredElapsed,
  sessionElapsedState,
  sessionRecordsActivity,
  wakeActivityClock,
} from "@/lib/session-elapsed";
import { nextDraftSyncStep } from "@/lib/logger-sync";
import { exerciseUsesBikeLogger, textIsBikeWorkout, timerEntryModeFromText } from "@/lib/timer-session";
import { APP_TIMEZONE, formatDateTimeLocal } from "@/lib/timezone";
import { dropEmptyPlanBikeRows, planRowsForLoggedSets, restoreLoggerSets } from "@/lib/logger-sets";
import { gymExerciseKey } from "@/lib/gym-exercise";
import {
  emptyCheckConfirmCopy,
  isDistanceDose,
  isEmptyCheckedSet,
  setHasLoggedWork,
  setIsUntickedPrefill,
  withLoggedEntry,
} from "@/lib/logged-work";
import { loggerPlanForCard, overlayFromRemovedPlan } from "@/lib/logger-card-plan";
import {
  applyPreviousToSet,
  copyPreviousOntoExercise,
  restToStartAfterCheck,
} from "@/lib/logger-prefill";
import {
  activeRest,
  clearLoggerDraft,
  createLoggerHydrationStore,
  readLoggerDraft,
  writeLoggerDraft,
  type DraftSetSnapshot,
  type LoggerDraft,
} from "@/lib/logger-draft";
import { prescriptionSlotKey } from "@/lib/prescription-slot";
import type { PreviousSetLookup } from "@/lib/workouts";
import {
  previousForMeasurement,
  previousSetLabel,
  type PreviousMeasurement,
} from "@/lib/exercise-media";
import type { WorkoutSession, WorkoutSet } from "@prisma/client";
import {
  ExerciseNotepadButton,
  ExerciseNotepadPanel,
  ExerciseNotepadScope,
} from "@/components/training/ExerciseNotepad";
import { ExerciseCardMenu } from "@/components/training/ExerciseCardMenu";
import { ExerciseLibrarySheet } from "@/components/training/ExerciseLibrarySheet";
import { SaveWorkoutButton } from "@/components/training/SaveWorkoutButton";
import { RemoveToast } from "@/components/training/RemoveToast";
import { DeleteWorkoutButton } from "@/components/training/DeleteWorkoutButton";
import { LoggerDraftInput, parseLoadDraft, parseRepsDraft, parseSecondsDraft } from "@/components/training/LoggerEntryFields";
import { libraryExercise, type LibraryExercise } from "@/lib/exercise-library";
import {
  addedPrescriptionKey,
  draftsForLibraryExercise,
  insertSetsAtExercise,
  libraryBaseName,
  moveExercise,
  parseAddedPlan,
  removeExerciseSets,
} from "@/lib/logger-insert";
import { defaultSavedWorkoutName, exercisesFromLoggerGroups } from "@/lib/my-workout-plan";
import { rirFromLoadText } from "@/lib/rir";
import type { ExerciseNoteView } from "@/lib/exercise-notes";
import type { SwapSlot } from "@/lib/exercise-swap";
import { convertLoad, roundLoadForInput } from "@/lib/units";
import { WorkoutCoachCues } from "@/components/training/WorkoutCoachCues";
import { COACH_WORKOUT_MOTIVATION_ENABLED } from "@/lib/coach/config";
import type { MotivationView } from "@/lib/coach/motivation";
import type { WorkoutSetInput } from "@/lib/workouts";

type Session = WorkoutSession & {
  sets: WorkoutSet[];
  programDay?: {
    title: string;
    exercises: {
      name: string;
      sets: number;
      reps: string;
      restSeconds: number;
      logMode?: string;
      notes?: string;
      loadText?: string;
      formVideoUrl: string;
      formVideoPending: boolean;
    }[];
  } | null;
};

function toDateInput(value: Date | string, timeZone: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return formatDateTimeLocal(date, timeZone);
}

function setsInLb(sets: WorkoutSet[]): WorkoutSet[] {
  return orderWorkoutSets(sets).map((set) => {
    if (set.loadUnit !== "kg") {
      return { ...set, loadUnit: "lb" };
    }
    return {
      ...set,
      loadUnit: "lb",
      loadValue:
        set.loadValue == null ? null : roundLoadForInput(convertLoad(set.loadValue, "kg", "lb")),
    };
  });
}

function newClientSet(
  sessionId: string,
  exerciseName: string,
  setNumber: number,
  loadUnit: string,
  logMode: LogMode = "timed",
  durationSeconds: number | null = null,
  id = `local-${crypto.randomUUID()}`,
): WorkoutSet {
  return {
    id,
    workoutSessionId: sessionId,
    exerciseName,
    setNumber,
    sortOrder: 0,
    reps: null,
    loadValue: null,
    loadUnit: loadUnit === "kg" ? "lb" : loadUnit || "lb",
    logMode,
    durationSeconds,
    completed: false,
    skipped: false,
    notes: "",
    prescriptionKey: prescriptionSlotKey({ exerciseName }),
    rir: "",
  };
}

function toSetInput(set: WorkoutSet): WorkoutSetInput {
  return {
    exerciseName: set.exerciseName,
    setNumber: set.setNumber,
    reps: set.reps,
    loadValue: set.loadValue,
    loadUnit: "lb",
    logMode: resolveLoggedSetMode({
      logMode: set.logMode,
      name: set.exerciseName,
      reps: set.reps,
      durationSeconds: set.durationSeconds,
    }),
    durationSeconds: set.durationSeconds,
    completed: set.completed,
    skipped: set.skipped,
    notes: set.notes,
    prescriptionKey: set.prescriptionKey,
    rir: set.rir,
  };
}

function swapSource(
  name: string,
  group: WorkoutSet[],
  planned:
    | {
        sets: number;
        reps: string;
        restSeconds: number;
        loadText?: string;
        notes?: string;
        logMode?: string;
      }
    | undefined,
  restSeconds: number,
  mode: LogMode,
  slots: SwapSlot[] | undefined,
) {
  const slot = slots?.find((row) => row.currentName === name);
  if (slot) {
    return {
      sets: slot.sets,
      reps: slot.reps,
      loadText: slot.loadText,
      restSeconds: slot.restSeconds,
      logMode: slot.logMode,
      notes: slot.notes,
    };
  }
  return {
    sets: planned?.sets ?? Math.max(1, group.length),
    reps: planned?.reps ?? "",
    loadText: planned?.loadText ?? "",
    restSeconds: planned?.restSeconds ?? restSeconds,
    logMode: planned?.logMode ?? mode,
    notes: planned?.notes ?? "",
  };
}

function prescribedRowId(sessionId: string, exerciseName: string, setNumber: number) {
  return `prescribed-${sessionId}-${exerciseName}-${setNumber}`;
}

function setsForLogger(session: Session, draft: LoggerDraft | null = null): WorkoutSet[] {
  const base = setsInLb(session.sets);
  const plannedRows = session.programDay?.exercises ?? [];
  const prescriptions = planRowsForLoggedSets(
    plannedRows.map((row) => ({ name: row.name, sets: row.sets })),
    base,
  );
  const restored = restoreLoggerSets(
    base,
    draft,
    prescriptions,
    (exerciseName, setNumber) => {
      const planned = plannedRows.find(
        (row) => gymExerciseKey(row.name) === gymExerciseKey(exerciseName),
      );
      const name = planned?.name ?? exerciseName;
      const mode = resolveLogMode({
        logMode: planned?.logMode,
        name,
        reps: planned?.reps,
      });
      return newClientSet(
        session.id,
        name,
        setNumber,
        "lb",
        mode,
        null,
        prescribedRowId(session.id, name, setNumber),
      );
    },
    gymExerciseKey,
  );
  return dropEmptyPlanBikeRows(restored, [...base, ...(draft?.sets ?? [])]);
}

const SAVE_FAILED =
  "Could not save this workout. Your entries are still on this phone. Tap Retry.";

function isNextRedirect(error: unknown) {
  if (typeof error !== "object" || error === null || !("digest" in error)) return false;
  return String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT");
}

async function saveWorkoutWithNotice(
  prev: WorkoutActionState,
  formData: FormData,
): Promise<WorkoutActionState> {
  try {
    return await saveWorkoutAction(prev, formData);
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    return { error: SAVE_FAILED };
  }
}

function toDraftSet(set: WorkoutSet): DraftSetSnapshot {
  return {
    exerciseName: set.exerciseName,
    setNumber: set.setNumber,
    reps: set.reps,
    loadValue: set.loadValue,
    loadUnit: set.loadUnit,
    logMode: set.logMode,
    durationSeconds: set.durationSeconds,
    completed: set.completed,
    notes: set.notes,
    prescriptionKey: set.prescriptionKey,
    rir: set.rir,
  };
}

/** Drop previous sets logged in a different measurement than this exercise uses now. */
function previousMatchingMeasurement(
  sets: PreviousSetLookup[string] | undefined,
  measurement: PreviousMeasurement,
) {
  if (!sets) return undefined;
  const kept: PreviousSetLookup[string] = {};
  for (const [setNumber, previous] of Object.entries(sets)) {
    const match = previousForMeasurement(previous, measurement);
    if (match) kept[Number(setNumber)] = match;
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

function previousChipClass(hasPrevious: boolean) {
  return hasPrevious
    ? "inline-flex h-[30px] w-max max-w-none items-center justify-center rounded-md bg-accent px-1.5 text-center text-[12px] font-semibold leading-none text-black"
    : "inline-flex h-[30px] w-max items-center justify-center truncate rounded-md px-0 text-center text-[13px] leading-none text-muted";
}

function serverRest(session: { restExerciseName: string; restEndsAt: Date | null }, now = Date.now()): RestTimerState | null {
  if (!session.restEndsAt || !session.restExerciseName) return null;
  const endsAtMs = new Date(session.restEndsAt).getTime();
  return activeRest(
    {
      exerciseName: session.restExerciseName,
      endsAtMs,
      durationSeconds: Math.max(1, Math.ceil((endsAtMs - now) / 1000)),
    },
    now,
  );
}

let sessionClockMs = 0;
const clockListeners = new Set<() => void>();
let activitySessionId = "";
let activityElapsed = 0;
let activityAtMs = 0;
let activityPersistTimer = 0;
/** True only while the open logger is a draft. A saved partial must not mark activity. */
let activityLive = false;

function readSessionClock() {
  // 0 is "not started", not the epoch. The first client read is the resume
  // instant onward, so Save does not wait for a set check to start the clock.
  if (sessionClockMs === 0 && typeof window !== "undefined") sessionClockMs = Date.now();
  return sessionClockMs;
}

function pokeSessionClock() {
  sessionClockMs = Date.now();
  clockListeners.forEach((listener) => listener());
}

function readActivityClock(sessionId: string, base: number, anchorMs: number) {
  activityLive = true;
  if (activitySessionId !== sessionId) {
    activitySessionId = sessionId;
    activityElapsed = base;
    activityAtMs = anchorMs;
  } else {
    const next = activityClockAfterRefresh({
      elapsed: activityElapsed,
      atMs: activityAtMs,
      base,
      anchorMs,
      nowMs: Date.now(),
    });
    activityElapsed = next.elapsed;
    activityAtMs = next.atMs;
  }
  return { elapsed: activityElapsed, at: activityAtMs };
}

function noteLoggerActivity(sessionId: string, at = Date.now()) {
  if (
    typeof window === "undefined" ||
    !activityLive ||
    activitySessionId !== sessionId ||
    activityAtMs <= 0
  ) {
    return;
  }
  const next = wakeActivityClock(activityElapsed, activityAtMs, at);
  activityElapsed = next.elapsed;
  activityAtMs = next.at;
  pokeSessionClock();
  if (activityPersistTimer) return;
  activityPersistTimer = window.setTimeout(() => {
    activityPersistTimer = 0;
    void recordWorkoutActivityAction(sessionId);
  }, 1000);
}

function subscribeSessionClock(onChange: () => void) {
  clockListeners.add(onChange);
  const tick = () => {
    sessionClockMs = Date.now();
    onChange();
  };
  const kick = window.setTimeout(() => {
    if (activityLive && activitySessionId) noteLoggerActivity(activitySessionId);
    tick();
  }, 0);
  const timer = window.setInterval(tick, 1000);
  // Fold the gap now. Waiting for the 30s heartbeat leaves the header stuck
  // at the old time plus 10:00. Hiding the tab still does not pause the clock.
  const onWake = () => {
    if (activityLive && activitySessionId) noteLoggerActivity(activitySessionId);
    tick();
  };
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  window.addEventListener("pageshow", onWake);
  return () => {
    clockListeners.delete(onChange);
    window.clearTimeout(kick);
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onWake);
    window.removeEventListener("focus", onWake);
    window.removeEventListener("pageshow", onWake);
  };
}

function subscribeFrozenClock() {
  return () => {};
}

/** Header clock the member is looking at. The interval clock wins when it is running. */
function readLiveSessionSeconds(): number | null {
  if (typeof document !== "undefined") {
    const raw = document.querySelector("[data-session-elapsed]")?.getAttribute("data-session-elapsed");
    const parsed = raw == null ? Number.NaN : Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (activityLive && activityElapsed > 0) return activityElapsed;
  return null;
}

function SessionTimer({
  sessionId,
  status,
  createdAt,
  updatedAt,
  finishedAt,
  elapsedSeconds,
  timerStartedAt,
}: {
  sessionId: string;
  status: string;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
  finishedAt?: Date | string | null;
  elapsedSeconds?: number | null;
  timerStartedAt?: Date | string | null;
}) {
  const anchorMs = (() => {
    const started = timerStartedAt ? new Date(timerStartedAt).getTime() : Number.NaN;
    if (Number.isFinite(started)) return started;
    const created = new Date(createdAt).getTime();
    return Number.isFinite(created) ? created : 0;
  })();
  // A finished log reopened as a draft keeps its stored duration. The created-at
  // fallback would credit the gap and a later save would store that longer time.
  const held =
    status === "draft" &&
    !timerStartedAt &&
    typeof elapsedSeconds === "number" &&
    elapsedSeconds > 0;
  const live = sessionRecordsActivity(status) && !held;
  // Server and the hydration render share the anchor. A live draft picks up the wall clock after that.
  const now = useSyncExternalStore(
    live ? subscribeSessionClock : subscribeFrozenClock,
    live ? readSessionClock : () => anchorMs,
    () => anchorMs,
  );
  useLayoutEffect(() => {
    if (!live && activitySessionId === sessionId) activityLive = false;
  }, [live, sessionId]);
  const tracked =
    live && typeof window !== "undefined"
      ? readActivityClock(sessionId, resumeStoredElapsed(elapsedSeconds) ?? 0, anchorMs)
      : null;
  const view = resolveSessionElapsed(
    {
      status,
      createdAt,
      updatedAt,
      finishedAt,
      elapsedSeconds: tracked ? tracked.elapsed : elapsedSeconds,
      timerStartedAt: tracked ? tracked.at : timerStartedAt,
    },
    now,
  );
  const pending = live && now === anchorMs;

  return (
    <>
      <span
        className="tabular-nums text-sm text-muted"
        data-session-elapsed={view.seconds}
        data-session-elapsed-state={pending ? "pending" : sessionElapsedState(view, status)}
      >
        {view.label}
      </span>
      <input type="hidden" name="elapsedSeconds" value={view.seconds} />
    </>
  );
}

export function WorkoutLogForm({
  session,
  previousLoads = {},
  notes = {},
  swap,
  coachId = "skye",
  coachMotivation = true,
  coachChatLocked = false,
  canStartTrial = false,
  trialDays = 7,
  timeZone = APP_TIMEZONE,
  correctable = false,
  releasedNames = [],
  heldNames = [],
}: {
  session: Session;
  previousLoads?: PreviousSetLookup;
  notes?: Record<string, ExerciseNoteView>;
  coachId?: string;
  coachMotivation?: boolean;
  coachChatLocked?: boolean;
  canStartTrial?: boolean;
  trialDays?: number;
  timeZone?: string;
  swap?: {
    programSlug: string;
    dayNumber: number;
    weightAccess: "gym" | "none";
    slots: SwapSlot[];
    retiredNames: string[];
    removedNames?: string[];
  };
  /** A short save stays complete in the database. The logger is still editable. */
  correctable?: boolean;
  releasedNames?: readonly string[];
  heldNames?: readonly string[];
}) {
  const loggerOpen = session.status !== "complete" || correctable;
  const router = useRouter();
  const clockHeld =
    session.status === "draft" && !session.timerStartedAt && (session.elapsedSeconds ?? 0) > 0;
  const [activeName, setActiveName] = useState<string | null>(null);
  const [restByName, setRestByName] = useState<Record<string, number>>({});
  const [programmedName, setProgrammedName] = useState<Record<string, string>>({});
  const [swapOverlay, setSwapOverlay] = useState<
    Record<
      string,
      {
        sets: number;
        reps: string;
        loadText: string;
        restSeconds: number;
        logMode: string;
        notes: string;
      }
    >
  >({});
  const [state, action, pending] = useActionState(
    saveWorkoutWithNotice,
    {} as WorkoutActionState,
  );
  const [draftNotice, setDraftNotice] = useState("");
  const [pendingEdge, setPendingEdge] = useState(pending);
  const [awaitingDraftSave, setAwaitingDraftSave] = useState(false);
  if (pending !== pendingEdge) {
    setPendingEdge(pending);
    if (pending) setAwaitingDraftSave(true);
    else if (awaitingDraftSave) {
      setAwaitingDraftSave(false);
      if (state.success?.startsWith("Draft saved")) setDraftNotice("Draft saved");
    }
  }
  useEffect(() => {
    if (!draftNotice) return;
    const timer = window.setTimeout(() => setDraftNotice(""), 2500);
    return () => window.clearTimeout(timer);
  }, [draftNotice]);
  const [sets, setSets] = useState(() => setsForLogger(session));
  const [repsError, setRepsError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [showNotes, setShowNotes] = useState(Boolean(session.notes));
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [addedNames, setAddedNames] = useState<Set<string>>(() => new Set());
  const [moreOpen, setMoreOpen] = useState(false);
  const [restTimer, setRestTimer] = useState<RestTimerState | null>(null);
  const [restGo, setRestGo] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [appliedPhase, setAppliedPhase] = useState<"server" | "client">("server");
  const formRef = useRef<HTMLFormElement>(null);
  const emptyConfirmedRef = useRef(false);
  const [emptyPrompt, setEmptyPrompt] = useState(0);
  const bikeRideSeconds = useRef(new Map<string, number>());
  const saveErrorRef = useRef<HTMLDivElement>(null);
  const setsRef = useRef<WorkoutSet[]>([]);
  const restRef = useRef<RestTimerState | null>(null);
  const pendingRef = useRef(false);
  const syncingRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const draftBaseRef = useRef(new Date(session.updatedAt).toISOString());
  const scrolled = useRef(false);
  const wakeLock = useRef<{ release: () => Promise<void> | void } | null>(null);
  const [hydrationStore] = useState(() => createLoggerHydrationStore(session.id));
  const hydration = useSyncExternalStore(
    hydrationStore.subscribe,
    hydrationStore.getSnapshot,
    hydrationStore.getServerSnapshot,
  );

  if (hydration.phase === "client" && appliedPhase !== "client") {
    setAppliedPhase("client");
    if (session.status !== "complete") {
      const draft = hydration.draft;
      const hidden = new Set([...(swap?.retiredNames ?? []), ...(swap?.removedNames ?? [])]);
      const visibleDraft =
        draft && hidden.size > 0
          ? { ...draft, sets: draft.sets.filter((set) => !hidden.has(set.exerciseName)) }
          : draft;
      setSets(setsForLogger(session, visibleDraft));
      setRestTimer(
        draft ? activeRest(draft.rest, hydration.nowMs) : serverRest(session, hydration.nowMs),
      );
    }
  }

  const grouped = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    for (const set of sets) {
      const list = map.get(set.exerciseName) ?? [];
      list.push(set);
      map.set(set.exerciseName, list);
    }
    return [...map.entries()];
  }, [sets]);

  const headerTimer = useMemo(() => {
    const names = grouped.map(([name]) => name);
    const bikeName = names.find((name) => isBikeIntervalName(name)) ?? null;
    const titleBike = textIsBikeWorkout(`${session.title} ${names.join(" ")}`);
    if (bikeName || titleBike) {
      const name = bikeName ?? names[0] ?? "Assault bike intervals";
      const group = grouped.find(([row]) => row === name)?.[1] ?? grouped[0]?.[1] ?? [];
      const planned = session.programDay?.exercises.find(
        (row) => gymExerciseKey(row.name) === gymExerciseKey(name),
      );
      const stored = parseAddedPlan(group[0]?.prescriptionKey);
      const choice =
        bikeChoiceFromKey(group[0]?.prescriptionKey) ??
        parseBikeRecipe(stored?.reps || "") ??
        parseBikeRecipe(planned?.reps || "");
      const lookup = bikeName ?? "Assault bike intervals";
      const base =
        bikeSessionForLogger(
          lookup,
          choice
            ? { reps: "", restSeconds: 0 }
            : planned
              ? { reps: planned.reps, restSeconds: planned.restSeconds }
              : null,
        ) ?? (titleBike ? DEFAULT_BIKE_SESSION : null);
      if (base) {
        return {
          bikeSession: choice ? sessionWithChoice(base, choice) : base,
          bikeToken: choice ? choiceToken(choice) : null,
          mode: null,
        };
      }
    }
    const mode = timerEntryModeFromText(`${session.title} ${names.join(" ")}`);
    return {
      bikeSession: null,
      bikeToken: null,
      mode: mode && mode !== "bike" ? mode : null,
    };
  }, [grouped, session.programDay, session.title]);

  // The set the member last checked or unchecked. The header follows it, so
  // checking set 3 first does not leave the header on "Set 1".
  const [headerAnchorId, setHeaderAnchorId] = useState<string | null>(null);
  const cursor = useMemo(
    () =>
      loggerCursorFrom(
        grouped.map(([name, group]) => ({
          name,
          sets: group.map((set) => ({ id: set.id, completed: set.completed })),
        })),
        headerAnchorId,
      ),
    [grouped, headerAnchorId],
  );
  const currentPlanned = session.programDay?.exercises.find(
    (row) => row.name === cursor.exerciseName,
  );
  const currentGroup = grouped.find(([name]) => name === cursor.exerciseName)?.[1];
  const currentMode = resolveLogMode({
    logMode: currentGroup?.[0]?.logMode ?? currentPlanned?.logMode,
    name: cursor.exerciseName,
    reps: currentPlanned?.reps,
  });
  const groupKey = grouped.map(([name]) => name).join("\u0000");
  useEffect(() => {
    const form = formRef.current;
    if (!form || typeof IntersectionObserver === "undefined") return;
    const blocks = [...form.querySelectorAll<HTMLElement>("[data-exercise-block]")];
    if (blocks.length === 0) return;
    const ratios = new Map<Element, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        let best: Element | null = null;
        let bestRatio = 0;
        for (const [element, ratio] of ratios) {
          if (ratio > bestRatio) {
            best = element;
            bestRatio = ratio;
          }
        }
        const name = best instanceof HTMLElement ? best.dataset.exerciseBlock : "";
        if (name) setActiveName(name);
      },
      { threshold: [0.2, 0.45, 0.7], rootMargin: "-18% 0px -42% 0px" },
    );
    for (const block of blocks) observer.observe(block);
    return () => observer.disconnect();
  }, [groupKey]);

  function restForName(name: string, plannedRest: number | undefined) {
    const raw = prescribedRestSeconds({
      override: restByName[name],
      slot: swap?.slots.find((row) => row.currentName === name)?.restSeconds,
      planned: plannedRest,
      fallback: isBikeIntervalName(name) ? 60 : DEFAULT_SET_REST_SECONDS,
    });
    return clampSetRestSeconds(raw);
  }

  function exerciseRestSeconds(name: string) {
    const group = grouped.find(([exerciseName]) => exerciseName === name)?.[1];
    const overlay = swapOverlay[name];
    const storedPlan = parseAddedPlan(group?.[0]?.prescriptionKey);
    const nameKey = gymExerciseKey(name);
    const plannedMatch = session.programDay?.exercises.find(
      (row) => gymExerciseKey(row.name) === nameKey,
    );
    const bikeChoice =
      bikeChoiceFromKey(group?.[0]?.prescriptionKey) ??
      (storedPlan?.reps ? parseBikeRecipe(storedPlan.reps) : null) ??
      (plannedMatch?.reps ? parseBikeRecipe(plannedMatch.reps) : null);
    if (bikeChoice) return 0;
    const library = libraryExercise(name) ?? libraryExercise(libraryBaseName(name));
    const added = addedNames.has(name) || Boolean(storedPlan);
    const addedRest = restByName[name] ?? storedPlan?.restSeconds;
    const addedPlan =
      added && (library || storedPlan)
        ? {
            restSeconds:
              addedRest != null
                ? clampSetRestSeconds(addedRest)
                : catalogRestSeconds(library?.restSeconds ?? DEFAULT_SET_REST_SECONDS),
          }
        : undefined;
    const planned = plannedMatch ?? (overlay ? { restSeconds: overlay.restSeconds } : addedPlan);
    return restForName(name, planned?.restSeconds);
  }

  const currentRestSeconds = cursor.done ? 0 : exerciseRestSeconds(cursor.exerciseName);
  const checkedCount = currentGroup?.filter((set) => set.completed).length ?? 0;
  const firstRirName = firstRirCardName(
    grouped.map(([groupName]) => {
      const overlay = swapOverlay[groupName];
      const match = session.programDay?.exercises.find(
        (row) => gymExerciseKey(row.name) === gymExerciseKey(groupName),
      );
      return { name: groupName, loadText: match?.loadText ?? overlay?.loadText };
    }),
  );

  const defaultUnit = "lb";
  const loadHeader = "Lbs";
  const cancelHref = session.programDayId
    ? `/training/${session.programDayId}`
    : "/training";
  const restRemaining = remainingRestSeconds(restTimer, nowMs);
  const restRunning = isRestActive(restTimer, nowMs);
  const motivationView = useMemo<MotivationView>(() => {
    return {
      restRemaining: restRunning ? restRemaining : null,
      restActive: restRunning,
      restKey: restTimer ? `${restTimer.exerciseName}:${restTimer.endsAtMs}` : "",
      groups: grouped.map(([name, group]) => {
        const planned = session.programDay?.exercises.find((row) => row.name === name);
        return {
          name,
          logMode: resolveLogMode({
            logMode: group[0]?.logMode ?? planned?.logMode,
            name,
            reps: planned?.reps,
          }),
          previousLoad: null,
          sets: group.map((set) => ({
            id: set.id,
            completed: set.completed,
            loadValue: set.loadValue,
            rir: set.rir ?? "",
            previousLoad: previousLoads[name]?.[set.setNumber]?.loadValue ?? null,
          })),
        };
      }),
    };
  }, [grouped, previousLoads, restRemaining, restRunning, restTimer, session.programDay]);

  function remember(nextSets: WorkoutSet[], nextRest: RestTimerState | null) {
    if (session.status === "complete") return;
    writeLoggerDraft({
      version: 1,
      sessionId: session.id,
      savedAt: Date.now(),
      sets: nextSets.map(toDraftSet),
      rest: nextRest,
    });
  }

  function draftFingerprint(nextSets: WorkoutSet[], nextRest: RestTimerState | null) {
    const rows = nextSets
      .map((set) =>
        [
          set.exerciseName,
          set.setNumber,
          set.reps ?? "",
          set.loadValue ?? "",
          set.durationSeconds ?? "",
          set.completed ? 1 : 0,
          set.skipped ? 1 : 0,
        ].join(":"),
      )
      .join("|");
    return `${rows}#${nextRest ? `${nextRest.exerciseName}@${nextRest.endsAtMs}` : ""}`;
  }

  function syncDraft(nextSets: WorkoutSet[], nextRest: RestTimerState | null) {
    // The payload is built when the request starts, from these refs, not from
    // the snapshot that scheduled it. A keystroke during an in-flight save
    // stays on screen and is what the follow-up write stores.
    setsRef.current = nextSets;
    restRef.current = nextRest;
    syncQueuedRef.current = true;
    void pumpSync();
  }

  async function pumpSync() {
    if (syncingRef.current || session.status === "complete") return;
    syncingRef.current = true;
    let spins = 0;
    let staleRetries = 0;
    try {
      while (syncQueuedRef.current && spins < 3) {
        spins += 1;
        syncQueuedRef.current = false;
        const setsNow = setsRef.current;
        const restNow = restRef.current;
        const sentKey = draftFingerprint(setsNow, restNow);
        const form = formRef.current;
        const title =
          form?.querySelector<HTMLTextAreaElement>("[data-workout-title]")?.value || session.title;
        const performedAt =
          form?.querySelector<HTMLInputElement>('[name="performedAt"]')?.value ||
          toDateInput(session.performedAt, timeZone);
        const notesField = form?.querySelector<HTMLTextAreaElement>('[name="notes"]');
        const notes = notesField ? notesField.value : session.notes;
        const result = await syncWorkoutDraftAction({
          workoutId: session.id,
          title,
          performedAt,
          notes,
          baseUpdatedAt: draftBaseRef.current,
          rest: restNow
            ? { exerciseName: restNow.exerciseName, endsAtMs: restNow.endsAtMs }
            : null,
          sets: setsNow.map((set) => ({
            exerciseName: set.exerciseName,
            setNumber: set.setNumber,
            reps: set.reps,
            loadValue: set.loadValue,
            loadUnit: set.loadUnit === "kg" ? "lb" : (set.loadUnit as "lb"),
            logMode: resolveLogMode({ logMode: set.logMode, name: set.exerciseName }),
            durationSeconds: set.durationSeconds,
            completed: set.completed,
            skipped: set.skipped,
            notes: set.notes,
            prescriptionKey: set.prescriptionKey,
            rir: set.rir,
          })),
        });
        const changed = draftFingerprint(setsRef.current, restRef.current) !== sentKey;
        if (changed) syncQueuedRef.current = true;
        const step = nextDraftSyncStep({
          result: result.ok
            ? { ok: true, updatedAt: result.updatedAt }
            : { ok: false, stale: result.stale, updatedAt: result.updatedAt },
          baseUpdatedAt: draftBaseRef.current,
          retried: staleRetries > 0,
          screenChangedSinceSend: changed,
        });
        draftBaseRef.current = step.baseUpdatedAt;
        if (!result.ok && result.stale) staleRetries += 1;
        else if (result.ok) staleRetries = 0;
        if (step.sendAgain) syncQueuedRef.current = true;
      }
    } catch {
      // The next edit tries again. Save still applies the same rows.
    } finally {
      syncingRef.current = false;
      if (syncQueuedRef.current) void pumpSync();
    }
  }

  useEffect(() => {
    setsRef.current = sets;
  }, [sets]);

  useEffect(() => {
    restRef.current = restTimer;
  }, [restTimer]);

  useEffect(() => {
    const incoming = new Date(session.updatedAt).getTime();
    if (Number.isNaN(incoming)) return;
    const current = new Date(draftBaseRef.current).getTime();
    if (incoming > current) draftBaseRef.current = new Date(incoming).toISOString();
  }, [session.updatedAt]);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    void fetch("/api/session/touch", { method: "POST" }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!sessionRecordsActivity(session.status) || clockHeld) return;
    noteLoggerActivity(session.id);
    const beat = () => {
      if (document.visibilityState !== "visible") return;
      noteLoggerActivity(session.id);
    };
    const timer = window.setInterval(beat, ACTIVITY_HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [session.id, session.status, clockHeld]);

  useEffect(() => {
    if (!state.error) return;
    saveErrorRef.current?.scrollIntoView({ block: "center" });
  }, [state.error]);

  function discardIfEmpty() {
    if (pendingRef.current || session.status === "complete") return;
    if (setsRef.current.some((set) => setHasLoggedWork(set) && !setIsUntickedPrefill(set))) return;
    const stored = readLoggerDraft(session.id);
    if (stored?.sets.some((set) => setHasLoggedWork(set) && !setIsUntickedPrefill(set))) return;
    clearLoggerDraft(session.id);
    const body = JSON.stringify({ workoutId: session.id, explicit: true });
    void fetch("/api/workouts/discard-empty", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  }

  useEffect(() => {
    if (appliedPhase !== "client") return;
    if (session.status === "complete") {
      clearLoggerDraft(session.id);
      return;
    }
    if (!scrolled.current) {
      scrolled.current = true;
      const resting =
        restTimer && remainingRestSeconds(restTimer) > 0 ? restTimer.exerciseName : "";
      const restingBlock = resting
        ? formRef.current?.querySelector<HTMLElement>(
            `[data-exercise-block="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(resting) : resting}"]`,
          )
        : null;
      const focus = restingBlock
        ? null
        : sets.find((set) => !set.completed);
      const focusRow = focus
        ? formRef.current?.querySelector<HTMLElement>(
            `[data-set-row="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(focus.id) : focus.id}"]`,
          )
        : null;
      const target = restingBlock ?? focusRow ?? null;
      // Resume used to scroll the first row to the center even when it was
      // already on screen, so the logger jumped for a frame.
      if (target) {
        const box = target.getBoundingClientRect();
        const header = formRef.current?.querySelector("[data-logger-chrome]")?.getBoundingClientRect().height ?? 0;
        if (box.top < header || box.bottom > window.innerHeight) {
          target.scrollIntoView({ block: "center" });
        }
      }
    }
    const handle = window.setTimeout(() => {
      remember(sets, restTimer);
      if (sets.some((set) => set.completed) || restTimer) {
        syncDraft(sets, restTimer);
      }
    }, 400);
    return () => window.clearTimeout(handle);
    // remember/syncDraft close over the latest form fields on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedPhase, sets, restTimer, session.status, session.id]);

  useEffect(() => {
    if (!moreOpen) return;
    document.querySelector("[data-session-overflow]")?.scrollIntoView({ block: "nearest" });
  }, [moreOpen]);

  function engageRestRoute() {
    void requestSetWakeLock().then((lock) => {
      if (wakeLock.current && wakeLock.current !== lock) releaseSetWakeLock(wakeLock.current);
      wakeLock.current = lock;
    });
  }

  function disengageRestRoute() {
    releaseSetWakeLock(wakeLock.current);
    wakeLock.current = null;
  }

  useEffect(() => {
    return () => {
      releaseSetWakeLock(wakeLock.current);
      wakeLock.current = null;
    };
  }, []);

  useEffect(() => {
    if (!restTimer) return;
    let prev = remainingRestSeconds(restTimer, clockNow());
    if (restCueForTick(null, prev) === "warning") signalRestWarning();
    let ended = false;
    const finish = (cue: ReturnType<typeof restCueForTick>) => {
      if (ended) return;
      if (cue === "warning") signalRestWarning();
      if (cue !== "complete") return;
      ended = true;
      signalRestComplete();
      setRestGo(true);
      setRestTimer(null);
      disengageRestRoute();
      window.setTimeout(() => setRestGo(false), REST_GO_HOLD_MS);
    };
    const sample = () => {
      const now = Date.now();
      const next = remainingRestSeconds(restTimer, now);
      const cue = restCueForTick(prev, next);
      prev = next;
      setNowMs(now);
      finish(cue);
    };
    const tick = window.setInterval(sample, 200);
    const onVisible = () => {
      if (document.visibilityState === "visible") sample();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [restTimer]);

  function updateSet(id: string, patch: Partial<WorkoutSet>, options?: { reject?: boolean }) {
    noteLoggerActivity(session.id);
    const current = setsRef.current.length > 0 ? setsRef.current : sets;
    const target = current.find((set) => set.id === id);
    if (target) setActiveName(target.exerciseName);
    const nextSets = current.map((set) => {
      if (set.id !== id) return set;
      const merged = { ...set, ...patch };
      if (options?.reject) return { ...merged, completed: false };
      return withLoggedEntry(merged);
    });
    const next = nextSets.find((set) => set.id === id) ?? null;
    setsRef.current = nextSets;
    setSets(nextSets);
    const started = restToStartAfterCheck({
      wasCompleted: Boolean(target?.completed),
      nowCompleted: Boolean(next?.completed),
      exerciseName: next?.exerciseName ?? "",
      restSeconds: exerciseRestSeconds(next?.exerciseName ?? ""),
    });
    const nextRest = started ?? restTimer;
    if (started) {
      restRef.current = started;
      setRestGo(false);
      setNowMs(clockNow());
      engageRestRoute();
      setRestTimer(started);
    }
    // The phone copy is written before the debounced save, so a refresh that
    // arrives mid-keystroke reopens the digits the member already typed.
    remember(nextSets, nextRest);
  }

  function commitSets(next: WorkoutSet[]) {
    setsRef.current = next;
    setSets(next);
    remember(next, restTimer);
    syncDraft(next, restTimer);
  }

  function addSet(exerciseName: string) {
    const current = setsRef.current;
    const group = current.filter((set) => set.exerciseName === exerciseName);
    const unit = group[0]?.loadUnit ?? defaultUnit;
    const planned = session.programDay?.exercises.find((row) => row.name === exerciseName);
    const mode = resolveLogMode({
      logMode: group[0]?.logMode ?? planned?.logMode,
      name: exerciseName,
      reps: planned?.reps,
    });
    const created = {
      ...newClientSet(session.id, exerciseName, group.length + 1, unit, mode),
      prescriptionKey:
        group[0]?.prescriptionKey || prescriptionSlotKey({ exerciseName, reps: planned?.reps }),
      rir: group[0]?.rir ?? "",
    };
    const last = current.findLastIndex((set) => set.exerciseName === exerciseName);
    const next =
      last < 0
        ? [...current, created]
        : [...current.slice(0, last + 1), created, ...current.slice(last + 1)];
    commitSets(next);
  }

  function bikeRideElapsed(exerciseName: string) {
    const seconds = bikeRideSeconds.current.get(exerciseName);
    return typeof seconds === "number" && seconds > 0 ? seconds : null;
  }

  function loggedBikeSeconds(exerciseName: string, prescriptionKey: string | null | undefined) {
    return liveBikeLoggedSeconds({
      plannedSeconds: bikeDurationFor(exerciseName, prescriptionKey),
      timerElapsed: bikeRideElapsed(exerciseName),
      sessionElapsed: readLiveSessionSeconds(),
      backfilled: session.backfilled,
    });
  }

  function bikeDurationFor(exerciseName: string, prescriptionKey: string | null | undefined) {
    const planned = session.programDay?.exercises.find(
      (row) => gymExerciseKey(row.name) === gymExerciseKey(exerciseName),
    );
    const stored = parseAddedPlan(prescriptionKey);
    const choice =
      bikeChoiceFromKey(prescriptionKey) ??
      parseBikeRecipe(stored?.reps || "") ??
      parseBikeRecipe(planned?.reps || "");
    const base = bikeSessionForLogger(
      isBikeIntervalName(exerciseName) ? exerciseName : "Assault bike intervals",
      choice
        ? { reps: "", restSeconds: 0 }
        : planned
          ? { reps: planned.reps, restSeconds: planned.restSeconds }
          : null,
    );
    const active = base && choice ? sessionWithChoice(base, choice) : base;
    if (!active) return 1;
    return Math.min(3600, Math.max(1, bikeSetDurationSeconds(active)));
  }

  function markDone(
    setId: string,
    exerciseName: string,
    restSeconds: number,
    completed: boolean,
  ) {
    noteLoggerActivity(session.id);
    const target = sets.find((set) => set.id === setId);
    const mode = resolveLogMode({ logMode: target?.logMode, name: exerciseName });
    const bike = exerciseUsesBikeLogger(exerciseName, target?.prescriptionKey);
    if (
      !bike &&
      !timedRoundMarkAllowed({
        mode,
        markingDone: completed,
        durationSeconds: target?.durationSeconds,
      })
    ) {
      return;
    }
    const rawDuration = bike && completed ? loggedBikeSeconds(exerciseName, target?.prescriptionKey) : undefined;
    const durationSeconds = rawDuration == null ? undefined : Math.min(3600, Math.max(1, rawDuration));
    setActiveName(exerciseName);
    setHeaderAnchorId(setId);
    // Checking a set does not copy the plan into the boxes. They stay empty until typed.
    const nextSets = sets.map((set) =>
      set.id === setId
        ? {
            ...set,
            completed,
            skipped: !completed,
            ...(durationSeconds != null ? { durationSeconds } : {}),
          }
        : set,
    );
    setSets(nextSets);
    // Store app only: a short haptic tap when a set is checked off. No-op on the web.
    if (completed) nativeImpact("MEDIUM");
    let nextRest = restTimer;
    const started = restToStartAfterCheck({
      wasCompleted: Boolean(target?.completed),
      nowCompleted: completed,
      exerciseName,
      restSeconds,
    });
    if (started) {
      nextRest = started;
      setRestGo(false);
      setNowMs(clockNow());
      engageRestRoute();
      setRestTimer(started);
    }
    remember(nextSets, nextRest);
    if (completed) syncDraft(nextSets, nextRest);
    if (!completed) return;
    const nextId = nextIncompleteSetId(nextSets, setId);
    if (!nextId) return;
    const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(nextId) : nextId;
    requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLElement>(`[data-set-field="${escaped}"]`)?.focus();
    });
  }

  function beginRest() {
    noteLoggerActivity(session.id);
    if (!cursor.exerciseName || currentRestSeconds <= 0 || restRunning) return;
    setRestGo(false);
    engageRestRoute();
    commitRest(startRestTimer(cursor.exerciseName, currentRestSeconds, readRestNow()));
  }

  function commitRest(next: RestTimerState | null) {
    noteLoggerActivity(session.id);
    setNowMs(readRestNow());
    if (!next || remainingRestSeconds(next) <= 0) {
      if (next) {
        signalRestComplete();
        setRestGo(true);
        window.setTimeout(() => setRestGo(false), REST_GO_HOLD_MS);
      }
      disengageRestRoute();
      setRestTimer(null);
      remember(sets, null);
      syncDraft(sets, null);
      return;
    }
    setRestTimer(next);
    remember(sets, next);
    syncDraft(sets, next);
  }

  function addFromLibrary(exercise: LibraryExercise) {
    const index = pickerIndex ?? grouped.length;
    const drafts = draftsForLibraryExercise(
      setsRef.current.map((set) => set.exerciseName),
      exercise,
      setsRef.current,
    );
    if (drafts.length === 0) return;
    const incoming = drafts.map((draft) => ({
      ...newClientSet(
        session.id,
        draft.exerciseName,
        draft.setNumber,
        defaultUnit,
        resolveLogMode({ logMode: draft.logMode, name: draft.exerciseName, reps: draft.prescriptionReps }),
        draft.durationSeconds,
      ),
      reps: draft.reps,
      prescriptionKey: addedPrescriptionKey({
        exerciseName: draft.exerciseName,
        reps: draft.prescriptionReps,
        restSeconds: draft.restSeconds,
      }),
      rir: rirFromLoadText(exercise.loadText) ?? "",
    }));
    const name = drafts[0]!.exerciseName;
    setAddedNames((current) => new Set(current).add(name));
    setRestByName((current) => ({ ...current, [name]: drafts[0]!.restSeconds }));
    setSwapOverlay((current) => ({
      ...current,
      [name]: {
        sets: drafts.length,
        reps: exercise.reps,
        loadText: exercise.loadText,
        restSeconds: drafts[0]!.restSeconds,
        logMode: drafts[0]!.logMode,
        notes: exercise.notes,
      },
    }));
    setPickerIndex(null);
    setActiveName(name);
    commitSets(insertSetsAtExercise(setsRef.current, index, incoming));
    requestAnimationFrame(() => {
      const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(name) : name;
      formRef.current
        ?.querySelector<HTMLElement>(`[data-exercise-block="${escaped}"]`)
        ?.scrollIntoView({ block: "center" });
    });
  }

  function moveLoggedExercise(name: string, direction: "up" | "down") {
    commitSets(moveExercise(setsRef.current, name, direction));
  }

  function removeAddedExercise(name: string) {
    setAddedNames((current) => {
      const next = new Set(current);
      next.delete(name);
      return next;
    });
    commitSets(removeExerciseSets(setsRef.current, name));
  }

  function applyBikeWorkout(exerciseName: string, choice: BikeChoice) {
    const previous =
      setsRef.current
        .filter((set) => set.exerciseName === exerciseName)
        .map((set) => bikeChoiceFromKey(set.prescriptionKey))
        .find((row) => row != null) ?? null;
    const titleField = formRef.current?.querySelector<HTMLTextAreaElement>("[data-workout-title]");
    if (titleField) {
      titleField.value = nextGeneratedBikeTitle(titleField.value, previous, choice, [
        exerciseName,
        memberFacingTitle(exerciseName),
        session.title,
        memberFacingTitle(session.title),
        session.programDay?.title ?? "",
        memberFacingTitle(session.programDay?.title ?? ""),
      ]);
    }
    setRestByName((current) => ({ ...current, [exerciseName]: 0 }));
    const nextRest = restTimer?.exerciseName === exerciseName ? null : restTimer;
    if (nextRest !== restTimer) setRestTimer(nextRest);
    rememberBikeChoice(choice);
    const next = retainBikeChoiceSets(setsRef.current, exerciseName, choice);
    setsRef.current = next;
    setSets(next);
    remember(next, nextRest);
    syncDraft(next, nextRest);
  }

  function setAddedRest(name: string, raw: number) {
    const rest = clampSetRestSeconds(Number.isFinite(raw) ? raw : 0);
    setRestByName((current) => ({ ...current, [name]: rest }));
    const next = setsRef.current.map((set) => {
      if (set.exerciseName !== name) return set;
      const plan = parseAddedPlan(set.prescriptionKey);
      return {
        ...set,
        prescriptionKey: addedPrescriptionKey({
          exerciseName: name,
          reps: plan?.reps ?? "",
          restSeconds: rest,
          loadText: plan?.loadText,
          notes: plan?.notes,
        }),
      };
    });
    commitSets(next);
  }

  const saveExercises = exercisesFromLoggerGroups(
    grouped.map(([name, group]) => {
      const overlay = swapOverlay[name];
      const stored = parseAddedPlan(group[0]?.prescriptionKey);
      const planned = session.programDay?.exercises.find(
        (row) => gymExerciseKey(row.name) === gymExerciseKey(name),
      );
      const storedChoice =
        bikeChoiceFromKey(group[0]?.prescriptionKey) ??
        parseBikeRecipe(stored?.reps || "") ??
        parseBikeRecipe(planned?.reps || "");
      const mode = resolveLogMode({
        logMode: group[0]?.logMode ?? overlay?.logMode ?? planned?.logMode,
        name,
        reps: storedChoice ? formatBikeRecipe(storedChoice) : overlay?.reps || stored?.reps || planned?.reps,
      });
      return {
        name,
        restSeconds: exerciseRestSeconds(name),
        planned: {
          reps: storedChoice
            ? formatBikeRecipe(storedChoice)
            : overlay?.reps || stored?.reps || planned?.reps || "",
          loadText: overlay?.loadText || stored?.loadText || planned?.loadText || "",
          notes: storedChoice
            ? storedChoice.description
            : overlay?.notes || stored?.notes || planned?.notes || "",
          logMode: mode,
        },
        sets: group.map((set) => ({
          reps: set.reps,
          loadValue: set.loadValue,
          loadUnit: set.loadUnit,
          rir: set.rir,
          logMode: set.logMode,
          notes: set.notes,
          durationSeconds: set.durationSeconds,
        })),
      };
    }),
  );
  const saveDefaultName = defaultSavedWorkoutName({
    title: session.title,
    date: new Date(session.performedAt),
    timeZone,
  });

  return (
    <div>
      <RemoveToast />
      <form
        ref={formRef}
        action={action}
        className="min-w-0 max-w-full space-y-5"
        onSubmit={(event) => {
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const intent = submitter instanceof HTMLButtonElement ? submitter.value : "";
          if (intent !== "complete" || emptyConfirmedRef.current) return;
          const count = setsRef.current.filter((set) => isEmptyCheckedSet(set)).length;
          if (count === 0) return;
          event.preventDefault();
          setEmptyPrompt(count);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          const target = event.target;
          if (!(target instanceof HTMLElement)) return;
          const inputType =
            target instanceof HTMLInputElement || target instanceof HTMLButtonElement
              ? target.type
              : null;
          if (!fieldEnterFinishesWorkout(target.tagName, inputType)) return;
          event.preventDefault();
        }}
      >
        <header
          data-logger-chrome
          className="sticky top-0 z-20 -mx-4 overflow-hidden border-b border-line bg-background pt-[env(safe-area-inset-top)] md:top-[calc(env(safe-area-inset-top)+3.5rem)] md:z-10 md:pt-0"
        >
          <div className="flex items-center gap-2 px-3 py-1">
            <Link
              href={cancelHref}
              aria-disabled={loggerOpen ? undefined : true}
              tabIndex={loggerOpen ? undefined : -1}
              data-logger-cancel={loggerOpen ? "open" : "hold"}
              onClick={(event) => {
                if (!loggerOpen) {
                  event.preventDefault();
                  return;
                }
                discardIfEmpty();
              }}
              className={`touch-target inline-flex items-center text-sm font-medium text-muted ${
                loggerOpen ? "" : "pointer-events-none opacity-40"
              }`}
            >
              Cancel
            </Link>
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-center">
              {cursor.exerciseCount > 0 ? (
                <p data-logger-progress className="font-display text-sm uppercase leading-tight">
                  Exercise {cursor.exerciseIndex} of {cursor.exerciseCount}
                  <span className="mt-0.5 block text-xs" data-logger-detail>
                    {loggerProgressDetail({
                      mode: currentMode,
                      setIndex: cursor.setIndex,
                      setCount: cursor.setCount,
                      checked: checkedCount,
                    })}
                  </span>
                </p>
              ) : null}
              <SessionTimer
                sessionId={session.id}
                status={session.status}
                createdAt={session.createdAt}
                updatedAt={session.updatedAt}
                finishedAt={session.finishedAt}
                elapsedSeconds={session.elapsedSeconds}
                timerStartedAt={session.timerStartedAt}
              />
              {clockHeld ? (
                <button
                  type="button"
                  data-resume-session-clock
                  className="text-xs font-semibold text-[#CBF805]"
                  onClick={() => {
                    void resumeHeldSessionClockAction(session.id).then(() => {
                      router.refresh();
                    });
                  }}
                >
                  Resume
                </button>
              ) : null}
            </div>
            <RoundTimerButton
              mode={headerTimer.mode}
              bikeSession={headerTimer.bikeSession}
              bikeToken={headerTimer.bikeToken}
              bikeDayId={headerTimer.bikeSession ? session.programDayId : null}
              workoutSessionId={headerTimer.bikeSession ? session.id : null}
            />
            <div className="flex items-center gap-2">
              {COACH_WORKOUT_MOTIVATION_ENABLED ? (
                <WorkoutCoachCues
                  initialEnabled={coachMotivation}
                  coachId={coachId}
                  view={motivationView}
                />
              ) : null}
              <button
                type="button"
                onClick={() => setShowNotes((open) => !open)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-sm font-medium underline-offset-4 hover:underline"
              >
                Notes
              </button>
              <button
                type="button"
                data-session-more
                onClick={() => setMoreOpen((open) => !open)}
                className="text-sm font-medium text-muted underline-offset-4 hover:underline"
              >
                More
              </button>
            </div>
          </div>
          {restGo && typeof document !== "undefined"
            ? createPortal(
                <div
                  data-rest-complete
                  role="status"
                  aria-live="assertive"
                  className="rest-go-flash pointer-events-none fixed inset-0 z-[80] flex items-start justify-center bg-black/55 px-4 pt-[max(4.5rem,env(safe-area-inset-top))]"
                >
                  <div data-rest-go-glow aria-hidden="true" className="rest-go-glow pointer-events-none absolute inset-0" />
                  <div className="relative w-full max-w-lg rounded-3xl bg-[#CBF805] px-5 py-7 text-center text-black shadow-2xl">
                    <p className="font-display text-sm uppercase tracking-[0.2em]">Rest over</p>
                    <p className="font-display mt-1 text-7xl leading-none">Go</p>
                    <p className="mt-3 text-lg font-semibold">Next set</p>
                  </div>
                </div>,
                document.body,
              )
            : null}
          {restRunning ? (
            <div
              data-rest-countdown
              data-rest-warning={restRemaining <= 3 ? "1" : undefined}
              className="mx-4 mb-3 flex items-center justify-between gap-2 rounded-xl bg-black px-3 py-2 text-white"
            >
              <div className="min-w-0">
                <p className="font-display text-[10px] uppercase tracking-wide text-highlighter">
                  Rest
                </p>
                {restRemaining <= 3 ? (
                  <p
                    data-rest-get-ready
                    className="font-display mt-1 text-[11px] uppercase tracking-[0.14em] text-[#CBF805]"
                  >
                    Get ready
                  </p>
                ) : null}
                <p
                  className={`font-display text-5xl leading-none tabular-nums text-[#CBF805] ${
                    restRemaining <= 3 ? "motion-safe:animate-pulse" : ""
                  }`}
                >
                  {formatRestClock(restRemaining)}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  data-rest-minus
                  onClick={() => commitRest(restTimer ? addRestSeconds(restTimer, -15) : null)}
                  className="touch-target rounded-full border border-white/40 px-3 text-sm"
                >
                  −15s
                </button>
                <button
                  type="button"
                  data-rest-skip
                  onClick={() => commitRest(null)}
                  className="touch-target rounded-full border border-white/40 px-3 text-sm"
                >
                  Skip
                </button>
                <button
                  type="button"
                  data-rest-plus
                  onClick={() => commitRest(restTimer ? addRestSeconds(restTimer, 15) : null)}
                  className="touch-target rounded-full bg-accent px-3 text-sm text-black"
                >
                  +15s
                </button>
              </div>
            </div>
          ) : !restGo && currentRestSeconds > 0 ? (
            <div className="px-4 pb-3">
              <button
                type="button"
                data-start-rest
                onClick={beginRest}
                className="logger-rest-start min-h-11 w-full rounded-full border border-transparent bg-accent text-sm text-black"
              >
                Start rest {formatRestClock(currentRestSeconds)}
              </button>
            </div>
          ) : null}
        </header>

        <div className="space-y-2 pt-2">
          <label className="block">
            <span className="sr-only">Workout title</span>
            <textarea
              name="title"
              data-workout-title
              defaultValue={memberFacingTitle(session.title)}
              rows={2}
              className="font-display min-h-[3.4rem] w-full min-w-0 resize-none bg-transparent text-2xl leading-tight tracking-wide break-words whitespace-normal outline-none"
            />
          </label>
          {session.programDay?.title &&
          !sets.some((set) => bikeChoiceFromKey(set.prescriptionKey)) ? (
            <p className="text-sm text-muted">{memberFacingTitle(session.programDay.title)}</p>
          ) : null}
        </div>

        <StatusBanner error={state.error} success={state.success} />
        <input type="hidden" name="workoutId" value={session.id} />
        <input type="hidden" name="setCount" value={sets.length} />

        {showNotes ? (
          <div className="space-y-4 rounded-2xl border border-line bg-card p-4">
            <label className="block text-sm">
              <span className="text-muted">When</span>
              <input
                name="performedAt"
                type="datetime-local"
                defaultValue={toDateInput(session.performedAt, timeZone)}
                className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Notes</span>
              <textarea
                name="notes"
                defaultValue={session.notes}
                rows={3}
                className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
              />
            </label>
            <fieldset>
              <legend className="text-sm font-medium">Record HR (optional)</legend>
              <p className="mb-3 text-xs text-muted">
                Manual avg / max if no Polar pull. Not a live watch stream.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-2 text-sm">
                  <span>Average bpm</span>
                  <input
                    name="hrAvgBpm"
                    type="number"
                    min={30}
                    max={230}
                    className="w-full rounded-xl border border-line bg-background px-3 py-3"
                  />
                </label>
                <label className="block space-y-2 text-sm">
                  <span>Max bpm</span>
                  <input
                    name="hrMaxBpm"
                    type="number"
                    min={30}
                    max={230}
                    className="w-full rounded-xl border border-line bg-background px-3 py-3"
                  />
                </label>
              </div>
            </fieldset>
          </div>
        ) : (
          <>
            <input type="hidden" name="performedAt" defaultValue={toDateInput(session.performedAt, timeZone)} />
            <input type="hidden" name="notes" defaultValue={session.notes} />
          </>
        )}

        {grouped.map(([name, group], exerciseIndex) => {
          const form = lookupFormVideo(name, session.programDay?.exercises);
          const overlay = swapOverlay[name];
          const storedPlan = parseAddedPlan(group[0]?.prescriptionKey);
          const library =
            libraryExercise(name) ?? libraryExercise(libraryBaseName(name));
          const addedRest = restByName[name] ?? storedPlan?.restSeconds;
          const nameKey = gymExerciseKey(name);
          const added = addedNames.has(name) || Boolean(storedPlan);
          const addedPlan =
            added && (library || storedPlan)
              ? {
                  name,
                  sets: group.length,
                  reps: overlay?.reps || storedPlan?.reps || library?.reps || "",
                  loadText: overlay?.loadText || storedPlan?.loadText || library?.loadText || "",
                  restSeconds:
                    addedRest != null
                      ? clampSetRestSeconds(addedRest)
                      : catalogRestSeconds(library?.restSeconds ?? DEFAULT_SET_REST_SECONDS),
                  logMode: overlay?.logMode || group[0]?.logMode || library?.logMode || "",
                  notes: overlay?.notes || storedPlan?.notes || library?.notes || "",
                  formVideoUrl: "",
                  formVideoPending: false,
                }
              : undefined;
          const plannedMatch = session.programDay?.exercises.find(
            (row) => gymExerciseKey(row.name) === nameKey,
          );
          const planned = loggerPlanForCard({
            planned: plannedMatch,
            overlay: overlay
              ? {
                  name,
                  sets: overlay.sets,
                  reps: overlay.reps,
                  loadText: overlay.loadText,
                  restSeconds: overlay.restSeconds,
                  logMode: overlay.logMode,
                  notes: overlay.notes,
                  formVideoUrl: "",
                  formVideoPending: false,
                }
              : null,
            added: addedPlan ?? null,
          });
          const mode = resolveLogMode({
            logMode: group[0]?.logMode ?? planned?.logMode,
            name,
            reps: planned?.reps,
          });
          const bike = exerciseUsesBikeLogger(name, group[0]?.prescriptionKey, planned?.reps);
          const bikeChoice =
            bikeChoiceFromKey(group[0]?.prescriptionKey) ??
            (storedPlan?.reps ? parseBikeRecipe(storedPlan.reps) : null);
          const title = bikeChoice?.name?.trim() || planned?.name || name;
          const bikeBase = bike
            ? (bikeSessionForLogger(
                isBikeIntervalName(name) ? name : "Assault bike intervals",
                bikeChoice ? { reps: "", restSeconds: 0 } : planned,
              ) ?? DEFAULT_BIKE_SESSION)
            : null;
          const bikeSession = bikeBase && bikeChoice ? sessionWithChoice(bikeBase, bikeChoice) : bikeBase;
          const doseReps = bikeChoice
            ? bikeChoice.plain
            : bikeSession
              ? bikeIntervalReps(bikeSession)
              : planned?.reps ?? "";
          const coachingNotes = bikeChoice
            ? bikeSession?.notes || ""
            : planned?.notes || bikeSession?.notes || "";
          const timed = isDurationMode(mode) && !bike;
          const distance = isDistanceDose(doseReps || planned?.reps || "");
          const measurement: PreviousMeasurement = distance
            ? "distance"
            : isDurationMode(mode)
              ? "time"
              : "reps";
          const previousForExercise = previousMatchingMeasurement(previousLoads[name], measurement);
          const workLabel = distance ? "m" : modeColumnLabel(mode);
          const restSeconds = exerciseRestSeconds(name);
          const layout = loggerRowLayout(mode, name);
          // Previous column shrinks to the dash when this exercise has no Previous,
          // so the inputs sit right next to it instead of after an empty gap.
          const hasPrevious = Boolean(previousForExercise);
          // Content-sized columns with justify-between: Set at the left edge,
          // the Done checkbox at the right edge, and the same gap between every
          // pair of neighbours. Header and rows share one grid (subgrid), so the
          // Previous column is as wide as the widest pill and rows line up.
          const columns =
            layout === "bag" || layout === "weighted_shadow"
              ? "grid-cols-[auto_auto_auto]"
              : bike
                ? "grid-cols-[1.5rem_minmax(0,1fr)_1.5rem]"
                : hidesLoad(mode)
                  ? "grid-cols-[auto_auto_auto_auto]"
                  : "grid-cols-[auto_auto_auto_auto_auto]";
          const spread = bike ? "" : "justify-between gap-x-2";
          const hint = modeHint(mode, name);
          const current = name === cursor.exerciseName && !cursor.done;
          const pounds = prescribedLbLabel(planned?.loadText);
          return (
            <Fragment key={name}>
            {loggerOpen ? (
              <div className="flex items-center gap-3" data-insert-at={exerciseIndex}>
                <div className="h-px flex-1 bg-line" />
                <button
                  type="button"
                  data-insert-exercise={exerciseIndex}
                  aria-label={`Add exercise above ${title}`}
                  onClick={() => setPickerIndex(exerciseIndex)}
                  className="inline-flex h-8 min-w-8 items-center justify-center rounded-full border border-line text-sm leading-none"
                >
                  +
                </button>
                <div className="h-px flex-1 bg-line" />
              </div>
            ) : null}
            <section
              data-exercise-block={name}
              data-log-row={layout}
              data-current-exercise={current ? "true" : undefined}
              className={`carbon-fiber min-w-0 max-w-full scroll-mt-52 rounded-2xl border px-3 py-2.5 ${
                current
                  ? "border-[#CBF805] shadow-[0_0_0_2px_#CBF805]"
                  : "border-line"
              }`}
            >
              <ExerciseNotepadScope
                exerciseName={name}
                programDayId={session.programDayId ?? ""}
                workoutId={session.id}
                logMode={mode}
                plannedLine={
                  planned || doseReps
                    ? plannedSetLine({
                        sets: bikeChoice ? Math.max(1, group.length) : planned?.sets ?? group.length,
                        reps: doseReps || planned?.reps || "",
                        restSeconds: bikeChoice ? 0 : planned?.restSeconds ?? 0,
                        logMode: mode,
                        name,
                        loadText: planned?.loadText,
                      })
                    : ""
                }
                note={notes[name]}
              >
              <div className="flex items-start gap-3">
                <ExerciseThumb
                  name={name}
                  formVideoUrl={form.url}
                  formVideoPending={form.pending}
                />
                <div className="min-w-0 flex-1">
                  {current ? (
                    <p className="font-display text-xs uppercase tracking-wide text-accent">Now</p>
                  ) : null}
                  <h2>{title}</h2>
                  <p className="mt-0.5 text-sm text-muted" data-logger-prescription>
                    {planned || doseReps
                      ? loggerCardLine({
                          sets: bikeChoice ? Math.max(1, group.length) : added ? group.length : planned?.sets ?? group.length,
                          reps: doseReps,
                          restSeconds: added ? restSeconds : planned?.restSeconds,
                          logMode: mode,
                          name: title,
                          loadText: planned?.loadText,
                        })
                      : countLabel(group.length, mode === "timed_round" ? "round" : "set")}
                  </p>
                  {name === firstRirName ? <RirHint /> : null}
                  {hint || (coachingNotes && !bagFocusLines(coachingNotes)) || creditForExercise(title) ? (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-sm font-semibold">Coaching</summary>
                      <div className="mt-2 space-y-1">
                        <CoachCredit name={title} />
                        {hint ? <p className="text-xs text-muted">{hint}</p> : null}
                        {coachingNotes && !bagFocusLines(coachingNotes) ? (
                          <p className="text-sm text-muted" data-bike-coaching={bike ? coachingNotes : undefined}>
                            {coachingNotes}
                          </p>
                        ) : null}
                      </div>
                    </details>
                  ) : null}
                  <BagFocusList
                    notes={planned?.notes}
                    activeRound={current && layout === "bag" ? cursor.setIndex : undefined}
                  />
                  {bike && loggerOpen ? (
                    <BikeWorkoutChooser
                      choice={bikeChoice}
                      seed={
                        bikeSession
                          ? {
                              workSeconds: bikeSession.workSeconds,
                              restSeconds: bikeSession.restSeconds,
                              roundsPerSet: bikeSession.roundsPerSet,
                            }
                          : null
                      }
                      onApply={(next) => applyBikeWorkout(name, next)}
                    />
                  ) : null}
                  {bikeSession ? (
                    <BikeSetTimer
                      key={`${name}-${bikeChoice?.id ?? "plan"}-${bikeSession.workSeconds}-${bikeSession.restSeconds}-${bikeSession.roundsPerSet}-${bikeSession.blocks ?? 1}-${bikeSession.warmupSeconds ?? 0}-${bikeSession.cooldownSeconds ?? 0}-${bikeSession.repeatRounds ?? 1}-${bikeSession.restBetweenRoundsSeconds ?? 0}`}
                      session={bikeSession}
                      canStart={group.some((set) => !set.completed)}
                      onRideSeconds={(seconds) => {
                        bikeRideSeconds.current.set(name, seconds);
                      }}
                      onSetComplete={() => {
                        noteLoggerActivity(session.id);
                        const current = setsRef.current;
                        const nextOpen = current.find(
                          (set) => set.exerciseName === name && !set.completed,
                        );
                        if (!nextOpen) return;
                        const loggedSeconds = Math.min(
                          3600,
                          nextOpen.durationSeconds && nextOpen.durationSeconds > 0
                            ? nextOpen.durationSeconds
                            : Math.max(1, bikeSetDurationSeconds(bikeSession)),
                        );
                        const nextSets = current.map((set) =>
                          set.id === nextOpen.id
                            ? { ...set, completed: true, durationSeconds: loggedSeconds }
                            : set,
                        );
                        setsRef.current = nextSets;
                        setSets(nextSets);
                        setActiveName(name);
                        const effects = bikeIntervalCompletionEffects({
                          exerciseName: name,
                          restBetweenSetsSeconds: restSeconds,
                        });
                        let nextRest = restTimer;
                        if (effects.rest) {
                          nextRest = effects.rest;
                          setRestGo(false);
                          setNowMs(clockNow());
                          engageRestRoute();
                          setRestTimer(effects.rest);
                        }
                        remember(nextSets, nextRest);
                        syncDraft(nextSets, nextRest);
                      }}
                    />
                  ) : null}
                </div>
              </div>
              <div
                className="mt-1.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none]"
                data-logger-chips={name}
              >
                    {loggerOpen ? (
                      <>
                        <button
                          type="button"
                          data-move-up={name}
                          aria-label={`Move ${title} up`}
                          disabled={exerciseIndex === 0}
                          onClick={() => moveLoggedExercise(name, "up")}
                          className="inline-flex h-[30px] shrink-0 items-center rounded-full border border-line px-2.5 text-xs font-semibold disabled:text-muted"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          data-move-down={name}
                          aria-label={`Move ${title} down`}
                          disabled={exerciseIndex === grouped.length - 1}
                          onClick={() => moveLoggedExercise(name, "down")}
                          className="inline-flex h-[30px] shrink-0 items-center rounded-full border border-line px-2.5 text-xs font-semibold disabled:text-muted"
                        >
                          Down
                        </button>
                        {added ? (
                          <button
                            type="button"
                            data-remove-added={name}
                            onClick={() => removeAddedExercise(name)}
                            className="inline-flex h-[30px] shrink-0 items-center text-xs font-semibold text-danger"
                          >
                            Remove
                          </button>
                        ) : null}
                      </>
                    ) : null}
                    {loggerOpen && !added ? (
                      <ExerciseCardMenu
                        programSlug={swap?.programSlug ?? ""}
                        dayNumber={swap?.dayNumber ?? 0}
                        programDayId={session.programDayId ?? undefined}
                        originalName={
                          programmedName[name] ??
                          swap?.slots.find((slot) => slot.currentName === name)?.programmedName ??
                          name
                        }
                        currentName={name}
                        source={swapSource(name, group, planned ?? undefined, restSeconds, mode, swap?.slots)}
                        weightAccess={swap?.weightAccess ?? "gym"}
                        loggedNames={Object.keys(previousLoads)}
                        releasedNames={releasedNames}
                        workoutSessionId={session.id}
                        canRemove={grouped.length > 1}
                        getCurrentSets={() => setsRef.current.map(toSetInput)}
                        snapshotSets={() => setsRef.current.map((set) => ({ ...set }))}
                        onSwapped={(swappedName, prescription) => {
                          const source =
                            swap?.slots.find((slot) => slot.currentName === name)?.programmedName ??
                            programmedName[name] ??
                            name;
                          setProgrammedName((current) => ({ ...current, [swappedName]: source }));
                          setSwapOverlay((current) => ({ ...current, [swappedName]: prescription }));
                          setRestByName((current) => ({
                            ...current,
                            [swappedName]: prescription.restSeconds,
                          }));
                          setActiveName(swappedName);
                        }}
                        onRestored={(restoredName, prescription) => {
                          const restored = overlayFromRemovedPlan({
                            name: restoredName,
                            ...prescription,
                          });
                          setSwapOverlay((current) => ({
                            ...current,
                            [restoredName]: {
                              sets: restored.sets,
                              reps: restored.reps,
                              loadText: restored.loadText ?? "",
                              restSeconds: restored.restSeconds,
                              logMode: restored.logMode ?? "",
                              notes: restored.notes ?? "",
                            },
                          }));
                          setRestByName((current) => ({
                            ...current,
                            [restoredName]: restored.restSeconds,
                          }));
                          setActiveName(restoredName);
                        }}
                        onSetsReplaced={(next, focusName, updatedAt) => {
                          if (updatedAt) draftBaseRef.current = updatedAt;
                          const lb = setsInLb(next);
                          const previous = new Set(setsRef.current.map((set) => set.exerciseName));
                          const added = lb.find((set) => !previous.has(set.exerciseName))?.exerciseName;
                          const names = new Set(lb.map((set) => set.exerciseName));
                          const focus = focusName && names.has(focusName) ? focusName : added;
                          const nextRest = restAfterExerciseChange(restTimer, names, focus, clockNow());
                          setsRef.current = lb;
                          setSets(lb);
                          setRestTimer(nextRest);
                          remember(lb, nextRest);
                          syncDraft(lb, nextRest);
                          if (!focus) return;
                          setActiveName(focus);
                          requestAnimationFrame(() => {
                            const escaped =
                              typeof CSS !== "undefined" && CSS.escape ? CSS.escape(focus) : focus;
                            formRef.current
                              ?.querySelector<HTMLElement>(`[data-exercise-block="${escaped}"]`)
                              ?.scrollIntoView({ block: "center" });
                          });
                        }}
                      />
                    ) : null}
                    {previousForExercise ? (
                      <button
                        type="button"
                        data-same-as-last={name}
                        onClick={() =>
                          setSets((current) =>
                            copyPreviousOntoExercise(current, name, {
                              ...previousLoads,
                              [name]: previousForExercise,
                            }),
                          )
                        }
                        className="inline-flex h-[30px] shrink-0 items-center rounded-full border border-line px-2.5 text-xs font-semibold"
                      >
                        Same as last
                      </button>
                    ) : null}
                    {showFormVideoPending(form) ? (
                      <p className="text-xs text-muted">Video pending coach review</p>
                    ) : null}
                <ExerciseNotepadButton compact />
              </div>
              <ExerciseNotepadPanel />
              </ExerciseNotepadScope>

              {added ? (
                <label
                  className="mt-2 flex items-center justify-between gap-3 text-sm"
                  data-added-rest={name}
                >
                  <span>Rest between each set</span>
                  <span className="flex items-center gap-2">
                    <input
                      data-testid={`training-log-rest-${name}`}
                      type="number"
                      min={0}
                      max={MAX_SET_REST_SECONDS}
                      inputMode="numeric"
                      aria-label={`Rest for ${title}`}
                      value={restSeconds}
                      onChange={(event) =>
                        setAddedRest(name, event.target.value === "" ? 0 : Number(event.target.value))
                      }
                      className="h-11 w-20 rounded-lg border border-line bg-background text-center text-base"
                    />
                    <span className="text-muted">sec</span>
                  </span>
                </label>
              ) : restSeconds > 0 ? (
                <p
                  className="mt-2 flex items-center justify-between gap-3 text-sm text-muted"
                  data-prescribed-rest={restSeconds}
                >
                  <span>
                    {bike || mode === "timed_round" ? "Rest between rounds" : "Rest between each set"}
                  </span>
                  <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold tabular-nums text-foreground">
                    {restBannerSeconds(restSeconds)}
                  </span>
                </p>
              ) : null}

              <div className={`mt-2 grid min-w-0 ${columns} ${spread} items-center gap-y-1 text-xs text-muted [&>*]:min-w-0 [&>*]:justify-self-center [&>*:first-child]:justify-self-start [&>*:last-child]:justify-self-end`}>
              <div className="contents [&>span]:flex [&>span]:w-0 [&>span]:justify-center [&>span]:justify-self-center [&>span]:overflow-visible [&>span:first-child]:justify-start [&>span]:text-nowrap [&>span]:text-center [&>span:first-child]:justify-self-start [&>span:first-child]:text-left">
                {layout === "bag" ? (
                  <>
                    <span>Round</span>
                    <span>Time</span>
                  </>
                ) : layout === "weighted_shadow" ? (
                  <>
                    <span>Seconds</span>
                    <span>Lbs</span>
                  </>
                ) : (
                  <>
                    <span>{bike || mode !== "timed_round" ? "Set" : "Rd"}</span>
                    <span>{bike || hasPrevious ? "Previous" : ""}</span>
                    {bike ? null : <span>{workLabel}</span>}
                    {bike || hidesLoad(mode) ? null : <span>{loadHeader}</span>}
                  </>
                )}
                <span className="sr-only">Done</span>
              </div>
                {group.map((set, indexInGroup) => {
                  const index = sets.findIndex((item) => item.id === set.id);
                  const previous = previousForExercise?.[set.setNumber] ?? null;
                  const primaryField = layout !== "bike";
                  const previousLabel = previousSetLabel(previous);
                  return (
                    <div key={set.id} data-set-row={set.id} className="col-span-full grid grid-cols-subgrid gap-y-1">
                      {layout === "weighted_shadow" && group.length > 1 ? (
                        <p className="col-span-full text-xs text-muted">Set {indexInGroup + 1}</p>
                      ) : null}
                      {layout === "bag" || layout === "weighted_shadow" ? (
                        <button
                          type="button"
                          data-use-previous={set.id}
                          disabled={!previous}
                          onClick={() =>
                            setSets((current) => applyPreviousToSet(current, set.id, previous))
                          }
                          className={`col-span-full ${previousChipClass(Boolean(previous))} justify-self-start`}
                          aria-label={previous ? `Use previous ${previousLabel}` : "No previous set"}
                        >
                          {previousLabel}
                        </button>
                      ) : null}
                      <input
                        data-testid={`training-log-set-exercise-${set.id}`}
                        type="hidden"
                        name={`sets.${index}.exerciseName`}
                        value={set.exerciseName}
                      />
                      <input
                        data-testid={`training-log-set-number-${set.id}`}
                        type="hidden"
                        name={`sets.${index}.setNumber`}
                        value={set.setNumber}
                      />
                      <input type="hidden" name={`sets.${index}.loadUnit`} value={set.loadUnit} />
                      <input type="hidden" name={`sets.${index}.logMode`} value={mode} />
                      <input
                        data-testid={`training-log-prescription-${set.id}`}
                        type="hidden"
                        name={`sets.${index}.prescriptionKey`}
                        value={set.prescriptionKey}
                      />
                      <input type="hidden" name={`sets.${index}.rir`} value={set.rir} />
                      <div className={`col-span-full grid grid-cols-subgrid items-center ${spread} [&>*]:min-w-0 [&>*]:justify-self-center [&>*:first-child]:justify-self-start [&>*:last-child]:justify-self-end`}>
                      {layout === "bag" ? (
                        <p className="text-sm font-medium tabular-nums">Round {indexInGroup + 1}</p>
                      ) : layout === "weighted_shadow" ? null : (
                        <>
                          <p className="text-sm font-medium tabular-nums">{indexInGroup + 1}</p>
                          <button
                            type="button"
                            data-use-previous={set.id}
                            disabled={!previous}
                            onClick={() =>
                              setSets((current) => applyPreviousToSet(current, set.id, previous))
                            }
                            className={previousChipClass(Boolean(previous))}
                            aria-label={previous ? `Use previous ${previousLabel}` : "No previous set"}
                          >
                            {previousLabel}
                          </button>
                        </>
                      )}
                      {bike ? (
                        <input
                          data-testid="workout-log-form-input-4"
                          type="hidden"
                          name={`sets.${index}.durationSeconds`}
                          value={
                            set.completed
                              ? String(
                                  set.durationSeconds && set.durationSeconds > 0
                                    ? set.durationSeconds
                                    : Math.max(1, bikeSession ? bikeSetDurationSeconds(bikeSession) : 1),
                                )
                              : ""
                          }
                        />
                      ) : timed && distance ? (
                        <label className="block w-[60px] max-w-full">
                          <span className="sr-only">Distance in meters</span>
                          <input type="hidden" name={`sets.${index}.durationSeconds`} value="" />
                          <input
                            name={`sets.${index}.reps`}
                            data-set-field={set.id}
                            data-distance-meters={set.id}
                            type="number"
                            min={0}
                            max={5000}
                            inputMode="numeric"
                            value={set.reps ?? ""}
                            onChange={(event) =>
                              updateSet(set.id, {
                                reps: event.target.value === "" ? null : Number(event.target.value),
                                durationSeconds: null,
                                logMode: mode,
                              })
                            }
                            className="h-[30px] w-full min-w-0 scroll-mt-52 rounded-md border border-line bg-background px-1 py-0 text-center text-base leading-none"
                          />
                        </label>
                      ) : timed ? (
                        <LoggerDraftInput
                          key={`${set.id}:seconds`}
                          label={layout === "weighted_shadow" ? "Seconds" : layout === "bag" ? "Time" : modeColumnLabel(mode)}
                          name={`sets.${index}.durationSeconds`}
                          setField={set.id}
                          inputMode="numeric"
                          value={set.durationSeconds == null ? "" : String(set.durationSeconds)}
                          placeholder={layout === "weighted_shadow" ? "sec" : undefined}
                          parse={parseSecondsDraft}
                          onCommit={(durationSeconds) =>
                            updateSet(set.id, { durationSeconds, logMode: mode })
                          }
                        />
                      ) : (
                        <LoggerDraftInput
                          key={`${set.id}:reps`}
                          label="Reps"
                          name={`sets.${index}.reps`}
                          testId="logger-reps"
                          setField={set.id}
                          inputMode="numeric"
                          value={set.reps == null ? "" : String(set.reps)}
                          invalid={Boolean(repsError)}
                          parse={parseRepsDraft}
                          onCommit={(reps, error) => {
                            setRepsError(error);
                            updateSet(set.id, { reps });
                          }}
                        />
                      )}
                      {bike || hidesLoad(mode) ? (
                        <input type="hidden" name={`sets.${index}.loadValue`} value="" />
                      ) : (
                        <LoggerDraftInput
                          key={`${set.id}:lbs`}
                          label={loadHeader}
                          name={`sets.${index}.loadValue`}
                          testId="workout-log-form-input-5"
                          inputMode="decimal"
                          value={set.loadValue == null ? "" : String(set.loadValue)}
                          placeholder={pounds ?? "lbs"}
                          invalid={Boolean(loadError)}
                          parse={parseLoadDraft}
                          onCommit={(loadValue, error) => {
                            setLoadError(error);
                            updateSet(set.id, { loadValue }, { reject: Boolean(error) });
                          }}
                        />
                      )}
                      <label className="relative flex items-center justify-center py-1 before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']">
                        <span className="sr-only">Done</span>
                        <input type="hidden" name={`sets.${index}.skipped`} value={set.skipped ? "1" : ""} />
                        <input
                          name={`sets.${index}.completed`}
                          data-set-field={primaryField ? undefined : set.id}
                          data-round-needs-seconds={
                            !bike &&
                            mode === "timed_round" &&
                            !(set.durationSeconds != null && set.durationSeconds > 0)
                              ? "1"
                              : undefined
                          }
                          type="checkbox"
                          checked={set.completed}
                          title={
                            !bike &&
                            mode === "timed_round" &&
                            !(set.durationSeconds != null && set.durationSeconds > 0)
                              ? "Enter seconds before marking this round done."
                              : set.completed
                                ? "Untick to leave this set out of the total."
                                : "Tick when this set counts."
                          }
                          onChange={(event) =>
                            markDone(set.id, name, restSeconds, event.target.checked)
                          }
                          className="h-[18px] w-[18px] accent-accent"
                        />
                      </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              {repsError && activeName === name ? (
                <p role="alert" data-reps-error className="mt-2 text-sm text-danger">
                  {repsError}
                </p>
              ) : null}
              {loadError && activeName === name ? (
                <p role="alert" data-load-error className="mt-2 text-sm text-danger">
                  {loadError}
                </p>
              ) : null}

              <button
                type="button"
                data-add-set
                onClick={() => addSet(name)}
                className="mt-1 inline-flex min-h-[32px] items-center text-sm font-medium underline-offset-4 hover:underline"
              >
                {bike || mode !== "timed_round" ? "+ Add new set" : "+ Add round"}
              </button>
            </section>
            </Fragment>
          );
        })}

        {loggerOpen ? (
          <button
            type="button"
            data-add-exercise
            onClick={() => setPickerIndex(grouped.length)}
            className="touch-target w-full rounded-2xl border border-dashed border-line text-sm font-semibold"
          >
            + Add exercise
          </button>
        ) : null}

        <div
          data-logger-save
          className="space-y-2 border-t border-line pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          {state.error ? (
            <div
              ref={saveErrorRef}
              role="alert"
              data-save-error
              className="rounded-xl border border-danger bg-card px-3 py-3 text-sm"
            >
              <p>{state.error}</p>
              {/log at least one set/i.test(state.error) ? null : (
                <button
                  type="button"
                  data-save-retry
                  onClick={() =>
                    formRef.current?.querySelector<HTMLButtonElement>("[data-save-workout]")?.click()
                  }
                  className="mt-2 font-semibold underline-offset-4 hover:underline"
                >
                  Retry save
                </button>
              )}
            </div>
          ) : null}
          {saveExercises.length > 0 ? (
            <SaveWorkoutButton
              workoutId={session.id}
              defaultName={saveDefaultName}
              exercises={saveExercises}
            />
          ) : null}
          <input type="hidden" name="confirmEmpty" defaultValue="" />
          <button
            type="submit"
            name="intent"
            value="complete"
            data-save-workout
            disabled={pending}
            className="touch-target w-full rounded-full bg-accent text-black disabled:opacity-60"
          >
            {pending ? "Saving…" : "SAVE"}
          </button>
          <button
            type="submit"
            name="intent"
            value="draft"
            data-save-draft
            disabled={pending}
            className="touch-target w-full text-sm font-medium text-muted disabled:opacity-60"
          >
            Save draft
          </button>
          {draftNotice ? (
            <p role="status" data-draft-saved className="text-center text-sm font-semibold text-accent">
              {draftNotice}
            </p>
          ) : null}
        </div>
      </form>
      {emptyPrompt > 0 ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:items-center sm:pb-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="empty-check-title"
            data-empty-check-confirm
            className="w-full max-w-sm rounded-3xl bg-card px-5 py-5"
          >
            <p id="empty-check-title" className="text-base font-semibold">
              {emptyCheckConfirmCopy(emptyPrompt)}
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                data-empty-check-done
                onClick={() => {
                  emptyConfirmedRef.current = true;
                  const form = formRef.current;
                  const field = form?.querySelector<HTMLInputElement>('[name="confirmEmpty"]');
                  if (field) field.value = "yes";
                  const save = form?.querySelector<HTMLButtonElement>("[data-save-workout]");
                  setEmptyPrompt(0);
                  if (form && save) form.requestSubmit(save);
                }}
                className="touch-target w-full rounded-full bg-accent text-base font-semibold text-black"
              >
                Done
              </button>
              <button
                type="button"
                data-empty-check-back
                onClick={() => {
                  emptyConfirmedRef.current = false;
                  setEmptyPrompt(0);
                }}
                className="touch-target w-full rounded-full border border-line text-sm"
              >
                Go back
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {moreOpen ? (
        <div
          data-session-overflow
          className="mt-4 space-y-4 rounded-2xl border border-line bg-card p-4"
        >
          <p className="font-display text-sm uppercase tracking-wide">More</p>
          <div data-round-insert className="space-y-3">
            <p className="text-sm font-medium">Add rounds</p>
            <div className="flex flex-wrap gap-2">
              {["Sparring rounds", "Grappling rounds", "Pad rounds", "Heavy bag rounds"].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  data-insert-chip={chip}
                  onClick={() => {
                    const mode = resolveLogMode({ name: chip });
                    const current = setsRef.current;
                    const count = current.filter((set) => set.exerciseName === chip).length;
                    const created = newClientSet(session.id, chip, count + 1, defaultUnit, mode, 180);
                    const last = current.findLastIndex((set) => set.exerciseName === chip);
                    const next =
                      last < 0
                        ? [...current, created]
                        : [...current.slice(0, last + 1), created, ...current.slice(last + 1)];
                    commitSets(next);
                  }}
                  className="rounded-full border border-line px-3 py-2 text-xs"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
          {coachChatLocked ? (
            <UpgradePreviewSheet
              kind="coach"
              canStartTrial={canStartTrial}
              trialDays={trialDays}
              next="/coach"
            >
              <span data-ask-coach-locked className="block text-sm font-semibold text-muted">
                Ask Coach · Pro
              </span>
            </UpgradePreviewSheet>
          ) : (
            <Link href="/coach" className="block text-sm font-semibold text-accent">
              Ask Coach
            </Link>
          )}
          {loggerOpen ? (
            <DeleteWorkoutButton workoutId={session.id} next="/training" />
          ) : null}
        </div>
      ) : null}
      {pickerIndex != null && loggerOpen ? (
        <ExerciseLibrarySheet
          variant="add"
          title="Add exercise"
          subtitle="Live clips"
          weightAccess={swap?.weightAccess ?? "gym"}
          releasedNames={releasedNames}
          heldNames={heldNames}
          closeTestId="workout-log-form-sheet-close"
          onClose={() => setPickerIndex(null)}
          footer={(choice) => (
            <button
              type="button"
              data-add-library={choice.name}
              onClick={() => addFromLibrary(choice)}
              className="touch-target w-full rounded-full bg-accent text-sm font-semibold text-black"
            >
              Add {choice.name}
            </button>
          )}
        />
      ) : null}
    </div>
  );
}
