import { activePlanWeekIndex } from "@/lib/fight-camp";
import { prisma } from "@/lib/prisma";
import { AppError, ForbiddenError } from "@/lib/errors";
import { isLogMode, resolveLogMode, type LogMode } from "@/lib/exercise-log-mode";
import { canonicalExerciseName, libraryExercise } from "@/lib/exercise-library";
import { getProfileForUser, timeZoneForUser } from "@/lib/profile";
import {
  applySwapsToExercises,
  cleanSwapName,
  distinctExerciseName,
  replacementForSlot,
  sensiblePrescription,
  swapAlreadyInWorkoutMessage,
  trainingBlockKey,
  type SwapPrescription,
  type SwapRecord,
  type SwapScope,
} from "@/lib/exercise-swap";
import { highestSetNumber } from "@/lib/logger-insert";
import { clampSetRestSeconds } from "@/lib/set-rest";
import { prescribedHoldSeconds, setHasLoggedWork } from "@/lib/logged-work";
import { prescriptionSlotKey } from "@/lib/prescription-slot";
import { rirFromLoadText } from "@/lib/rir";
import { scaleBandFromPrefs, scaleProgramDay, type ScalePrefs } from "@/lib/training-scale";
import type { WorkoutSet } from "@prisma/client";
import type { WorkoutSetInput } from "@/lib/workouts";

export type { SwapRecord, SwapScope };

/** The dose a card was showing before a swap. Undo writes this back onto the slot. */
export type SwapDose = {
  sets: number;
  reps: string;
  loadText: string;
  restSeconds: number;
  logMode?: string | null;
  notes?: string | null;
};

function sameSwapName(a: string, b: string) {
  if (cleanSwapName(a).toLowerCase() === cleanSwapName(b).toLowerCase()) return true;
  return canonicalExerciseName(a).toLowerCase() === canonicalExerciseName(b).toLowerCase();
}

function clampSwapSets(sets: number) {
  if (!Number.isFinite(sets)) return 1;
  return Math.min(12, Math.max(1, Math.round(sets)));
}

/**
 * The programmed dose for this slot, scaled the same way the logger page scales it.
 * Swapping back to the original exercise restores this, not the library default.
 */
async function programmedSlotPrescription(input: {
  userId: string;
  programSlug: string;
  dayNumber: number;
  name: string;
}): Promise<SwapPrescription | null> {
  if (!input.programSlug || !input.name) return null;
  const [program, profile] = await Promise.all([
    prisma.program.findUnique({
      where: { slug: input.programSlug },
      select: { id: true },
    }),
    getProfileForUser(input.userId),
  ]);
  if (!program) return null;
  const [day, timeZone] = await Promise.all([
    prisma.programDay.findUnique({
      where: { programId_dayNumber: { programId: program.id, dayNumber: input.dayNumber } },
      include: { exercises: { orderBy: { sortOrder: "asc" } } },
    }),
    timeZoneForUser(input.userId, profile?.timeZone ?? null),
  ]);
  if (!day) return null;
  const plan = await activePlanWeekIndex(
    input.userId,
    new Date(),
    timeZone,
    profile?.onboardingCompletedAt ?? null,
  );
  const scaled = scaleProgramDay(day, {
    band: scaleBandFromPrefs({
      experienceLevel: profile?.experienceLevel,
      competitionStatus: profile?.competitionStatus,
      weightAccess: profile?.weightAccess,
    }),
    programSlug: input.programSlug,
    weightAccess: profile?.weightAccess,
    weekIndex: plan.weekIndex,
    campPhase: plan.camp?.phase ?? null,
  });
  const exercise = scaled.exercises.find((row) => sameSwapName(row.name, input.name));
  if (!exercise) return null;
  const listed =
    libraryExercise(exercise.name) ?? libraryExercise(canonicalExerciseName(exercise.name));
  return {
    name: exercise.name,
    sets: clampSwapSets(exercise.sets),
    reps: exercise.reps,
    loadText: exercise.loadText ?? "",
    restSeconds: clampSetRestSeconds(exercise.restSeconds),
    logMode: resolveLogMode({
      logMode: exercise.logMode,
      name: exercise.name,
      reps: exercise.reps,
    }),
    notes: exercise.notes ?? "",
    category: listed?.category ?? "conditioning",
  };
}

