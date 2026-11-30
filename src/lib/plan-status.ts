import type { CatalogPlanId } from "@/lib/plans";

const ADMIN_VIP_STATUS = "VIP Coaching is on for this account. It includes Pro.";

/**
 * Status sentence on /plan. A dashboard admin is VIP even with no subscription,
 * the same way getEffectivePlanId returns coaching. That must not read as a lapsed trial.
 */
export function planStatusMessage(input: {
  planId: CatalogPlanId;
  subscriptionLive: boolean;
  subscriptionPresent: boolean;
  subscriptionStatus: string | null;
  /** Schedule text already built for a real subscription row. */
  subscriptionNote: string;
  verified: boolean;
  trialActive: boolean;
  trialLengthDays: number;
}) {
  if (input.planId === "coaching" && !input.subscriptionLive) {
    return ADMIN_VIP_STATUS;
  }
  if (input.subscriptionPresent && (input.subscriptionLive || input.subscriptionStatus !== "incomplete")) {
    return `${input.subscriptionNote}. No refunds except billing errors.`;
  }
  if (input.verified && input.trialActive && !input.subscriptionPresent) {
    return `Verified SVG Academy member. Your ${input.trialLengthDays} days of free Pro are active. After they end you go back to the core app included with your dues. You are never auto-billed.`;
  }
  if (input.verified && input.planId === "academy") {
    return "Verified SVG Academy member. The core app is included with your dues. AI coach chat is free for your first week, then it is on Pro.";
  }
  if (input.trialActive) {
    return `Your ${input.trialLengthDays}-day Pro trial is active. No card. When it ends unpaid, history stays read-only and training locks until you subscribe.`;
  }
  return "Your trial ended. Subscribe to keep training. History and progress stay visible. Downloads stay off.";
}

/** Pricing / in-app purchase. Hidden when the account already has VIP, including the admin override. */
export function planOffersSubscribe(input: {
  planId: CatalogPlanId;
  subscriptionLive: boolean;
  blocksCheckout: boolean;
}) {
  if (input.planId === "coaching") return false;
  if (input.subscriptionLive || input.blocksCheckout) return false;
  return true;
}
