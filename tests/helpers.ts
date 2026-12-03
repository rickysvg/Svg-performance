import { prisma } from "@/lib/prisma";
import { registerAccount } from "@/lib/auth";

export async function resetDatabase() {
  await prisma.clipReviewDecision.deleteMany();
  await prisma.coachReplyReport.deleteMany();
  await prisma.nativePushToken.deleteMany();
  await prisma.revenueCatEvent.deleteMany();
  await prisma.waitlistSignup.deleteMany();
  await prisma.memberProReminderLog.deleteMany();
  await prisma.aiUsageEvent.deleteMany();
  await prisma.checkInReminderLog.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.weeklyCheckIn.deleteMany();
  await prisma.weeklyCheckInPrefs.deleteMany();
  await prisma.gymdeskMatchQueue.deleteMany();
  await prisma.gymMembershipEvent.deleteMany();
  await prisma.emailVerificationCode.deleteMany();
  await prisma.gymdeskRateLimit.deleteMany();
  await prisma.gymdeskSyncMeta.deleteMany();
  await prisma.gymdeskMember.deleteMany();
  await prisma.formCheck.deleteMany();
  await prisma.memberFeedback.deleteMany();
  await prisma.coachDaySummary.deleteMany();
  await prisma.coachCueCache.deleteMany();
  await prisma.fightCamp.deleteMany();
  await prisma.clipTimestampNote.deleteMany();
  await prisma.trainingClip.deleteMany();
  await prisma.challengeEnrollment.deleteMany();
  await prisma.svgChallenge.deleteMany();
  await prisma.groceryList.deleteMany();
  await prisma.weeklyFocusVideo.deleteMany();
  await prisma.pilotInvite.deleteMany();
  await prisma.hrWorkoutSession.deleteMany();
  await prisma.hrRestingSample.deleteMany();
  await prisma.polarConnection.deleteMany();
  await prisma.journalFeedback.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.weeklyCoachComment.deleteMany();
  await prisma.coachingAdjustment.deleteMany();
  await prisma.pathStepCompletion.deleteMany();
  await prisma.pathEnrollment.deleteMany();
  await prisma.progressPhoto.deleteMany();
  await prisma.bookingRequest.deleteMany();
  await prisma.vipUpsellEvent.deleteMany();
  await prisma.vipCheckoutGrant.deleteMany();
  await prisma.vipApplication.deleteMany();
  await prisma.planWaitlist.deleteMany();
  await prisma.coachingCredit.deleteMany();
  await prisma.bodyPhotoPlaceholder.deleteMany();
  await prisma.bodyMetric.deleteMany();
  await prisma.metricEvent.deleteMany();
  await prisma.cardFingerprint.deleteMany();
  await prisma.billingEvent.deleteMany();
  await prisma.stripeEventLog.deleteMany();
  await prisma.helpRequest.deleteMany();
  await prisma.coachAssignment.deleteMany();
  await prisma.reminderPrefs.deleteMany();
  await prisma.coachAutoNote.deleteMany();
  await prisma.chatMessage.deleteMany();
  await prisma.chatThread.deleteMany();
  await prisma.lessonProgress.deleteMany();
  await prisma.nutritionEntry.deleteMany();
  await prisma.savedMeal.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.mobilitySet.deleteMany();
  await prisma.mobilitySession.deleteMany();
  await prisma.mobilityCheckIn.deleteMany();
  await prisma.readinessCheckIn.deleteMany();
  await prisma.testingResult.deleteMany();
  await prisma.workoutSet.deleteMany();
  await prisma.workoutSession.deleteMany();
  await prisma.savedWorkoutExercise.deleteMany();
  await prisma.dayWorkoutPlan.deleteMany();
  await prisma.savedWorkout.deleteMany();
  await prisma.exerciseNote.deleteMany();
  await prisma.exerciseRemoval.deleteMany();
  await prisma.exerciseSwap.deleteMany();
  await prisma.customBagWorkout.deleteMany();
  await prisma.passwordResetAttempt.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.profile.deleteMany();
  await prisma.user.deleteMany();
}

export async function makeUser(
  email: string,
  claimsGymMembership = false,
  role: "member" | "coach" | "admin" = "member",
) {
  const user = await registerAccount({
    email,
    password: "password12",
    displayName: email.split("@")[0],
    isAdultConfirmed: true,
    claimsGymMembership,
  });
  await prisma.profile.update({
    where: { userId: user.id },
    data: { aiCoachConsentAt: new Date("2026-11-01T00:00:00.000Z") },
  });
  if (role !== "member") {
    await prisma.user.update({ where: { id: user.id }, data: { role } });
    return { ...user, role };
  }
  return { ...user, role: "member" as const };
}