function restoredDose(input?: SwapDose | null) {
  if (!input || !Number.isFinite(input.sets) || typeof input.reps !== "string") return null;
  return {
    sets: clampSwapSets(input.sets),
    reps: input.reps,
    loadText: input.loadText ?? "",
    restSeconds: clampSetRestSeconds(input.restSeconds),
    logMode: input.logMode && isLogMode(input.logMode) ? input.logMode : null,
    notes: typeof input.notes === "string" ? input.notes : null,
  };
}

function parseRetired(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((name): name is string => typeof name === "string" && name.length > 0);
  } catch {
    return [];
  }
}

function toRecord(row: {
  originalName: string;
  replacementName: string;
  scope: string;
  workoutSessionId: string;
  blockKey: string;
  sets: number;
  reps: string;
  loadText: string;
  restSeconds: number;
  logMode: string;
  notes: string;
  retiredNamesJson: string;
}): SwapRecord {
  return {
    originalName: row.originalName,
    replacementName: row.replacementName,
    scope: row.scope === "block" ? "block" : "session",
    workoutSessionId: row.workoutSessionId,
    blockKey: row.blockKey,
    sets: row.sets,
    reps: row.reps,
    loadText: row.loadText,
    restSeconds: clampSetRestSeconds(row.restSeconds),
    logMode: row.logMode,
    notes: row.notes,
    retiredNames: parseRetired(row.retiredNamesJson),
  };
}

