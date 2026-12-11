import { Suspense } from "react";
import { MemberFrame } from "@/components/MemberFrame";
import { Celebration } from "@/components/celebration/Celebration";
import { BadgeUnlockOverlay } from "@/components/progress/BadgeUnlockOverlay";
import { requireOnboardedUser } from "@/lib/session";
import { getProfileForUserFresh } from "@/lib/profile";
import { formatGraceDate } from "@/lib/gymdesk/recompute";
import { needsCoachChoicePrompt, resolveAiCoach } from "@/lib/coaches";
import { CoachChoicePrompt } from "@/components/coach/CoachChoicePrompt";
import { PrimeCoachAudio } from "@/components/coach/PrimeCoachAudio";
import { headers } from "next/headers";
import { TrialEndedPaywall } from "@/components/upgrade/TrialEndedPaywall";
import { MemberProReminderBanner } from "@/components/upgrade/MemberProReminderBanner";
import { NonmemberTrialReminderBanner } from "@/components/upgrade/NonmemberTrialReminderBanner";
import { StripeTrialBanner } from "@/components/upgrade/StripeTrialBanner";
import { BillingProblemBanner } from "@/components/billing/BillingProblemBanner";
import { getAppTier } from "@/lib/entitlements";
import { ensureMemberProMonth, getTrialState } from "@/lib/trial";
import { getEffectiveSubscription, getLatestStripeSubscription } from "@/lib/access";
import { subscriptionGrantsAccess, subscriptionNeedsBillingBanner } from "@/lib/subscription-access";
import { isOpenWhenLocked, PATH_HEADER } from "@/lib/locked-paths";
import { nativePlatformFromUserAgent, storeBillingBlocksWebCheckout } from "@/lib/native-app";
import { NativeBillingProvider } from "@/components/native/useStoreBillingBlocked";
import { SubscribeToTrainBanner } from "@/components/upgrade/SubscribeToTrainBanner";
import { isDashboardAdmin } from "@/lib/admin-access";
import { getCoachChatAccess } from "@/lib/coach-access";

export default async function MemberLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireOnboardedUser();
  // Verified academy members get one Pro grant, started the first time we see them.
  await ensureMemberProMonth(user.id);
  // Read fresh: the grant above may have just set memberProStartedAt, and a
  // page rendering in parallel could have cached the profile before that write.
  const profile = await getProfileForUserFresh(user.id);
  const now = new Date();
  const [tier, trial, subscription, stripeSubscription] = await Promise.all([
    getAppTier(user.id, now),
    getTrialState(user.id, now),
    getEffectiveSubscription(user.id, now),
    getLatestStripeSubscription(user.id),
  ]);
  const incoming = await headers();
  const pathname = incoming.get(PATH_HEADER);
  const nativeApp = storeBillingBlocksWebCheckout(nativePlatformFromUserAgent(incoming.get("user-agent")));
  const dashboardAdmin = isDashboardAdmin(user);
  const staff = user.role === "admin" || user.role === "coach" || dashboardAdmin;
  const accountLocked = tier === "locked" && !staff;
  const locked = accountLocked && !isOpenWhenLocked(pathname);
  const showFullPaywall = locked && pathname !== "/home";
  const graceUntil = profile?.gymMembershipGraceUntil;
  // Request-time check: hide the banner once the grace date has passed.
  // eslint-disable-next-line react-hooks/purity -- grace window is compared to request time
  const nowMs = Date.now();
  const showGrace =
    Boolean(profile?.gymMembershipVerified) &&
    Boolean(graceUntil) &&
    graceUntil!.getTime() > nowMs;
  const coach = resolveAiCoach(profile?.aiCoachId);
  const coachChat = await getCoachChatAccess(user);

  return (
    <NativeBillingProvider native={nativeApp}>
      <MemberFrame
        email={user.email}
        role={user.role}
        showAdmin={dashboardAdmin}
        timeZone={profile?.timeZone}
        graceEndsOn={showGrace && graceUntil ? formatGraceDate(graceUntil) : null}
        coachName={coach.name}
        coachThumb={coach.circle}
        coachChatLocked={!coachChat.allowed}
      >
        {accountLocked ? <SubscribeToTrainBanner /> : null}
        {stripeSubscription &&
        subscriptionNeedsBillingBanner(stripeSubscription.status) &&
        stripeSubscription.stripeCustomerId &&
        !(subscription && subscription.store !== "stripe" && subscriptionGrantsAccess(subscription.status, subscription.currentPeriodEnd)) ? (
          <BillingProblemBanner status={stripeSubscription.status} />
        ) : null}
        {pathname === "/home" &&
        !accountLocked &&
        stripeSubscription?.status === "trialing" &&
        stripeSubscription.trialEnd &&
        subscriptionGrantsAccess(stripeSubscription.status, stripeSubscription.currentPeriodEnd) ? (
          <StripeTrialBanner trialEnd={stripeSubscription.trialEnd} timeZone={trial.timeZone} />
        ) : null}
        {!dashboardAdmin &&
        !trial.verified &&
        trial.trialActive &&
        !profile?.memberProStartedAt &&
        !(subscription && subscriptionGrantsAccess(subscription.status, subscription.currentPeriodEnd)) ? (
          <NonmemberTrialReminderBanner daysLeft={trial.trialDaysLeft} />
        ) : null}
        {!dashboardAdmin &&
        profile?.gymMembershipVerified &&
        profile.memberProStartedAt &&
        (pathname === "/home" || pathname === "/plan") ? (
          <MemberProReminderBanner
            memberProStartedAt={profile.memberProStartedAt}
            memberProDays={profile.memberProDays}
            tier={tier}
            userId={user.id}
          />
        ) : null}
        {showFullPaywall ? <TrialEndedPaywall /> : children}
      </MemberFrame>
      {needsCoachChoicePrompt(profile) ? <CoachChoicePrompt /> : null}
      <Suspense fallback={null}>
        <Celebration />
      </Suspense>
      <Suspense fallback={null}>
        <BadgeUnlockOverlay />
      </Suspense>
      <PrimeCoachAudio />
    </NativeBillingProvider>
  );
}
