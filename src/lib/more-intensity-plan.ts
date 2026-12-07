import { convertLoad, isLoadUnit } from "@/lib/units";
import { readinessSuggestion } from "@/lib/readiness";
import { getReadinessForDay } from "@/lib/mobility-store";
import { prisma } from "@/lib/prisma";
import {
  moreIntensityOn,
  moreIntensitySuggestion,
  moreIntensityVisible,
  writtenRepsFromKey,
  type IntensitySession,
  type LiftLog,
  type MoreIntensityPrefs,
} from "@/lib/more-intensity";

type ProfileSlice = {
  moreIntensity?: boolean | null;
  moreIntensityNoteDismissedAt?: Date | null;
  experienceLevel?: string | null;
  competitionStatus?: string | null;
  sessionLengthMin?: number | null;
};

type LoggedSet = {
  exerciseName: string;
  reps: number | null;
  loadValue: number | null;
  loadUnit: string;
  completed: boolean;
  skipped: boolean;
  prescriptionKey: string;
};

type LoggedSession = {
  id: string;
  status: string;
  difficultyRating: string;
  performedAt: Date;
  sets: LoggedSet[];
};

export async function moreIntensityPlanContext(input: {
  userId: string;
  dayKey: string;
  profile: ProfileSlice | null;
}): Promise<{ prefs: MoreIntensityPrefs; showOffer: boolean }> {
  const profile = input.profile;
  const eligible = moreIntensityVisible({
    experienceLevel: profile?.experienceLevel,
    competitionStatus: profile?.competitionStatus,
  });
  const enabled = moreIntensityOn({
    moreIntensity: profile?.moreIntensity,
    experienceLevel: profile?.experienceLevel,
    competitionStatus: profile?.competitionStatus,
  });
  const prefs: MoreIntensityPrefs = {
    enabled,
    sessionLengthMin: profile?.sessionLengthMin ?? null,
    logs: [],
  };
  if (!eligible) return { prefs, showOffer: false };

  const [rows, readiness] = await Promise.all([
    prisma.workoutSession.findMany({
      where: { userId: input.userId, status: "complete" },
      orderBy: { performedAt: "desc" },
      take: 12,
      select: {
        id: true,
        status: true,
        difficultyRating: true,
        performedAt: true,
        sets: {
          select: {
            exerciseName: true,
            reps: true,
            loadValue: true,
            loadUnit: true,
            completed: true,
            skipped: true,
            prescriptionKey: true,
          },
        },
      },
    }),
    getReadinessForDay(input.userId, input.dayKey),
  ]);
  const sessions = rows.map(toIntensitySession);
  prefs.logs = logsFromSessions(rows);
  const note = readiness
    ? readinessSuggestion({
        sleep: readiness.sleep,
        soreness: readiness.soreness,
        energy: readiness.energy,
      })
    : null;
  return {
    prefs,
    showOffer: moreIntensitySuggestion({
      enabled,
      eligible,
      dismissed: Boolean(profile?.moreIntensityNoteDismissedAt),
      readinessNote: note,
      sessions,
    }).show,
  };
}

function loadInLb(value: number | null, unit: string) {
  if (value == null || !Number.isFinite(value) || value <= 0) return null;
  const from = isLoadUnit(unit) ? unit : "lb";
  return Math.round(convertLoad(value, from, "lb"));
}

function counted(set: LoggedSet) {
  return set.completed && !set.skipped;
}

export function logsFromSessions(rows: readonly LoggedSession[]): LiftLog[] {
  const logs: LiftLog[] = [];
  for (const session of rows) {
    for (const set of session.sets) {
      if (!counted(set) || set.reps == null || set.reps <= 0) continue;
      const loadLb = loadInLb(set.loadValue, set.loadUnit);
      if (loadLb == null) continue;
      logs.push({ name: set.exerciseName, reps: set.reps, loadLb });
    }
  }
  return logs;
}

export function toIntensitySession(row: LoggedSession): IntensitySession {
  return {
    id: row.id,
    status: row.status,
    difficultyRating: row.difficultyRating,
    performedAt: row.performedAt,
    sets: row.sets.filter(counted).map((set) => ({
      exerciseName: set.exerciseName,
      reps: set.reps,
      loadLb: loadInLb(set.loadValue, set.loadUnit),
      writtenReps: writtenRepsFromKey(set.prescriptionKey),
      writtenLoadLb: null,
    })),
  };
}
