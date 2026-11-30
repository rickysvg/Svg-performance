import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { canUseFeature, getEffectivePlanId } from "@/lib/entitlements";
import { assertCanCheckoutPlan } from "@/lib/billing";
import { applyStripeEvent } from "@/lib/stripe-webhook";
import {
  CHECKOUT_SKUS,
  planHasCoachReview,
  planHasFeature,
  publicSkusForPlan,
} from "@/lib/plans";
import {
  CONTENDER_ACTIVE_LABEL,
  CONTENDER_UPGRADE_CODE,
  contenderCheckoutDiscount,
  contenderStoreOffer,
  formCheckCreditLine,
  quoteContenderPrice,
} from "@/lib/contender";
import {
  assignContenderBlock,
  setContenderSignupsPaused,
  setVipCandidateFlag,
} from "@/lib/contender-intake";
import {
  createFormCheckForUser,
  formCheckUsage,
  saveFormCheckFeedback,
  submitFormCheckFollowUp,
} from "@/lib/form-check";
import { STRENGTH_DAY_BY_BLOCK } from "@/lib/mesocycle";
import { buildCoreWeekPlan } from "@/lib/week-plan";
import {
  planWaitlistOffers,
  quoteVipPrice,
  VIP_CONTENDER_CREDIT_CAP_CENTS,
  VIP_INTRO_CENTS,
  VIP_PRO_CREDIT_CAP_CENTS,
} from "@/lib/vip-coaching";
import { ContenderPurchase } from "@/components/billing/ContenderPurchase";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children?: ReactNode }) =>
    createElement("a", { href, ...props }, children),
}));

function tinyMp4() {
  const bytes = new Uint8Array(16);
  bytes[4] = 0x66;
  bytes[5] = 0x74;
  bytes[6] = 0x79;
  bytes[7] = 0x70;
  return bytes;
}

async function grant(userId: string, plan: string) {
  await prisma.subscription.create({
    data: {
      userId,
      plan,
      status: "active",
      currentPeriodEnd: new Date("2027-01-31T00:00:00.000Z"),
      source: "admin",
    },
  });
}

