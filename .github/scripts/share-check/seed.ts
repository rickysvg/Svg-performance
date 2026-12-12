// CI only. Makes one labeled test member with finished sessions in the throwaway local database.
import { prisma } from "../../../src/lib/prisma";
import { registerAccount, createSessionRecord } from "../../../src/lib/auth";

async function main() {
  const email = "qa-share-test@example.invalid";
  await prisma.user.deleteMany({ where: { email } });
  const user = await registerAccount({
    email,
    password: "QaShareTest-" + Math.random().toString(36).slice(2, 12),
    displayName: "QA Share Test",
    isAdultConfirmed: true,
    claimsGymMembership: false,
  });
  await prisma.profile.update({
    where: { userId: user.id },
    data: { onboardingCompletedAt: new Date(), planChoiceAt: new Date(), preferredUnits: "lb" },
  });
  await prisma.subscription.create({
    data: {
      userId: user.id,
      plan: "performance",
      status: "active",
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      source: "webhook",
    },
  });
  for (let d = 1; d <= 3; d += 1) {
    await prisma.workoutSession.create({
      data: {
        userId: user.id,
        title: "Upper Body Strength",
        performedAt: new Date(Date.now() - d * 86400000),
        status: "complete",
        finishedAt: new Date(Date.now() - d * 86400000 + 3600000),
        elapsedSeconds: 3000,
        sets: {
          create: [1, 2, 3].flatMap((n) =>
            ["Bench Press", "Row"].map((exerciseName, i) => ({
              exerciseName,
              setNumber: n,
              sortOrder: i,
              reps: 8,
              loadValue: 100 + d * 5,
              loadUnit: "lb",
              completed: true,
            })),
          ),
        },
      },
    });
  }
  const rec = await createSessionRecord(user.id);
  console.log(rec.token);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