export async function listSwapsForDay(input: {
  userId: string;
  programSlug: string;
  dayNumber: number;
}) {
  if (!input.programSlug) return [];
  const rows = await prisma.exerciseSwap.findMany({
    where: {
      userId: input.userId,
      programSlug: input.programSlug,
      dayNumber: input.dayNumber,
    },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map(toRecord);
}

export async function listSwapsForUser(userId: string) {
  const rows = await prisma.exerciseSwap.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map((row) => ({
    programSlug: row.programSlug,
    dayNumber: row.dayNumber,
    record: toRecord(row),
  }));
}

export { cleanSwapName, swapAlreadyInWorkoutMessage };

/** True when this slot already has a tick or a typed number. A swap must not keep those. */
export function exerciseSlotHasLoggedSets(
  sets: ReadonlyArray<{
    exerciseName: string;
    completed?: boolean | null;
    reps?: number | null;
    loadValue?: number | null;
    durationSeconds?: number | null;
  }>,
  name: string,
) {
  const key = cleanSwapName(name);
  return sets.some(
    (set) =>
      cleanSwapName(set.exerciseName) === key &&
      (Boolean(set.completed) || setHasLoggedWork(set)),
  );
}

/**
 * Prefer the logger's current rows, but never drop an exercise the server
 * still has if the client payload forgot it. Swap is not a delete.
 */
export function combineSwapSets(
  server: WorkoutSetInput[],
  client?: WorkoutSetInput[],
): WorkoutSetInput[] {
  if (!client || client.length === 0) {
    return server.map((set) => ({ ...set, exerciseName: cleanSwapName(set.exerciseName) }));
  }
  const clientNames = new Set(client.map((set) => cleanSwapName(set.exerciseName)));
  const ordered: string[] = [];
  const pushName = (name: string) => {
    if (!ordered.includes(name)) ordered.push(name);
  };
  for (const set of server) pushName(cleanSwapName(set.exerciseName));
  for (const set of client) pushName(cleanSwapName(set.exerciseName));
  const next: WorkoutSetInput[] = [];
  for (const name of ordered) {
    const source = clientNames.has(name) ? client : server;
    for (const set of source) {
      if (cleanSwapName(set.exerciseName) !== name) continue;
      next.push({ ...set, exerciseName: name });
    }
  }
  return next;
}

export function mergeReplacementSets(
  existing: WorkoutSetInput[],
  fromNames: string[],
  replacement: {
    name: string;
    sets: number;
    reps: string;
    loadText: string;
    logMode: LogMode;
  },
  place: { programSlug: string; dayNumber: number; loadUnit: "lb" },
): WorkoutSetInput[] {
  const from = new Set(fromNames.map(cleanSwapName));
  const name = cleanSwapName(replacement.name);
  const targetAlready = existing.some(
    (set) => cleanSwapName(set.exerciseName) === name && !from.has(cleanSwapName(set.exerciseName)),
  );
  const planRir = rirFromLoadText(replacement.loadText) || "";
  const slotFor = (writtenName: string) => {
    const start = highestSetNumber(
      existing.filter(
        (set) =>
          cleanSwapName(set.exerciseName) === writtenName && !from.has(cleanSwapName(set.exerciseName)),
      ),
      writtenName,
    );
    const hold = prescribedHoldSeconds(replacement.reps, replacement.logMode);
    return (index: number): WorkoutSetInput => ({
    exerciseName: writtenName,
    setNumber: start + index + 1,
    reps: null,
    loadValue: null,
    loadUnit: place.loadUnit,
    logMode: replacement.logMode,
    durationSeconds: hold,
    completed: false,
    notes: "",
    prescriptionKey: prescriptionSlotKey({
      exerciseName: name,
      reps: replacement.reps,
      programSlug: place.programSlug,
      dayNumber: place.dayNumber,
    }),
    rir: planRir,
  });
  };
  if (targetAlready) {
    const kept = existing.filter((set) => !from.has(cleanSwapName(set.exerciseName)));
    const distinct = distinctExerciseName(
      kept.map((set) => set.exerciseName),
      name,
    );
    const slot = slotFor(distinct);
    const created: WorkoutSetInput[] = Array.from({ length: replacement.sets }, (_, index) =>
      slot(index),
    );
    const next: WorkoutSetInput[] = [];
    let inserted = false;
    for (const set of existing) {
      if (from.has(cleanSwapName(set.exerciseName))) {
        if (!inserted) {
          next.push(...created);
          inserted = true;
        }
        continue;
      }
      next.push(set);
    }
    if (!inserted) next.push(...created);
    return next;
  }
  const slot = slotFor(name);
  // Logged numbers stay off the new exercise. Carried sets were counting as a first PR.
  const created: WorkoutSetInput[] = Array.from({ length: replacement.sets }, (_, index) =>
    slot(index),
  );
  const next: WorkoutSetInput[] = [];
  let inserted = false;
  for (const set of existing) {
    if (from.has(cleanSwapName(set.exerciseName))) {
      if (!inserted) {
        next.push(...created);
        inserted = true;
      }
      continue;
    }
    next.push({ ...set, exerciseName: cleanSwapName(set.exerciseName) });
  }
  if (!inserted) next.push(...created);
  return next;
}

async function saveSwapRow(input: {
  userId: string;
  programSlug: string;
  dayNumber: number;
  originalName: string;
  replacementName: string;
  scope: SwapScope;
  workoutSessionId: string;
  blockKey: string;
  sets: number;
  reps: string;
  loadText: string;
  restSeconds: number;
  logMode: string;
  notes: string;
  retiredNames: string[];
}) {
  const where = {
    userId: input.userId,
    programSlug: input.programSlug,
    dayNumber: input.dayNumber,
    originalName: input.originalName,
    scope: input.scope,
    workoutSessionId: input.workoutSessionId,
    blockKey: input.blockKey,
  };
  const data = {
    replacementName: input.replacementName,
    sets: input.sets,
    reps: input.reps,
    loadText: input.loadText,
    restSeconds: input.restSeconds,
    logMode: input.logMode,
    notes: input.notes,
    retiredNamesJson: JSON.stringify(input.retiredNames),
  };
  const existing = await prisma.exerciseSwap.findFirst({ where });
  if (existing) {
    return prisma.exerciseSwap.update({ where: { id: existing.id }, data });
  }
  return prisma.exerciseSwap.create({ data: { ...where, ...data } });
}

export async function bindPendingSwaps(input: {
  userId: string;
  programSlug: string;
  dayNumber: number;
  workoutSessionId: string;
  originalNames: string[];
}) {
  if (input.originalNames.length === 0) return;
  await prisma.exerciseSwap.updateMany({
    where: {
      userId: input.userId,
      programSlug: input.programSlug,
      dayNumber: input.dayNumber,
      scope: "session",
      workoutSessionId: "",
      originalName: { in: input.originalNames },
    },
    data: { workoutSessionId: input.workoutSessionId },
  });
}

async function rewriteSessionSets(input: {
  userId: string;
  workoutId: string;
  fromNames: string[];
  replacement: {
    name: string;
    sets: number;
    reps: string;
    loadText: string;
    logMode: LogMode;
  };
  programSlug: string;
  dayNumber: number;
  currentSets?: WorkoutSetInput[];
}) {
  const session = await prisma.workoutSession.findUnique({
    where: { id: input.workoutId },
    include: { sets: { orderBy: [{ sortOrder: "asc" }, { setNumber: "asc" }] } },
  });
  if (!session) throw new AppError("WORKOUT", "Workout not found.");
  if (session.userId !== input.userId) {
    throw new ForbiddenError("You cannot change another member's workout.");
  }
  if (session.status === "complete") {
    throw new AppError("WORKOUT", "This session is already finished.");
  }
  const stored: WorkoutSetInput[] = session.sets.map((set) => ({
    exerciseName: set.exerciseName,
    setNumber: set.setNumber,
    reps: set.reps,
    loadValue: set.loadValue,
    loadUnit: "lb",
    logMode: isLogMode(set.logMode) ? set.logMode : undefined,
    durationSeconds: set.durationSeconds,
    completed: set.completed,
    notes: set.notes,
    prescriptionKey: set.prescriptionKey,
    rir: set.rir,
  }));
  const base = combineSwapSets(stored, input.currentSets);
  const merged = mergeReplacementSets(base, input.fromNames, input.replacement, {
    programSlug: input.programSlug,
    dayNumber: input.dayNumber,
    loadUnit: "lb",
  });
  const clearRest = input.fromNames.includes(session.restExerciseName);
  const { updateWorkoutSessionForUser } = await import("@/lib/workouts");
  return updateWorkoutSessionForUser({
    userId: input.userId,
    workoutId: session.id,
    title: session.title,
    performedAt: session.performedAt,
    notes: session.notes,
    // A swap never finishes the session, even if the logger payload says otherwise.
    status: "draft",
    sets: merged,
    rest: clearRest ? null : undefined,
    durationExerciseName: input.replacement.name,
  });
}

export async function applyExerciseSwap(input: {
  userId: string;
  programSlug: string;
  dayNumber: number;
  originalName: string;
  currentName: string;
  replacementName: string;
  scope: SwapScope;
  workoutSessionId?: string;
  blockKey: string;
  source: {
    sets: number;
    reps: string;
    loadText: string;
    restSeconds: number;
    logMode?: string | null;
    notes?: string;
  };
  currentSets?: WorkoutSetInput[];
}) {
  const replacement = libraryExercise(input.replacementName);
  if (!replacement) {
    throw new AppError("WORKOUT", "That exercise is not in the library.");
  }
  if (input.replacementName === input.currentName) {
    throw new AppError("WORKOUT", "Pick a different exercise.");
  }
  const originalName = input.originalName.trim() || input.currentName.trim();
  if (!originalName || originalName.length > 80 || input.replacementName.length > 80) {
    throw new AppError("WORKOUT", "Exercise name is too long.");
  }
  const programmed = sameSwapName(input.replacementName, originalName)
    ? await programmedSlotPrescription({
        userId: input.userId,
        programSlug: input.programSlug,
        dayNumber: input.dayNumber,
        name: originalName,
      })
    : null;
  const prescription =
    programmed ??
    sensiblePrescription(
      {
        name: input.currentName,
        sets: input.source.sets,
        reps: input.source.reps,
        loadText: input.source.loadText,
        restSeconds: input.source.restSeconds,
        logMode: input.source.logMode,
      },
      input.replacementName,
    );
  if (!prescription) {
    throw new AppError("WORKOUT", "That exercise is not in the library.");
  }

  const existing = input.programSlug
    ? await prisma.exerciseSwap.findFirst({
        where: {
          userId: input.userId,
          programSlug: input.programSlug,
          dayNumber: input.dayNumber,
          originalName,
          scope: input.scope,
          workoutSessionId: input.scope === "session" ? input.workoutSessionId ?? "" : "",
          blockKey: input.scope === "block" ? input.blockKey : "",
        },
      })
    : null;
  const retired = new Set(existing ? parseRetired(existing.retiredNamesJson) : []);
  if (input.currentName && input.currentName !== input.replacementName) retired.add(input.currentName);
  if (originalName !== input.replacementName) retired.add(originalName);
  retired.delete(input.replacementName);

  const sessionId = input.scope === "session" ? input.workoutSessionId ?? "" : "";
  const blockKey = input.scope === "block" ? input.blockKey : "";
  if (input.programSlug && input.scope === "session" && sessionId) {
    await prisma.exerciseSwap.deleteMany({
      where: {
        userId: input.userId,
        programSlug: input.programSlug,
        dayNumber: input.dayNumber,
        originalName,
        scope: "session",
        workoutSessionId: "",
      },
    });
  }
  if (input.programSlug) {
    await saveSwapRow({
      userId: input.userId,
      programSlug: input.programSlug,
      dayNumber: input.dayNumber,
      originalName,
      replacementName: prescription.name,
      scope: input.scope,
      workoutSessionId: sessionId,
      blockKey,
      sets: prescription.sets,
      reps: prescription.reps,
      loadText: prescription.loadText,
      restSeconds: prescription.restSeconds,
      logMode: prescription.logMode,
      notes: prescription.notes,
      retiredNames: [...retired],
    });
  }

  let sets = null;
  let updatedAt: string | null = null;
  if (input.workoutSessionId) {
    const fromNames = [input.currentName, originalName].filter(
      (name) => name && name !== prescription.name,
    );
    const updated = await rewriteSessionSets({
      userId: input.userId,
      workoutId: input.workoutSessionId,
      fromNames: [...new Set(fromNames)],
      replacement: prescription,
      programSlug: input.programSlug,
      dayNumber: input.dayNumber,
      currentSets: input.currentSets,
    });
    sets = updated.sets;
    updatedAt = updated.updatedAt.toISOString();
    const delta = Math.round(prescription.sets) - Math.round(input.source.sets);
    if (delta !== 0) {
      const counted = await prisma.workoutSession.findUnique({
        where: { id: input.workoutSessionId },
        select: { plannedSetCount: true, userId: true },
      });
      if (
        counted &&
        counted.userId === input.userId &&
        typeof counted.plannedSetCount === "number"
      ) {
        const bumped = await prisma.workoutSession.update({
          where: { id: input.workoutSessionId },
          data: { plannedSetCount: Math.max(0, counted.plannedSetCount + delta) },
          select: { updatedAt: true },
        });
        updatedAt = bumped.updatedAt.toISOString();
      }
    }
  }

  return { prescription, sets, retiredNames: [...retired], updatedAt };
}

/**
 * Puts a swap back the way the toast promised.
 * The session row is removed when this was the first swap for that exercise.
 */
export async function undoExerciseSwap(input: {
  userId: string;
  programSlug: string;
  dayNumber: number;
  originalName: string;
  restoredName: string;
  undoneName: string;
  scope: SwapScope;
  workoutSessionId?: string;
  blockKey: string;
  currentSets?: WorkoutSetInput[];
  setDelta?: number;
  /** Dose the card showed before this swap. Written back when the row stays. */
  prescription?: SwapDose | null;
}) {
  const originalName = input.originalName.trim();
  const restoredName = input.restoredName.trim();
  const undoneName = input.undoneName.trim();
  if (input.programSlug) {
    const row = await prisma.exerciseSwap.findFirst({
      where: {
        userId: input.userId,
        programSlug: input.programSlug,
        dayNumber: input.dayNumber,
        originalName,
        scope: input.scope,
        workoutSessionId: input.scope === "session" ? input.workoutSessionId ?? "" : "",
        blockKey: input.scope === "block" ? input.blockKey : "",
      },
    });
    if (row && row.replacementName !== undoneName) {
      return { sets: null as WorkoutSet[] | null, reverted: false };
    }
    if (row) {
      if (!restoredName || restoredName === originalName) {
        await prisma.exerciseSwap.delete({ where: { id: row.id } });
      } else {
        const retired = parseRetired(row.retiredNamesJson).filter((name) => name !== restoredName);
        if (undoneName && undoneName !== originalName && !retired.includes(undoneName)) retired.push(undoneName);
        const dose = restoredDose(input.prescription);
        await prisma.exerciseSwap.update({
          where: { id: row.id },
          data: {
            replacementName: restoredName,
            retiredNamesJson: JSON.stringify(retired),
            ...(dose
              ? {
                  sets: dose.sets,
                  reps: dose.reps,
                  loadText: dose.loadText,
                  restSeconds: dose.restSeconds,
                  ...(dose.logMode ? { logMode: dose.logMode } : {}),
                  ...(dose.notes != null ? { notes: dose.notes } : {}),
                }
              : {}),
          },
        });
      }
    }
  }

  if (!input.workoutSessionId || !input.currentSets || input.currentSets.length === 0) {
    return { sets: null as WorkoutSet[] | null, reverted: true };
  }
  const session = await prisma.workoutSession.findUnique({
    where: { id: input.workoutSessionId },
    include: { sets: true },
  });
  if (!session) throw new AppError("WORKOUT", "Workout not found.");
  if (session.userId !== input.userId) throw new ForbiddenError("You cannot change another member's workout.");
  if (session.status === "complete") throw new AppError("WORKOUT", "This session is already finished.");
  const delta = Math.round(input.setDelta ?? 0);
  const planned =
    typeof session.plannedSetCount === "number" && delta !== 0
      ? Math.max(0, session.plannedSetCount - delta)
      : undefined;
  const { updateWorkoutSessionForUser } = await import("@/lib/workouts");
  const updated = await updateWorkoutSessionForUser({
    userId: input.userId,
    workoutId: session.id,
    title: session.title,
    performedAt: session.performedAt,
    notes: session.notes,
    status: "draft",
    sets: input.currentSets,
    plannedSetCount: planned,
    retainEmptySets: true,
    durationExerciseName: input.restoredName,
  });
  return { sets: updated.sets, reverted: true };
}

export async function alignWorkoutWithSwaps<
  T extends {
    id: string;
    userId: string;
    status: string;
    programDayId: string | null;
    programDay: {
      dayNumber: number;
      focus: string;
      program: { slug: string };
      exercises: Array<{
        name: string;
        sets: number;
        reps: string;
        loadText: string;
        restSeconds: number;
        logMode: string;
        notes: string;
        sortOrder: number;
        formVideoUrl: string;
        formVideoPending: boolean;
      }>;
    } | null;
    sets: Array<{ exerciseName: string }>;
  },
>(session: T, prefs: ScalePrefs | null, timeZone: string, planAnchor?: Date | null) {
  if (!session.programDay || session.status === "complete") return session;
  const slug = session.programDay.program.slug;
  const swaps = await listSwapsForDay({
    userId: session.userId,
    programSlug: slug,
    dayNumber: session.programDay.dayNumber,
  });
  if (swaps.length === 0) return session;
  const now = new Date();
  const planned = await activePlanWeekIndex(session.userId, now, timeZone, planAnchor);
  const blockKey = trainingBlockKey(now, timeZone, planAnchor, planned.weekIndex);
  const scaled = scaleProgramDay(session.programDay, {
    band: scaleBandFromPrefs(prefs),
    programSlug: slug,
    weightAccess: prefs?.weightAccess,
    weekIndex: planned.weekIndex,
    campPhase: planned.camp?.phase ?? prefs?.campPhase,
  });
  const names = new Set(session.sets.map((set) => set.exerciseName));
  let changed = false;
  for (const exercise of scaled.exercises) {
    const swap = replacementForSlot(swaps, exercise.name, {
      sessionId: session.id,
      blockKey,
      includePending: false,
    });
    if (!swap || names.has(swap.replacementName)) continue;
    const fromNames = [exercise.name, ...swap.retiredNames].filter(
      (name) => names.has(name) && name !== swap.replacementName,
    );
    if (fromNames.length === 0) continue;
    const mode = isLogMode(swap.logMode)
      ? swap.logMode
      : resolveLogMode({ name: swap.replacementName, reps: swap.reps });
    await rewriteSessionSets({
      userId: session.userId,
      workoutId: session.id,
      fromNames,
      replacement: {
        name: swap.replacementName,
        sets: swap.sets,
        reps: swap.reps,
        loadText: swap.loadText,
        logMode: mode,
      },
      programSlug: slug,
      dayNumber: session.programDay.dayNumber,
    });
    changed = true;
    for (const name of fromNames) names.delete(name);
    names.add(swap.replacementName);
  }
  if (!changed) return session;
  const fresh = await prisma.workoutSession.findUnique({
    where: { id: session.id },
    include: {
      sets: { orderBy: [{ sortOrder: "asc" }, { setNumber: "asc" }] },
      programDay: { include: { program: true, exercises: { orderBy: { sortOrder: "asc" } } } },
    },
  });
  return (fresh ?? session) as T;
}

export { applySwapsToExercises, trainingBlockKey };
