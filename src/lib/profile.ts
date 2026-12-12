import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { AppError, NotFoundError } from "@/lib/errors";
import {
  COMPETITION_STATUS_OPTIONS,
  COACHING_TONE_OPTIONS,
  DEMO_NUTRITION_TARGETS,
  EQUIPMENT_OPTIONS,
  FOCUS_OPTIONS,
  GOAL_OPTIONS,
  OBSTACLE_OPTIONS,
  SESSION_LENGTH_OPTIONS,
  TRAINING_LOCATION_OPTIONS,
  WEEKDAYS,
} from "@/lib/constants";
import { APP_LOAD_UNIT, bodyWeightInLb, isLoadUnit, type LoadUnit } from "@/lib/units";
import { dateOnlyToUtcNoon, parseDateOnly } from "@/lib/date-only";
import { APP_TIMEZONE, isValidTimeZone, resolveRequestTimeZone } from "@/lib/timezone";
import { mergeSeenBadgeUnlocks, parseSeenBadgeUnlocks } from "@/lib/badge-unlocks";
import { toE164 } from "@/lib/gymdesk/crypto";
import { matchUserToGymdesk } from "@/lib/gymdesk/match";
import { isGymdeskSyncEnabled } from "@/lib/gymdesk/config";
import { normalizeWeightAccess, type WeightAccess } from "@/lib/weight-access";
import {
  normalizeTrainingFocus,
  parseOutsideTraining,
  resolveLiftDays,
  serializeOutsideTraining,
  type OutsideDay,
} from "@/lib/member-plan";
import { coachChangedAtOnSwitch, isAiCoachId, isCoachingStyle } from "@/lib/coaches";
import { parseAthleteImagery } from "@/lib/athlete-imagery";
import { moreIntensityVisible } from "@/lib/more-intensity";

export type ProfileRecord = {
  userId: string;
  displayName: string;
  athleteImagery: string;
  isAdultConfirmed: boolean;
  claimsGymMembership: boolean;
  gymMembershipVerified: boolean;
  phoneE164: string;
  emailVerifiedAt: Date | null;
  gymdeskMemberId: string;
  gymMembershipSource: string;
  gymdeskStatus: string;
  gymdeskCheckedAt: Date | null;
  gymMembershipGraceUntil: Date | null;
  gymMembershipOverride: string;
  goals: string;
  goalKey: string;
  experienceLevel: string;
  primaryFocus: string;
  equipment: string[];
  weeklyAvailability: string[];
  hoursPerWeek: number | null;
  sessionsPerWeek: number | null;
  preferredUnits: LoadUnit;
  timeZone: string;
  leaderboardOptIn: boolean;
  foodPreferences: string;
  allergies: string;
  trainingLimitations: string;
  calorieTarget: number;
  proteinTargetG: number;
  carbsTargetG: number;
  fatTargetG: number;
  onboardingCompletedAt: Date | null;
  onboardingDeepCompletedAt: Date | null;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  memberProStartedAt: Date | null;
  memberProDays: number | null;
  planChoiceAt: Date | null;
  thirdWorkoutCardDismissedAt: Date | null;
  currentWeight: number | null;
  goalWeight: number | null;
  sessionLengthMin: number | null;
  moreIntensity: boolean;
  moreIntensityNoteDismissedAt: Date | null;
  trainingLocation: string;
  competitionStatus: string;
  nextFightDate: Date | null;
  coachingTone: string;
  aiCoachId: string;
  coachingStyle: string;
  coachMotivation: boolean;
  coachChoiceAt: Date | null;
  aiCoachConsentAt: Date | null;
  trainingEmphasis: string;
  weightAccess: WeightAccess;
  trainingFocus: string;
  liftDaysPerWeek: number | null;
  outsideTraining: OutsideDay[];
  obstacles: string[];
};

function parseJsonArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function toProfileRecord(row: {
  userId: string;
  displayName: string;
  athleteImagery?: string;
  isAdultConfirmed: boolean;
  claimsGymMembership: boolean;
  gymMembershipVerified: boolean;
  phoneE164?: string;
  emailVerifiedAt?: Date | null;
  gymdeskMemberId?: string;
  gymMembershipSource?: string;
  gymdeskStatus?: string;
  gymdeskCheckedAt?: Date | null;
  gymMembershipGraceUntil?: Date | null;
  gymMembershipOverride?: string;
  goals: string;
  goalKey: string;
  experienceLevel: string;
  primaryFocus: string;
  equipmentJson: string;
  weeklyAvailabilityJson: string;
  hoursPerWeek: number | null;
  sessionsPerWeek: number | null;
  preferredUnits: string;
  timeZone?: string;
  leaderboardOptIn?: boolean;
  foodPreferences: string;
  allergies: string;
  trainingLimitations: string;
  calorieTarget: number;
  proteinTargetG: number;
  carbsTargetG: number;
  fatTargetG: number;
  onboardingCompletedAt: Date | null;
  onboardingDeepCompletedAt: Date | null;
  trialStartedAt?: Date | null;
  trialEndsAt?: Date | null;
  memberProStartedAt?: Date | null;
  memberProDays?: number | null;
  planChoiceAt?: Date | null;
  thirdWorkoutCardDismissedAt?: Date | null;
  currentWeight: number | null;
  goalWeight: number | null;
  sessionLengthMin: number | null;
  moreIntensity?: boolean;
  moreIntensityNoteDismissedAt?: Date | null;
  trainingLocation: string;
  competitionStatus: string;
  nextFightDate: Date | null;
  coachingTone: string;
  aiCoachId?: string;
  coachingStyle?: string;
  coachMotivation?: boolean;
  coachChoiceAt?: Date | null;
  aiCoachConsentAt?: Date | null;
  trainingEmphasis?: string;
  weightAccess?: string;
  trainingFocus?: string;
  liftDaysPerWeek?: number | null;
  outsideTrainingJson?: string;
  obstaclesJson: string;
}): ProfileRecord {
  return {
    userId: row.userId,
    displayName: row.displayName,
    athleteImagery: row.athleteImagery ?? "",
    isAdultConfirmed: row.isAdultConfirmed,
    claimsGymMembership: row.claimsGymMembership,
    gymMembershipVerified: row.gymMembershipVerified,
    phoneE164: row.phoneE164 ?? "",
    emailVerifiedAt: row.emailVerifiedAt ?? null,
    gymdeskMemberId: row.gymdeskMemberId ?? "",
    gymMembershipSource: row.gymMembershipSource ?? "",
    gymdeskStatus: row.gymdeskStatus ?? "",
    gymdeskCheckedAt: row.gymdeskCheckedAt ?? null,
    gymMembershipGraceUntil: row.gymMembershipGraceUntil ?? null,
    gymMembershipOverride: row.gymMembershipOverride ?? "none",
    goals: row.goals,
    goalKey: row.goalKey,
    experienceLevel: row.experienceLevel,
    primaryFocus: row.primaryFocus,
    equipment: parseJsonArray(row.equipmentJson),
    weeklyAvailability: parseJsonArray(row.weeklyAvailabilityJson),
    hoursPerWeek: row.hoursPerWeek,
    sessionsPerWeek: row.sessionsPerWeek,
    // App is lbs-only in the UI; convert legacy kg body weights for display.
    preferredUnits: APP_LOAD_UNIT,
    timeZone: row.timeZone ?? "",
    leaderboardOptIn: Boolean(row.leaderboardOptIn),
    foodPreferences: row.foodPreferences,
    allergies: row.allergies,
    trainingLimitations: row.trainingLimitations,
    onboardingDeepCompletedAt: row.onboardingDeepCompletedAt,
    trialStartedAt: row.trialStartedAt ?? null,
    trialEndsAt: row.trialEndsAt ?? null,
    memberProStartedAt: row.memberProStartedAt ?? null,
    memberProDays: row.memberProDays ?? null,
    planChoiceAt: row.planChoiceAt ?? null,
    thirdWorkoutCardDismissedAt: row.thirdWorkoutCardDismissedAt ?? null,
    currentWeight: bodyWeightInLb(row.currentWeight, row.preferredUnits),
    goalWeight: bodyWeightInLb(row.goalWeight, row.preferredUnits),
    sessionLengthMin: row.sessionLengthMin,
    moreIntensity: Boolean(row.moreIntensity),
    moreIntensityNoteDismissedAt: row.moreIntensityNoteDismissedAt ?? null,
    trainingLocation: row.trainingLocation,
    competitionStatus: row.competitionStatus,
    nextFightDate: row.nextFightDate,
    coachingTone: row.coachingTone,
    aiCoachId: row.aiCoachId ?? "",
    coachingStyle: row.coachingStyle ?? "",
    coachMotivation: row.coachMotivation !== false,
    coachChoiceAt: row.coachChoiceAt ?? null,
    aiCoachConsentAt: row.aiCoachConsentAt ?? null,
    trainingEmphasis:
      row.trainingEmphasis === "striker" || row.trainingEmphasis === "grappler"
        ? row.trainingEmphasis
        : "balanced",
    weightAccess: normalizeWeightAccess(row.weightAccess),
    trainingFocus: normalizeTrainingFocus(row.trainingFocus),
    liftDaysPerWeek:
      row.liftDaysPerWeek == null ? null : resolveLiftDays({ liftDaysPerWeek: row.liftDaysPerWeek }),
    outsideTraining: parseOutsideTraining(row.outsideTrainingJson),
    obstacles: parseJsonArray(row.obstaclesJson),
    calorieTarget: row.calorieTarget,
    proteinTargetG: row.proteinTargetG,
    carbsTargetG: row.carbsTargetG,
    fatTargetG: row.fatTargetG,
    onboardingCompletedAt: row.onboardingCompletedAt,
  };
}

