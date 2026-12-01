import { userIsDashboardAdmin } from "@/lib/admin-emails";
import { getEffectiveSubscription } from "@/lib/access";
import {
  type CatalogPlanId,
  type FeatureId,
  normalizePlanId,
  PLAN_CATALOG,
  planHasFeature,
  planIsPro,
} from "@/lib/plans";
import { isTrialActive } from "@/lib/trial";
import { subscriptionGrantsAccess } from "@/lib/subscription-access";
import { prisma } from "@/lib/prisma";

/** Missing Stripe keys never grant paid access. Free, trial, and admin rows still apply. */
export function previewEntitlementsOpen() {
  return false;
}

export async function getEffectivePlanId(userId: string, now = new Date()): Promise<CatalogPlanId> {
  // Role admins and ADMIN_EMAILS stay on VIP Coaching. One role/email read, then stop.
  // Plus-aliases are not admins here, so QA accounts still hit the paywall.
  if (await userIsDashboardAdmin(userId)) return "coaching";
  const subscription = await getEffectiveSubscription(userId, now);
  if (subscription && subscriptionGrantsAccess(subscription.status, subscription.currentPeriodEnd, now)) {
    const plan = normalizePlanId(subscription.plan);
    if (plan !== "member_access" && plan !== "academy") return plan;
  }
  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { trialEndsAt: true, gymMembershipVerified: true },
  });
  // 7-day nonmember trial or the member Pro grant: full Pro, no card.
  if (isTrialActive(profile?.trialEndsAt ?? null, now)) {
    return "performance";
  }
  // Verified SVG Academy members keep the core app with their dues.
  if (profile?.gymMembershipVerified) {
    return "academy";
  }
  // Nonmember after the trial, or Pro locked for non-payment: history stays readable. Training does not.
  return "member_access";
}

/** pro | academy | locked. Locked = nonmember whose trial ended without a subscription. */
export type AppTier = "pro" | "academy" | "locked";

export function tierForPlan(planId: CatalogPlanId): AppTier {
  if (planIsPro(planId)) return "pro";
  if (planId === "academy") return "academy";
  return "locked";
}

export async function getAppTier(userId: string, now = new Date()): Promise<AppTier> {
  return tierForPlan(await getEffectivePlanId(userId, now));
}

export async function getMemberEntitlements(userId: string, now = new Date()) {
  const planId = await getEffectivePlanId(userId, now);
  const plan = PLAN_CATALOG[planId];
  const preview = previewEntitlementsOpen();
  return {
    planId,
    plan,
    preview,
    features: plan.features,
  };
}

export async function canUseFeature(userId: string, feature: FeatureId, now = new Date()) {
  const planId = await getEffectivePlanId(userId, now);
  return planHasFeature(planId, feature);
}
