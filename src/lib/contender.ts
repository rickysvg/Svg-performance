/**
 * Contender sits between Pro and VIP Coaching.
 * Prices stay in this module and on the pricing, plan, and checkout screens.
 * Marketing copy should name the tier and not print a dollar amount.
 */

import { FORM_CHECK_MONTHLY_LIMIT, FORM_CHECK_TURNAROUND } from "@/lib/form-check-shared";
import { CONTENDER_ACADEMY_FIRST, CONTENDER_MONTHLY } from "@/lib/pricing";
import type { CatalogPlanId } from "@/lib/plans";
import { MESO_BLOCKS, type MesoBlock } from "@/lib/mesocycle";

export const CONTENDER_MONTHLY_CENTS = CONTENDER_MONTHLY * 100;
export const CONTENDER_ACADEMY_FIRST_CENTS = CONTENDER_ACADEMY_FIRST * 100;
export const CONTENDER_PLAN_ID = "contender" as const;
export const CONTENDER_SKU = "contender_monthly" as const;
export const CONTENDER_PRICE_ENV = "STRIPE_PRICE_CONTENDER_MONTHLY";
export const CONTENDER_ACADEMY_COUPON_ENV = "STRIPE_COUPON_CONTENDER_ACADEMY_INTRO";
export const CONTENDER_ACTIVE_LABEL = "Contender is active";
export const CONTENDER_FORM_CHECK_TURNAROUND = "Expect a reply within 5 days.";
export const CONTENDER_REVIEW_LIMIT = 1;

export type ContenderEnv = Record<string, string | undefined>;

export function quoteContenderPrice(academyMember: boolean) {
  return {
    firstMonthCents: academyMember ? CONTENDER_ACADEMY_FIRST_CENTS : CONTENDER_MONTHLY_CENTS,
    recurringCents: CONTENDER_MONTHLY_CENTS,
    intro: academyMember,
  };
}

/** Once coupon that takes the first month from $49 to $39. Empty means checkout bills $49. */
export function contenderAcademyCouponId(env: ContenderEnv = process.env) {
  return env[CONTENDER_ACADEMY_COUPON_ENV]?.trim() || "";
}

export function contenderCheckoutDiscount(input: {
  academyMember: boolean;
  env?: ContenderEnv;
}): { coupon: string } | null {
  if (!input.academyMember) return null;
  const coupon = contenderAcademyCouponId(input.env);
  return coupon ? { coupon } : null;
}

/**
 * Store apps never sell Contender. Members who already have it see one line.
 * Everyone else sees no button and no link.
 */
export function contenderStoreOffer(input: { native: boolean; active: boolean }): {
  showPurchase: boolean;
  activeLabel: string | null;
} {
  if (!input.native) return { showPurchase: true, activeLabel: null };
  if (input.active) return { showPurchase: false, activeLabel: CONTENDER_ACTIVE_LABEL };
  return { showPurchase: false, activeLabel: null };
}

export function formCheckPolicy(planId: CatalogPlanId): {
  limit: number;
  turnaround: string;
  upgradeOnEmpty: boolean;
} {
  if (planId === "contender") {
    return {
      limit: CONTENDER_REVIEW_LIMIT,
      turnaround: CONTENDER_FORM_CHECK_TURNAROUND,
      upgradeOnEmpty: true,
    };
  }
  return {
    limit: FORM_CHECK_MONTHLY_LIMIT,
    turnaround: FORM_CHECK_TURNAROUND,
    upgradeOnEmpty: false,
  };
}

/** "1 review left this month" for the single Contender credit. VIP keeps the pair wording. */
export function formCheckCreditLine(remaining: number, limit: number) {
  const left = Math.max(0, remaining);
  if (limit === 1) {
    return left === 1 ? "1 review left this month" : "0 reviews left this month";
  }
  return `${left} of ${limit} checks left this month.`;
}

export function parseAssignedMesoBlock(value: string | null | undefined): MesoBlock | null {
  if (value && (MESO_BLOCKS as readonly string[]).includes(value)) return value as MesoBlock;
  return null;
}

export const CONTENDER_UPGRADE_CODE = "FORM_CHECK_UPGRADE";
export const CONTENDER_UPGRADE_MESSAGE =
  "This month's review is used. VIP Coaching includes more form checks.";