export function firstNameFrom(displayName: string) {
  const part = displayName.trim().split(/\s+/)[0];
  return part || "";
}

export function nutritionTargetsFromProfile(profile: ProfileRecord | null) {
  return {
    calories: profile?.calorieTarget || DEMO_NUTRITION_TARGETS.calories,
    proteinG: profile?.proteinTargetG || DEMO_NUTRITION_TARGETS.proteinG,
    carbsG: profile?.carbsTargetG || DEMO_NUTRITION_TARGETS.carbsG,
    fatG: profile?.fatTargetG || DEMO_NUTRITION_TARGETS.fatG,
  };
}

/** Cached per request: the member layout and the page both read it. */
export const getProfileForUser = cache(async (
  userId: string,
): Promise<ProfileRecord | null> => {
  const row = await prisma.profile.findUnique({ where: { userId } });
  return row ? toProfileRecord(row) : null;
});

/** Fresh read, not shared. The member layout reads after ensureMemberProMonth writes. */
export async function getProfileForUserFresh(userId: string): Promise<ProfileRecord | null> {
  const row = await prisma.profile.findUnique({ where: { userId } });
  return row ? toProfileRecord(row) : null;
}

/** Saved profile zone, then cookie, then America/Denver, then UTC. */
export async function timeZoneForUser(userId: string, saved?: string | null) {
  if (saved !== undefined) {
    return resolveRequestTimeZone(saved);
  }
  const row = await prisma.profile.findUnique({
    where: { userId },
    select: { timeZone: true },
  });
  return resolveRequestTimeZone(row?.timeZone);
}

export async function persistDetectedTimeZone(userId: string, timeZone: string) {
  if (!isValidTimeZone(timeZone)) return false;
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing || existing.timeZone) return false;
  await prisma.profile.update({
    where: { userId },
    data: { timeZone },
  });
  return true;
}

export async function requireProfileForUser(
  userId: string,
): Promise<ProfileRecord> {
  const profile = await getProfileForUser(userId);
  if (!profile) {
    throw new NotFoundError("Profile not found.");
  }
  return profile;
}

