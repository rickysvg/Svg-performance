import { prisma } from "@/lib/prisma";
import { AppError, ForbiddenError } from "@/lib/errors";
import { getEffectivePlanId } from "@/lib/entitlements";
import { parseAssignedMesoBlock } from "@/lib/contender";
import { catalogPlanFromStored } from "@/lib/pro-annual-record";
import { isPlanAtCap } from "@/lib/waitlist";

const INTAKE_ID = "default";

export async function contenderSignupsPaused() {
  const row = await prisma.contenderIntake.findUnique({ where: { id: INTAKE_ID } });
  return Boolean(row?.paused);
}

export async function setContenderSignupsPaused(paused: boolean, updatedBy: string) {
  return prisma.contenderIntake.upsert({
    where: { id: INTAKE_ID },
    create: { id: INTAKE_ID, paused, updatedBy },
    update: { paused, updatedBy },
  });
}

export async function contenderCheckoutClosed() {
  const [paused, atCap] = await Promise.all([contenderSignupsPaused(), isPlanAtCap("contender")]);
  return { paused, atCap, closed: paused || atCap };
}

/** A coach-picked block only applies while the member is on Contender. */
export async function releaseContenderBlock(userId: string, plan: string, status: string) {
  const active =
    (status === "active" || status === "trialing") && catalogPlanFromStored({ plan }) === "contender";
  if (active) return;
  await prisma.profile.updateMany({
    where: { userId, assignedMesoBlock: { not: "" } },
    data: { assignedMesoBlock: "" },
  });
}

export async function assignContenderBlock(input: {
  actorRole: string;
  targetUserId: string;
  block: string;
}) {
  if (input.actorRole !== "admin" && input.actorRole !== "coach") {
    throw new ForbiddenError("Only an admin or coach can assign a training block.");
  }
  const planId = await getEffectivePlanId(input.targetUserId);
  if (planId !== "contender") {
    throw new AppError("PLAN", "A coach-picked block is for Contender members.");
  }
  const trimmed = input.block.trim();
  const block = trimmed ? parseAssignedMesoBlock(trimmed) : null;
  if (trimmed && !block) {
    throw new AppError("PLAN", "Pick block A, B, or C from the program library.");
  }
  return prisma.profile.update({
    where: { userId: input.targetUserId },
    data: { assignedMesoBlock: block ?? "" },
  });
}

export async function setVipCandidateFlag(input: {
  actorRole: string;
  targetUserId: string;
  flagged: boolean;
}) {
  if (input.actorRole !== "admin") {
    throw new ForbiddenError("Only an admin can flag a VIP candidate.");
  }
  if (input.flagged) {
    const planId = await getEffectivePlanId(input.targetUserId);
    if (planId !== "contender") {
      throw new AppError("PLAN", "Only a Contender member can be flagged as a VIP candidate.");
    }
  }
  return prisma.profile.update({
    where: { userId: input.targetUserId },
    data: { vipCandidate: input.flagged },
  });
}
