"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  dismissCoachChoiceForUser,
  persistDetectedTimeZone,
  saveCoachChoiceForUser,
  setCoachMotivationForUser,
  dismissMoreIntensityNoteForUser,
  setLeaderboardOptInForUser,
  setMoreIntensityForUser,
  setWeightAccessForUser,
  updateProfileForUser,
} from "@/lib/profile";
import { publicErrorMessage } from "@/lib/errors";
import { requireUserOrThrow } from "@/lib/session";
import { safeTrainingNext } from "@/lib/weight-access";
import { outsideRowsFromForm } from "@/lib/member-plan";

export type ProfileActionState = { error?: string; success?: string };

export async function saveProfileAction(
  _prev: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  try {
    const user = await requireUserOrThrow();
    const hoursRaw = String(formData.get("hoursPerWeek") ?? "").trim();
    const sessionsRaw = String(formData.get("sessionsPerWeek") ?? "").trim();
    const optionalNumber = (key: string) => {
      const raw = String(formData.get(key) ?? "").trim();
      return raw === "" ? undefined : Number(raw);
    };
    const nullableNumber = (key: string) => {
      const raw = String(formData.get(key) ?? "").trim();
      return raw === "" ? null : Number(raw);
    };
    const fightRaw = String(formData.get("nextFightDate") ?? "").trim();
    const fightMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fightRaw);
    const imageryRaw = formData.get("athleteImagery");
    await updateProfileForUser(user.id, {
      displayName: String(formData.get("displayName") ?? ""),
      ...(imageryRaw == null ? {} : { athleteImagery: String(imageryRaw) }),
      goalKey: String(formData.get("goalKey") ?? ""),
      goalNote: String(formData.get("goalNote") ?? ""),
      experienceLevel: String(formData.get("experienceLevel") ?? "beginner"),
      primaryFocus: String(formData.get("primaryFocus") ?? ""),
      equipment: formData.getAll("equipment").map(String),
      weeklyAvailability: formData.getAll("weeklyAvailability").map(String),
      hoursPerWeek: hoursRaw === "" ? null : Number(hoursRaw),
      sessionsPerWeek: sessionsRaw === "" ? null : Number(sessionsRaw),
      preferredUnits: String(formData.get("preferredUnits") ?? "lb"),
      timeZone: String(formData.get("timeZone") ?? ""),
      claimsGymMembership: formData.get("claimsGymMembership") === "on",
      phone: String(formData.get("phone") ?? ""),
      foodPreferences: String(formData.get("foodPreferences") ?? ""),
      allergies: String(formData.get("allergies") ?? ""),
      trainingLimitations: String(formData.get("trainingLimitations") ?? ""),
      currentWeight: nullableNumber("currentWeight"),
      goalWeight: nullableNumber("goalWeight"),
      sessionLengthMin: nullableNumber("sessionLengthMin"),
      moreIntensity: formData.get("moreIntensity") === "on",
      trainingLocation: String(formData.get("trainingLocation") ?? ""),
      competitionStatus: String(formData.get("competitionStatus") ?? ""),
      nextFightDate: fightRaw === ""
        ? null
        : fightMatch
          ? new Date(Number(fightMatch[1]), Number(fightMatch[2]) - 1, Number(fightMatch[3]))
          : new Date(fightRaw),
      coachingTone: String(formData.get("coachingTone") ?? ""),
      aiCoachId: String(formData.get("aiCoachId") ?? ""),
      coachingStyle: String(formData.get("coachingStyle") ?? ""),
      trainingEmphasis: String(formData.get("trainingEmphasis") ?? ""),
      obstacles: formData.getAll("obstacles").map(String),
      trainingFocus: String(formData.get("trainingFocus") ?? ""),
      liftDaysPerWeek: nullableNumber("liftDaysPerWeek"),
      outsideTraining: outsideRowsFromForm(formData),
      calorieTarget: optionalNumber("calorieTarget"),
      proteinTargetG: optionalNumber("proteinTargetG"),
      carbsTargetG: optionalNumber("carbsTargetG"),
      fatTargetG: optionalNumber("fatTargetG"),
    });
    revalidatePath("/home");
    revalidatePath("/profile");
    revalidatePath("/training");
    revalidatePath("/progress");
    revalidatePath("/coach");
    return { success: "Profile saved." };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}

export async function saveCoachChoiceAction(formData: FormData) {
  const user = await requireUserOrThrow();
  await saveCoachChoiceForUser(user.id, {
    aiCoachId: String(formData.get("aiCoachId") ?? ""),
    coachingStyle: String(formData.get("coachingStyle") ?? ""),
  });
  revalidatePath("/", "layout");
}

export async function enableMoreIntensityAction() {
  const user = await requireUserOrThrow();
  await setMoreIntensityForUser(user.id, true);
  revalidatePath("/training", "layout");
  revalidatePath("/profile");
}

export async function dismissMoreIntensityNoteAction() {
  const user = await requireUserOrThrow();
  await dismissMoreIntensityNoteForUser(user.id);
  revalidatePath("/training", "layout");
}

export async function dismissCoachChoiceAction() {
  const user = await requireUserOrThrow();
  await dismissCoachChoiceForUser(user.id);
  revalidatePath("/", "layout");
}

export async function setWeightAccessAction(formData: FormData) {
  const user = await requireUserOrThrow();
  const next = safeTrainingNext(String(formData.get("next") ?? "/training"));
  await setWeightAccessForUser(user.id, String(formData.get("weightAccess") ?? "gym"));
  revalidatePath("/training");
  revalidatePath("/home");
  redirect(next);
}

export async function persistDetectedTimeZoneAction(timeZone: string) {
  try {
    const user = await requireUserOrThrow();
    const changed = await persistDetectedTimeZone(user.id, timeZone);
    if (changed) {
      revalidatePath("/home");
      revalidatePath("/training");
      revalidatePath("/profile");
    }
    return changed;
  } catch {
    return false;
  }
}

export async function setCoachMotivationEnabled(enabled: boolean) {
  const user = await requireUserOrThrow();
  await setCoachMotivationForUser(user.id, enabled);
  revalidatePath("/profile");
  revalidatePath("/training");
}

export async function setLeaderboardOptInAction(
  _prev: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  try {
    const user = await requireUserOrThrow();
    const optIn = formData.get("leaderboardOptIn") === "on";
    await setLeaderboardOptInForUser(user.id, optIn);
    revalidatePath("/profile");
    revalidatePath("/progress");
    revalidatePath("/progress/streaks");
    return {
      success: optIn
        ? "You are on the monthly workout board. Display name only — never your email."
        : "You are off the monthly workout board.",
    };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}
