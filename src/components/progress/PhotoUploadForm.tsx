"use client";

import { useActionState } from "react";
import {
  uploadProgressPhotoAction,
  type BodyMetricActionState,
} from "@/app/actions/body-metrics";
import { StatusBanner } from "@/components/StatusBanner";
import { shrinkPhotoForUpload, UPLOAD_SAFE_BYTES } from "@/lib/photo-upload-prep";

/**
 * Shrinks the photo on the phone, then uploads. Any failure (a refused upload, no
 * signal) comes back as a message on the form instead of crashing the page.
 */
/** Next signals redirect and not-found by throwing; those must keep going. */
function isNextControlFlow(error: unknown) {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_");
}

export async function uploadPhoto(prev: BodyMetricActionState, formData: FormData): Promise<BodyMetricActionState> {
  try {
    const file = formData.get("file");
    if (file instanceof File && file.size > 0) {
      let ready: File;
      try {
        ready = await shrinkPhotoForUpload(file);
      } catch {
        return { error: "We could not read that photo. Pick a jpeg, png, or webp." };
      }
      if (ready.size > UPLOAD_SAFE_BYTES) {
        return { error: "That photo is too large to upload. Pick a smaller one." };
      }
      formData.set("file", ready, ready.name);
    }
    return await uploadProgressPhotoAction(prev, formData);
  } catch (error) {
    // Let Next finish the redirect to the photo timeline after a good upload.
    if (isNextControlFlow(error)) throw error;
    return { error: "The upload did not go through. Check your signal and try again." };
  }
}

function todayDateValue() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function PhotoUploadForm() {
  const [state, action, pending] = useActionState(
    uploadPhoto,
    {} as BodyMetricActionState,
  );

  return (
    <form data-testid="progress-photos-form-3" action={action} className="mt-4 space-y-3">
      <StatusBanner error={state.error} success={state.success} />
      <label className="block text-sm">
        Photo
        <input
          data-testid="progress-photos-file"
          name="file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3 text-sm"
        />
      </label>
      <label className="block text-sm">
        Date taken
        <input
          data-testid="progress-photos-recorded-at"
          name="recordedAt"
          type="date"
          defaultValue={todayDateValue()}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>
      <label className="block text-sm">
        Caption (optional)
        <input
          data-testid="progress-photos-caption"
          name="caption"
          maxLength={120}
          placeholder="Example: week 1 check-in"
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>
      <button
        data-testid="progress-photos-upload-photo"
        type="submit"
        disabled={pending}
        className="touch-target w-full rounded-full bg-accent text-black disabled:opacity-60"
      >
        {pending ? "Uploading…" : "Upload photo"}
      </button>
    </form>
  );
}
