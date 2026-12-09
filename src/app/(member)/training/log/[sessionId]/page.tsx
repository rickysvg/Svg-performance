import Link from "next/link";
import { resumeWorkoutAction } from "@/app/actions/workouts";
import { PendingSubmitButton } from "@/components/training/PendingWorkoutControl";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getProfileForUser, timeZoneForUser } from "@/lib/profile";
import {
  getOwnWorkoutSessionOrNull,
  getPreviousLoadsForSlots,
  getPreviousLoadsForUser,
  reopenEmptyCompletion,
} from "@/lib/workouts";
import { calendarPlanDoses } from "@/lib/plan-doses";
import { sessionProgress } from "@/lib/session-progress";
import { visibleDoseForSession } from "@/lib/finish-plan";
import { loadMemberExerciseEdits } from "@/lib/member-exercise-edits";
import { getWorkoutHrForLoggedSession, hrSourceLabel } from "@/lib/heart";
import { WorkoutLogForm } from "@/components/training/WorkoutLogForm";
import { DifficultyRatingForm } from "@/components/training/DifficultyRatingForm";
import { HrWorkoutForm } from "@/components/heart/HrWorkoutForm";
import { scaleBandFromPrefs, scaleProgramDay } from "@/lib/training-scale";
import { activePlanWeekIndex } from "@/lib/fight-camp";
import { isTestingWeekIndex, TEST_WEEK_LABEL } from "@/lib/training-cycle";
import { applyGymExerciseName, gymHistoryNames, rekeyGymRecord } from "@/lib/gym-exercise";
import { listExerciseNotesForUser } from "@/lib/exercise-notes";
import { alignWorkoutWithSwaps, listSwapsForDay } from "@/lib/exercise-swap-store";
import { listRemovalsForDay, listRemovalsForSession } from "@/lib/exercise-removal-store";
import {
  activeRemovals,
  hiddenNamesForRemovals,
  omitRemovedSlots,
} from "@/lib/exercise-removal";
import {
  applySwapsToExercises,
  retiredNamesFromSwaps,
  swapSlotsFor,
  trainingBlockKey,
} from "@/lib/exercise-swap";
import { normalizeWeightAccess } from "@/lib/weight-access";
import { listClipReviewDecisions, releasedClipNames } from "@/lib/clip-review";
import { resolveAiCoach } from "@/lib/coaches";
import { canUseCoachChat } from "@/lib/coach-access";
import { getTrialState } from "@/lib/trial";
import { DeleteWorkoutButton } from "@/components/training/DeleteWorkoutButton";