export async function updateProfileForUser(
  userId: string,
  input: {
    displayName: string;
    athleteImagery?: string;
    goals?: string;
    goalKey?: string;
    goalNote?: string;
    experienceLevel: string;
    primaryFocus?: string;
    equipment: string[];
    weeklyAvailability: string[];
    hoursPerWeek: number | null;
    sessionsPerWeek?: number | null;
    preferredUnits: string;
    timeZone?: string;
    claimsGymMembership: boolean;
    phone?: string;
    foodPreferences: string;
    allergies: string;
    trainingLimitations?: string;
    currentWeight?: number | null;
    goalWeight?: number | null;
    sessionLengthMin?: number | null;
    moreIntensity?: boolean;
    trainingLocation?: string;
    competitionStatus?: string;
    /** YYYY-MM-DD, or null to clear. Omitted leaves the saved day alone. */
    nextFightDate?: string | null;
    coachingTone?: string;
    aiCoachId?: string;
    coachingStyle?: string;
    obstacles?: string[];
    trainingEmphasis?: string;
    trainingFocus?: string;
    liftDaysPerWeek?: number | null;
    outsideTraining?: OutsideDay[];
    calorieTarget?: number;
    proteinTargetG?: number;
    carbsTargetG?: number;
    fatTargetG?: number;
  },
): Promise<ProfileRecord> {
  const displayName = input.displayName.trim().slice(0, 80);
  const athleteImagery =
    input.athleteImagery === undefined ? null : parseAthleteImagery(input.athleteImagery);
  if (input.athleteImagery !== undefined && athleteImagery == null) {
    throw new AppError("PROFILE", "Pick male or female for the Home athlete imagery.");
  }
  if (!["beginner", "intermediate", "advanced"].includes(input.experienceLevel)) {
    throw new AppError("PROFILE", "Pick a valid experience level.");
  }
  // Accept legacy "kg" posts but always persist pounds going forward.
  if (!isLoadUnit(input.preferredUnits) && input.preferredUnits !== "") {
    throw new AppError("PROFILE", "Units must be lb.");
  }
  const preferredUnits: LoadUnit = APP_LOAD_UNIT;

  const equipment = input.equipment.filter((item) =>
    (EQUIPMENT_OPTIONS as readonly string[]).includes(item),
  );
  const weeklyAvailability = input.weeklyAvailability.filter((item) =>
    (WEEKDAYS as readonly string[]).includes(item),
  );
  if (weeklyAvailability.length === 0) {
    throw new AppError("PROFILE", "Pick at least one day you can train.");
  };

  let hoursPerWeek = input.hoursPerWeek;
  if (hoursPerWeek != null) {
    if (!Number.isFinite(hoursPerWeek) || hoursPerWeek < 0 || hoursPerWeek > 40) {
      throw new AppError("PROFILE", "Hours per week should be between 0 and 40.");
    }
    hoursPerWeek = Math.round(hoursPerWeek);
  }

  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }

  const goalKey = GOAL_OPTIONS.some((goal) => goal.value === input.goalKey)
    ? (input.goalKey as string)
    : existing.goalKey;
  const goalNote = (input.goalNote ?? "").trim().slice(0, 400);
  const goalLabel = GOAL_OPTIONS.find((goal) => goal.value === goalKey)?.label ?? "";
  const noteRepeatsLabel = goalNote.toLowerCase() === goalLabel.toLowerCase();
  const goals = input.goals?.trim()
    ? input.goals.trim().slice(0, 500)
    : goalNote && !noteRepeatsLabel
      ? `${goalLabel || "Goal"} — ${goalNote}`
      : goalLabel || existing.goals;
  const primaryFocus = FOCUS_OPTIONS.some((item) => item.value === input.primaryFocus)
    ? (input.primaryFocus as string)
    : existing.primaryFocus;
  let sessionsPerWeek = input.sessionsPerWeek === undefined
    ? existing.sessionsPerWeek
    : input.sessionsPerWeek;
  if (sessionsPerWeek != null) {
    if (!Number.isFinite(sessionsPerWeek) || sessionsPerWeek < 1 || sessionsPerWeek > 14) {
      throw new AppError("PROFILE", "Sessions per week should be between 1 and 14.");
    }
    sessionsPerWeek = Math.round(sessionsPerWeek);
  }

  function parseTarget(value: number | undefined, fallback: number, min: number, max: number, label: string) {
    if (value == null || Number.isNaN(value)) {
      return fallback;
    }
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new AppError("PROFILE", `${label} should be between ${min} and ${max}.`);
    }
    return Math.round(value);
  }

  function parseOptionalWeight(value: number | null | undefined, fallback: number | null, label: string) {
    if (value === undefined) {
      return fallback;
    }
    if (value == null || Number.isNaN(value)) {
      return null;
    }
    const min = 50;
    const max = 500;
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new AppError("PROFILE", `${label} should be between ${min} and ${max} lb.`);
    }
    return Math.round(value * 10) / 10;
  }

  // Migrate legacy kg profile weights to lbs when omitted or when reading fallbacks.
  const storedWasKg = existing.preferredUnits === "kg";
  const currentWeight = parseOptionalWeight(
    input.currentWeight,
    storedWasKg ? bodyWeightInLb(existing.currentWeight, "kg") : existing.currentWeight,
    "Current body weight",
  );
  const goalWeight = parseOptionalWeight(
    input.goalWeight,
    storedWasKg ? bodyWeightInLb(existing.goalWeight, "kg") : existing.goalWeight,
    "Goal weight",
  );
  const competitionStatus =
    input.competitionStatus === undefined
      ? existing.competitionStatus
      : COMPETITION_STATUS_OPTIONS.some((item) => item.value === input.competitionStatus)
        ? input.competitionStatus
        : existing.competitionStatus;
  let nextFightDate = existing.nextFightDate;
  let fightDateKey: string | null | undefined;
  if (input.nextFightDate !== undefined) {
    const raw = input.nextFightDate?.trim() ?? "";
    if (raw === "") {
      nextFightDate = null;
      fightDateKey = null;
    } else {
      const key = parseDateOnly(raw);
      const stored = key ? dateOnlyToUtcNoon(key) : null;
      if (!key || !stored) {
        throw new AppError("PROFILE", "Enter a real next fight date, or leave it blank.");
      }
      nextFightDate = stored;
      fightDateKey = key;
    }
  }

  const calorieTarget = parseTarget(
    input.calorieTarget,
    existing.calorieTarget,
    800,
    5000,
    "Calories",
  );
  const proteinTargetG = parseTarget(
    input.proteinTargetG,
    existing.proteinTargetG,
    40,
    400,
    "Protein",
  );
  const carbsTargetG = parseTarget(
    input.carbsTargetG,
    existing.carbsTargetG,
    40,
    600,
    "Carbs",
  );
  const fatTargetG = parseTarget(
    input.fatTargetG,
    existing.fatTargetG,
    20,
    250,
    "Fat",
  );

  const timeZone =
    input.timeZone === undefined
      ? existing.timeZone
      : input.timeZone.trim() === ""
        ? ""
        : isValidTimeZone(input.timeZone)
          ? input.timeZone
          : existing.timeZone;

  const row = await prisma.profile.update({
    where: { userId },
    data: {
      displayName,
      ...(athleteImagery == null ? {} : { athleteImagery }),
      goals,
      goalKey,
      experienceLevel: input.experienceLevel,
      primaryFocus,
      equipmentJson: JSON.stringify(equipment),
      weeklyAvailabilityJson: JSON.stringify(weeklyAvailability),
      hoursPerWeek,
      sessionsPerWeek,
      preferredUnits,
      timeZone,
      claimsGymMembership: Boolean(input.claimsGymMembership),
      phoneE164:
        input.phone === undefined
          ? existing.phoneE164
          : input.phone.trim() === ""
            ? ""
            : (() => {
                const parsed = toE164(input.phone);
                if (!parsed) {
                  throw new AppError("PHONE", "Enter a valid phone number.");
                }
                return parsed;
              })(),
      foodPreferences: input.foodPreferences.trim().slice(0, 400),
      allergies: input.allergies.trim().slice(0, 400),
      trainingLimitations:
        input.trainingLimitations === undefined
          ? existing.trainingLimitations
          : input.trainingLimitations.trim().slice(0, 500),
      currentWeight,
      goalWeight,
      sessionLengthMin:
        input.sessionLengthMin === undefined
          ? existing.sessionLengthMin
          : input.sessionLengthMin == null ||
              SESSION_LENGTH_OPTIONS.some((item) => item.value === input.sessionLengthMin)
            ? input.sessionLengthMin
            : existing.sessionLengthMin,
      moreIntensity:
        input.moreIntensity === undefined
          ? existing.moreIntensity
          : Boolean(input.moreIntensity) &&
            moreIntensityVisible({
              experienceLevel: input.experienceLevel,
              competitionStatus,
            }),
      trainingLocation:
        input.trainingLocation === undefined
          ? existing.trainingLocation
          : TRAINING_LOCATION_OPTIONS.some((item) => item.value === input.trainingLocation)
            ? input.trainingLocation
            : existing.trainingLocation,
      competitionStatus,
      nextFightDate,
      coachingTone:
        input.coachingTone === undefined
          ? existing.coachingTone
          : COACHING_TONE_OPTIONS.some((item) => item.value === input.coachingTone)
            ? input.coachingTone
            : existing.coachingTone,
      aiCoachId:
        input.aiCoachId !== undefined && isAiCoachId(input.aiCoachId)
          ? input.aiCoachId
          : existing.aiCoachId,
      coachingStyle:
        input.coachingStyle !== undefined && isCoachingStyle(input.coachingStyle)
          ? input.coachingStyle
          : existing.coachingStyle,
      coachChoiceAt:
        input.aiCoachId !== undefined &&
        input.coachingStyle !== undefined &&
        isAiCoachId(input.aiCoachId) &&
        isCoachingStyle(input.coachingStyle)
          ? (existing.coachChoiceAt ?? new Date())
          : existing.coachChoiceAt,
      aiCoachChangedAt:
        input.aiCoachId !== undefined && isAiCoachId(input.aiCoachId)
          ? coachChangedAtOnSwitch({
              previousId: existing.aiCoachId,
              nextId: input.aiCoachId,
              previousChangedAt: existing.aiCoachChangedAt,
            })
          : existing.aiCoachChangedAt,
      trainingEmphasis:
        input.trainingEmphasis === undefined
          ? existing.trainingEmphasis
          : input.trainingEmphasis === "striker" || input.trainingEmphasis === "grappler"
            ? input.trainingEmphasis
            : input.trainingEmphasis === "balanced"
              ? "balanced"
              : existing.trainingEmphasis,
      trainingFocus:
        input.trainingFocus === undefined
          ? existing.trainingFocus
          : normalizeTrainingFocus(input.trainingFocus),
      liftDaysPerWeek:
        input.liftDaysPerWeek === undefined
          ? existing.liftDaysPerWeek
          : input.liftDaysPerWeek == null
            ? null
            : resolveLiftDays({ liftDaysPerWeek: input.liftDaysPerWeek }),
      outsideTrainingJson:
        input.outsideTraining === undefined
          ? existing.outsideTrainingJson
          : serializeOutsideTraining(input.outsideTraining),
      obstaclesJson:
        input.obstacles === undefined
          ? existing.obstaclesJson
          : JSON.stringify(
              input.obstacles.filter((item) =>
                OBSTACLE_OPTIONS.some((option) => option.value === item),
              ),
            ),
      onboardingDeepCompletedAt:
        existing.onboardingDeepCompletedAt ??
        (input.currentWeight != null ||
        input.goalWeight != null ||
        input.sessionLengthMin != null ||
        input.trainingLocation ||
        input.competitionStatus ||
        input.coachingTone ||
        (input.obstacles && input.obstacles.length > 0)
          ? new Date()
          : existing.onboardingDeepCompletedAt),
      calorieTarget,
      proteinTargetG,
      carbsTargetG,
      fatTargetG,
      // Never allow a member to self-verify gym membership.
    },
  });

  if (input.nextFightDate !== undefined) {
    const { applyProfileFightDateToCamp } = await import("@/lib/fight-camp");
    await applyProfileFightDateToCamp(userId, fightDateKey ?? null, new Date(), timeZone || APP_TIMEZONE);
  }

  if (isGymdeskSyncEnabled() && input.phone !== undefined) {
    await matchUserToGymdesk(userId).catch(() => undefined);
    const refreshed = await prisma.profile.findUnique({ where: { userId } });
    if (refreshed) return toProfileRecord(refreshed);
  }

  return toProfileRecord(row);
}

