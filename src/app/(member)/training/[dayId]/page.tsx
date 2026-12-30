import Link from "next/link";
import { notFound } from "next/navigation";
import { memberFacingTitle } from "@/lib/member-copy";
import { requireUser } from "@/lib/session";
import { getProfileForUser, timeZoneForUser } from "@/lib/profile";
import { getProgramDayById, getProgramDayByNumber } from "@/lib/programs";
import { previewPlanForDate } from "@/lib/plan-preview";
import { listResumableSessionsForUser, sessionMatchesPlannedDay } from "@/lib/workouts";
import { openLogsByProgramDay } from "@/lib/today-start";
import { calendarPlanDoses } from "@/lib/calendar";
import { dayKey, zonedCivilToUtc } from "@/lib/timezone";
import { loggedSessionView } from "@/lib/logged-session-view";
import { loggedNameMatchesPlanned, setIsTicked } from "@/lib/logged-work";
import { sessionCompletionDay } from "@/lib/performed-at";
import { prisma } from "@/lib/prisma";
import { ContinueWorkoutButton } from "@/components/training/ContinueWorkoutButton";
import { PendingWorkoutLink } from "@/components/training/PendingWorkoutControl";
import { scaleBandFromPrefs, scaleCopy, scaleProgramDay } from "@/lib/training-scale";
import { moreIntensityPlanContext } from "@/lib/more-intensity-plan";
import { MoreIntensityOffer } from "@/components/training/MoreIntensityOffer";
import { activePlanWeekIndex, campPlanWeekIndex, campWeekLine } from "@/lib/fight-camp";
import { DEMO_PROGRAM_SLUG, DEMO_SKILL_PROGRAM_SLUG } from "@/lib/programs";
import { isPlyoStrengthDay } from "@/lib/mesocycle";
import { ExerciseThumb } from "@/components/training/ExerciseThumb";
import { EquipmentRow } from "@/components/training/EquipmentRow";
import { DaySessionMeta } from "@/components/training/DaySessionMeta";
import { SessionDetails } from "@/components/training/SessionDetails";
import { halvedSetCount } from "@/lib/recovery-ease";
import {
  equipmentForExercises,
  estimateSessionMinutes,
  plannedSetLine,
  sessionKindLabel,
} from "@/lib/exercise-media";
import { lookupFormVideo, showFormVideoPending } from "@/lib/form-videos";
import { listExerciseNotesForUser } from "@/lib/exercise-notes";
import { ExerciseNotepad } from "@/components/training/ExerciseNotepad";
import { CoachCredit } from "@/components/training/CoachCredit";
import { BagFocusList } from "@/components/training/BagFocusList";
import { bagFocusLines } from "@/lib/bag-themes";
import { MethodExplainer } from "@/components/training/MethodExplainer";
import { RirHint } from "@/components/training/RirHint";
import { hasRirCue } from "@/lib/rir";
import { isDeloadWeekIndex, isTestingWeekIndex, DELOAD_LABEL, TEST_WEEK_LABEL, TESTING_LABEL } from "@/lib/training-cycle";
import { BikeZoneNote } from "@/components/training/BikeZoneNote";
import { bikeZoneForDayNumber } from "@/lib/train-extras";
import { beginnerPlyoBlock, floorPlyoBlock, plyoBlockFor, PLYO_MINUTES } from "@/lib/training-emphasis";
import { normalizeWeightAccess } from "@/lib/weight-access";
import { WeightAccessToggle } from "@/components/training/WeightAccessToggle";
import { ExerciseCardMenu } from "@/components/training/ExerciseCardMenu";
import { RemoveToast } from "@/components/training/RemoveToast";
import { listSwapsForDay } from "@/lib/exercise-swap-store";
import { listRemovalsForDay } from "@/lib/exercise-removal-store";
import { applySwapsToExercises, swapSlotsFor, trainingBlockKey } from "@/lib/exercise-swap";
import { omitRemovedSlots } from "@/lib/exercise-removal";
import { mobilityBookendsForSession } from "@/lib/mobility-train";
import { TrainDayMobility } from "@/components/training/TrainDayMobility";
import { RoundTimerButton } from "@/components/timer/RoundTimerButton";
import { bikeSessionForLogger, isBikeIntervalName } from "@/lib/bike-sessions";
import { textIsBikeWorkout, timerEntryModeFromText, type TimerEntryMode } from "@/lib/timer-session";

