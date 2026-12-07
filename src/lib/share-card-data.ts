import { doneScreenDecision, loggedSetSome } from "@/lib/logged-work";
import { prisma } from "@/lib/prisma";
import { getProfileForUser, timeZoneForUser } from "@/lib/profile";
import { getOwnWorkoutSessionOrNull } from "@/lib/workouts";
import { APP_LOAD_UNIT, type LoadUnit } from "@/lib/units";
import { selectShareStats, workoutStreakDays } from "@/lib/share-card";

const DONE_READ_ATTEMPTS = 3;
const DONE_READ_GAP_MS = 120;

/**
 * The save redirects to /done in the same moment the logger page revalidates.
 * The first read can still see the draft. Wait once or twice, then decide.
 * A session that exists is not missing.
 */
export async function readSessionForDone(sessionId: string, userId: string) {
  let session = await getOwnWorkoutSessionOrNull(sessionId, userId);
  for (let attempt = 1; attempt < DONE_READ_ATTEMPTS; attempt += 1) {
    const decision = doneScreenDecision(session);
    if (decision === "finish" || decision === "empty-partial") return session;
    await new Promise((resolve) => setTimeout(resolve, DONE_READ_GAP_MS));
    session = await getOwnWorkoutSessionOrNull(sessionId, userId);
  }
  return session;
}

export async function getShareCardView(userId: string, sessionId: string) {
  const session = await getOwnWorkoutSessionOrNull(sessionId, userId);
  if (!session || doneScreenDecision(session) !== "finish") {
    return null;
  }
  const profile = await getProfileForUser(userId);
  const displayUnit: LoadUnit = APP_LOAD_UNIT;
  const tz = await timeZoneForUser(userId, profile?.timeZone ?? null);
  const dates = await prisma.workoutSession.findMany({
    where: { userId, status: "complete", sets: loggedSetSome },
    select: { performedAt: true },
  });
  const streakDays = workoutStreakDays(
    dates.map((row) => row.performedAt),
    new Date(),
    tz,
  );
  return {
    session,
    displayUnit,
    stats: selectShareStats({
      session,
      displayUnit,
      streakDays,
    }),
    streakDays,
  };
}