export async function readSeenBadgeUnlocksForUser(userId: string) {
  const row = await prisma.profile.findUnique({
    where: { userId },
    select: { seenBadgeUnlocksJson: true },
  });
  return parseSeenBadgeUnlocks(row?.seenBadgeUnlocksJson);
}

export async function writeSeenBadgeUnlocksForUser(userId: string, ids: string[]) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  const merged = mergeSeenBadgeUnlocks(parseSeenBadgeUnlocks(existing.seenBadgeUnlocksJson), ids);
  await prisma.profile.update({
    where: { userId },
    data: { seenBadgeUnlocksJson: JSON.stringify(merged) },
  });
  return merged;
}

export async function setWeightAccessForUser(userId: string, weightAccess: string) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  const row = await prisma.profile.update({
    where: { userId },
    data: { weightAccess: normalizeWeightAccess(weightAccess) },
  });
  return toProfileRecord(row);
}

export async function saveCoachChoiceForUser(
  userId: string,
  input: { aiCoachId: string; coachingStyle: string },
) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  if (!isAiCoachId(input.aiCoachId)) {
    throw new AppError("PROFILE", "Pick a coach.");
  }
  if (!isCoachingStyle(input.coachingStyle)) {
    throw new AppError("PROFILE", "Pick a coaching style.");
  }
  const row = await prisma.profile.update({
    where: { userId },
    data: {
      aiCoachId: input.aiCoachId,
      coachingStyle: input.coachingStyle,
      coachChoiceAt: new Date(),
      aiCoachChangedAt: coachChangedAtOnSwitch({
        previousId: existing.aiCoachId,
        nextId: input.aiCoachId,
        previousChangedAt: existing.aiCoachChangedAt,
      }),
    },
  });
  return toProfileRecord(row);
}