describe("Contender tier", () => {
  beforeEach(async () => {
    await resetDatabase();
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_dummy";
    process.env.STRIPE_PRICE_CONTENDER_MONTHLY = "price_contender_month";
    delete process.env.STRIPE_COUPON_CONTENDER_ACADEMY_INTRO;
    delete process.env.STRIPE_COUPON_VIP_CONTENDER_CREDIT;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("includes Pro and one form check, and keeps VIP-only tools closed", async () => {
    expect(planHasFeature("contender", "ai")).toBe(true);
    expect(planHasFeature("contender", "form_check")).toBe(true);
    expect(planHasFeature("contender", "coaching")).toBe(false);
    expect(planHasCoachReview("contender")).toBe(false);
    expect(planHasFeature("performance", "form_check")).toBe(false);
    expect(planHasCoachReview("coaching")).toBe(true);

    const member = await makeUser("contender-gate@example.com");
    await grant(member.id, "contender");
    expect(await getEffectivePlanId(member.id)).toBe("contender");
    expect(await canUseFeature(member.id, "ai")).toBe(true);
    expect(await canUseFeature(member.id, "form_check")).toBe(true);
    expect(await canUseFeature(member.id, "coaching")).toBe(false);

    const admin = await makeUser("contender-admin@example.com", false, "admin");
    await grant(admin.id, "contender");
    expect(await getEffectivePlanId(admin.id)).toBe("coaching");
    expect(await canUseFeature(admin.id, "coaching")).toBe(true);
  });

  it("allows one review a month and asks for VIP instead of erroring on the second", async () => {
    const user = await makeUser("contender-review@example.com");
    await grant(user.id, "contender");
    const now = new Date("2026-11-10T15:00:00.000Z");
    const open = await formCheckUsage(user.id, now, "UTC");
    expect(open.limit).toBe(1);
    expect(open.remaining).toBe(1);
    expect(formCheckCreditLine(open.remaining, open.limit)).toBe("1 review left this month");
    expect(open.turnaround).toMatch(/5 days/);

    await createFormCheckForUser({
      userId: user.id,
      movementId: "jab-cross",
      customMovement: "",
      note: "",
      durationSeconds: 8,
      bytes: tinyMp4(),
      claimedType: "video/mp4",
      now,
      timeZone: "UTC",
    });
    const used = await formCheckUsage(user.id, now, "UTC");
    expect(formCheckCreditLine(used.remaining, used.limit)).toBe("0 reviews left this month");
    await expect(
      createFormCheckForUser({
        userId: user.id,
        movementId: "low-kick",
        customMovement: "",
        note: "",
        durationSeconds: 8,
        bytes: tinyMp4(),
        claimedType: "video/mp4",
        now,
        timeZone: "UTC",
      }),
    ).rejects.toMatchObject({ code: CONTENDER_UPGRADE_CODE });

    const nextMonth = await createFormCheckForUser({
      userId: user.id,
      movementId: "teep",
      customMovement: "",
      note: "",
      durationSeconds: 8,
      bytes: tinyMp4(),
      claimedType: "video/mp4",
      now: new Date("2026-12-02T15:00:00.000Z"),
      timeZone: "UTC",
    });
    const reviewer = await makeUser("contender-coach@example.com", false, "admin");
    await saveFormCheckFeedback({
      actor: reviewer,
      checkId: nextMonth.id,
      feedback: "Hands home on the return.",
    });
    await submitFormCheckFollowUp({
      userId: user.id,
      checkId: nextMonth.id,
      followUp: "Was the rear hand the problem?",
    });
    await expect(
      submitFormCheckFollowUp({
        userId: user.id,
        checkId: nextMonth.id,
        followUp: "And one more question.",
      }),
    ).rejects.toMatchObject({ code: "FORM_CHECK" });
  });

  it("stops checkout at 25 active members and when signups are paused", async () => {
    const buyer = await makeUser("contender-buyer@example.com");
    await expect(assertCanCheckoutPlan(buyer.id, "contender_monthly")).resolves.toBeUndefined();

    for (let i = 0; i < 25; i += 1) {
      const seat = await prisma.user.create({
        data: { email: `contender-seat-${i}@example.com`, passwordHash: "x" },
      });
      await grant(seat.id, "contender");
    }
    await expect(assertCanCheckoutPlan(buyer.id, "contender_monthly")).rejects.toMatchObject({
      code: "WAITLIST",
    });

    await prisma.subscription.deleteMany();
    const admin = await makeUser("contender-pause@example.com", false, "admin");
    await setContenderSignupsPaused(true, admin.id);
    await expect(assertCanCheckoutPlan(buyer.id, "contender_monthly")).rejects.toMatchObject({
      code: "WAITLIST",
      message: expect.stringMatching(/paused/i),
    });
  });

  it("prices the academy first month at $39 and leaves everyone else at $49", () => {
    expect(quoteContenderPrice(false)).toEqual({
      firstMonthCents: 4900,
      recurringCents: 4900,
      intro: false,
    });
    expect(quoteContenderPrice(true)).toEqual({
      firstMonthCents: 3900,
      recurringCents: 4900,
      intro: true,
    });
    expect(contenderCheckoutDiscount({ academyMember: false, env: {} })).toBeNull();
    expect(
      contenderCheckoutDiscount({
        academyMember: true,
        env: { STRIPE_COUPON_CONTENDER_ACADEMY_INTRO: "coupon_academy_10" },
      }),
    ).toEqual({ coupon: "coupon_academy_10" });
    expect(contenderCheckoutDiscount({ academyMember: true, env: {} })).toBeNull();
    expect(publicSkusForPlan("contender").map((sku) => sku.id)).toEqual(["contender_monthly"]);
    expect(CHECKOUT_SKUS.contender_monthly.amountCents).toBe(4900);
    expect(Object.keys(CHECKOUT_SKUS).some((id) => id.startsWith("contender_") && id !== "contender_monthly")).toBe(
      false,
    );
  });

  it("hides Contender purchase in the store app and shows the active line only for members", () => {
    expect(contenderStoreOffer({ native: true, active: false })).toEqual({
      showPurchase: false,
      activeLabel: null,
    });
    expect(contenderStoreOffer({ native: true, active: true })).toEqual({
      showPurchase: false,
      activeLabel: CONTENDER_ACTIVE_LABEL,
    });
    expect(contenderStoreOffer({ native: false, active: false }).showPurchase).toBe(true);

    const hidden = renderToStaticMarkup(
      createElement(ContenderPurchase, {
        active: false,
        closed: false,
        verified: false,
        loggedIn: true,
        firstMonthCents: 4900,
        recurringCents: 4900,
        native: true,
      }),
    );
    expect(hidden).toBe("");
    expect(hidden).not.toMatch(/href|Subscribe|checkout/i);

    const active = renderToStaticMarkup(
      createElement(ContenderPurchase, {
        active: true,
        closed: false,
        verified: true,
        loggedIn: true,
        firstMonthCents: 3900,
        recurringCents: 4900,
        native: true,
      }),
    );
    expect(active).toContain(CONTENDER_ACTIVE_LABEL);
    expect(active).not.toMatch(/href|Subscribe/);
  });

  it("gives a VIP candidate priority and a $49 credit that the academy intro replaces", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");
    const offers = planWaitlistOffers({
      openSeats: 1,
      now,
      waiters: [
        { userId: "early", createdAt: new Date("2026-11-01T00:00:00.000Z"), holdUntil: null },
        {
          userId: "candidate",
          createdAt: new Date("2026-11-20T00:00:00.000Z"),
          holdUntil: null,
          priority: true,
        },
      ],
    });
    expect(offers.map((row) => row.userId)).toEqual(["candidate"]);

    const candidate = quoteVipPrice({
      academyMember: false,
      proUnusedCents: 8000,
      creditCapCents: VIP_CONTENDER_CREDIT_CAP_CENTS,
    });
    expect(candidate.creditCents).toBe(4900);
    expect(candidate.firstMonthCents).toBe(24900 - 4900);

    const academy = quoteVipPrice({
      academyMember: true,
      proUnusedCents: 8000,
      creditCapCents: VIP_CONTENDER_CREDIT_CAP_CENTS,
    });
    expect(academy.intro).toBe(true);
    expect(academy.creditCents).toBe(0);
    expect(academy.firstMonthCents).toBe(VIP_INTRO_CENTS);

    const pro = quoteVipPrice({ academyMember: false, proUnusedCents: 8000 });
    expect(pro.creditCents).toBe(VIP_PRO_CREDIT_CAP_CENTS);
  });

  it("pins a coach-picked library block and records the plan from checkout", async () => {
    const coach = await makeUser("block-coach@example.com", false, "coach");
    const member = await makeUser("block-member@example.com");
    await expect(
      assignContenderBlock({ actorRole: coach.role, targetUserId: member.id, block: "C" }),
    ).rejects.toMatchObject({ code: "PLAN" });
    await grant(member.id, "contender");
    await assignContenderBlock({ actorRole: coach.role, targetUserId: member.id, block: "C" });
    const profile = await prisma.profile.findUnique({ where: { userId: member.id } });
    expect(profile?.assignedMesoBlock).toBe("C");

    const week = buildCoreWeekPlan({ assignedMesoBlock: "C" }, 0);
    expect(week.Monday.mesoBlock).toBe("C");
    const blockDays = new Set(Object.values(STRENGTH_DAY_BY_BLOCK.C));
    const strengthDays = Object.values(week).flatMap((day) =>
      day.sessions
        .filter((slot) => slot.kind === "strength")
        .map((slot) => slot.dayNumber)
        .filter((dayNumber): dayNumber is number => dayNumber != null),
    );
    expect(strengthDays.length).toBeGreaterThan(0);
    expect(strengthDays.every((dayNumber) => blockDays.has(dayNumber))).toBe(true);

    const admin = await makeUser("flag-admin@example.com", false, "admin");
    await setVipCandidateFlag({ actorRole: admin.role, targetUserId: member.id, flagged: true });
    expect((await prisma.profile.findUnique({ where: { userId: member.id } }))?.vipCandidate).toBe(true);

    const hooked = await makeUser("hook-contender@example.com");
    await applyStripeEvent({
      id: "evt_contender_checkout",
      type: "checkout.session.completed",
      data: {
        object: {
          metadata: { userId: hooked.id, plan: "contender_monthly", priceId: "price_contender_month" },
          payment_status: "paid",
          subscription: "sub_contender",
          customer: "cus_contender",
        },
      },
    });
    const row = await prisma.subscription.findFirst({ where: { userId: hooked.id } });
    expect(row?.plan).toBe("contender");
    expect(row?.status).toBe("active");
    expect(await getEffectivePlanId(hooked.id)).toBe("contender");
  });
});
