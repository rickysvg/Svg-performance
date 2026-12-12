"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CelebrationFx, preloadFxSheets } from "@/components/progress/SpriteFx";
import { resumeWorkoutAction } from "@/app/actions/workouts";
import { DeleteWorkoutButton } from "@/components/training/DeleteWorkoutButton";
import { LogPastWorkoutButton } from "@/components/training/LogPastWorkoutSheet";
import { SaveWorkoutButton } from "@/components/training/SaveWorkoutButton";
import { SessionFeelPicker } from "@/components/training/SessionFeelPicker";
import { SessionRecap } from "@/components/training/SessionRecap";
import type { BackfillFormSeed } from "@/lib/backfill-workout";
import type { SessionSummary } from "@/lib/session-summary";
import { exerciseProgressStateWord } from "@/lib/logged-work";
import { workoutCompleteHeadline, type WorkoutCompleteTile } from "@/lib/workout-complete";
import { renderShareCardBlob, shareOrDownloadCard } from "@/lib/share-card-render";
import { usePreparedShareCard } from "@/lib/use-prepared-share-card";
import type { ShareStat } from "@/lib/share-card";
import type { LoadUnit } from "@/lib/units";

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function reducedMotionNow() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function WorkoutWinScreen({
  dateLine,
  sessionNumber,
  tiles,
  shareTitle,
  shareStats,
  badgeTitle,
  unit,
  workoutId,
  difficultyRating,
  summary,
  savedWorkoutName,
  exerciseProgress = [],
  partial = false,
  statusLabel,
  editSeed = null,
  timeZone,
  prLines = [],
  allowDelete = false,
}: {
  dateLine: string;
  sessionNumber: number;
  tiles: WorkoutCompleteTile[];
  shareTitle: string;
  shareStats: ShareStat[];
  badgeTitle?: string | null;
  unit: LoadUnit;
  workoutId: string;
  difficultyRating: string;
  summary?: SessionSummary | null;
  savedWorkoutName: string;
  exerciseProgress?: {
    name: string;
    ticked: number;
    planned: number;
    state: string;
    pr?: string;
    badge?: string;
  }[];
  partial?: boolean;
  /** Same progress line History and Calendar use. */
  statusLabel: string;
  /** Logged-later sessions edit in the past-workout sheet. A live finish reopens the logger. */
  editSeed?: BackfillFormSeed | null;
  timeZone?: string;
  /** Exercise and mark, such as "Neck extension hold · 0:15". */
  prLines?: string[];
  /** Past logs can be removed from this screen. The owner check is on the action. */
  allowDelete?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [sharing, setSharing] = useState(false);
  const [tip, setTip] = useState("");
  const reduce = useSyncExternalStore(subscribeReducedMotion, reducedMotionNow, () => false);
  const buildCard = () =>
    renderShareCardBlob({
      style: "black",
      title: shareTitle,
      stats: shareStats,
      summary,
    });
  const prepared = usePreparedShareCard(buildCard, workoutId);

  useEffect(() => {
    void preloadFxSheets();
  }, []);

  useEffect(() => {
    const buzz = window.setTimeout(() => {
      if (!reduce && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([28, 22, 48]);
      }
    }, reduce ? 40 : 700);
    return () => window.clearTimeout(buzz);
  }, [reduce]);

  function onDone() {
    const unlock = params.get("unlock") ?? params.get("pendingUnlock");
    const href = unlock ? `/home?unlock=${encodeURIComponent(unlock)}` : "/home";
    router.replace(href);
  }

  async function onShare() {
    setSharing(true);
    setTip("");
    try {
      // Use the picture built ahead of time so the share starts from the tap itself.
      const ready = prepared.current;
      const blob = ready && ready.key === workoutId ? ready.blob : await buildCard();
      const result = await shareOrDownloadCard(blob, "svg-performance-session.png");
      if (result === "downloaded") {
        setTip("Image saved. Open Instagram and add it to your story.");
      }
    } catch {
      setTip("Could not share. Try again.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <div
      data-testid="training-log-done-sheet"
      className="workout-win-backdrop fixed inset-0 z-[80] overflow-x-hidden overflow-y-auto px-5 py-8"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workout-win-title"
      data-workout-win="1"
      data-unit={unit}
      data-pathname={pathname}
    >
      <div className="workout-win-glow" aria-hidden />
      <div className="relative mx-auto flex min-h-full w-full max-w-sm flex-col items-center text-center text-white">
        <div
          className={`relative mt-2 flex h-28 w-28 items-center justify-center overflow-visible ${
            reduce ? "" : "badge-unlock-shake"
          }`}
        >
          {reduce ? null : (
            <div
              data-win-sparks
              className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-72 w-72 max-w-full -translate-x-1/2 -translate-y-1/2 overflow-hidden"
            >
              <CelebrationFx active delayMs={700} size={680} />
            </div>
          )}
          <div className={`relative z-20 ${reduce ? "badge-unlock-fade" : "badge-unlock-fly"}`}>
            {partial ? null : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/workout_complete_hero.webp"
                  alt=""
                  width={112}
                  height={112}
                  className="workout-win-crest mx-auto h-24 w-24"
                  draggable={false}
                />
              </>
            )}
          </div>
        </div>
        <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-white/55">
          {dateLine} · Session {sessionNumber}
        </p>
        <h1 id="workout-win-title" className="font-display mt-2 text-3xl uppercase leading-none tracking-wide">
          {workoutCompleteHeadline()}
        </h1>
        <p
          className="mt-2 text-sm font-semibold uppercase tracking-[0.16em] text-[#cbf805]"
          data-workout-saved
          data-workout-status={partial ? "partial" : "complete"}
          data-session-progress
        >
          {statusLabel}
        </p>
        <div className="mt-4 w-full">
          <FinishEdit workoutId={workoutId} seed={editSeed} timeZone={timeZone} />
        </div>
        {exerciseProgress.length > 0 ? (
          <ul data-exercise-progress className="mt-4 w-full space-y-1 text-left text-sm">
            {exerciseProgress.map((exercise) => (
              <li key={exercise.name} data-exercise-row={exercise.name}>
                {exercise.name} · {exercise.ticked}/{exercise.planned} · {exerciseProgressStateWord(exercise.state)}
                {exercise.pr ? (
                  <span data-exercise-pr={exercise.name}> · {exercise.pr}</span>
                ) : null}
                {exercise.badge ? (
                  <span data-exercise-badge={exercise.name}> · {exercise.badge}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <SessionFeelPicker workoutId={workoutId} current={difficultyRating} />
        {prLines.length > 0 ? (
          <ul data-win-prs className="mt-3 w-full space-y-1 text-left text-sm">
            {prLines.map((line) => (
              <li key={line} data-win-pr>
                {line}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-4 flex flex-wrap justify-center gap-x-3 gap-y-1 text-sm">
          {tiles.map((tile) => (
            <span key={tile.key} data-win-stat={tile.key}>
              <span className="text-white/55">{tile.label}</span>{" "}
              <span className="font-semibold text-[#cbf805]">{tile.value}</span>
            </span>
          ))}
        </p>
        <button
          type="button"
          onClick={onDone}
          className="touch-target mt-5 w-full rounded-full bg-[#cbf805] text-black"
          data-win-done="1"
        >
          DONE
        </button>
        <div className="mt-3 w-full">
          <SaveWorkoutButton workoutId={workoutId} defaultName={savedWorkoutName} tone="dark" />
        </div>
        <form action={resumeWorkoutAction} className="mt-2 w-full">
          <input type="hidden" name="workoutId" value={workoutId} />
          <button
            type="submit"
            className="touch-target w-full text-sm text-white/80 underline-offset-4 hover:underline"
            data-undo-finish="1"
          >
            Undo finish
          </button>
        </form>
        {allowDelete ? (
          <div className="mt-2 flex justify-center" data-win-delete="1">
            <DeleteWorkoutButton workoutId={workoutId} next="/training/calendar" />
          </div>
        ) : null}
        {badgeTitle ? (
          <div className="mt-4 w-full rounded-2xl border border-white/15 bg-black px-4 py-3" data-win-badge="1">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/55">Badge earned</p>
            <p className="font-display mt-1 text-xl uppercase tracking-wide text-[#cbf805]">{badgeTitle}</p>
          </div>
        ) : null}
        {summary ? <SessionRecap summary={summary} /> : null}
        <button
          type="button"
          onClick={() => void onShare()}
          disabled={sharing}
          className="touch-target mt-2 w-full text-sm text-white/70 underline-offset-4 hover:underline disabled:opacity-60"
          data-win-share="1"
        >
          {sharing ? "Preparing…" : "Share session"}
        </button>
        {tip ? <p className="mt-3 text-sm text-white/70">{tip}</p> : null}
        <Link
          href={`/feedback?from=${encodeURIComponent(pathname)}&workout=${encodeURIComponent(workoutId)}`}
          className="mt-4 text-xs text-white/55 underline-offset-4 hover:underline"
          data-win-feedback="1"
        >
          Send feedback
        </Link>
      </div>
    </div>
  );
}

function FinishEdit({
  workoutId,
  seed,
  timeZone,
}: {
  workoutId: string;
  seed?: BackfillFormSeed | null;
  timeZone?: string;
}) {
  if (seed) {
    return (
      <div data-recap-edit data-win-edit className="w-full">
        <LogPastWorkoutButton
          entry="edit"
          sessionId={workoutId}
          label="Edit"
          compact
          fullWidth
          timeZone={timeZone}
          seed={seed}
          dayKey={seed.dayKey}
        />
      </div>
    );
  }
  return (
    <form action={resumeWorkoutAction} data-recap-edit data-win-edit className="w-full">
      <input type="hidden" name="workoutId" value={workoutId} />
      <button
        type="submit"
        className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-[#CBF805] px-3 text-sm font-semibold text-[#CBF805]"
      >
        Edit
      </button>
    </form>
  );
}