export async function dismissCoachChoiceForUser(userId: string) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  if (existing.coachChoiceAt) {
    return toProfileRecord(existing);
  }
  const row = await prisma.profile.update({
    where: { userId },
    data: { coachChoiceAt: new Date() },
  });
  return toProfileRecord(row);
}

export async function setCoachMotivationForUser(userId: string, enabled: boolean) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  const row = await prisma.profile.update({
    where: { userId },
    data: { coachMotivation: Boolean(enabled) },
  });
  return toProfileRecord(row);
}

export async function setMoreIntensityForUser(userId: string, enabled: boolean) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  const allowed =
    enabled &&
    moreIntensityVisible({
      experienceLevel: existing.experienceLevel,
      competitionStatus: existing.competitionStatus,
    });
  const row = await prisma.profile.update({
    where: { userId },
    data: { moreIntensity: allowed },
  });
  return toProfileRecord(row);
}

export async function dismissMoreIntensityNoteForUser(userId: string, now = new Date()) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  const row = await prisma.profile.update({
    where: { userId },
    data: { moreIntensityNoteDismissedAt: now },
  });
  return toProfileRecord(row);
}

export async function setLeaderboardOptInForUser(userId: string, optIn: boolean) {
  const existing = await prisma.profile.findUnique({ where: { userId } });
  if (!existing) {
    throw new NotFoundError("Profile not found.");
  }
  const row = await prisma.profile.update({
    where: { userId },
    data: { leaderboardOptIn: Boolean(optIn) },
  });
  return toProfileRecord(row);
}

export function profileIsComplete(profile: ProfileRecord): boolean {
  return Boolean(
    profile.onboardingCompletedAt &&
      profile.displayName &&
      profile.goals &&
      profile.experienceLevel &&
      profile.primaryFocus &&
      profile.equipment.length > 0 &&
      profile.weeklyAvailability.length > 0,
  );
}
