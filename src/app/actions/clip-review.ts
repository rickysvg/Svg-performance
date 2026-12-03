"use server";

import { revalidatePath } from "next/cache";
import { requireDashboardAdminOrThrow } from "@/lib/admin-access";
import { isClipReviewDecision, saveClipReviewDecision } from "@/lib/clip-review";
import { publicErrorMessage } from "@/lib/errors";

export async function decideClipReviewAction(
  _prev: { error?: string },
  formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
  try {
    const user = await requireDashboardAdminOrThrow();
    const exerciseId = String(formData.get("exerciseId") ?? "").trim();
    const decision = String(formData.get("decision") ?? "");
    if (!exerciseId || !isClipReviewDecision(decision)) {
      return { error: "Choose clear or hold for a library clip." };
    }
    const saved = await saveClipReviewDecision({
      exerciseId,
      decision,
      decidedById: user.id,
    });
    if (!saved) return { error: "That exercise is not in the library." };
    revalidatePath("/admin");
    revalidatePath("/admin/content");
    revalidatePath("/training");
    return { ok: true };
  } catch (error) {
    return { error: publicErrorMessage(error) };
  }
}