export default async function TrainingDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ dayId: string }>;
  searchParams: Promise<{ half?: string; on?: string }>;
}) {
  const user = await requireUser();
  const profile = await getProfileForUser(user.id);
  const { dayId } = await params;
  const { half, on } = await searchParams;
  const easedHalf = half === "1";
  const band = scaleBandFromPrefs({
    experienceLevel: profile?.experienceLevel,
    competitionStatus: profile?.competitionStatus,
  });
  const tz = await timeZoneForUser(user.id, profile?.timeZone ?? null);
  const now = new Date();
  const intensityPromise = moreIntensityPlanContext({
    userId: user.id,
    dayKey: dayKey(now, tz),
    profile,
  });
  const onDay = typeof on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : null;
  const onParts = onDay ? onDay.split("-").map(Number) : [];
  const scaleMoment =
    onParts.length === 3 && onParts.every((part) => Number.isFinite(part))
      ? zonedCivilToUtc(onParts[0]!, onParts[1]!, onParts[2]!, tz)
      : now;
  const planned = await activePlanWeekIndex(
    user.id,
    scaleMoment,
    tz,
    profile?.onboardingCompletedAt ?? null,
    now,
  );
  const camp = planned.camp;
  const campWeek = camp ? campPlanWeekIndex(camp) : null;
  const intensity = await intensityPromise;
  let day;
  let weekIndex = planned.weekIndex;
  try {
    let raw = await getProgramDayById(dayId);
    const preview = onDay
      ? previewPlanForDate({
          openedDayNumber: raw.dayNumber,
          date: scaleMoment,
          timeZone: tz,
          anchor: profile?.onboardingCompletedAt ?? null,
          campWeekIndex: campWeek,
          campPhase: camp?.phase ?? null,
        })
      : null;
    if (preview && preview.dayNumber !== raw.dayNumber) {
      const dated = await getProgramDayByNumber(raw.programId, preview.dayNumber);
      if (dated) raw = dated;
    }
    weekIndex = preview?.weekIndex ?? planned.weekIndex;
    const weightAccess = normalizeWeightAccess(profile?.weightAccess);
    day = scaleProgramDay(raw, {
      band,
      programSlug: raw.program.slug,
      weightAccess,
      weekIndex,
      campPhase: camp?.phase ?? null,
      moreIntensity: intensity.prefs,
    });
  } catch {
    notFound();
  }

  const [resumable, planByDay] = await Promise.all([
    listResumableSessionsForUser(user.id),
    calendarPlanDoses(user.id, now),
  ]);
  const sessionDay = onDay ?? dayKey(now, tz);
  const open = openLogsByProgramDay(resumable, sessionDay, tz, planByDay).get(day.id);
  const openSession = open ? resumable.find((session) => session.id === open.id) : undefined;
  const matched =
    open && openSession && sessionMatchesPlannedDay(openSession, day) ? open : undefined;
  const draft = matched ? openSession : undefined;
  // A short Save is sealed, so it is not an open draft. Session swaps still
  // belong to that saved log and must stay on the preview after Finish.
  const loggedForDay = resumable.find(
    (row) =>
      row.programDayId === day.id &&
      sessionCompletionDay(row, tz) === sessionDay &&
      sessionMatchesPlannedDay(row, day),
  );
  const planSessionId = draft?.id ?? loggedForDay?.id;
  const swaps = await listSwapsForDay({
    userId: user.id,
    programSlug: day.program.slug,
    dayNumber: day.dayNumber,
  });
  const swapped = applySwapsToExercises(day.exercises, swaps, {
    sessionId: planSessionId,
    blockKey: trainingBlockKey(scaleMoment, tz, profile?.onboardingCompletedAt ?? null, weekIndex),
    includePending: !planSessionId,
  });
  const removals = await listRemovalsForDay({
    userId: user.id,
    programSlug: day.program.slug,
    dayNumber: day.dayNumber,
  });
  const omitted = omitRemovedSlots(day.exercises, swapped, removals, {
    sessionId: planSessionId,
    includePending: !planSessionId,
  });
  let exercises = easedHalf
    ? omitted.shown.map((exercise) => ({ ...exercise, sets: halvedSetCount(exercise.sets) }))
    : omitted.shown;
  const loggedRows = onDay
    ? await prisma.workoutSession.findMany({
        where: {
          userId: user.id,
          programDayId: day.id,
          status: { in: ["complete", "partial", "draft"] },
        },
        orderBy: { performedAt: "desc" },
        take: 12,
        select: {
          status: true,
          performedAt: true,
          createdAt: true,
          updatedAt: true,
          elapsedSeconds: true,
          backfilled: true,
          sets: {
            select: {
              exerciseName: true,
              completed: true,
              reps: true,
              loadValue: true,
              loadUnit: true,
              durationSeconds: true,
              prescriptionKey: true,
              logMode: true,
            },
          },
        },
      })
    : [];
  const plannedNames = exercises.map((exercise) => exercise.name);
  const loggedMatch =
    loggedRows.find((row) => {
      if (sessionCompletionDay(row, tz) !== onDay) return false;
      if (row.status !== "draft") return true;
      return row.sets.some(
        (set) =>
          setIsTicked(set) &&
          plannedNames.some((name) => loggedNameMatchesPlanned(name, set.exerciseName ?? "")),
      );
    }) ?? null;
  const loggedView =
    loggedMatch && loggedMatch.status !== "complete" ? loggedSessionView(loggedMatch) : null;
  if (loggedView) {
    exercises = loggedView.names.map((name, index) => {
      const match = exercises.find((exercise) => exercise.name === name);
      if (match) return match;
      const count = loggedMatch!.sets.filter(
        (set) => (set.exerciseName ?? "").trim() === name && set.completed,
      ).length;
      const donor = exercises[0];
      return {
        ...(donor ?? {
          reps: "",
          loadText: "",
          restSeconds: 0,
          notes: "",
          logMode: "load_reps",
          formVideoUrl: "",
          formVideoPending: false,
        }),
        id: `logged-${index}`,
        name,
        sets: Math.max(1, count),
        notes: "",
      };
    });
  }
  const startHref = `/training/${day.id}/start${easedHalf ? "?half=1" : ""}`;
  const slots = loggedView
    ? swapSlotsFor(exercises, exercises)
    : swapSlotsFor(omitted.programmed, omitted.shown);
  const equipment = equipmentForExercises(exercises.map((exercise) => exercise.name));
  const minutes =
    loggedView && loggedView.minutes > 0 ? loggedView.minutes : estimateSessionMinutes(exercises);
  const kind = sessionKindLabel({ title: day.title, focus: day.focus });
  const startLabel = matched ? "Resume" : "Start Now";
  const deload = campWeek == null && isDeloadWeekIndex(weekIndex);
  const zone = bikeZoneForDayNumber(day.dayNumber);
  const liftDay = day.program.slug === DEMO_PROGRAM_SLUG && isPlyoStrengthDay(day.dayNumber);
  const weightAccess = normalizeWeightAccess(profile?.weightAccess);
  const plyo = liftDay
    ? band === "beginner"
      ? beginnerPlyoBlock()
      : weightAccess === "none"
        ? floorPlyoBlock()
        : plyoBlockFor(profile?.trainingEmphasis)
    : [];
  const notes = await listExerciseNotesForUser(user.id, {
    exerciseNames: exercises.map((exercise) => exercise.name),
    programDayId: day.id,
  });
  const firstRir = exercises.find((exercise) => hasRirCue(exercise.loadText))?.id;
  const bookend = mobilityBookendsForSession({
    kind,
    title: day.title,
    subtitle: day.focus,
    label: day.title,
  });
  const bikeExercise = exercises.find((exercise) => isBikeIntervalName(exercise.name));
  const bikeCopy = textIsBikeWorkout(
    `${day.title} ${day.focus} ${exercises.map((exercise) => exercise.name).join(" ")}`,
  );
  const bikeSession = bikeExercise
    ? bikeSessionForLogger(bikeExercise.name, {
        reps: bikeExercise.reps,
        restSeconds: bikeExercise.restSeconds,
      })
    : bikeCopy
      ? bikeSessionForLogger("Assault bike intervals", {
          reps: exercises[0]?.reps,
          restSeconds: exercises[0]?.restSeconds,
        })
      : null;
  const entryMode: TimerEntryMode | null = bikeSession
    ? "bike"
    : timerEntryModeFromText(`${day.title} ${day.focus} ${exercises.map((exercise) => exercise.name).join(" ")}`);
  const roundMode = entryMode && entryMode !== "bike" ? entryMode : null;

  return (
    <main className="-mx-4 flex min-h-[calc(100dvh-10rem)] flex-col">
      <RemoveToast />
      <header className="flex items-center gap-2 px-4 pb-2">
        <Link
          href="/training"
          aria-label="Close"
          className="touch-target inline-flex items-center justify-center text-2xl leading-none text-foreground"
        >
          ×
        </Link>
        <p className="min-w-0 flex-1 truncate text-center text-sm text-muted">
          {memberFacingTitle(day.program.title)}
        </p>
        <RoundTimerButton
          mode={roundMode}
          programDayId={roundMode ? day.id : null}
          bikeSession={bikeSession}
          bikeDayId={bikeSession ? day.id : null}
        />
      </header>

      <section className="space-y-4 px-4 pb-4 pt-3" data-session-phase="first">
        <p className="font-display text-xs uppercase tracking-wide text-accent">First</p>
        <div>
          <h1 className="text-2xl leading-tight">{memberFacingTitle(day.title)}</h1>
          {isTestingWeekIndex(weekIndex) && camp?.phase !== "taper" ? (
            <p className="font-display mt-1 text-xs uppercase tracking-wide text-accent" data-test-week>
              {TEST_WEEK_LABEL}
            </p>
          ) : null}
          {campWeekLine(camp) ? (
            <p className="font-display mt-1 text-xs uppercase tracking-wide text-accent" data-camp-week>
              {campWeekLine(camp)}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-muted">{day.focus}</p>
          <p className="font-display mt-2 text-xs uppercase tracking-wide text-accent">
            {scaleCopy(
              scaleBandFromPrefs({
                experienceLevel: profile?.experienceLevel,
                competitionStatus: profile?.competitionStatus,
              }),
              day.program.slug === DEMO_SKILL_PROGRAM_SLUG ? day.dayNumber : undefined,
            )}
          </p>
        </div>

        <DaySessionMeta
          kind={kind}
          minutes={minutes}
          exerciseCount={exercises.length}
          estimated={!(loggedView && (loggedView.rideLabel || loggedView.minutes > 0))}
          timeLabel={loggedView?.rideLabel}
        />
        <MethodExplainer />

        {deload ? (
          <p className="rounded-2xl bg-accent px-4 py-3 text-sm text-black">{DELOAD_LABEL}</p>
        ) : null}
        {camp?.phase === "taper" ? (
          <p className="rounded-2xl bg-accent px-4 py-3 text-sm text-black">
            Fight week. Less volume. Keep the speed.
          </p>
        ) : null}
        {isTestingWeekIndex(weekIndex) && camp?.phase !== "taper" ? (
          <p className="rounded-2xl border border-line px-4 py-3 text-sm">{TESTING_LABEL}</p>
        ) : null}
        <MoreIntensityOffer show={intensity.showOffer} />

        {matched?.partial ? (
          <div className="space-y-2">
            {matched.progress ? (
              <p data-session-progress className="text-sm font-semibold text-accent">
                {matched.progress}
              </p>
            ) : null}
            <ContinueWorkoutButton
              workoutId={matched.id}
              label="Resume"
              className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-base text-black"
            />
          </div>
        ) : draft ? (
          <PendingWorkoutLink
            href={`/training/log/${draft.id}`}
            label="Resume"
            data-prime-coach-audio
            data-session-continue="draft"
            className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-base text-black"
          />
        ) : (
          <PendingWorkoutLink
            href={startHref}
            label={startLabel}
            prefetch={false}
            data-prime-coach-audio
            className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-base text-black"
          />
        )}

        <SessionDetails>
          <WeightAccessToggle access={weightAccess} nextPath={`/training/${day.id}`} />
          {bookend ? <TrainDayMobility bookend={bookend} /> : null}
          <Link href="/mobility/daily-warmup/play" className="block rounded-2xl border border-line px-4 py-3">
            <p className="font-display text-xs uppercase tracking-wide text-accent">Warm-up</p>
            <p className="font-semibold">Dynamic warm-up · 3–4 min</p>
          </Link>
          {zone && weightAccess === "gym" ? <BikeZoneNote zone={zone} /> : null}
          {plyo.length > 0 ? (
            <div className="rounded-2xl border border-line px-4 py-3 text-sm">
              <p className="font-display text-xs uppercase tracking-wide text-accent">
                Plyo / power · {PLYO_MINUTES}
              </p>
              <ul className="mt-2 space-y-1">
                {plyo.map((drill) => (
                  <li key={drill.name}>
                    {drill.name} · {drill.prescription}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <EquipmentRow chips={equipment} />
        </SessionDetails>
      </section>

      <section data-session-phase="next" className="flex-1">
        <p className="px-4 pb-2 font-display text-xs uppercase tracking-wide text-accent">Next</p>
        <ol className="border-t border-line pb-32">
          {exercises.map((exercise, index) => {
            const slot = slots[index];
            const form = lookupFormVideo(exercise.name, exercises);
            const planned = plannedSetLine({
              sets: exercise.sets,
              reps: exercise.reps,
              restSeconds: exercise.restSeconds,
              logMode: exercise.logMode,
              name: exercise.name,
              loadText: exercise.loadText,
            });
            return (
              <li
                key={exercise.id}
                {...(index === 0 ? { "data-first-controls": "" } : {})}
                className="flex items-start gap-3.5 border-b border-line px-4 py-4"
              >
                <ExerciseThumb
                  name={exercise.name}
                  formVideoUrl={form.url}
                  formVideoPending={form.pending}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="leading-snug">{exercise.name}</h2>
                    <ExerciseCardMenu
                      programSlug={day.program.slug}
                      dayNumber={day.dayNumber}
                      programDayId={day.id}
                      originalName={slot?.programmedName ?? exercise.name}
                      currentName={exercise.name}
                      source={{
                        sets: exercise.sets,
                        reps: exercise.reps,
                        loadText: exercise.loadText ?? "",
                        restSeconds: exercise.restSeconds,
                        logMode: exercise.logMode,
                        notes: exercise.notes,
                      }}
                      weightAccess={weightAccess}
                      workoutSessionId={draft?.id}
                      canRemove={exercises.length > 1}
                    />
                  </div>
                  <CoachCredit name={exercise.name} />
                  <p className="mt-1 text-sm text-muted">{planned}</p>
                  {exercise.notes && !bagFocusLines(exercise.notes) ? (
                    <p className="mt-1 text-sm text-muted">{exercise.notes}</p>
                  ) : null}
                  {exercise.id === firstRir ? <RirHint /> : null}
                  <BagFocusList notes={exercise.notes} />
                  {showFormVideoPending(form) ? (
                    <p className="mt-2 text-xs text-muted">Video pending coach review</p>
                  ) : null}
                  <ExerciseNotepad
                    exerciseName={exercise.name}
                    programDayId={day.id}
                    workoutId={draft?.id ?? ""}
                    logMode={exercise.logMode}
                    plannedLine={planned}
                    note={notes[exercise.name]}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section data-session-phase="finish" className="px-4 pb-4">
        <p className="font-display text-xs uppercase tracking-wide text-accent">Finish</p>
        <Link href="/mobility" className="mt-2 block rounded-2xl border border-line px-4 py-3">
          <p className="font-semibold">Mobility / cooldown</p>
          <p className="mt-1 text-sm text-muted">Hips, splits, neck, and the long holds after you train.</p>
        </Link>
      </section>

      {matched?.partial ? (
        <div
          data-start-bar
          className="sticky bottom-0 z-10 mt-auto border-t border-line bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
        >
          <ContinueWorkoutButton
            workoutId={matched.id}
            label="Resume"
            className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-base text-black"
          />
        </div>
      ) : draft ? (
        <div
          data-start-bar
          className="sticky bottom-0 z-10 mt-auto border-t border-line bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
        >
          <PendingWorkoutLink
            href={`/training/log/${draft.id}`}
            label="Resume"
            data-prime-coach-audio
            className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-base text-black"
          />
        </div>
      ) : (
        <div
          data-start-bar
          className="sticky bottom-0 z-10 mt-auto border-t border-line bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
        >
          <PendingWorkoutLink
            href={startHref}
            label={startLabel}
            prefetch={false}
            data-prime-coach-audio
            className="touch-target flex w-full items-center justify-center rounded-full bg-accent text-base text-black"
          />
        </div>
      )}
    </main>
  );
}