export default async function WorkoutLogPage({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ celebrate?: string; rate?: string }>;
}) {
  const user = await requireUser();
  const [{ sessionId }, query] = await Promise.all([params, searchParams]);
  const [profile, loaded] = await Promise.all([
    getProfileForUser(user.id),
    getOwnWorkoutSessionOrNull(sessionId, user.id),
  ]);
  if (!loaded) {
    notFound();
  }
  const opened = await reopenEmptyCompletion(loaded);
  const tz = await timeZoneForUser(user.id, profile?.timeZone ?? null);
  const scale = {
    experienceLevel: profile?.experienceLevel,
    competitionStatus: profile?.competitionStatus,
    weightAccess: profile?.weightAccess,
  };
  const swapsPromise = opened.programDay
    ? listSwapsForDay({
        userId: user.id,
        programSlug: opened.programDay.program.slug,
        dayNumber: opened.programDay.dayNumber,
      })
    : Promise.resolve([]);
  const removalsPromise = opened.programDay
    ? listRemovalsForDay({
        userId: user.id,
        programSlug: opened.programDay.program.slug,
        dayNumber: opened.programDay.dayNumber,
      })
    : listRemovalsForSession(user.id, opened.id);
  const [aligned, swapsEarly, removalsEarly] = await Promise.all([
    opened.programDay && opened.status !== "complete"
      ? alignWorkoutWithSwaps(opened, scale, tz, profile?.onboardingCompletedAt ?? null)
      : Promise.resolve(opened),
    swapsPromise,
    removalsPromise,
  ]);
  let session = opened;
  if (aligned !== opened) {
    session = (await getOwnWorkoutSessionOrNull(sessionId, user.id)) ?? opened;
  } else {
    session = aligned;
  }
  // A finished plan opens the recap. A short save stays on the rows already
  // stored, read-only until Resume workout. Resume and Start add missing rows.
  if (session.status === "complete") {
    const doses = session.programDayId ? await calendarPlanDoses(user.id, session.performedAt) : null;
    const plan = session.programDayId ? doses?.get(session.programDayId) : undefined;
    const programmed =
      plan?.exercises && plan.exercises.length > 0
        ? plan.exercises
        : (session.programDay?.exercises ?? []);
    const visible = session.programDay
      ? visibleDoseForSession({
          exercises: programmed,
          catalogDose: plan?.dose,
          sessionId: session.id,
          blockKey: trainingBlockKey(
            session.performedAt,
            tz,
            profile?.onboardingCompletedAt ?? null,
          ),
          programSlug: session.programDay.program.slug,
          dayNumber: session.programDay.dayNumber,
          edits: await loadMemberExerciseEdits(user.id),
          loggedSets: session.sets,
        })
      : null;
    const progress = sessionProgress(
      session,
      visible
        ? { dose: visible.dose, names: visible.names, exercises: visible.exercises }
        : plan
          ? { dose: plan.dose, names: plan.names, exercises: plan.exercises ?? session.programDay?.exercises }
          : { exercises: session.programDay?.exercises },
    );
    if (progress.done) {
      redirect(`/training/log/${session.id}/done`);
    }
  }
  const finishedView = session.status === "complete";
  const band = scaleBandFromPrefs(scale);
  const planned = await activePlanWeekIndex(
    user.id,
    new Date(),
    tz,
    profile?.onboardingCompletedAt ?? null,
  );
  const sessionPlan = await activePlanWeekIndex(
    user.id,
    new Date(session.performedAt),
    tz,
    profile?.onboardingCompletedAt ?? null,
  );
  const testingWeek =
    sessionPlan.camp?.phase !== "taper" && isTestingWeekIndex(sessionPlan.weekIndex);
  const scaledDay = session.programDay
    ? scaleProgramDay(
        {
          ...session.programDay,
          exercises: [...session.programDay.exercises].sort((a, b) => a.sortOrder - b.sortOrder),
        },
        {
          band,
          programSlug: session.programDay.program.slug,
          weightAccess: profile?.weightAccess,
          weekIndex: planned.weekIndex,
          campPhase: planned.camp?.phase ?? null,
        },
      )
    : null;
  const swaps = session.programDay && scaledDay ? swapsEarly : [];
  const swappedExercises = scaledDay
    ? applySwapsToExercises(scaledDay.exercises, swaps, {
        sessionId: session.id,
        blockKey: trainingBlockKey(
          new Date(),
          tz,
          profile?.onboardingCompletedAt ?? null,
          planned.weekIndex,
        ),
        includePending: false,
      })
    : [];
  const removals = removalsEarly;
  const removalScope = { sessionId: session.id, includePending: false };
  const omitted = scaledDay
    ? omitRemovedSlots(scaledDay.exercises, swappedExercises, removals, removalScope)
    : { programmed: [], shown: [] };
  const shownExercises = omitted.shown;
  const swapSlots = swapSlotsFor(omitted.programmed, omitted.shown);
  const removedNames = hiddenNamesForRemovals(
    activeRemovals(removals, removalScope),
    shownExercises.map((exercise) => exercise.name),
  );
  const removed = new Set(removedNames);
  const shownNames = new Set(shownExercises.map((exercise) => exercise.name));
  const loggedSets = session.sets
    .filter((set) => !removed.has(set.exerciseName))
    .map((set) => (shownNames.has(set.exerciseName) ? set : applyGymExerciseName(set, band)));
  const loggedSession = {
    ...session,
    sets: loggedSets,
    programDay:
      session.programDay && scaledDay
        ? {
            ...scaledDay,
            exercises: shownExercises,
          }
        : session.programDay,
  };
  const historyNames = gymHistoryNames([
    ...session.sets.map((set) => set.exerciseName),
    ...loggedSets.map((set) => set.exerciseName),
    ...(session.programDay?.exercises.map((exercise) => exercise.name) ?? []),
    ...shownExercises.map((exercise) => exercise.name),
  ]);
  const promptRating =
    finishedView &&
    (query.rate === "1" || !session.difficultyRating);
  const hrLog = finishedView ? await getWorkoutHrForLoggedSession(session.id, user.id) : null;
  const performed = new Date(session.performedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const startedInput = `${performed.getFullYear()}-${pad(performed.getMonth() + 1)}-${pad(performed.getDate())}T${pad(performed.getHours())}:${pad(performed.getMinutes())}`;
  const [slotLoads, namedLoads, exerciseNotes, coachChatLocked, trial, clipDecisions] = await Promise.all([
    getPreviousLoadsForSlots(
      user.id,
      [...session.sets, ...loggedSession.sets].map((set) => ({
        exerciseName: set.exerciseName,
        prescriptionKey: set.prescriptionKey,
      })),
      session.id,
    ),
    getPreviousLoadsForUser(user.id, historyNames, session.id),
    listExerciseNotesForUser(user.id, {
      exerciseNames: historyNames,
      programDayId: session.programDayId,
    }),
    canUseCoachChat(user).then((allowed) => !allowed),
    getTrialState(user.id),
    listClipReviewDecisions(),
  ]);
  const clipClearance = releasedClipNames(clipDecisions);
  const previousLoads = {
    ...rekeyGymRecord(namedLoads, band),
    ...rekeyGymRecord(slotLoads, band),
  };
  const notes = rekeyGymRecord(exerciseNotes, band);

  return (
    <main data-hypercar-logger className="space-y-6">
      <header className="hc-panel hc-carbon flex items-center justify-between gap-3 px-4 py-3">
        <div>
          <p className="hc-kicker">Logger</p>
          <p className="mt-1 font-display text-xl">
            {finishedView ? "Saved" : "Live session"}
          </p>
          {testingWeek ? (
            <p className="font-display text-xs uppercase tracking-wide text-[#CBF805]" data-test-week>
              {TEST_WEEK_LABEL}
            </p>
          ) : null}
        </div>
        <p className="font-telemetry text-xs uppercase tracking-[0.16em] text-[#CBF805]">
          {finishedView ? "Hold" : "Armed"}
        </p>
      </header>
      {finishedView ? (
        <div className="space-y-2">
          <form action={resumeWorkoutAction}>
            <input type="hidden" name="workoutId" value={session.id} />
            <PendingSubmitButton
              label="Resume workout"
              data-resume-workout="1"
              className="touch-target flex w-full items-center justify-center rounded-full bg-accent px-4 text-sm text-black"
            />
          </form>
          <Link
            href={`/training/log/${session.id}/done`}
            className="touch-target flex items-center justify-center rounded-full border border-line px-4 text-sm"
          >
            Share workout card
          </Link>
          <DeleteWorkoutButton workoutId={session.id} next="/training" />
        </div>
      ) : null}
      {promptRating ? (
        <DifficultyRatingForm
          workoutId={session.id}
          current={session.difficultyRating}
          celebrate={query.celebrate}
        />
      ) : null}
      {finishedView ? (
        hrLog ? (
          <section className="rounded-2xl border border-line bg-card p-5">
            <h2>Workout heart rate</h2>
            <p className="mt-1 text-lg font-semibold">
              {hrLog.avgBpm} avg · {hrLog.maxBpm} max
            </p>
            <p className="mt-1 text-sm text-muted">{hrSourceLabel(hrLog.source)}</p>
          </section>
        ) : (
          <HrWorkoutForm workoutSessionId={session.id} defaultStartedAt={startedInput} />
        )
      ) : null}
      <fieldset disabled={finishedView} className="min-w-0 border-0 p-0 disabled:opacity-100">
      <WorkoutLogForm
        key={`${session.id}:${session.status}`}
        session={loggedSession}
        correctable={false}
        previousLoads={previousLoads}
        notes={notes}
        coachId={resolveAiCoach(profile?.aiCoachId).id}
        coachMotivation={profile?.coachMotivation !== false}
        coachChatLocked={coachChatLocked}
        canStartTrial={trial.canStartTrial}
        trialDays={trial.trialLengthDays}
        timeZone={tz}
        releasedNames={clipClearance.released}
        heldNames={clipClearance.held}
        swap={{
          programSlug: session.programDay?.program.slug ?? "",
          dayNumber: session.programDay?.dayNumber ?? 0,
          weightAccess: normalizeWeightAccess(profile?.weightAccess),
          slots: swapSlots,
          retiredNames: retiredNamesFromSwaps(
            swaps,
            shownExercises.map((exercise) => exercise.name),
          ),
          removedNames,
        }}
      />
      </fieldset>
    </main>
  );
}
