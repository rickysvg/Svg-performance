"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUserOrThrow } from "@/lib/session";
import { dateOnlyToUtcNoon, parseDateOnly } from "@/lib/date-only";
import { publicErrorMessage } from "@/lib/errors";
import {
  createBodyMetricForUser,
  deleteBodyMetricForUser,
  updateBodyMetricValueForUser,
  deletePhotoPlaceholderForUser,
  optionalBodyFatPercent,
  shouldClearBodyFat,
  parseOneDecimal,
  recordWeightEntryForUser,
  upsertPhotoPlaceholderForUser,
} from "@/lib/body-metrics";
import { bodyMetricSaveMessage } from "@/lib/body-metric-copy";
import {
  createProgressPhotoForUser,
  deleteProgressPhotoForUser,
  updateProgressPhotoForUser,
} from "@/lib/progress-photos";

export type BodyMetricActionState = { error?: string; success?: string; savedAt?: number };

function parseRecordedAt(raw: string) {
  const trimmed = raw.trim();
  const key = parseDateOnly(trimmed);
  if (key) {
    return dateOnlyToUtcNoon(key) ?? new Date(NaN);
  }
  return new Date(trimmed);
}

export async function saveBodyMetricAction(
  _prev: BodyMetricActionState,
  formData: FormData,
): Promise<BodyMetricActionState> {
  try {
    const user = await requireUserOrThrow();
    const kind = String(formData.get("kind") ?? "");
    const recordedAt = parseRecordedAt(String(formData.get("recordedAt") ?? ""));
    const notes = String(formData.get("notes") ?? "");
    const rawValue = String(formData.get("value") ?? "");
    const value =
      kind === "weight" || kind === "leanMass" || kind === "bodyFat"
        ? parseOneDecimal(rawValue)
        : Number(rawValue);
    const unit = String(formData.get("unit") ?? "");
    const fatFieldPresent = kind === "weight" && formData.has("bodyFatPercent");
    const bodyFatPercent = fatFieldPresent ? optionalBodyFatPercent(formData.get("bodyFatPercent")) : null;
    const bodyFatWasSet = formData.get("bodyFatWasSet") === "1";
    if (kind === "weight") {
      await recordWeightEntryForUser(user.id, {
        value,
        unit,
        recordedAt,
        notes,
        bodyFatPercent,
        clearBodyFat: shouldClearBodyFat(bodyFatWasSet, bodyFatPercent),
      });
    } else {
      await createBodyMetricForUser(user.id, {
        kind,
        value,
        unit,
        recordedAt,
        notes,
      });
    }
    revalidatePath("/progress");
    revalidatePath("/home");
    revalidatePath("/checkin");
    return {
      success: bodyMetricSaveMessage(kind, bodyFatPercent),
      savedAt: Date.now(),
    };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}

export async function updateBodyMetricAction(
  _prev: BodyMetricActionState,
  formData: FormData,
): Promise<BodyMetricActionState> {
  try {
    const user = await requireUserOrThrow();
    await updateBodyMetricValueForUser(
      user.id,
      String(formData.get("metricId") ?? ""),
      parseOneDecimal(formData.get("value")),
    );
    revalidatePath("/progress");
    revalidatePath("/home");
    revalidatePath("/checkin");
    return { success: "Weigh-in updated.", savedAt: Date.now() };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}

export async function deleteBodyMetricAction(formData: FormData) {
  const user = await requireUserOrThrow();
  await deleteBodyMetricForUser(String(formData.get("metricId") ?? ""), user.id);
  revalidatePath("/progress");
  revalidatePath("/home");
}

export async function savePhotoPlaceholderAction(
  _prev: BodyMetricActionState,
  formData: FormData,
): Promise<BodyMetricActionState> {
  try {
    const user = await requireUserOrThrow();
    await upsertPhotoPlaceholderForUser(user.id, {
      slot: String(formData.get("slot") ?? ""),
      caption: String(formData.get("caption") ?? ""),
      recordedAt: parseRecordedAt(String(formData.get("recordedAt") ?? "")),
    });
    revalidatePath("/progress");
    return { success: "Placeholder saved. No photo file was uploaded." };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}

export async function deletePhotoPlaceholderAction(formData: FormData) {
  const user = await requireUserOrThrow();
  await deletePhotoPlaceholderForUser(String(formData.get("photoId") ?? ""), user.id);
  revalidatePath("/progress");
}

export async function uploadProgressPhotoAction(
  _prev: BodyMetricActionState,
  formData: FormData,
): Promise<BodyMetricActionState> {
  try {
    const user = await requireUserOrThrow();
    const uploaded = formData.get("file");
    if (!(uploaded instanceof Blob) || uploaded.size === 0) {
      return { error: "Choose a jpeg, png, or webp photo." };
    }
    const bytes = new Uint8Array(await uploaded.arrayBuffer());
    await createProgressPhotoForUser(user.id, {
      bytes,
      claimedType: uploaded.type,
      caption: String(formData.get("caption") ?? ""),
      recordedAt: parseRecordedAt(String(formData.get("recordedAt") ?? "")),
    });
    revalidatePath("/progress");
    revalidatePath("/progress/photos");
    revalidatePath("/home");
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
  redirect("/progress/photos");
}

export async function updateProgressPhotoAction(
  _prev: BodyMetricActionState,
  formData: FormData,
): Promise<BodyMetricActionState> {
  try {
    const user = await requireUserOrThrow();
    await updateProgressPhotoForUser(String(formData.get("photoId") ?? ""), user.id, {
      caption: String(formData.get("caption") ?? ""),
      recordedAt: parseRecordedAt(String(formData.get("recordedAt") ?? "")),
    });
    revalidatePath("/progress");
    revalidatePath("/progress/photos");
    revalidatePath(`/progress/photos/${String(formData.get("photoId") ?? "")}`);
    return { success: "Caption and date updated." };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}

export async function deleteProgressPhotoAction(formData: FormData) {
  const user = await requireUserOrThrow();
  await deleteProgressPhotoForUser(String(formData.get("photoId") ?? ""), user.id);
  revalidatePath("/progress");
  revalidatePath("/progress/photos");
  revalidatePath("/home");
  const next = String(formData.get("next") ?? "");
  if (next === "/progress/photos" || next === "/progress") {
    redirect(next);
  }
}
